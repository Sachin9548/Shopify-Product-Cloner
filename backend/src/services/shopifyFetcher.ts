import type {
  NormalizedProduct,
  RawShopifyProduct,
  NormalizedCollection
} from "../types/shopify.js";


// Helper 1: Agar URL "//cdn.shopify..." se start ho to aage "https:" lagao
function ensureHttps(url: string): string {
  const trimmedUrl = url.trim();
  if (trimmedUrl.startsWith("//")) {
    return "https:" + trimmedUrl;
  }
  return trimmedUrl;
}

// Helper 2: Product URL se origin, handle, aur .json URL nikalo
export function parseProductUrl(rawUrl: string): {
  origin: string;
  handle: string;
  jsonUrl: string;
} {
  const trimmedUrl = rawUrl.trim();
  const urlWithProtocol =
    !trimmedUrl.startsWith("http://") && !trimmedUrl.startsWith("https://")
      ? `https://${trimmedUrl}`
      : trimmedUrl;

  let url: URL;
  try {
    url = new URL(urlWithProtocol);
  } catch {
    throw new Error("Invalid Shopify product URL");
  }

  const pathParts = url.pathname.split("/products/");
  const afterProducts = pathParts[1];
  if (!afterProducts) {
    throw new Error("Invalid Shopify product URL");
  }

  const handle = afterProducts.split("/")[0]?.trim();
  if (!handle) {
    throw new Error("Invalid Shopify product URL");
  }

  return {
    origin: url.origin,
    handle,
    jsonUrl: `${url.origin}/products/${handle}.json`,
  };
}

// Helper 3: Raw Shopify JSON ko clean NormalizedProduct me badlo
export function normalizeProduct(raw: RawShopifyProduct): NormalizedProduct {
  const imageIdToUrl = new Map<number, string>();
  for (const image of raw.images ?? []) {
    imageIdToUrl.set(image.id, ensureHttps(image.src));
  }

  let tags: string[];
  if (Array.isArray(raw.tags)) {
    tags = raw.tags.map((t) => t.trim()).filter(Boolean);
  } else if (typeof raw.tags === "string") {
    tags = raw.tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
  } else {
    tags = [];
  }

  const options = (raw.options ?? []).map((opt) => ({
    name: opt.name.trim(),
    values: opt.values.map((v) => v.trim()),
  }));

  const images = (raw.images ?? []).map((img) => ({
    src: ensureHttps(img.src),
    alt: (img.alt || "").trim(),
    position: img.position,
  }));

  const variants = (raw.variants ?? []).map((variant) => ({
    title: variant.title,
    price: variant.price,
    compareAtPrice: variant.compare_at_price ?? null,
    sku: variant.sku ?? null,
    barcode: variant.barcode ?? null,
    option1: variant.option1 ? variant.option1.trim() : null,
    option2: variant.option2 ? variant.option2.trim() : null,
    option3: variant.option3 ? variant.option3.trim() : null,
    imageUrl: variant.image_id
      ? (imageIdToUrl.get(variant.image_id) ?? null)
      : null,
    requiresShipping: variant.requires_shipping,
    taxable: variant.taxable,
  }));

  return {
    sourceId: String(raw.id),
    title: raw.title,
    handle: raw.handle,
    descriptionHtml: raw.body_html || "",
    vendor: raw.vendor || "",
    productType: raw.product_type || "",
    tags,
    options,
    images,
    variants,
  };
}

