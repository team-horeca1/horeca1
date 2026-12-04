// ============================================================
// DAL (Data Access Layer) — Bridge between API and Frontend
// ============================================================
// WHY: Our API returns database shapes (businessName, logoUrl, Decimal strings)
// but our frontend components expect different shapes (name, logo, numbers).
// This file fetches from the API and transforms the data to match frontend types.
//
// HOW TO USE:
//   Server components: const vendors = await dal.vendors.list();
//   Client components: useEffect(() => { dal.vendors.list().then(setVendors) }, []);
// ============================================================

import type { Vendor, VendorProduct, BulkPriceTier, Category, VendorSummary, OrderList, OrderListItem } from '@/types';
import { aggregateInventories } from '@/lib/inventoryHelpers';
import {
  resolveSellableDisplayName,
  resolveSellableImages,
} from '@/lib/productDisplayIdentity';
import { storeDisplayName } from '@/lib/storeDisplayName';
import { PLACEHOLDERS } from '@/lib/constants';

// Base URL for API calls — works both server-side and client-side
function getBaseUrl() {
  if (typeof window !== 'undefined') return ''; // client-side: relative URL
  return process.env.AUTH_URL || 'http://localhost:3000'; // server-side: absolute URL
}

const API_FETCH_TIMEOUT_MS = 15_000;

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const url = `${getBaseUrl()}${path}`;
  const timeoutSignal = AbortSignal.timeout(API_FETCH_TIMEOUT_MS);
  const signal = options?.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;
  const res = await fetch(url, {
    ...options,
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: { message: res.statusText } }));
    throw new Error(error.error?.message || `API Error: ${res.status}`);
  }

  const json = await res.json();
  return json.data ?? json;
}

// ---- TRANSFORMERS ----
// These convert API response shapes → frontend type shapes

function nextDeliveryLabel(slots: Array<{ dayOfWeek: number; slotStart: string }>, nextDeliveryDate?: string): string {
  if (nextDeliveryDate) {
    const [y, m, d] = nextDeliveryDate.split('-').map(Number);
    if (y && m && d) {
      return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' });
    }
  }
  if (!slots || slots.length === 0) return 'Tomorrow';
  const now = new Date();
  const todayDay = now.getDay(); // 0=Sun
  let bestDiff = Infinity;
  let bestLabel = '';
  for (const slot of slots) {
    let diff = (slot.dayOfWeek - todayDay + 7) % 7;
    if (diff === 0) diff = 7;
    if (diff < bestDiff) {
      bestDiff = diff;
      const label = diff === 1 ? 'Tomorrow' : ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][slot.dayOfWeek];
      bestLabel = label;
    }
  }
  return bestLabel || 'Tomorrow';
}

function toVendor(v: Record<string, unknown>): Vendor {
  const slots = Array.isArray(v.deliverySlots) ? (v.deliverySlots as Array<{ dayOfWeek: number; slotStart: string }>) : [];
  const nextDeliveryDate = typeof v.nextDeliveryDate === 'string' ? v.nextDeliveryDate : undefined;
  return {
    id: v.id as string,
    name: storeDisplayName({
      displayName: v.displayName as string | null | undefined,
      businessName: v.businessName as string | null | undefined,
    }),
    slug: (v.slug as string) || '',
    logo: (v.logoUrl as string) || PLACEHOLDERS.vendor,
    coverImage: (v.bannerUrl as string) || '',
    rating: Number(v.rating) || 0,
    totalRatings: typeof v.totalRatings === 'number' ? v.totalRatings : 0,
    deliverySchedule: nextDeliveryLabel(slots, nextDeliveryDate),
    deliveryTime: '24 hrs',
    minOrderValue: Number(v.minOrderValue) || 0,
    creditEnabled: (v.creditEnabled as boolean) || false,
    categories: Array.isArray(v.categories) ? (v.categories as string[]) : [],
    isActive: true,
    isVerified: (v.isVerified as boolean) ?? false,
    description: (v.description as string) || '',
    createdAt: v.createdAt ? String(v.createdAt) : undefined,
    productCount: typeof v.productCount === 'number' ? v.productCount : undefined,
    nextDeliveryDate: typeof v.nextDeliveryDate === 'string' ? v.nextDeliveryDate : undefined,
    heroSlides: Array.isArray(v.heroSlides) ? (v.heroSlides as Vendor['heroSlides']) : [],
    phone: (v.phone as string) || (v.user as { phone?: string })?.phone || (v.businessAccount as { mobilePhone?: string })?.mobilePhone || (v.businessAccount as { workPhone?: string })?.workPhone || undefined,
    address: (v.city || v.state)
      ? {
          line1: String(v.addressLine || ''),
          city: String(v.city || ''),
          state: String(v.state || ''),
          postalCode: String(v.addressPincode || ''),
          country: 'India',
        }
      : undefined,
  };
}

