import { getValidAccessToken, refreshStoreToken } from "./tokenService.js";

const SHOPIFY_API_VERSION = "2026-10";
const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100MB guard for Render 512MB RAM

import { createWriteStream, openAsBlob } from "node:fs";
import { unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export type ParsedShopifyFile = {
  id: string;
  mediaType: "IMAGE" | "FILE" | "VIDEO" | "EXTERNAL_VIDEO";
  filename: string; // normalized lowercase key for duplicate lookup
  originalFilename: string; // exact filename to preserve on New Store
  alt: string;
  url: string;
  mimeType: string | null;
  fileSize: number | null;
};

type RawFileNode = {
  __typename: string;
  id: string;
  alt: string | null;
  fileStatus: string;
  mimeType?: string | null;
  image?: { url: string } | null;
  url?: string | null;
  filename?: string | null;
  originalSource?: {
    url: string;
    mimeType: string | null;
    fileSize: number | null;
  } | null;
  originUrl?: string | null;
};

type ShopifyUserError = {
  code?: string;
  field?: string[] | null;
  message: string;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function extractFilenameFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const lastPart = u.pathname.split("/").pop() || rawUrl;
    return decodeURIComponent(lastPart).trim();
  } catch {
    return rawUrl.trim();
  }
}

export async function shopifyGraphqlWithRefresh<T>(
  shopDomain: string,
  query: string,
  variables: Record<string, unknown> = {},
  attempt = 1,
  refreshedAfter401 = false,
): Promise<T> {
  const accessToken = await getValidAccessToken(shopDomain);

  const res = await fetch(
    `https://${shopDomain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": accessToken,
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(45_000),
    },
  );

  if (res.status === 401 && !refreshedAfter401) {
    await refreshStoreToken(shopDomain);
    return shopifyGraphqlWithRefresh<T>(
      shopDomain,
      query,
      variables,
      attempt,
      true,
    );
  }

  if (res.status === 429 && attempt <= 4) {
    await sleep(2000 * attempt);
    return shopifyGraphqlWithRefresh<T>(
      shopDomain,
      query,
      variables,
      attempt + 1,
      refreshedAfter401,
    );
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Shopify GraphQL HTTP ${res.status} (${shopDomain}): ${text}`,
    );
  }

  const json = (await res.json()) as {
    data?: T;
    errors?: Array<{ message: string; extensions?: { code?: string } }>;
  };

  if (json.errors && json.errors.length > 0) {
    const isThrottled = json.errors.some(
      (e) => e.extensions?.code === "THROTTLED",
    );
    if (isThrottled && attempt <= 4) {
      await sleep(2000 * attempt);
      return shopifyGraphqlWithRefresh<T>(
        shopDomain,
        query,
        variables,
        attempt + 1,
        refreshedAfter401,
      );
    }
    throw new Error(json.errors.map((e) => e.message).join("; "));
  }

  if (!json.data) {
    throw new Error("Empty GraphQL response from Shopify");
  }

  return json.data;
}

// 1. Fetch 1 page (up to 250 files) from Old or New Store
export async function fetchFilesPage(
  shopDomain: string,
  cursor: string | null,
): Promise<{
  files: ParsedShopifyFile[];
  hasNextPage: boolean;
  endCursor: string | null;
}> {
  const query = `
    query listStoreFiles($first: Int!, $after: String) {
      files(first: $first, after: $after) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          __typename
          id
          alt
          fileStatus
          ... on MediaImage {
            mimeType
            image {
              url
            }
          }
          ... on GenericFile {
            mimeType
            url
          }
          ... on Video {
            filename
            originalSource {
              url
              mimeType
              fileSize
            }
          }
          ... on ExternalVideo {
            originUrl
          }
        }
      }
    }
  `;

  const data = await shopifyGraphqlWithRefresh<{
    files: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: RawFileNode[];
    };
  }>(shopDomain, query, { first: 250, after: cursor });

  const parsed: ParsedShopifyFile[] = [];

  for (const node of data.files.nodes) {
    if (node.fileStatus !== "READY") continue;

    if (node.__typename === "MediaImage" && node.image?.url) {
      const orig = extractFilenameFromUrl(node.image.url);
      parsed.push({
        id: node.id,
        mediaType: "IMAGE",
        filename: orig.toLowerCase(),
        originalFilename: orig,
        alt: (node.alt || "").trim(),
        url: node.image.url,
        mimeType: node.mimeType ?? null,
        fileSize: null,
      });
    } else if (node.__typename === "GenericFile" && node.url) {
      const orig = extractFilenameFromUrl(node.url);
      parsed.push({
        id: node.id,
        mediaType: "FILE",
        filename: orig.toLowerCase(),
        originalFilename: orig,
        alt: (node.alt || "").trim(),
        url: node.url,
        mimeType: node.mimeType ?? null,
        fileSize: null,
      });
    } else if (node.__typename === "Video" && node.originalSource?.url) {
      const orig =
        (node.filename || "").trim() ||
        extractFilenameFromUrl(node.originalSource.url);
      parsed.push({
        id: node.id,
        mediaType: "VIDEO",
        filename: orig.toLowerCase(),
        originalFilename: orig,
        alt: (node.alt || "").trim(),
        url: node.originalSource.url,
        mimeType: node.originalSource.mimeType ?? "video/mp4",
        fileSize: node.originalSource.fileSize ?? null,
      });
    } else if (node.__typename === "ExternalVideo" && node.originUrl) {
      const key = `external:${node.originUrl.trim().toLowerCase()}`;
      parsed.push({
        id: node.id,
        mediaType: "EXTERNAL_VIDEO",
        filename: key,
        originalFilename: node.originUrl.trim(),
        alt: (node.alt || "").trim(),
        url: node.originUrl.trim(),
        mimeType: null,
        fileSize: null,
      });
    }
  }

  return {
    files: parsed,
    hasNextPage: data.files.pageInfo.hasNextPage,
    endCursor: data.files.pageInfo.endCursor,
  };
}