// Main Function: Live store se fetch + normalize
export async function fetchSingleProduct(
  rawProductUrl: string
): Promise<NormalizedProduct> {
  const { jsonUrl } = parseProductUrl(rawProductUrl);

  const res = await fetch(jsonUrl, {
    headers: { "User-Agent": "Mozilla/5.0" },
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch product (${res.status})`);
  }

  const data = (await res.json()) as { product?: RawShopifyProduct };
  if (!data.product) {
    throw new Error("Product data not found in Shopify JSON response");
  }

  return normalizeProduct(data.product);
}


function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseStoreOrigin(rawUrl: string): string {
  const trimmedUrl = rawUrl.trim();
  const urlWithProtocol =
    !trimmedUrl.startsWith("http://") && !trimmedUrl.startsWith("https://")
      ? `https://${trimmedUrl}`
      : trimmedUrl;

  try {
    const url = new URL(urlWithProtocol);
    return url.origin;
  } catch {
    throw new Error("Invalid Shopify store URL");
  }
}

export function parseCollectionUrl(rawUrl: string): {
  origin: string;
  handle: string;
} {
  const origin = parseStoreOrigin(rawUrl);
  const urlWithProtocol =
    !rawUrl.trim().startsWith("http://") &&
    !rawUrl.trim().startsWith("https://")
      ? `https://${rawUrl.trim()}`
      : rawUrl.trim();
  const url = new URL(urlWithProtocol);

  const pathParts = url.pathname.split("/collections/");
  const afterCollections = pathParts[1];
  if (!afterCollections) {
    throw new Error("Invalid Shopify collection URL");
  }

  const handle = afterCollections.split("/")[0]?.trim();
  if (!handle) {
    throw new Error("Invalid Shopify collection URL");
  }

  return { origin, handle };
}

type RawCollection = {
  title?: string;
  handle?: string;
  body_html?: string | null;
  description?: string | null;
  image?: { src?: string | null } | null;
};

export async function fetchCollectionMeta(
  origin: string,
  handle: string
): Promise<NormalizedCollection> {
  try {
    const res = await fetch(`${origin}/collections/${handle}.json`, {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) {
      return { title: handle, handle, descriptionHtml: "", imageUrl: null };
    }
    const data = (await res.json()) as { collection?: RawCollection };
    const col = data.collection;
    if (!col) {
      return { title: handle, handle, descriptionHtml: "", imageUrl: null };
    }
    return {
      title: col.title || handle,
      handle: col.handle || handle,
      descriptionHtml: col.body_html || col.description || "",
      imageUrl: col.image?.src ? ensureHttps(col.image.src) : null,
    };
  } catch {
    return { title: handle, handle, descriptionHtml: "", imageUrl: null };
  }
}

export async function fetchAllStoreCollections(
  origin: string
): Promise<NormalizedCollection[]> {
  const collections: NormalizedCollection[] = [];
  let page = 1;

  while (true) {
    const res = await fetch(
      `${origin}/collections.json?limit=250&page=${page}`,
      { headers: { "User-Agent": "Mozilla/5.0" } }
    );
    if (!res.ok) break;

    const data = (await res.json()) as { collections?: RawCollection[] };
    const batch = data.collections ?? [];
    if (batch.length === 0) break;

    for (const col of batch) {
      if (!col.handle || col.handle === "all") continue;
      collections.push({
        title: col.title || col.handle,
        handle: col.handle,
        descriptionHtml: col.body_html || col.description || "",
        imageUrl: col.image?.src ? ensureHttps(col.image.src) : null,
      });
    }

    if (batch.length < 250) break;
    page++;
    await sleep(400);
  }

  return collections;
}

export async function fetchPaginatedProducts(
  baseJsonUrl: string
): Promise<Array<{ pageNumber: number; product: NormalizedProduct }>> {
  const results: Array<{ pageNumber: number; product: NormalizedProduct }> = [];
  let page = 1;

  while (true) {
    const separator = baseJsonUrl.includes("?") ? "&" : "?";
    const url = `${baseJsonUrl}${separator}limit=250&page=${page}`;

    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch products page ${page} (${res.status})`);
    }

    const data = (await res.json()) as { products?: RawShopifyProduct[] };
    const batch = data.products ?? [];
    if (batch.length === 0) break;

    for (const rawProduct of batch) {
      results.push({
        pageNumber: page,
        product: normalizeProduct(rawProduct),
      });
    }

    if (batch.length < 250) break;
    page++;
    await sleep(400);
  }

  return results;
}