function toVendorSummary(v: Record<string, unknown>): VendorSummary {
  return {
    id: v.id as string,
    name: storeDisplayName({
      displayName: v.displayName as string | null | undefined,
      businessName: v.businessName as string | null | undefined,
    }),
    slug: (v.slug as string) || '',
    logo: (v.logoUrl as string) || PLACEHOLDERS.vendor,
    rating: Number(v.rating) || 0,
    deliveryTime: '24 hrs',
    minOrderValue: Number(v.minOrderValue) || 0,
    creditEnabled: (v.creditEnabled as boolean) || false,
    categories: Array.isArray(v.categories) ? (v.categories as string[]) : [],
  };
}

function toVendorProduct(p: Record<string, unknown>, vendorInfo?: Record<string, unknown>): VendorProduct {
  const priceSlabs = (p.priceSlabs as Array<Record<string, unknown>>) || [];
  const inventory =
    aggregateInventories(
      p.inventories as Array<{ qtyAvailable: number; qtyReserved: number; lowStockThreshold?: number }> | undefined,
    ) ??
    (p.inventory as Record<string, unknown> | null);
  const vendor = (p.vendor as Record<string, unknown>) || vendorInfo || {};

  const basePrice = Number(p.basePrice) || 0;
  const promoPrice = p.promoPrice != null ? Number(p.promoPrice) : null;
  const mrp = p.originalPrice != null ? Number(p.originalPrice) : null;
  const taxPercent = Number(p.taxPercent) || 0;

  // Helper to convert ex-GST price to gross (GST-inclusive)
  const toGross = (val: number) => Math.round(val * (1 + taxPercent / 100) * 100) / 100;
  const toGrossOrNull = (val: number | null) => val != null ? toGross(val) : null;

  const grossBasePrice = toGross(basePrice);
  const grossPromoPrice = toGrossOrNull(promoPrice);
  const grossMRP = toGrossOrNull(mrp);

  // Card / single-unit price is always the product base (or promo) — never the
  // first bulk slab. Slabs only apply when cart qty reaches each tier's minQty.
  let effectivePrice =
    promoPrice != null && promoPrice < basePrice ? promoPrice : basePrice;

  let effectivePriceGross =
    grossPromoPrice != null && grossPromoPrice < grossBasePrice
      ? grossPromoPrice
      : grossBasePrice;

  // Strike-through shows the higher reference price (MRP wins if present, else base when promo is active).
  let strikePriceGross =
    grossMRP && grossMRP > effectivePriceGross
      ? grossMRP
      : grossPromoPrice != null && grossPromoPrice < grossBasePrice
        ? grossBasePrice
        : undefined;

  // V2.2 Phase 4 — server-resolved customer-specific price (price list /
  // per-customer override) attached by the catalog APIs for logged-in
  // buyers. It outranks slabs and promos, so it becomes THE price and the
  // slab tiers are hidden (the resolver ignores them when a list matches).
  const unavailableForAccount = !!(p as { unavailableForAccount?: boolean }).unavailableForAccount;
  const customerPricing = p.customerPricing as { unitPrice: number; excluded?: boolean } | undefined;
  const customerPriceApplied =
    !unavailableForAccount &&
    customerPricing != null &&
    !customerPricing.excluded &&
    Number.isFinite(Number(customerPricing.unitPrice));
  if (customerPriceApplied) {
    const rawCustPrice = Number(customerPricing.unitPrice);
    effectivePrice = rawCustPrice;
    effectivePriceGross = toGross(rawCustPrice);
    strikePriceGross = grossMRP && grossMRP > effectivePriceGross
      ? grossMRP
      : (grossBasePrice > effectivePriceGross ? grossBasePrice : undefined);
  }

  // Brand mapping enriches brand badge / gaps — it must NOT replace the sellable
  // vendor SKU identity. Customers (PDP, cart, checkout) always see the distributor
  // product name/images/pack when present. Orders/invoices use raw `name` too.
  // Brand-store surfaces that want the master SKU read brandMasterProduct directly.
  const rawName = (p.name as string) || '';
  const brandMappings = p.brandMappings as Array<Record<string, unknown>> | undefined;
  const activeMapping = brandMappings?.[0];
  const masterProduct = activeMapping?.brandMasterProduct as Record<string, unknown> | undefined;
  const masterBrand = masterProduct?.brand as Record<string, unknown> | undefined;
  const brandName = (masterBrand?.name as string) || undefined;
  const brandSlug = (masterBrand?.slug as string) || undefined;
  const overrideFields: string[] = [];

  // Sellable product title = vendor Product.name (never brand-master name).
  const displayName = resolveSellableDisplayName(rawName);

  let description = (p.description as string) || '';
  if (!description.trim()) {
    const masterDescription =
      typeof masterProduct?.description === 'string' ? masterProduct.description.trim() : '';
    if (masterDescription) {
      description = masterDescription;
      overrideFields.push('description');
    }
  }

  const supplierImages: string[] = Array.isArray(p.images) && (p.images as string[]).length > 0
    ? (p.images as string[]).filter((u): u is string => typeof u === 'string' && u.length > 0)
    : p.imageUrl
      ? [p.imageUrl as string]
      : [];
  const { images, usedBrandFallback } = resolveSellableImages(supplierImages, masterProduct);
  if (usedBrandFallback) overrideFields.push('images');

  let category =
    (p.categoryName as string) ||
    ((p.category as Record<string, unknown>)?.name as string) ||
    '';
  let categoryId =
    (p.categoryId as string) ||
    ((p.category as Record<string, unknown>)?.id as string) ||
    undefined;

  // packSize and unit are stored separately in the DB (e.g. packSize='500', unit='ml').
  // For display, combine them: '500 ml'. If packSize already contains the unit
  // (e.g. legacy data like '500ml'), leave it as-is to avoid '500ml ml'.
  // Prefer vendor SKU packaging; fill gaps from brand master only when blank.
  let rawPackSize = ((p.packSize as string) || '').trim();
  let rawUnit = ((p.unit as string) || '').trim();
  const masterPackSize =
    typeof masterProduct?.packSize === 'string' ? masterProduct.packSize.trim() : '';
  const masterUnit =
    typeof masterProduct?.unit === 'string' ? masterProduct.unit.trim() : '';
  if ((!rawPackSize && masterPackSize) || (!rawUnit && masterUnit)) {
    if (!rawPackSize && masterPackSize) rawPackSize = masterPackSize;
    if (!rawUnit && masterUnit) rawUnit = masterUnit;
    overrideFields.push('packSize');
  }
  let packSizeDisplay: string;
  if (!rawPackSize && !rawUnit) {
    packSizeDisplay = '1 unit';
  } else if (!rawUnit) {
    packSizeDisplay = rawPackSize;
  } else if (!rawPackSize) {
    packSizeDisplay = rawUnit;
  } else if (rawPackSize.toLowerCase().includes(rawUnit.toLowerCase())) {
    packSizeDisplay = rawPackSize;
  } else {
    packSizeDisplay = `${rawPackSize} ${rawUnit}`;
  }

  const brandOverride =
    brandName && overrideFields.length > 0
      ? { brandName, fields: overrideFields }
      : undefined;

  return {
    id: p.id as string,
    name: rawName,
    displayName,
    brandName,
    brandSlug,
    brandOverride,
    description,
    price: effectivePriceGross,
    originalPrice: strikePriceGross,
    images,
    category,
    packSize: packSizeDisplay,
    unit: rawUnit || 'unit',
    stock: inventory
      ? Math.max(
          0,
          (Number((inventory as Record<string, unknown>).qtySellable) ||
            (Number((inventory as Record<string, unknown>).qtyAvailable) || 0) -
              (Number((inventory as Record<string, unknown>).qtyReserved) || 0)),
        )
      : 0,
    isActive: (p.isActive as boolean) ?? true,
    createdAt: new Date(p.createdAt as string),
    updatedAt: new Date(p.updatedAt as string),
    vendorId: (p.vendorId as string) || (vendor.id as string) || '',
    vendorName: storeDisplayName({
      displayName: vendor.displayName as string | null | undefined,
      businessName: vendor.businessName as string | null | undefined,
    }),
    vendorLogo: (vendor.logoUrl as string) || '',
    vendorSlug: typeof vendor.slug === 'string' ? vendor.slug : undefined,
    slug: typeof p.slug === 'string' ? p.slug : undefined,
    vendorRating: Number(vendor.rating) || 0,
    vendorMinOrderValue: Number(vendor.minOrderValue) || 0,
    categoryId,
    categoryParentId: ((p.category as Record<string, unknown>)?.parentId as string) || undefined,
    categoryParentName: (((p.category as Record<string, unknown>)?.parent as Record<string, unknown>)?.name as string) || undefined,
    categoryImage: ((p.category as Record<string, unknown>)?.imageUrl as string) || undefined,
    categoryParentImage: (((p.category as Record<string, unknown>)?.parent as Record<string, unknown>)?.imageUrl as string) || undefined,
    // Every sub-category this product is tagged in (primary + vendor's additional choices).
    subCategories: Array.isArray(p.categoryLinks)
      ? (p.categoryLinks as Array<Record<string, unknown>>)
          .map((l) => {
            const c = (l.category as Record<string, unknown>) || {};
            return {
              id: c.id as string,
              name: c.name as string,
              image: (c.imageUrl as string) || undefined,
              parentId: (c.parentId as string) || undefined,
              parentName: ((c.parent as Record<string, unknown>)?.name as string) || undefined,
            };
          })
          .filter((c) => c.id && c.name)
      : [],
    bulkPrices: customerPriceApplied ? [] : priceSlabs.map((s): BulkPriceTier => {
      const regular = toGross(Number(s.price));
      const promo = s.promoPrice != null ? toGross(Number(s.promoPrice)) : null;
      const tierPrice = promo != null && promo < regular ? promo : regular;
      return {
        minQty: Number(s.minQty),
        price: tierPrice,
        originalPrice: promo != null && promo < regular ? regular : undefined,
      };
    }),
    creditBadge: true,
    minOrderQuantity: Number(p.minOrderQty) || 1,
    frequentlyOrdered: false,
    storePromotion: p.storePromotion as VendorProduct['storePromotion'],
    hasStorePromotion: !!(p.storePromotion),
    isDeal:
      (strikePriceGross !== undefined && strikePriceGross > effectivePriceGross) ||
      !!(p.storePromotion && (p.storePromotion as { type?: string }).type === 'bxgy'),
    customerPriceApplied: customerPriceApplied || undefined,
    unavailableForAccount: unavailableForAccount || undefined,
    taxPercent,
    taxableRate: effectivePrice,
    sku: typeof p.sku === 'string' ? p.sku : undefined,
    tags: Array.isArray(p.tags) ? (p.tags as string[]).filter(Boolean) : undefined,
    metadata: p.metadata,
  };
}

