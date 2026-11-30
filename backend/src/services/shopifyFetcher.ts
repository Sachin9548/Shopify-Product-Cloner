import type {
  NormalizedProduct,
  RawShopifyProduct,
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