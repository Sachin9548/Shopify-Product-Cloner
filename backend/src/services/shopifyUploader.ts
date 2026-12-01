import type {
  NormalizedCollection,
  NormalizedProduct,
} from "../types/shopify.js";

const SHOPIFY_API_VERSION = "2026-10";

export class TokenExpiredError extends Error {
  constructor(
    message = "Shopify access token expired. Please reconnect the store.",
  ) {
    super(message);
    this.name = "TokenExpiredError";
  }
}

type ShopifyUserError = {
  code?: string;
  field?: string[] | null;
  message: string;
};

type FileSetInput = {
  originalSource: string;
  contentType: "IMAGE";
  alt?: string;
};

export type UploadProductResult =
  | {
      status: "SKIPPED_DUPLICATE";
      productId: string;
      handle: string;
      title: string;
    }
  | {
      status: "CREATED";
      productId: string;
      handle: string;
      title: string;
    };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function shopifyGraphql<T>(
  shopDomain: string,
  accessToken: string,
  query: string,
  variables: Record<string, unknown> = {},
  attempt = 1,
): Promise<T> {
  const res = await fetch(
    `https://${shopDomain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": accessToken,
      },
      body: JSON.stringify({ query, variables }),
    },
  );

  if (res.status === 401) {
    throw new TokenExpiredError();
  }

  if (res.status === 429 && attempt <= 3) {
    await sleep(2000 * attempt);
    return shopifyGraphql<T>(
      shopDomain,
      accessToken,
      query,
      variables,
      attempt + 1,
    );
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Shopify GraphQL HTTP ${res.status}: ${text}`);
  }

  const json = (await res.json()) as {
    data?: T;
    errors?: Array<{ message: string; extensions?: { code?: string } }>;
  };

  if (json.errors && json.errors.length > 0) {
    const isThrottled = json.errors.some(
      (e) => e.extensions?.code === "THROTTLED",
    );
    if (isThrottled && attempt <= 3) {
      await sleep(2000 * attempt);
      return shopifyGraphql<T>(
        shopDomain,
        accessToken,
        query,
        variables,
        attempt + 1,
      );
    }
    throw new Error(json.errors.map((e) => e.message).join("; "));
  }

  if (!json.data) {
    throw new Error("Empty data returned from Shopify GraphQL");
  }

  return json.data;
}

// 1. Duplicate check by handle
export async function findProductByHandle(
  shopDomain: string,
  accessToken: string,
  handle: string,
): Promise<{ id: string; handle: string; title: string } | null> {
  const query = `
    query findProductByHandle($identifier: ProductIdentifierInput!) {
      productByIdentifier(identifier: $identifier) {
        id
        handle
        title
      }
    }
  `;

  const data = await shopifyGraphql<{
    productByIdentifier: { id: string; handle: string; title: string } | null;
  }>(shopDomain, accessToken, query, {
    identifier: { handle },
  });

  return data.productByIdentifier;
}