function toOrderList(l: Record<string, unknown>): OrderList {
  const vendor = (l.vendor as Record<string, unknown>) || {};
  const rawItems = (l.items as Array<Record<string, unknown>>) || [];
  const items: OrderListItem[] = rawItems
    .filter(item => !!item.product)
    .map(item => {
      const product = item.product as Record<string, unknown>;
      return {
        productId: item.productId as string,
        product: toVendorProduct(product),
        defaultQty: Number(item.defaultQty) || 1,
      };
    });
  return {
    id: l.id as string,
    name: (l.name as string) || '',
    userId: (l.userId as string) || '',
    vendorId: (l.vendorId as string) || (vendor.id as string) || '',
    vendorName: storeDisplayName({
      displayName: vendor.displayName as string | null | undefined,
      businessName: vendor.businessName as string | null | undefined,
    }),
    vendorLogo: (vendor.logoUrl as string) || undefined,
    items,
    createdAt: new Date(l.createdAt as string),
    updatedAt: new Date(l.updatedAt as string),
  };
}

function toCategory(c: Record<string, unknown>): Category {
  return {
    id: c.id as string,
    name: (c.name as string) || '',
    slug: (c.slug as string) || '',
    image: (c.imageUrl as string) || PLACEHOLDERS.category,
    parentId: (c.parentId as string) || undefined,
    isActive: (c.isActive as boolean) ?? true,
  };
}