type FileCreateResponseNode = {
  __typename: string;
  id: string;
  fileStatus: string;
  image?: { url: string } | null;
  url?: string | null;
  originalSource?: { url: string } | null;
  originUrl?: string | null;
};

function extractNewUrl(node: FileCreateResponseNode): string {
  return (
    node.image?.url ||
    node.url ||
    node.originalSource?.url ||
    node.originUrl ||
    ""
  );
}

async function runSingleFileCreate(
  newShop: string,
  inputs: Array<Record<string, unknown>>,
): Promise<FileCreateResponseNode[]> {
  const mutation = `
    mutation fileCreate($files: [FileCreateInput!]!) {
      fileCreate(files: $files) {
        files {
          __typename
          id
          fileStatus
          ... on MediaImage {
            image {
              url
            }
          }
          ... on GenericFile {
            url
          }
          ... on Video {
            originalSource {
              url
            }
          }
          ... on ExternalVideo {
            originUrl
          }
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  `;

  const data = await shopifyGraphqlWithRefresh<{
    fileCreate: {
      files: FileCreateResponseNode[] | null;
      userErrors: ShopifyUserError[];
    };
  }>(newShop, mutation, { files: inputs });

  if (data.fileCreate.userErrors.length > 0) {
    throw new Error(
      data.fileCreate.userErrors.map((e) => e.message).join("; "),
    );
  }

  return data.fileCreate.files ?? [];
}

// 2. Upload a batch of Images / GenericFiles / ExternalVideos (with 1-by-1 fallback on error)
export async function uploadNonVideoFilesBatch(
  newShop: string,
  batch: ParsedShopifyFile[],
): Promise<{
  succeeded: Array<{
    source: ParsedShopifyFile;
    newFileId: string;
    newUrl: string;
  }>;
  failed: Array<{ source: ParsedShopifyFile; error: string }>;
}> {
  const buildInput = (file: ParsedShopifyFile): Record<string, unknown> => {
    if (file.mediaType === "EXTERNAL_VIDEO") {
      return {
        originalSource: file.url,
        contentType: "EXTERNAL_VIDEO",
        ...(file.alt ? { alt: file.alt } : {}),
      };
    }
    return {
      originalSource: file.url,
      contentType: file.mediaType,
      filename: file.originalFilename,
      duplicateResolutionMode: "RAISE_ERROR",
      ...(file.alt ? { alt: file.alt } : {}),
    };
  };

  const succeeded: Array<{
    source: ParsedShopifyFile;
    newFileId: string;
    newUrl: string;
  }> = [];
  const failed: Array<{ source: ParsedShopifyFile; error: string }> = [];

  try {
    const created = await runSingleFileCreate(
      newShop,
      batch.map((f) => buildInput(f)),
    );

    for (let i = 0; i < batch.length; i++) {
      const source = batch[i];
      const node = created[i];
      if (source && node) {
        succeeded.push({
          source,
          newFileId: node.id,
          newUrl: extractNewUrl(node),
        });
      } else if (source) {
        failed.push({ source, error: "Shopify did not return created file" });
      }
    }
    return { succeeded, failed };
  } catch {
    // Batch me koi 1 file kharab ho sakti hai -> 1-by-1 retry taaki baaki save ho jayein
    for (const file of batch) {
      try {
        const created = await runSingleFileCreate(newShop, [buildInput(file)]);
        const node = created[0];
        if (node) {
          succeeded.push({
            source: file,
            newFileId: node.id,
            newUrl: extractNewUrl(node),
          });
        } else {
          failed.push({ source: file, error: "No file returned" });
        }
      } catch (singleErr) {
        failed.push({
          source: file,
          error:
            singleErr instanceof Error ? singleErr.message : "Upload failed",
        });
      }
      await sleep(200);
    }
    return { succeeded, failed };
  }
}