// 2. Main Upload Function (Create as DRAFT via productSet)
export async function uploadProductToShopify(
  shopDomain: string,
  accessToken: string,
  product: NormalizedProduct,
  collectionIds: string[] = [],
): Promise<UploadProductResult> {
  // Step A: Duplicate Check
  const existing = await findProductByHandle(
    shopDomain,
    accessToken,
    product.handle,
  );

  if (existing) {
    return {
      status: "SKIPPED_DUPLICATE",
      productId: existing.id,
      handle: existing.handle,
      title: existing.title,
    };
  }

  // Step B: Build Files Map (Product files + Variant files must match!)
  const fileByUrl = new Map<string, FileSetInput>();
  for (const img of product.images) {
    if (!fileByUrl.has(img.src)) {
      fileByUrl.set(img.src, {
        originalSource: img.src,
        contentType: "IMAGE",
        ...(img.alt ? { alt: img.alt } : {}),
      });
    }
  }
  for (const variant of product.variants) {
    if (variant.imageUrl && !fileByUrl.has(variant.imageUrl)) {
      fileByUrl.set(variant.imageUrl, {
        originalSource: variant.imageUrl,
        contentType: "IMAGE",
      });
    }
  }
  const files = Array.from(fileByUrl.values());

  // Step C: Build Product Options (safe fallback + include any variant option values)
  const baseOptions =
    product.options.length > 0
      ? product.options
      : [{ name: "Title", values: ["Default Title"] }];

  const optionValueSets = baseOptions.map((opt) => new Set(opt.values));

  for (const variant of product.variants) {
    if (variant.option1 && optionValueSets[0]) {
      optionValueSets[0].add(variant.option1);
    }
    if (variant.option2 && optionValueSets[1]) {
      optionValueSets[1].add(variant.option2);
    }
    if (variant.option3 && optionValueSets[2]) {
      optionValueSets[2].add(variant.option3);
    }
  }

  const productOptions = baseOptions.map((opt, index) => {
    const vals = Array.from(optionValueSets[index] ?? []);
    return {
      name: opt.name,
      position: index + 1,
      values: (vals.length > 0 ? vals : ["Default Title"]).map((name) => ({
        name,
      })),
    };
  });

  // Step D: Build Variants
  const variants = product.variants.map((variant) => {
    const optionValues: Array<{ optionName: string; name: string }> = [];

    const opt0 = productOptions[0];
    const opt1 = productOptions[1];
    const opt2 = productOptions[2];

    if (opt0 && variant.option1) {
      optionValues.push({ optionName: opt0.name, name: variant.option1 });
    }
    if (opt1 && variant.option2) {
      optionValues.push({ optionName: opt1.name, name: variant.option2 });
    }
    if (opt2 && variant.option3) {
      optionValues.push({ optionName: opt2.name, name: variant.option3 });
    }

    if (optionValues.length === 0 && opt0) {
      optionValues.push({ optionName: opt0.name, name: "Default Title" });
    }

    const variantFile = variant.imageUrl
      ? fileByUrl.get(variant.imageUrl)
      : undefined;

    return {
      optionValues,
      price: variant.price,
      ...(variant.compareAtPrice
        ? { compareAtPrice: variant.compareAtPrice }
        : {}),
      ...(variant.sku ? { sku: variant.sku } : {}),
      ...(variant.barcode ? { barcodes: [{ value: variant.barcode }] } : {}),
      taxable: variant.taxable,
      ...(variantFile ? { file: variantFile } : {}),
    };
  });

  // Step E: Build ProductSetInput (Always DRAFT)
  const productSetInput: Record<string, unknown> = {
    title: product.title,
    handle: product.handle,
    descriptionHtml: product.descriptionHtml,
    status: "DRAFT",
    tags: product.tags,
    productOptions,
    variants,
  };

  if (product.vendor) productSetInput.vendor = product.vendor;
  if (product.productType) productSetInput.productType = product.productType;
  if (files.length > 0) productSetInput.files = files;
  if (collectionIds.length > 0) productSetInput.collections = collectionIds;

  // Use async mode for large products (like 60+ variants or 10+ images)
  const useSync = variants.length <= 25 && files.length <= 10;

  const mutation = `
    mutation productSet($input: ProductSetInput!, $synchronous: Boolean!) {
      productSet(synchronous: $synchronous, input: $input) {
        product {
          id
          handle
          title
          status
        }
        productSetOperation {
          id
          status
          userErrors {
            code
            field
            message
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

  const result = await shopifyGraphql<{
    productSet: {
      product: {
        id: string;
        handle: string;
        title: string;
        status: string;
      } | null;
      productSetOperation: {
        id: string;
        status: string;
        userErrors: ShopifyUserError[];
      } | null;
      userErrors: ShopifyUserError[];
    };
  }>(shopDomain, accessToken, mutation, {
    input: productSetInput,
    synchronous: useSync,
  });

  const payload = result.productSet;

  if (payload.userErrors.length > 0) {
    throw new Error(payload.userErrors.map((e) => e.message).join("; "));
  }

  if (payload.product) {
    return {
      status: "CREATED",
      productId: payload.product.id,
      handle: payload.product.handle,
      title: payload.product.title,
    };
  }

  // Poll async operation if synchronous: false
  const op = payload.productSetOperation;
  if (!op) {
    throw new Error("Shopify did not return product or productSetOperation");
  }

  if (op.userErrors.length > 0) {
    throw new Error(op.userErrors.map((e) => e.message).join("; "));
  }

  const pollQuery = `
    query productSetOperationStatus($id: ID!) {
      productOperation(id: $id) {
        ... on ProductSetOperation {
          id
          status
          product {
            id
            handle
            title
          }
          userErrors {
            code
            field
            message
          }
        }
      }
    }
  `;

  for (let i = 0; i < 40; i++) {
    await sleep(1500);
    const opData = await shopifyGraphql<{
      productOperation: {
        id: string;
        status: string;
        product: { id: string; handle: string; title: string } | null;
        userErrors: ShopifyUserError[];
      } | null;
    }>(shopDomain, accessToken, pollQuery, { id: op.id });

    const currentOp = opData.productOperation;
    if (!currentOp) continue;

    if (currentOp.userErrors.length > 0) {
      throw new Error(currentOp.userErrors.map((e) => e.message).join("; "));
    }

    if (currentOp.status === "COMPLETE" && currentOp.product) {
      return {
        status: "CREATED",
        productId: currentOp.product.id,
        handle: currentOp.product.handle,
        title: currentOp.product.title,
      };
    }

    if (currentOp.status !== "CREATED" && currentOp.status !== "ACTIVE") {
      throw new Error(
        `Async productSet ended with status: ${currentOp.status}`,
      );
    }
  }

  throw new Error("Timed out waiting for Shopify productSetOperation");
}

// 3. Find or Create Manual Collection on Target Store
export async function findOrCreateCollection(
  shopDomain: string,
  accessToken: string,
  collection: NormalizedCollection,
): Promise<{ id: string; handle: string; title: string }> {
  const findQuery = `
    query findCollectionByHandle($identifier: CollectionIdentifierInput!) {
      collectionByIdentifier(identifier: $identifier) {
        id
        handle
        title
      }
    }
  `;

  const existing = await shopifyGraphql<{
    collectionByIdentifier: {
      id: string;
      handle: string;
      title: string;
    } | null;
  }>(shopDomain, accessToken, findQuery, {
    identifier: { handle: collection.handle },
  });

  if (existing.collectionByIdentifier) {
    return existing.collectionByIdentifier;
  }

  const createMutation = `
    mutation collectionCreate($input: CollectionInput!) {
      collectionCreate(input: $input) {
        collection {
          id
          handle
          title
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const input: Record<string, unknown> = {
    title: collection.title,
    handle: collection.handle,
    descriptionHtml: collection.descriptionHtml,
  };

  if (collection.imageUrl) {
    input.image = { src: collection.imageUrl };
  }

  const created = await shopifyGraphql<{
    collectionCreate: {
      collection: { id: string; handle: string; title: string } | null;
      userErrors: ShopifyUserError[];
    };
  }>(shopDomain, accessToken, createMutation, { input });

  if (created.collectionCreate.userErrors.length > 0) {
    throw new Error(
      created.collectionCreate.userErrors.map((e) => e.message).join("; "),
    );
  }

  if (!created.collectionCreate.collection) {
    throw new Error("Failed to create collection in Shopify");
  }

  return created.collectionCreate.collection;
}

// 4. Add existing product to collection (useful when product was SKIPPED_DUPLICATE)
export async function addProductToCollection(
  shopDomain: string,
  accessToken: string,
  collectionId: string,
  productId: string,
): Promise<void> {
  const mutation = `
    mutation collectionAddProductsV2($id: ID!, $productIds: [ID!]!) {
      collectionAddProductsV2(id: $id, productIds: $productIds) {
        userErrors {
          field
          message
        }
      }
    }
  `;

  const res = await shopifyGraphql<{
    collectionAddProductsV2: { userErrors: ShopifyUserError[] };
  }>(shopDomain, accessToken, mutation, {
    id: collectionId,
    productIds: [productId],
  });

  if (res.collectionAddProductsV2.userErrors.length > 0) {
    throw new Error(
      res.collectionAddProductsV2.userErrors.map((e) => e.message).join("; "),
    );
  }
}