type CategoryTreeNode = Record<string, unknown> & {
  children?: Array<Record<string, unknown>>;
};

/** Dedup concurrent tree fetches from showcase / rails / navbar. */
let categoryTreeInflight: Promise<CategoryTreeNode[]> | null = null;

function getSharedCategoryTree(): Promise<CategoryTreeNode[]> {
  if (!categoryTreeInflight) {
    categoryTreeInflight = apiFetch<CategoryTreeNode[]>('/api/v1/categories').finally(() => {
      categoryTreeInflight = null;
    });
  }
  return categoryTreeInflight;
}

function mapRailItem(item: {
  master: {
    id: string;
    name: string;
    sku?: string;
    imageUrl: string | null;
    images?: string[];
    packSize: string | null;
    unit: string | null;
  } | null;
  vendorCount: number;
  defaultOffer: Record<string, unknown>;
  offers: Record<string, unknown>[];
}) {
  const defaultOffer = toVendorProduct(item.defaultOffer);
  if (item.master) {
    if (item.master.name) defaultOffer.displayName = item.master.name;
    if (item.master.imageUrl || (item.master.images && item.master.images[0])) {
      const imgs = [
        ...(item.master.imageUrl ? [item.master.imageUrl] : []),
        ...(item.master.images ?? []),
      ].filter(Boolean);
      if (imgs.length > 0) defaultOffer.images = imgs;
    }
    if (item.master.packSize) defaultOffer.packSize = item.master.packSize;
    if (item.master.unit) defaultOffer.unit = item.master.unit;
  }
  return {
    master: item.master,
    vendorCount: item.vendorCount,
    defaultOffer,
    offers: (item.offers ?? []).map((o) => toVendorProduct(o)),
  };
}