// 3. Upload Shopify-hosted Video via stagedUploadsCreate -> FormData POST -> fileCreate
export async function uploadVideoToShopify(
  newShop: string,
  video: ParsedShopifyFile
): Promise<{ newFileId: string; newUrl: string }> {
  if (video.fileSize && video.fileSize > MAX_VIDEO_BYTES) {
    throw new Error(
      `Video "${video.originalFilename}" is over 100MB (${Math.round(
        video.fileSize / (1024 * 1024)
      )}MB) — skipped`
    );
  }

  console.log(
    `[Video] Streaming "${video.originalFilename}" (${video.fileSize ?? "unknown"} bytes)`
  );

  const tmpPath = path.join(
    os.tmpdir(),
    `shopify-video-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`
  );

  try {
    // Step A: Stream video directly to disk (/tmp) instead of RAM
    const downloadRes = await fetch(video.url, {
      signal: AbortSignal.timeout(120_000),
    });
    if (!downloadRes.ok || !downloadRes.body) {
      throw new Error(`Failed to download old video (${downloadRes.status})`);
    }

    const contentLen = Number(downloadRes.headers.get("content-length") || 0);
    const actualSize = video.fileSize || contentLen;
    if (actualSize > MAX_VIDEO_BYTES) {
      throw new Error(`Video "${video.originalFilename}" exceeds 100MB limit`);
    }

    await pipeline(
      Readable.fromWeb(
        downloadRes.body as unknown as Parameters<typeof Readable.fromWeb>[0]
      ),
      createWriteStream(tmpPath)
    );

    const fileBlob = await openAsBlob(tmpPath, {
      type: video.mimeType || "video/mp4",
    });
    const finalSize = actualSize || fileBlob.size;

    // Step B: Request staged upload target from New Store
    const stagedMutation = `
      mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
        stagedUploadsCreate(input: $input) {
          stagedTargets {
            url
            resourceUrl
            parameters {
              name
              value
            }
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const stagedData = await shopifyGraphqlWithRefresh<{
      stagedUploadsCreate: {
        stagedTargets: Array<{
          url: string;
          resourceUrl: string;
          parameters: Array<{ name: string; value: string }>;
        }>;
        userErrors: ShopifyUserError[];
      };
    }>(newShop, stagedMutation, {
      input: [
        {
          resource: "VIDEO",
          filename: video.originalFilename,
          mimeType: video.mimeType || "video/mp4",
          fileSize: String(finalSize),
          httpMethod: "POST",
        },
      ],
    });

    if (stagedData.stagedUploadsCreate.userErrors.length > 0) {
      throw new Error(
        stagedData.stagedUploadsCreate.userErrors
          .map((e) => e.message)
          .join("; ")
      );
    }

    const target = stagedData.stagedUploadsCreate.stagedTargets[0];
    if (!target) {
      throw new Error("Shopify did not return a staged upload target for video");
    }

    // Step C: Upload disk-backed Blob via FormData
    const formData = new FormData();
    for (const param of target.parameters) {
      formData.append(param.name, param.value);
    }
    formData.append("file", fileBlob, video.originalFilename);

    const uploadRes = await fetch(target.url, {
      method: "POST",
      body: formData,
      signal: AbortSignal.timeout(120_000),
    });

    if (!uploadRes.ok) {
      const errBody = await uploadRes.text();
      throw new Error(
        `Staged video upload failed (${uploadRes.status}): ${errBody}`
      );
    }

    // Step D: Register in New Store via fileCreate
    const created = await runSingleFileCreate(newShop, [
      {
        originalSource: target.resourceUrl,
        contentType: "VIDEO",
        filename: video.originalFilename,
        duplicateResolutionMode: "RAISE_ERROR",
        ...(video.alt ? { alt: video.alt } : {}),
      },
    ]);

    const node = created[0];
    if (!node) {
      throw new Error("Shopify did not return Video node after fileCreate");
    }

    return {
      newFileId: node.id,
      newUrl: extractNewUrl(node),
    };
  } finally {
    await unlink(tmpPath).catch(() => {});
  }
}