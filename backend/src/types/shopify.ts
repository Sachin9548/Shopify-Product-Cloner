// 1. Raw shape jo Shopify /products/<handle>.json deta hai
export interface RawShopifyVariant {
  id: number;
  title: string;
  price: string;
  compare_at_price: string | null;
  sku: string | null;
  barcode: string | null;
  position: number;
  option1: string | null;
  option2: string | null;
  option3: string | null;
  image_id: number | null;
  weight: number;
  weight_unit: string;
  requires_shipping: boolean;
  taxable: boolean;
}

export interface RawShopifyOption {
  id: number;
  name: string;
  position: number;
  values: string[];
}

export interface RawShopifyImage {
  id: number;
  position: number;
  alt: string | null;
  src: string;
  variant_ids: number[];
}

export interface RawShopifyProduct {
  id: number;
  title: string;
  body_html: string | null;
  handle: string;
  variants: RawShopifyVariant[];
  options: RawShopifyOption[];
  vendor?: string | null;
  product_type?: string | null;
  tags?: string | string[] | null;
  images?: RawShopifyImage[];
}

// 2. Clean Normalized shape jo hamara system use karega
export interface NormalizedImage {
  src: string;
  alt: string;
  position: number;
}

export interface NormalizedOption {
  name: string;
  values: string[];
}

export interface NormalizedVariant {
  title: string;
  price: string;
  compareAtPrice: string | null;
  sku: string | null;
  barcode: string | null;
  option1: string | null;
  option2: string | null;
  option3: string | null;
  imageUrl: string | null;
  requiresShipping: boolean;
  taxable: boolean;
}

export interface NormalizedProduct {
  sourceId: string;
  title: string;
  handle: string;
  descriptionHtml: string;
  vendor: string;
  productType: string;
  tags: string[];
  options: NormalizedOption[];
  images: NormalizedImage[];
  variants: NormalizedVariant[];
}

export interface NormalizedCollection {
  title: string;
  handle: string;
  descriptionHtml: string;
  imageUrl: string | null;
}