// ---- API FUNCTIONS ----

export const dal = {
  vendors: {
    /** List all active vendors */
    async list(options?: { pincode?: string; categoryId?: string; cursor?: string }) {
      const params = new URLSearchParams();
      if (options?.pincode) params.set('pincode', options.pincode);
      if (options?.categoryId) params.set('categoryId', options.categoryId);
      if (options?.cursor) params.set('cursor', options.cursor);
      const qs = params.toString() ? `?${params}` : '';

      const data = await apiFetch<{ vendors: Record<string, unknown>[]; pagination: { next_cursor: string | null; has_more: boolean } }>(`/api/v1/vendors${qs}`);
      return {
        vendors: data.vendors.map(toVendor),
        pagination: data.pagination,
      };
    },

    /** Get single vendor by ID */
    async getById(id: string) {
      const data = await apiFetch<Record<string, unknown>>(`/api/v1/vendors/${id}`);
      return toVendor(data);
    },

    /** Get vendor products with price slabs + inventory */
    async getProducts(vendorId: string, options?: { categoryId?: string; search?: string; cursor?: string; limit?: number; pincode?: string }) {
      const params = new URLSearchParams();
      if (options?.categoryId) params.set('categoryId', options.categoryId);
      if (options?.search) params.set('search', options.search);
      if (options?.cursor) params.set('cursor', options.cursor);
      if (options?.limit) params.set('limit', String(options.limit));
      if (options?.pincode) params.set('pincode', options.pincode);
      const qs = params.toString() ? `?${params}` : '';

      const data = await apiFetch<{ products: Record<string, unknown>[]; pagination: unknown }>(`/api/v1/vendors/${vendorId}/products${qs}`);
      return {
        products: data.products.map((p) => toVendorProduct(p)),
        pagination: data.pagination,
      };
    },

    /** Check if a pincode is serviceable. Returns serviceability flag, vendor count, and the list of vendorIds that service the pincode. */
    async checkServiceability(pincode: string) {
      return apiFetch<{ serviceable: boolean; vendor_count: number; vendorIds: string[] }>(`/api/v1/vendors/serviceability?pincode=${pincode}`);
    },
  },

  categories: {
    /** List all categories */
    async list() {
      const data = await getSharedCategoryTree();
      return data.map(toCategory);
    },

    /** Roots with nested children (raw API shape — for homepage rails). */
    async listTree() {
      return getSharedCategoryTree();
    },

    /** Fair category aisle rails — one item per MasterProduct with competing offers. */
    async getProducts(categoryId: string, options?: { pincode?: string; limit?: number }) {
      const params = new URLSearchParams();
      if (options?.pincode) params.set('pincode', options.pincode);
      if (options?.limit) params.set('limit', String(options.limit));
      const qs = params.toString() ? `?${params}` : '';
      const data = await apiFetch<{
        items: Array<{
          master: {
            id: string;
            name: string;
            sku?: string;
            imageUrl: string | null;
            images?: string[];
            packSize: string | null;
            unit: string | null;
          } | null;
          vendorCount: number;
          defaultOffer: Record<string, unknown>;
          offers: Record<string, unknown>[];
        }>;
        noVendorsForPincode?: boolean;
      }>(`/api/v1/categories/${categoryId}/products${qs}`);

      return {
        noVendorsForPincode: Boolean(data.noVendorsForPincode),
        items: (data.items ?? []).map(mapRailItem),
      };
    },

    /**
     * Homepage Shop-by-Category rails — one batched, Redis-backed response
     * instead of N per-category product calls.
     */
    async getHomepageRails(options?: { pincode?: string; parentId?: string }) {
      const params = new URLSearchParams();
      if (options?.pincode) params.set('pincode', options.pincode);
      if (options?.parentId) params.set('parentId', options.parentId);
      const qs = params.toString() ? `?${params}` : '';
      const data = await apiFetch<{
        rails: Array<{
          category: { id: string; name: string; slug: string };
          subtitle: string;
          items: Array<{
            master: {
              id: string;
              name: string;
              sku?: string;
              imageUrl: string | null;
              images?: string[];
              packSize: string | null;
              unit: string | null;
            } | null;
            vendorCount: number;
            defaultOffer: Record<string, unknown>;
            offers: Record<string, unknown>[];
          }>;
        }>;
        tabs: Array<{
          id: string;
          name: string;
          slug: string;
          image?: string;
          children: Array<{ id: string; name: string; slug: string }>;
        }>;
        noVendorsForPincode?: boolean;
      }>(`/api/v1/homepage/category-rails${qs}`);

      return {
        noVendorsForPincode: Boolean(data.noVendorsForPincode),
        tabs: data.tabs ?? [],
        rails: (data.rails ?? []).map((rail) => ({
          category: rail.category,
          subtitle: rail.subtitle,
          items: (rail.items ?? []).map(mapRailItem),
        })),
      };
    },

    /** Get vendors for a category */
    async getVendors(categoryId: string, pincode?: string) {
      const qs = pincode ? `?pincode=${pincode}` : '';
      const data = await apiFetch<Record<string, unknown>[]>(`/api/v1/categories/${categoryId}/vendors${qs}`);
      return data.map(toVendorSummary);
    },
  },

  search: {
    /** Search products, vendors, categories */
    async query(q: string, options?: { pincode?: string; cursor?: string }) {
      const params = new URLSearchParams({ q });
      if (options?.pincode) params.set('pincode', options.pincode);
      if (options?.cursor) params.set('cursor', options.cursor);

      const data = await apiFetch<{
        products: Record<string, unknown>[];
        vendors: Record<string, unknown>[];
        categories: Record<string, unknown>[];
        brands?: Array<{
          id: string; name: string; slug: string;
          logoUrl: string | null; bannerUrl: string | null;
          tagline: string | null; categories: string[];
          bgColor: string | null; showcaseImages: string[];
        }>;
        pagination: unknown;
      }>(`/api/v1/search?${params}`);

      return {
        products: data.products.map((p) => toVendorProduct(p)),
        vendors: data.vendors.map(toVendorSummary),
        categories: data.categories.map(toCategory),
        brands: data.brands ?? [],
        pagination: data.pagination,
      };
    },
  },

  collections: {
    /** List curated collections (MasterProduct previews, no prices). */
    async list() {
      return apiFetch<
        Array<{
          id: string;
          name: string;
          slug: string;
          description: string | null;
          imageUrl: string | null;
          masters?: Array<{
            id: string;
            name: string;
            packSize: string | null;
            imageUrl: string | null;
            vendorCount: number;
          }>;
        }>
      >('/api/v1/collections');
    },

    /** Collection detail — masters + competing vendor offers. */
    async getBySlug(slug: string, options?: { pincode?: string }) {
      const params = new URLSearchParams();
      if (options?.pincode) params.set('pincode', options.pincode);
      const qs = params.toString() ? `?${params}` : '';
      const data = await apiFetch<{
        id: string;
        name: string;
        slug: string;
        description: string | null;
        imageUrl: string | null;
        bannerImageUrl: string | null;
          items: Array<{
            master: {
              id: string;
              name: string;
              sku?: string;
              imageUrl: string | null;
              images?: string[];
              packSize: string | null;
              unit: string | null;
            };
            subCategories?: Array<{
              id: string;
              name: string;
              image?: string | null;
              parentId?: string | null;
              parentName?: string | null;
              parentImage?: string | null;
            }>;
            vendorCount: number;
            defaultOffer: Record<string, unknown> | null;
            offers: Record<string, unknown>[];
          }>;
        }>(`/api/v1/collections/${encodeURIComponent(slug)}${qs}`);

        return {
          id: data.id,
          name: data.name,
          slug: data.slug,
          description: data.description,
          imageUrl: data.imageUrl,
          bannerImageUrl: data.bannerImageUrl,
          items: (data.items ?? []).map((item) => ({
            master: item.master,
            subCategories: item.subCategories ?? [],
            vendorCount: item.vendorCount,
            defaultOffer: item.defaultOffer ? toVendorProduct(item.defaultOffer) : null,
            offers: (item.offers ?? []).map((o) => toVendorProduct(o)),
          })),
        };
    },
  },

  products: {
    /** One approved product in the storefront shape. The Anna chat bridge uses it to add a line through the normal cart. */
    async getById(id: string) {
      const data = await apiFetch<Record<string, unknown>>(`/api/v1/products/${encodeURIComponent(id)}`);
      return toVendorProduct(data);
    },

    /** Featured deals — products with a real discount (promo < base, or base < MRP). */
    async deals(options?: { pincode?: string; limit?: number }) {
      const params = new URLSearchParams();
      if (options?.pincode) params.set('pincode', options.pincode);
      if (options?.limit) params.set('limit', String(options.limit));
      const qs = params.toString() ? `?${params}` : '';
      const data = await apiFetch<{ products: Record<string, unknown>[] }>(`/api/v1/products/deals${qs}`);
      return {
        products: data.products.map((p) => toVendorProduct(p)),
      };
    },
  },

  cart: {
    /** Get current user's cart (vendor-grouped) */
    async get() {
      return apiFetch<{ vendorGroups: unknown[]; total: number }>('/api/v1/cart');
    },

    /** Add item to cart */
    async addItem(productId: string, vendorId: string, quantity: number) {
      return apiFetch('/api/v1/cart', {
        method: 'POST',
        body: JSON.stringify({ productId, vendorId, quantity }),
      });
    },

    /** Update item quantity */
    async updateItem(itemId: string, quantity: number) {
      return apiFetch(`/api/v1/cart/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      });
    },

    /** Remove item from cart */
    async removeItem(itemId: string) {
      return apiFetch(`/api/v1/cart/items/${itemId}`, { method: 'DELETE' });
    },

    /** Clear entire cart */
    async clear() {
      return apiFetch('/api/v1/cart', { method: 'DELETE' });
    },
  },

  orders: {
    /** Create new order(s) from cart. Pass saveDraft to persist as draft PO(s).
     *  Promo Engine Phase 1: optional couponCode + useWallet (ignored on drafts). */
    async create(
      vendorOrders: Array<{
        vendorId: string;
        items: Array<{ productId: string; quantity: number }>;
        deliverySlotId?: string;
        deliveryMode?: 'supplier_delivery' | 'third_party' | 'self_pickup';
        deliveryDate?: string | null;
        notes?: string;
      }>,
      paymentMethod: string,
      saveDraft = false,
      promo?: { couponCode?: string; useWallet?: boolean; customerPoNumber?: string },
    ) {
      return apiFetch('/api/v1/orders', {
        method: 'POST',
        body: JSON.stringify({
          vendorOrders,
          paymentMethod,
          ...(saveDraft ? { saveDraft: true } : {}),
          ...(promo?.couponCode ? { couponCode: promo.couponCode } : {}),
          ...(promo?.useWallet ? { useWallet: true } : {}),
          ...(promo?.customerPoNumber ? { customerPoNumber: promo.customerPoNumber } : {}),
        }),
      });
    },

    /** Submit a saved draft PO (draft -> pending). Optionally override the payment method. */
    async submitDraft(orderId: string, paymentMethod?: string, customerPoNumber?: string) {
      return apiFetch(`/api/v1/orders/${orderId}/submit`, {
        method: 'PATCH',
        ...(paymentMethod || customerPoNumber
          ? { body: JSON.stringify({
              ...(paymentMethod ? { paymentMethod } : {}),
              ...(customerPoNumber ? { customerPoNumber } : {}),
            }) }
          : {}),
      });
    },

    /** List user's orders */
    async list(options?: { status?: string; vendorId?: string; cursor?: string }) {
      const params = new URLSearchParams();
      if (options?.status) params.set('status', options.status);
      if (options?.vendorId) params.set('vendorId', options.vendorId);
      if (options?.cursor) params.set('cursor', options.cursor);
      const qs = params.toString() ? `?${params}` : '';

      return apiFetch<{ orders: unknown[]; pagination: unknown }>(`/api/v1/orders${qs}`);
    },

    /** Get single order */
    async getById(id: string) {
      return apiFetch(`/api/v1/orders/${id}`);
    },

    /** Delete or soft-delete order */
    async delete(id: string) {
      return apiFetch<{ success: boolean; data: { deleted: boolean; status: string } }>(`/api/v1/orders/${id}`, {
        method: 'DELETE',
      });
    },
  },

  lists: {
    /** Get all quick order lists (with items + products, shaped for the UI). */
    async getAll(): Promise<OrderList[]> {
      const raw = await apiFetch<Array<Record<string, unknown>>>('/api/v1/lists');
      return raw.map(toOrderList);
    },

    /** Get single list with items, shaped for the UI. */
    async getById(id: string): Promise<OrderList> {
      const raw = await apiFetch<Record<string, unknown>>(`/api/v1/lists/${id}`);
      return toOrderList(raw);
    },

    /** Create new list. Items may carry their own vendorId (multi-vendor lists). */
    async create(name: string, vendorId: string, items?: Array<{ productId: string; defaultQty: number; vendorId?: string }>) {
      return apiFetch<{ id: string }>('/api/v1/lists', {
        method: 'POST',
        body: JSON.stringify({ name, vendorId, items }),
      });
    },

    /** Delete a list */
    async delete(id: string) {
      return apiFetch(`/api/v1/lists/${id}`, { method: 'DELETE' });
    },
  },

  reviews: {
    /** Submit a review for a delivered order */
    async submit(orderId: string, rating: number, comment?: string) {
      return apiFetch(`/api/v1/orders/${orderId}/review`, {
        method: 'POST',
        body: JSON.stringify({ rating, comment }),
      });
    },

    /** Get existing review for an order */
    async getOrderReview(orderId: string) {
      return apiFetch<{ rating: number; comment?: string; createdAt: string } | null>(`/api/v1/orders/${orderId}/review`);
    },

    /** Get paginated reviews + rating distribution for a vendor */
    async getVendorReviews(vendorId: string, cursor?: string) {
      const qs = cursor ? `?cursor=${cursor}` : '';
      return apiFetch<{
        reviews: Array<{ id: string; rating: number; comment?: string; createdAt: string; reviewerName: string }>;
        distribution: Record<string, number>;
        totalCount: number;
        pagination: { hasMore: boolean; nextCursor: string | null };
      }>(`/api/v1/vendors/${vendorId}/reviews${qs}`);
    },
  },

  notifications: {
    /** List notifications */
    async list(options?: { cursor?: string }) {
      const qs = options?.cursor ? `?cursor=${options.cursor}` : '';
      return apiFetch<{ notifications: unknown[]; pagination: unknown }>(`/api/v1/notifications${qs}`);
    },

    /** Mark one as read */
    async markRead(id: string) {
      return apiFetch('/api/v1/notifications/read', {
        method: 'POST',
        body: JSON.stringify({ notificationId: id }),
      });
    },

    /** Mark all as read */
    async markAllRead() {
      return apiFetch('/api/v1/notifications/read-all', { method: 'POST' });
    },
  },

  // ── BRANDS ────────────────────────────────────────────────
  brands: {
    /** List approved brands (homepage / discovery) */
    async list(options?: { limit?: number; cursor?: string }) {
      const qs = new URLSearchParams();
      if (options?.limit) qs.set('limit', String(options.limit));
      if (options?.cursor) qs.set('cursor', options.cursor);
      const q = qs.toString();
      return apiFetch<{
        brands: Array<{
          id: string; name: string; slug: string;
          logo: string | null; banner: string | null;
          tagline: string | null; productCount: number;
        }>;
        hasMore: boolean; nextCursor: string | null;
      }>(`/api/v1/brands${q ? '?' + q : ''}`);
    },

    /** Get brand store page data (products + distributor availability) */
    async getBySlug(slug: string) {
      return apiFetch<{
        id: string; name: string; slug: string;
        logo: string | null; banner: string | null;
        tagline: string | null; description: string | null;
        products: Array<{
          id: string; name: string; description: string | null;
          image: string | null; packSize: string | null; category: string;
          distributors: Array<{
            vendorId: string; price: number; inStock: boolean;
            distributorProductId: string;
          }>;
        }>;
        vendors: Array<{
          id: string; name: string; slug: string; logo: string | null;
          pincodes: string[]; productIds: string[];
          prices: Record<string, number>;
        }>;
      }>(`/api/v1/brands/${slug}`);
    },
  },
};
