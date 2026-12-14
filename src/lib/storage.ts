import { Product, Shop, Order, DueCollectionRecord, DailyMetrics, Category, Supplier, AuthorizedUserEmail, Route, BusinessInfo, CustomerDeliveryAddress, DailyExpenseRecord, StaffTargetConfig } from '../types';
import {
  saveItemsToIndexedDB,
  getItemsFromIndexedDB,
  isIndexedDBSupported,
  saveProductImageToIndexedDB,
  getAllProductImagesFromIndexedDB,
  getCachedOfflineObjectUrl,
  getCachedImageSourceUrl,
  invalidateCachedOfflineObjectUrl,
  precacheProductImagesToIndexedDB,
  saveSingleItemToIndexedDB,
  deleteItemFromIndexedDB,
  setKeyValToIndexedDB,
  getKeyValFromIndexedDB,
} from './indexedDb';

// In-Memory Fast Caches to guarantee instant zero-lag operations backed solely by IndexedDB
let memoryProductsCache: Product[] | null = null;
let memoryShopsCache: Shop[] | null = null;
let memoryOrdersCache: Order[] | null = null;
let memoryCategoriesCache: Category[] | null = null;
let memoryRoutesCache: Route[] | null = null;
let memorySuppliersCache: Supplier[] | null = null;
let memoryDueCollectionsCache: DueCollectionRecord[] | null = null;
let memoryDailyExpensesCache: DailyExpenseRecord[] | null = null;
let isStorageHydrated = false;

export function setMemoryProductsCache(products: Product[]) {
  memoryProductsCache = products;
}

export function setMemoryOrdersCache(orders: Order[]) {
  memoryOrdersCache = orders;
}

export function setMemoryShopsCache(shops: Shop[]) {
  memoryShopsCache = shops;
}

export function setMemoryCategoriesCache(categories: Category[]) {
  memoryCategoriesCache = categories;
}

export function setMemoryRoutesCache(routes: Route[]) {
  memoryRoutesCache = routes;
}

export function isStorageHydratedFromIndexedDB(): boolean {
  return isStorageHydrated;
}

const STORAGE_KEYS = {
  SHOPS: 'dsr_shops_v1',
  PRODUCTS: 'dsr_products_v1',
  CATEGORIES: 'dsr_categories_v1',
  SUPPLIERS: 'dsr_suppliers_v1',
  ROUTES: 'dsr_routes_v1',
  AUTHORIZED_EMAILS: 'dsr_authorized_emails_v1',
  ORDERS: 'dsr_orders_v1',
  COLLECTIONS: 'dsr_collections_v1',
  BUSINESS_INFO: 'dsr_business_info_v1',
  LAST_MEMO_NUM: 'dsr_last_memo_v1',
  SEED_DONE: 'dsr_seed_done_v1',
  DELETED_PRODUCTS: 'dsr_deleted_products_v1',
  DELETED_SHOPS: 'dsr_deleted_shops_v1',
  DELETED_ORDERS: 'dsr_deleted_orders_v1',
  DELETED_CATEGORIES: 'dsr_deleted_categories_v1',
  DELETED_SUPPLIERS: 'dsr_deleted_suppliers_v1',
  DELETED_ROUTES: 'dsr_deleted_routes_v1',
  DELETED_DUE_COLLECTIONS: 'dsr_deleted_due_collections_v1',
  DELETED_DAILY_EXPENSES: 'dsr_deleted_daily_expenses_v1',
  CUSTOMER_DELIVERY_ADDRESS: 'munsi_customer_delivery_address_v1',
  DAILY_EXPENSES: 'dsr_daily_expenses_v1',
  STAFF_TARGETS: 'dsr_staff_targets_v1',
  UNIT_PACK_SIZE_DEFAULTS: 'dsr_unit_pack_sizes_v1',
};

// Default pack sizes (পাতা ১০, বক্স ২৪, প্যাকেট ১২, ডজন ১২, কার্টুন ২৪ ইত্যাদি)
export const DEFAULT_UNIT_PACK_SIZES: Record<string, number> = {
  'পাতা': 10,
  'বক্স': 24,
  'প্যাকেট': 12,
  'ডজন': 12,
  'কার্টুন': 24,
  'বস্তা': 50,
  'বোতল': 1,
  'কেজি': 1,
  'লিটার': 1,
  'পিস': 1,
};

export const DEFAULT_BUSINESS_INFO: BusinessInfo = {
  name: 'Munsi enterprise',
  banglaName: 'মুন্সী এন্টারপ্রাইজ ',
  tagline: 'ডিস্ট্রিবিউশন ও হোলসেল অর্ডার বুকিং মেমো',
  address: 'চৌধুরি ম্যানশন,৫ নং ছোট কাটারা চকবাজার ঢাকা,১২১১',
  hotline: '০১৬৩৬৪১০১৫৭',
  whatsappNumber: '01636410157',
  email: 'foridahmed6682@gmail.com',
  bkashNumber: '01711000000',
  nagadNumber: '01711000000',
  rocketNumber: '',
  deliveryCharge: 0,
  minOrderAmount: 0,
  siteNotice: '🚚 সকল অনলাইন ও রিটেইল অর্ডার ২৪ ঘণ্টার মধ্যে বিশ্বস্ত ডেলিভারি করা হয়!',
  isNoticeActive: false,
  memoFooterNotice: 'ধন্যবাদ! বিক্রিত মাল ফেরত নেওয়া হয় না। যেকোনো প্রয়োজনে হটলাইনে যোগাযোগ করুন।',
  unitPackSizeDefaults: { ...DEFAULT_UNIT_PACK_SIZES },
  paymentSettings: {
    cashOnDelivery: {
      enabled: true,
      instructions: 'পণ্য হাতে পেয়ে দেখে বুঝে মূল্য পরিশোধ করুন।',
    },
    bkash: {
      enabled: false,
      number: '01711000000',
      type: 'Personal',
      instructions: 'বিকাশ অ্যাপ বা *247# ডায়াল করে সেন্ড মানি করুন।',
    },
    nagad: {
      enabled: false,
      number: '01711000000',
      type: 'Personal',
      instructions: 'নগদ অ্যাপ বা *167# ডায়াল করে সেন্ড মানি করুন।',
    },
    rocket: {
      enabled: false,
      number: '',
      type: 'Personal',
      instructions: 'রকেট একাউন্টে সেন্ড মানি করুন।',
    },
    bank: {
      enabled: false,
      bankName: 'ইসলামী ব্যাংক বাংলাদেশ লিমিটেড',
      accountName: 'Munsi Store',
      accountNumber: '2050XXXXXXXXXX',
      branch: 'চকবাজার শাখা, ঢাকা',
      routingNumber: '',
      instructions: 'ব্যাংক একাউন্টে টাকা ট্রান্সফার করে ডিপোজিট স্লিপ বা রেফারেন্স রাখুন।',
    },
  },
  storeBanners: [],
  storeStories: [],
  deliveryZones: [
    { id: 'zone-inside', name: 'গাইবান্ধা পৌরসভা (ভিতর)', fee: 40 },
    { id: 'zone-outside', name: 'গাইবান্ধা পৌরসভা (বাহির)', fee: 60 },
    { id: 'zone-pickup', name: 'দোকান থেকে সরাসরি সংগ্রহ (Self Pickup)', fee: 0 },
  ],
  coupons: [],
  flashSale: {
    enabled: true,
    title: 'স্পেশাল অফার',
    subtitle: '',
    discountPercent: 5,
    endTime: '2026-09-28T08:15:45.589Z',
    timerEnabled: true,
  },
};

const DEMO_BANNER_IDS = new Set(['banner-1', 'banner-2', 'banner-3']);
const DEMO_STORY_IDS = new Set(['story-1', 'story-2', 'story-3', 'story-4', 'story-5']);
const DEMO_COUPON_IDS = new Set(['cpn-fresh10', 'cpn-sodai50']);
export const DEMO_PRODUCT_IDS = [
  'prod-1',
  'prod-2',
  'prod-3',
  'prod-4',
  'prod-5',
  'prod-6',
  'prod-7',
  'prod-8',
  'prod-9',
  'prod-10',
];
export const DEMO_CATEGORY_IDS = [
  'cat-oil',
  'cat-flour',
  'cat-sugar',
  'cat-dairy',
  'cat-spices',
  'cat-soap',
  'cat-beverage',
  'cat-snacks',
  'cat-tea',
];
export const DEMO_ROUTE_IDS = ['route-1', 'route-2', 'route-3', 'route-4', 'route-5'];

export function getBusinessInfo(): BusinessInfo {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BUSINESS_INFO);
    if (!raw) return DEFAULT_BUSINESS_INFO;
    const parsed = JSON.parse(raw);
    const isGenericFallback =
      parsed.name === 'Munsi Store & FMCG Distribution' ||
      parsed.banglaName === 'মুন্সী স্টোর অ্যান্ড ডিস্ট্রিবিউশন';
    if (isGenericFallback) {
      localStorage.setItem(STORAGE_KEYS.BUSINESS_INFO, JSON.stringify(DEFAULT_BUSINESS_INFO));
      return DEFAULT_BUSINESS_INFO;
    }
    return {
      ...DEFAULT_BUSINESS_INFO,
      ...parsed,
      storeBanners: Array.isArray(parsed.storeBanners)
        ? parsed.storeBanners.filter((b: any) => !DEMO_BANNER_IDS.has(b.id))
        : [],
      storeStories: Array.isArray(parsed.storeStories)
        ? parsed.storeStories.filter((s: any) => !DEMO_STORY_IDS.has(s.id))
        : [],
      deliveryZones:
        parsed.deliveryZones && parsed.deliveryZones.length > 0
          ? parsed.deliveryZones
          : DEFAULT_BUSINESS_INFO.deliveryZones,
      coupons: Array.isArray(parsed.coupons)
        ? parsed.coupons.filter((c: any) => !DEMO_COUPON_IDS.has(c.id))
        : [],
      flashSale: parsed.flashSale
        ? { ...DEFAULT_BUSINESS_INFO.flashSale, ...parsed.flashSale }
        : DEFAULT_BUSINESS_INFO.flashSale,
      unitPackSizeDefaults: parsed.unitPackSizeDefaults
        ? { ...DEFAULT_UNIT_PACK_SIZES, ...parsed.unitPackSizeDefaults }
        : { ...DEFAULT_UNIT_PACK_SIZES },
    };
  } catch {
    return DEFAULT_BUSINESS_INFO;
  }
}

export function saveBusinessInfo(info: BusinessInfo): BusinessInfo {
  try {
    localStorage.setItem(STORAGE_KEYS.BUSINESS_INFO, JSON.stringify(info));
    if (info.unitPackSizeDefaults) {
      localStorage.setItem(STORAGE_KEYS.UNIT_PACK_SIZE_DEFAULTS, JSON.stringify(info.unitPackSizeDefaults));
    }
  } catch (err) {
    console.error('Failed to save business info:', err);
  }
  return info;
}

export const saveBusinessInfoLocal = saveBusinessInfo;

export function getUnitPackSizeDefaults(): Record<string, number> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.UNIT_PACK_SIZE_DEFAULTS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { ...DEFAULT_UNIT_PACK_SIZES, ...parsed };
      }
    }
    const biz = getBusinessInfo();
    if (biz.unitPackSizeDefaults && typeof biz.unitPackSizeDefaults === 'object') {
      return { ...DEFAULT_UNIT_PACK_SIZES, ...biz.unitPackSizeDefaults };
    }
  } catch {}
  return { ...DEFAULT_UNIT_PACK_SIZES };
}

export function saveUnitPackSizeDefaults(defaults: Record<string, number>): Record<string, number> {
  try {
    localStorage.setItem(STORAGE_KEYS.UNIT_PACK_SIZE_DEFAULTS, JSON.stringify(defaults));
    const biz = getBusinessInfo();
    biz.unitPackSizeDefaults = defaults;
    saveBusinessInfo(biz);
  } catch (err) {
    console.warn('Error saving unit pack size defaults:', err);
  }
  return defaults;
}

export const DEFAULT_ROUTES: Route[] = [
  {
    id: 'rt-palashbari',
    name: 'Palashbari',
    banglaName: 'পলাশবাড়ী',
    description: 'পলাশবাড়ী চৌরাস্তা, স্টেশন রোড ও পৌর এলাকা',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rt-gaibandha',
    name: 'Gaibandha Sadar',
    banglaName: 'গাইবান্ধা সদর',
    description: 'গাইবান্ধা সদর ও পৌর মার্কেট এলাকা',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rt-tulsighat',
    name: 'Tulsighat - Dholbhanga',
    banglaName: 'তুলসীঘাট- ঠোলভাঙ্গা',
    description: 'তুলসীঘাট বাজার ও ঢোলভাঙ্গা রুট',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rt-hasnerpara',
    name: 'Hasnerpara',
    banglaName: 'হাসনেরপাড়া',
    description: 'হাসনেরপাড়া ও আশেপাশের বাজার এলাকা',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rt-gobindaganj',
    name: 'Gobindaganj',
    banglaName: 'গোবিন্দগঞ্জ',
    description: 'গোবিন্দগঞ্জ বাজার ও হাইওয়ে জোন',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DEFAULT_CATEGORIES: Category[] = [];

export const DEFAULT_AUTHORIZED_EMAILS: AuthorizedUserEmail[] = [
  {
    id: 'auth-main-admin-1',
    email: 'ahmedmdforid39@gmail.com',
    role: 'admin',
    fullName: 'মো: ফরিদ আহমেদ (এডমিন)',
    assignedRoute: 'সব রুট (All Routes)',
    phone: '',
    addedAt: '2026-01-01T00:00:00.000Z',
    addedBy: 'System',
  },
  {
    id: 'auth-main-admin-2',
    email: 'foridahmed6682@gmail.com',
    role: 'admin',
    fullName: 'ফরিদ আহমদ (মেইন এ্যাডমিন)',
    assignedRoute: 'সব রুট (All Routes)',
    phone: '',
    addedAt: '2026-01-01T00:00:00.000Z',
    addedBy: 'System',
  },
];

export const DEFAULT_PRODUCTS: Product[] = [];

export const DEFAULT_SHOPS: Shop[] = [];

// ============================================================================
// SAFE LOCALSTORAGE ENGINE & CRASH / QUOTA DIAGNOSTICS LOGGER
// Prevents 5MB QuotaExceededError crashes caused by multiple Base64 image snapshots
// ============================================================================
export interface ClientDiagnosticEvent {
  id: string;
  timestamp: string;
  source: 'client' | 'server' | 'firestore' | 'storage';
  severity: 'error' | 'warning' | 'info';
  category: 'quota_429' | 'storage_overflow' | 'payload_1mb' | 'network_sync' | 'runtime_crash' | 'recovery';
  titleBn: string;
  detailsBn: string;
  technicalDetails?: string;
}

const DIAG_STORAGE_KEY = 'munsi_system_diagnostics_v1';

export function getDiagnosticEvents(): ClientDiagnosticEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DIAG_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    // Filter out benign browser cross-origin script error noise so it doesn't alarm user
    return parsed.filter(
      (e) => !e.technicalDetails?.includes('Script error.') && !e.detailsBn?.includes('Script error.')
    );
  } catch {
    return [];
  }
}

export function recordDiagnosticEvent(
  event: Omit<ClientDiagnosticEvent, 'id' | 'timestamp'> & { id?: string; timestamp?: string }
): void {
  if (typeof window === 'undefined') return;
  try {
    const fullEvent: ClientDiagnosticEvent = {
      id: event.id || `diag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: event.timestamp || new Date().toISOString(),
      source: event.source,
      severity: event.severity,
      category: event.category,
      titleBn: event.titleBn,
      detailsBn: event.detailsBn,
      technicalDetails: event.technicalDetails,
    };
    const existing = getDiagnosticEvents();
    const isDup = existing.some(
      (e) =>
        e.category === fullEvent.category &&
        e.titleBn === fullEvent.titleBn &&
        Math.abs(new Date(fullEvent.timestamp).getTime() - new Date(e.timestamp).getTime()) < 60000
    );
    if (!isDup) {
      const updated = [fullEvent, ...existing].slice(0, 60);
      try {
        localStorage.setItem(DIAG_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignore if storage full
      }
      fetch('/api/diagnostics/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fullEvent),
      }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function clearDiagnosticEvents(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(DIAG_STORAGE_KEY);
    fetch('/api/diagnostics/clear-logs', { method: 'POST' }).catch(() => {});
  } catch {
    // ignore
  }
}

export function compactLocalBackupSnapshotsToFreeSpace(): number {
  if (typeof window === 'undefined') return 0;
  let freedChars = 0;
  const heavyKeys = [
    'munsi_auto_backup_vault_v1',
    'munsi_auto_backup_snapshots_v1',
    'munsi_auto_safety_snapshot_v1',
    'munsi_last_known_good_state_v1',
  ];
  // Snapshots live fully inside IndexedDB, so we can completely wipe them from localStorage
  for (const k of heavyKeys) {
    try {
      const raw = localStorage.getItem(k);
      if (raw) {
        freedChars += raw.length;
        localStorage.removeItem(k);
      }
    } catch {}
  }

  // Also trim diagnostic logs if > 25KB
  try {
    const diagRaw = localStorage.getItem(DIAG_STORAGE_KEY);
    if (diagRaw && diagRaw.length > 25000) {
      const parsed = JSON.parse(diagRaw);
      if (Array.isArray(parsed) && parsed.length > 10) {
        const trimmed = parsed.slice(-10);
        localStorage.setItem(DIAG_STORAGE_KEY, JSON.stringify(trimmed));
        freedChars += Math.max(0, diagRaw.length - JSON.stringify(trimmed).length);
      }
    }
  } catch {}

  // If products still hold heavy base64 images in localStorage, strip them from localStorage
  // (the full high-res images are safely preserved in IndexedDB & in-memory cache)
  try {
    const rawProds = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
    if (rawProds && rawProds.includes('data:image/')) {
      const parsed: Product[] = JSON.parse(rawProds);
      if (Array.isArray(parsed)) {
        const slim = parsed.map((p) =>
          p.imageUrl && p.imageUrl.startsWith('data:image/') && p.imageUrl.length > 10000
            ? { ...p, imageUrl: '' }
            : p
        );
        const nextStr = JSON.stringify(slim);
        localStorage.setItem(STORAGE_KEYS.PRODUCTS, nextStr);
        freedChars += Math.max(0, rawProds.length - nextStr.length);
      }
    }
  } catch {}

  return Math.round(freedChars / 1024);
}

export function safeSetLocalStorage(key: string, value: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err: any) {
    const freedKB = compactLocalBackupSnapshotsToFreeSpace();
    recordDiagnosticEvent({
      source: 'storage',
      severity: 'warning',
      category: 'storage_overflow',
      titleBn: 'ব্রাউজার লোকাল স্টোরেজ (5MB) সতর্কবার্তা — অটো স্পেস ক্লিনআপ সম্পন্ন',
      detailsBn: `নতুন ডাটা (${key}) সেভ করার সময় লোকাল স্টোরেজে স্পেস কম থাকায় স্বয়ংক্রিয়ভাবে ${freedKB} KB জায়গা খালি করা হয়েছে। সম্পূর্ণ ডাটা IndexedDB-তে স্থায়ীভাবে সংরক্ষিত আছে।`,
      technicalDetails: `QuotaExceededError on key "${key}" (payload ${(value.length / 1024).toFixed(1)} KB). Freed ${freedKB} KB.`,
    });
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (retryErr: any) {
      // If localStorage is strictly full, do NOT break the user's flow!
      // Write directly to IndexedDB so no work is ever lost!
      if (isIndexedDBSupported()) {
        try {
          // Asynchronous fallback write to IndexedDB
          setKeyValToIndexedDB(key, value).catch(() => {});
        } catch {}
      }
      return false;
    }
  }
}

export function getLocalStorageHealthReport(): {
  totalKB: number;
  maxKB: number;
  usagePercent: number;
  breakdown: { key: string; sizeKB: number }[];
} {
  if (typeof window === 'undefined') {
    return { totalKB: 0, maxKB: 5120, usagePercent: 0, breakdown: [] };
  }
  let totalChars = 0;
  const breakdown: { key: string; sizeKB: number }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const val = localStorage.getItem(k) || '';
      const chars = k.length + val.length;
      totalChars += chars;
      breakdown.push({ key: k, sizeKB: Math.round((chars * 2) / 1024) });
    }
  } catch {
    // ignore
  }
  breakdown.sort((a, b) => b.sizeKB - a.sizeKB);
  const totalKB = Math.round((totalChars * 2) / 1024);
  const maxKB = 5120;
  return {
    totalKB,
    maxKB,
    usagePercent: Math.min(100, Math.round((totalKB / maxKB) * 100)),
    breakdown: breakdown.slice(0, 8),
  };
}

// Proactively free bloated local snapshot base64 copies on module load if usage is high
if (typeof window !== 'undefined') {
  try {
    const report = getLocalStorageHealthReport();
    if (report.totalKB > 2400) {
      compactLocalBackupSnapshotsToFreeSpace();
    }
  } catch {
    // ignore
  }
}

// Deleted ID Tracking helpers to prevent deleted items and legacy demo data from reappearing
export function getDeletedProductIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DELETED_PRODUCTS);
    if (raw !== null) {
      const list: string[] = JSON.parse(raw);
      return new Set(Array.isArray(list) ? list : []);
    }
    return new Set(DEMO_PRODUCT_IDS);
  } catch {
    return new Set(DEMO_PRODUCT_IDS);
  }
}

export function addDeletedProductId(id: string) {
  const set = getDeletedProductIds();
  set.add(id);
  safeSetLocalStorage(STORAGE_KEYS.DELETED_PRODUCTS, JSON.stringify(Array.from(set)));
}

export function getDeletedShopIds(): Set<string> {
  const demoShops = ['shop-1', 'shop-2', 'shop-3', 'shop-4', 'shop-5', 'shop-6'];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DELETED_SHOPS);
    if (raw !== null) {
      const list: string[] = JSON.parse(raw);
      return new Set(Array.isArray(list) ? list : []);
    }
    return new Set(demoShops);
  } catch {
    return new Set(demoShops);
  }
}

export function addDeletedShopId(id: string) {
  const set = getDeletedShopIds();
  set.add(id);
  safeSetLocalStorage(STORAGE_KEYS.DELETED_SHOPS, JSON.stringify(Array.from(set)));
}

export function getDeletedOrderIds(): Set<string> {
  const demoOrders = ['ord-101', 'ord-102'];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DELETED_ORDERS);
    if (raw !== null) {
      const list: string[] = JSON.parse(raw);
      return new Set(Array.isArray(list) ? list : []);
    }
    return new Set(demoOrders);
  } catch {
    return new Set(demoOrders);
  }
}

export function addDeletedOrderId(id: string) {
  const set = getDeletedOrderIds();
  set.add(id);
  safeSetLocalStorage(STORAGE_KEYS.DELETED_ORDERS, JSON.stringify(Array.from(set)));
}

export function getDeletedCategoryIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DELETED_CATEGORIES);
    if (raw !== null) {
      const list: string[] = JSON.parse(raw);
      return new Set(Array.isArray(list) ? list : []);
    }
    return new Set(DEMO_CATEGORY_IDS);
  } catch {
    return new Set(DEMO_CATEGORY_IDS);
  }
}

export function addDeletedCategoryId(id: string) {
  const set = getDeletedCategoryIds();
  set.add(id);
  safeSetLocalStorage(STORAGE_KEYS.DELETED_CATEGORIES, JSON.stringify(Array.from(set)));
}

export function getDeletedSupplierIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DELETED_SUPPLIERS);
    if (raw !== null) {
      const list: string[] = JSON.parse(raw);
      return new Set(Array.isArray(list) ? list : []);
    }
    return new Set();
  } catch {
    return new Set();
  }
}

export function addDeletedSupplierId(id: string) {
  const set = getDeletedSupplierIds();
  set.add(id);
  safeSetLocalStorage(STORAGE_KEYS.DELETED_SUPPLIERS, JSON.stringify(Array.from(set)));
}

export function getDeletedRouteIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DELETED_ROUTES);
    if (raw !== null) {
      const list: string[] = JSON.parse(raw);
      return new Set(Array.isArray(list) ? list : []);
    }
    return new Set(DEMO_ROUTE_IDS);
  } catch {
    return new Set(DEMO_ROUTE_IDS);
  }
}

export function addDeletedRouteId(id: string) {
  const set = getDeletedRouteIds();
  set.add(id);
  safeSetLocalStorage(STORAGE_KEYS.DELETED_ROUTES, JSON.stringify(Array.from(set)));
}

export function getDeletedDueCollectionIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DELETED_DUE_COLLECTIONS);
    if (raw !== null) {
      const list: string[] = JSON.parse(raw);
      return new Set(Array.isArray(list) ? list : []);
    }
    return new Set();
  } catch {
    return new Set();
  }
}

export function addDeletedDueCollectionId(id: string) {
  const set = getDeletedDueCollectionIds();
  set.add(id);
  safeSetLocalStorage(STORAGE_KEYS.DELETED_DUE_COLLECTIONS, JSON.stringify(Array.from(set)));
}

export function getDeletedDailyExpenseIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DELETED_DAILY_EXPENSES);
    if (raw !== null) {
      const list: string[] = JSON.parse(raw);
      return new Set(Array.isArray(list) ? list : []);
    }
    return new Set();
  } catch {
    return new Set();
  }
}

export function addDeletedDailyExpenseId(id: string) {
  const set = getDeletedDailyExpenseIds();
  set.add(id);
  safeSetLocalStorage(STORAGE_KEYS.DELETED_DAILY_EXPENSES, JSON.stringify(Array.from(set)));
}

export function unblockDeletedEntityId(
  type: 'products' | 'shops' | 'orders' | 'categories' | 'routes' | 'dueCollections' | 'dailyExpenses',
  id: string
) {
  if (!id) return;
  const keyMap: Record<string, string> = {
    products: STORAGE_KEYS.DELETED_PRODUCTS,
    shops: STORAGE_KEYS.DELETED_SHOPS,
    orders: STORAGE_KEYS.DELETED_ORDERS,
    categories: STORAGE_KEYS.DELETED_CATEGORIES,
    routes: STORAGE_KEYS.DELETED_ROUTES,
    dueCollections: STORAGE_KEYS.DELETED_DUE_COLLECTIONS,
    dailyExpenses: STORAGE_KEYS.DELETED_DAILY_EXPENSES,
  };
  const key = keyMap[type];
  if (!key) return;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const list: string[] = JSON.parse(raw);
      const filtered = list.filter((x) => x !== id);
      if (filtered.length !== list.length) {
        safeSetLocalStorage(key, JSON.stringify(filtered));
      }
    }
  } catch {}
}

export function unblockActiveRemoteIds(
  type: 'products' | 'shops' | 'orders' | 'categories' | 'routes' | 'dueCollections' | 'dailyExpenses',
  ids: string[]
) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const keyMap: Record<string, string> = {
    products: STORAGE_KEYS.DELETED_PRODUCTS,
    shops: STORAGE_KEYS.DELETED_SHOPS,
    orders: STORAGE_KEYS.DELETED_ORDERS,
    categories: STORAGE_KEYS.DELETED_CATEGORIES,
    routes: STORAGE_KEYS.DELETED_ROUTES,
    dueCollections: STORAGE_KEYS.DELETED_DUE_COLLECTIONS,
    dailyExpenses: STORAGE_KEYS.DELETED_DAILY_EXPENSES,
  };
  const key = keyMap[type];
  if (!key) return;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const set = new Set<string>(JSON.parse(raw));
      let changed = false;
      ids.forEach((id) => {
        if (set.has(id)) {
          set.delete(id);
          changed = true;
        }
      });
      if (changed) {
        safeSetLocalStorage(key, JSON.stringify(Array.from(set)));
      }
    }
  } catch {}
}

/**
 * Unblocks all IDs present in a restored backup/snapshot so saveProducts/saveShops/saveOrders
 * never filter them out, and in 'replace' mode marks removed IDs as deleted so cloud listeners
 * do not resurrect items that are not in the backup.
 */
export function prepareDeletedIdsForRestore(
  backupData: {
    products?: Product[];
    shops?: Shop[];
    orders?: Order[];
    categories?: Category[];
    routes?: Route[];
    dueCollections?: DueCollectionRecord[];
    dailyExpenses?: DailyExpenseRecord[];
  },
  mode: 'replace' | 'merge' = 'replace'
) {
  const syncDeletedSet = <T extends { id: string }>(
    storageKey: string,
    currentDeleted: Set<string>,
    currentItems: T[],
    incomingItems: T[] | undefined
  ) => {
    if (!Array.isArray(incomingItems)) return;
    const incomingIds = new Set(incomingItems.map((x) => x?.id).filter(Boolean));
    const nextDeleted = new Set(currentDeleted);
    if (mode === 'replace') {
      currentItems.forEach((item) => {
        if (item?.id && !incomingIds.has(item.id)) {
          nextDeleted.add(item.id);
        }
      });
    }
    incomingIds.forEach((id) => nextDeleted.delete(id));
    safeSetLocalStorage(storageKey, JSON.stringify(Array.from(nextDeleted)));
  };

  syncDeletedSet(STORAGE_KEYS.DELETED_PRODUCTS, getDeletedProductIds(), getProducts(), backupData.products);
  syncDeletedSet(STORAGE_KEYS.DELETED_SHOPS, getDeletedShopIds(), getShops(), backupData.shops);
  syncDeletedSet(STORAGE_KEYS.DELETED_ORDERS, getDeletedOrderIds(), getOrders(), backupData.orders);
  syncDeletedSet(STORAGE_KEYS.DELETED_CATEGORIES, getDeletedCategoryIds(), getCategories(), backupData.categories);
  syncDeletedSet(STORAGE_KEYS.DELETED_ROUTES, getDeletedRouteIds(), getRoutes(), backupData.routes);
  syncDeletedSet(STORAGE_KEYS.DELETED_DUE_COLLECTIONS, getDeletedDueCollectionIds(), getDueCollections(), backupData.dueCollections);
  syncDeletedSet(STORAGE_KEYS.DELETED_DAILY_EXPENSES, getDeletedDailyExpenseIds(), getDailyExpenses(), backupData.dailyExpenses);
}

export function isInitialSeedDone(): boolean {
  return true;
}

export function markInitialSeedDone() {
  safeSetLocalStorage(STORAGE_KEYS.SEED_DONE, 'true');
}

export function getBusinessInfoLocal(): BusinessInfo | null {
  return getBusinessInfo();
}

// Main Storage Initializer: Hydrates RAM cache from IndexedDB and purges heavy keys from localStorage
export async function initializeStorageFromIndexedDB(): Promise<{
  products: Product[];
  shops: Shop[];
  orders: Order[];
  categories: Category[];
  routes: Route[];
  suppliers: Supplier[];
  dueCollections: DueCollectionRecord[];
  dailyExpenses: DailyExpenseRecord[];
}> {
  if (!isIndexedDBSupported()) {
    isStorageHydrated = true;
    return {
      products: memoryProductsCache || [],
      shops: memoryShopsCache || [],
      orders: memoryOrdersCache || [],
      categories: memoryCategoriesCache || [],
      routes: memoryRoutesCache || [],
      suppliers: memorySuppliersCache || [],
      dueCollections: memoryDueCollectionsCache || [],
      dailyExpenses: memoryDailyExpensesCache || [],
    };
  }

  try {
    const [
      idbProducts,
      idbShops,
      idbOrders,
      idbCategories,
      idbRoutes,
      idbSuppliers,
      idbDueCollections,
      idbDailyExpenses,
      idbImages,
    ] = await Promise.all([
      getItemsFromIndexedDB<Product>('products'),
      getItemsFromIndexedDB<Shop>('shops'),
      getItemsFromIndexedDB<Order>('orders'),
      getItemsFromIndexedDB<Category>('categories'),
      getItemsFromIndexedDB<Route>('routes'),
      getItemsFromIndexedDB<Supplier>('suppliers'),
      getItemsFromIndexedDB<DueCollectionRecord>('dueCollections'),
      getItemsFromIndexedDB<DailyExpenseRecord>('dailyExpenses'),
      getAllProductImagesFromIndexedDB(),
    ]);

    // Check if legacy localStorage has data to migrate to IndexedDB on first run
    let prods = idbProducts;
    if (prods.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
        if (raw) prods = JSON.parse(raw);
      } catch {}
    }
    let shops = idbShops;
    if (shops.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.SHOPS);
        if (raw) shops = JSON.parse(raw);
      } catch {}
    }
    let orders = idbOrders;
    if (orders.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.ORDERS);
        if (raw) orders = JSON.parse(raw);
      } catch {}
    }
    let categories = idbCategories;
    if (categories.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.CATEGORIES);
        if (raw) categories = JSON.parse(raw);
      } catch {}
    }
    let routes = idbRoutes;
    if (routes.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.ROUTES);
        if (raw) routes = JSON.parse(raw);
      } catch {}
    }
    let suppliers = idbSuppliers;
    if (suppliers.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.SUPPLIERS);
        if (raw) suppliers = JSON.parse(raw);
      } catch {}
    }
    let dueCollections = idbDueCollections;
    if (dueCollections.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.COLLECTIONS);
        if (raw) dueCollections = JSON.parse(raw);
      } catch {}
    }
    let dailyExpenses = idbDailyExpenses;
    if (dailyExpenses.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.DAILY_EXPENSES);
        if (raw) dailyExpenses = JSON.parse(raw);
      } catch {}
    }

    // Attach offline blob images from IndexedDB cleanly without overwriting persistent imageUrl with ephemeral blob: URLs
    prods = prods.map((p) => {
      const cleanImageUrl = p.imageUrl && !p.imageUrl.startsWith('blob:') ? p.imageUrl.trim() : '';
      const rawOfflineUrl = idbImages?.[p.id] || getCachedOfflineObjectUrl(p.id);
      const cachedSource = getCachedImageSourceUrl(p.id);
      const shouldAttachBlob =
        Boolean(rawOfflineUrl) &&
        Boolean(cleanImageUrl) &&
        (!cachedSource || cachedSource === cleanImageUrl || (typeof navigator !== 'undefined' && !navigator.onLine));
      const { _offlineBlobUrl: _discarded, ...rest } = p;
      return {
        ...rest,
        imageUrl: cleanImageUrl,
        ...(shouldAttachBlob && rawOfflineUrl ? { _offlineBlobUrl: rawOfflineUrl } : {}),
      };
    });

    // Filter deleted tombstones
    const delProducts = getDeletedProductIds();
    const delShops = getDeletedShopIds();
    const delOrders = getDeletedOrderIds();
    const delCategories = getDeletedCategoryIds();
    const delRoutes = getDeletedRouteIds();
    const delSuppliers = getDeletedSupplierIds();
    const delDueCollections = getDeletedDueCollectionIds();
    const delDailyExpenses = getDeletedDailyExpenseIds();

    memoryProductsCache = prods.filter((p) => p && !delProducts.has(p.id));
    memoryShopsCache = shops.filter((s) => s && !delShops.has(s.id));
    memoryOrdersCache = orders.filter((o) => o && !delOrders.has(o.id));
    memoryCategoriesCache = (categories.length > 0 ? categories : DEFAULT_CATEGORIES).filter((c) => c && !delCategories.has(c.id));
    memoryRoutesCache = deduplicateRoutes(
      (routes.length > 0 ? routes : DEFAULT_ROUTES).filter((r) => r && !delRoutes.has(r.id))
    );
    memorySuppliersCache = suppliers.filter((s) => s && !delSuppliers.has(s.id));
    memoryDueCollectionsCache = dueCollections.filter((d) => d && !delDueCollections.has(d.id));
    memoryDailyExpensesCache = dailyExpenses.filter((e) => e && !delDailyExpenses.has(e.id));

    // Strip ephemeral _offlineBlobUrl when persisting to IndexedDB products store
    const cleanProductsForIdb = memoryProductsCache.map(({ _offlineBlobUrl, ...rest }) => rest);

    // Firmly persist into IndexedDB
    await Promise.allSettled([
      saveItemsToIndexedDB('products', cleanProductsForIdb),
      saveItemsToIndexedDB('shops', memoryShopsCache),
      saveItemsToIndexedDB('orders', memoryOrdersCache),
      saveItemsToIndexedDB('categories', memoryCategoriesCache),
      saveItemsToIndexedDB('routes', memoryRoutesCache),
      saveItemsToIndexedDB('suppliers', memorySuppliersCache),
      saveItemsToIndexedDB('dueCollections', memoryDueCollectionsCache),
      saveItemsToIndexedDB('dailyExpenses', memoryDailyExpensesCache),
    ]);

    // Pre-cache any uncached product image blobs in background while online
    precacheProductImagesToIndexedDB(memoryProductsCache);

    // PURGE heavy arrays from localStorage to permanently prevent 5MB storage quota overflows
    try {
      localStorage.removeItem(STORAGE_KEYS.PRODUCTS);
      localStorage.removeItem(STORAGE_KEYS.SHOPS);
      localStorage.removeItem(STORAGE_KEYS.ORDERS);
      localStorage.removeItem(STORAGE_KEYS.CATEGORIES);
      localStorage.removeItem(STORAGE_KEYS.ROUTES);
      localStorage.removeItem(STORAGE_KEYS.SUPPLIERS);
      localStorage.removeItem(STORAGE_KEYS.COLLECTIONS);
      localStorage.removeItem(STORAGE_KEYS.DAILY_EXPENSES);
      localStorage.removeItem('dsr_local_snapshots_v1');
    } catch {}

    isStorageHydrated = true;

    return {
      products: memoryProductsCache,
      shops: memoryShopsCache,
      orders: memoryOrdersCache,
      categories: memoryCategoriesCache,
      routes: memoryRoutesCache,
      suppliers: memorySuppliersCache,
      dueCollections: memoryDueCollectionsCache,
      dailyExpenses: memoryDailyExpensesCache,
    };
  } catch (err) {
    console.warn('initializeStorageFromIndexedDB error:', err);
    isStorageHydrated = true;
    return {
      products: memoryProductsCache || [],
      shops: memoryShopsCache || [],
      orders: memoryOrdersCache || [],
      categories: memoryCategoriesCache || [],
      routes: memoryRoutesCache || [],
      suppliers: memorySuppliersCache || [],
      dueCollections: memoryDueCollectionsCache || [],
      dailyExpenses: memoryDailyExpensesCache || [],
    };
  }
}

// Storage Helpers
export function getProducts(): Product[] {
  if (memoryProductsCache) {
    return memoryProductsCache;
  }
  // Fallback to legacy localStorage if memory cache not yet populated
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
    if (raw) {
      const parsed: Product[] = JSON.parse(raw);
      const deletedIds = getDeletedProductIds();
      const clean = parsed.filter((p) => !deletedIds.has(p.id));
      memoryProductsCache = clean;
      return clean;
    }
  } catch {}
  return [];
}

export function saveProducts(products: Product[]) {
  const deletedIds = getDeletedProductIds();
  const prevById = new Map<string, Product>((memoryProductsCache || []).map((p) => [p.id, p]));
  const clean = products
    .filter((p) => p && !deletedIds.has(p.id))
    .map((p) => {
      const prev = prevById.get(p.id);
      const incomingImageUrl =
        typeof p.imageUrl === 'string' && !p.imageUrl.startsWith('blob:') ? p.imageUrl.trim() : '';
      const prevImageUrl =
        prev && typeof prev.imageUrl === 'string' && !prev.imageUrl.startsWith('blob:')
          ? prev.imageUrl.trim()
          : '';

      const wasCleared = prev !== undefined && prevImageUrl !== '' && incomingImageUrl === '';
      const wasChanged = prev !== undefined && incomingImageUrl !== prevImageUrl;

      const persistentImageUrl =
        incomingImageUrl || (typeof p.imageUrl === 'string' && p.imageUrl.startsWith('blob:') ? prevImageUrl : '');

      let cachedBlobUrl: string | undefined;
      if (wasCleared || persistentImageUrl === '') {
        invalidateCachedOfflineObjectUrl(p.id);
        if (isIndexedDBSupported()) {
          deleteItemFromIndexedDB('productImages', p.id).catch(() => {});
        }
      } else if (wasChanged) {
        invalidateCachedOfflineObjectUrl(p.id);
        const liveMemBlob = getCachedOfflineObjectUrl(p.id);
        const cachedSource = getCachedImageSourceUrl(p.id);
        if (liveMemBlob && cachedSource === persistentImageUrl) {
          cachedBlobUrl = liveMemBlob;
        }
      } else {
        const liveMemBlob = getCachedOfflineObjectUrl(p.id);
        const cachedSource = getCachedImageSourceUrl(p.id);
        if (liveMemBlob && (!cachedSource || cachedSource === persistentImageUrl)) {
          cachedBlobUrl = liveMemBlob;
        } else if (prev?._offlineBlobUrl && !persistentImageUrl.startsWith('data:')) {
          cachedBlobUrl = prev._offlineBlobUrl;
        }
      }

      if (persistentImageUrl.startsWith('data:') && isIndexedDBSupported()) {
        saveProductImageToIndexedDB(p.id, persistentImageUrl).catch(() => {});
      }

      const { _offlineBlobUrl: _discarded, ...rest } = p;
      return {
        ...rest,
        imageUrl: persistentImageUrl,
        ...(cachedBlobUrl ? { _offlineBlobUrl: cachedBlobUrl } : {}),
      };
    });

  memoryProductsCache = clean;

  // Persist directly to IndexedDB (virtually unlimited capacity, zero 5MB limit)
  if (isIndexedDBSupported()) {
    const cleanForIdb = clean.map(({ _offlineBlobUrl, ...rest }) => rest);
    saveItemsToIndexedDB('products', cleanForIdb).catch(() => {});
    precacheProductImagesToIndexedDB(clean);
  }
}

export function addOrUpdateProduct(product: Product): Product {
  try {
    const rawDel = localStorage.getItem(STORAGE_KEYS.DELETED_PRODUCTS);
    if (rawDel) {
      const list: string[] = JSON.parse(rawDel).filter((id: string) => id !== product.id);
      localStorage.setItem(STORAGE_KEYS.DELETED_PRODUCTS, JSON.stringify(list));
    }
  } catch {
    // ignore
  }
  const products = getProducts();
  const idx = products.findIndex((p) => p.id === product.id);
  if (idx >= 0) {
    products[idx] = product;
  } else {
    products.unshift(product);
  }
  saveProducts(products);
  return product;
}

export function deleteProduct(productId: string) {
  addDeletedProductId(productId);
  const products = getProducts();
  const filtered = products.filter((p) => p.id !== productId);
  saveProducts(filtered);
  if (isIndexedDBSupported()) {
    deleteItemFromIndexedDB('productImages', productId).catch(() => {});
  }
}

// Categories Management
export function getCategories(): Category[] {
  if (memoryCategoriesCache) {
    return memoryCategoriesCache;
  }
  return DEFAULT_CATEGORIES;
}

export function saveCategories(categories: Category[]) {
  const deletedIds = getDeletedCategoryIds();
  const clean = categories.filter((c) => !deletedIds.has(c.id));
  memoryCategoriesCache = clean;
  if (isIndexedDBSupported()) {
    saveItemsToIndexedDB('categories', clean).catch(() => {});
  }
}

export function addOrUpdateCategory(category: Category): Category {
  try {
    const rawDel = localStorage.getItem(STORAGE_KEYS.DELETED_CATEGORIES);
    if (rawDel) {
      const list: string[] = JSON.parse(rawDel).filter((id: string) => id !== category.id);
      localStorage.setItem(STORAGE_KEYS.DELETED_CATEGORIES, JSON.stringify(list));
    }
  } catch {
    // ignore
  }
  const categories = getCategories();
  const idx = categories.findIndex(
    (c) =>
      c.id === category.id ||
      (c.banglaName && category.banglaName && c.banglaName.trim() === category.banglaName.trim())
  );
  let finalCategory = { ...category, updatedAt: new Date().toISOString() };
  if (idx >= 0) {
    finalCategory = { ...categories[idx], ...category, id: categories[idx].id, updatedAt: new Date().toISOString() };
    categories[idx] = finalCategory;
  } else {
    categories.push(finalCategory);
  }
  saveCategories(categories);
  return finalCategory;
}

export function deleteCategory(categoryId: string) {
  addDeletedCategoryId(categoryId);
  const categories = getCategories();
  const filtered = categories.filter((c) => c.id !== categoryId);
  saveCategories(filtered);
}

// Suppliers Management
export const DEFAULT_SUPPLIERS: Supplier[] = [];

const DEMO_SUPPLIER_IDS = new Set([
  'sup-square',
  'sup-pran',
  'sup-unilever',
  'sup-fresh',
  'sup-akij',
  'sup-bashundhara',
  'sup-city',
]);

export function getSuppliers(): Supplier[] {
  if (memorySuppliersCache) {
    return memorySuppliersCache;
  }
  return [];
}

export function saveSuppliers(suppliers: Supplier[]) {
  const deletedIds = getDeletedSupplierIds();
  const clean = suppliers.filter((s) => !deletedIds.has(s.id));
  memorySuppliersCache = clean;
  if (isIndexedDBSupported()) {
    saveItemsToIndexedDB('suppliers', clean).catch(() => {});
  }
}

export function addOrUpdateSupplier(supplier: Supplier): Supplier {
  try {
    const rawDel = localStorage.getItem(STORAGE_KEYS.DELETED_SUPPLIERS);
    if (rawDel) {
      const list: string[] = JSON.parse(rawDel).filter((id: string) => id !== supplier.id);
      localStorage.setItem(STORAGE_KEYS.DELETED_SUPPLIERS, JSON.stringify(list));
    }
  } catch {
    // ignore
  }
  const suppliers = getSuppliers();
  const idx = suppliers.findIndex(
    (s) =>
      s.id === supplier.id ||
      (s.banglaName && supplier.banglaName && s.banglaName.trim() === supplier.banglaName.trim())
  );
  let finalSupplier = supplier;
  if (idx >= 0) {
    finalSupplier = { ...suppliers[idx], ...supplier, id: suppliers[idx].id };
    suppliers[idx] = finalSupplier;
  } else {
    suppliers.push(finalSupplier);
  }
  saveSuppliers(suppliers);
  return finalSupplier;
}

export function deleteSupplier(supplierId: string) {
  addDeletedSupplierId(supplierId);
  const suppliers = getSuppliers();
  const filtered = suppliers.filter((s) => s.id !== supplierId);
  saveSuppliers(filtered);
}

const STARTER_ROUTE_IDS = new Set([
  'rt-palashbari',
  'rt-gaibandha',
  'rt-tulsighat',
  'rt-hasnerpara',
  'rt-gobindaganj',
]);

function normalizeRouteMatchKey(r: Route): string {
  const raw = (r.banglaName || r.name || '').trim().toLowerCase();
  if (!raw) return r.id || '';
  if (raw === 'palashbari' || raw === 'polashbari' || raw === 'পলাশবাড়ী' || raw === 'পলাশবাড়ী') {
    return 'পলাশবাড়ী';
  }
  if (raw === 'gaibandha sadar' || raw === 'গাইবান্ধা সদর') {
    return 'গাইবান্ধা সদর';
  }
  return raw;
}

export function deduplicateRoutes(routes: Route[]): Route[] {
  const valid = (routes || []).filter((r) => r && r.id);
  const map = new Map<string, Route>();
  for (const r of valid) {
    const key = normalizeRouteMatchKey(r);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, r);
      continue;
    }
    const existingUpdated = new Date((existing as any).updatedAt || existing.createdAt || 0).getTime() || 0;
    const nextUpdated = new Date((r as any).updatedAt || r.createdAt || 0).getTime() || 0;
    // Prefer canonical earlier-created ID while keeping the newer description/metadata
    const existingCreated = new Date(existing.createdAt || 0).getTime() || Number.MAX_SAFE_INTEGER;
    const nextCreated = new Date(r.createdAt || 0).getTime() || Number.MAX_SAFE_INTEGER;
    const canonical = nextCreated < existingCreated ? r : existing;
    const fresher = nextUpdated >= existingUpdated ? r : existing;
    map.set(key, {
      ...canonical,
      ...fresher,
      id: canonical.id,
      description: fresher.description || canonical.description || '',
    });
  }
  return Array.from(map.values());
}

// Routes Management
export function getRoutes(): Route[] {
  if (memoryRoutesCache) {
    return deduplicateRoutes(memoryRoutesCache);
  }
  return DEFAULT_ROUTES;
}

export function saveRoutes(routes: Route[]) {
  const deletedIds = getDeletedRouteIds();
  const clean = deduplicateRoutes(routes.filter((r) => r && !deletedIds.has(r.id)));
  memoryRoutesCache = clean;
  if (isIndexedDBSupported()) {
    saveItemsToIndexedDB('routes', clean).catch(() => {});
  }
}

export function addOrUpdateRoute(route: Route): Route {
  try {
    const rawDel = localStorage.getItem(STORAGE_KEYS.DELETED_ROUTES);
    if (rawDel) {
      const list: string[] = JSON.parse(rawDel).filter((id: string) => id !== route.id);
      localStorage.setItem(STORAGE_KEYS.DELETED_ROUTES, JSON.stringify(list));
    }
  } catch {
    // ignore
  }
  const routes = getRoutes();
  const byIdIdx = routes.findIndex((r) => r.id === route.id);
  const normalizedBangla = (route.banglaName || '').trim().toLowerCase();
  const normalizedName = (route.name || '').trim().toLowerCase();
  const byNameIdx =
    byIdIdx >= 0
      ? byIdIdx
      : routes.findIndex((r) => {
          const rBangla = (r.banglaName || '').trim().toLowerCase();
          const rName = (r.name || '').trim().toLowerCase();
          return (
            (normalizedBangla && (rBangla === normalizedBangla || rName === normalizedBangla)) ||
            (normalizedName && (rName === normalizedName || rBangla === normalizedName))
          );
        });

  let finalRoute = { ...route, updatedAt: new Date().toISOString() };
  if (byNameIdx >= 0) {
    finalRoute = { ...routes[byNameIdx], ...route, id: routes[byNameIdx].id, updatedAt: new Date().toISOString() };
    routes[byNameIdx] = finalRoute;
  } else {
    routes.push(finalRoute);
  }
  saveRoutes(routes);
  return finalRoute;
}

export function deleteRoute(routeId: string) {
  addDeletedRouteId(routeId);
  const routes = getRoutes();
  const filtered = routes.filter((r) => r.id !== routeId);
  saveRoutes(filtered);
}

function deduplicateAuthorizedEmailsLocal(list: AuthorizedUserEmail[]): AuthorizedUserEmail[] {
  const mockEmails = new Set(['sr.karim@munsistore.com', 'dsr.habib@munsistore.com']);
  const map = new Map<string, AuthorizedUserEmail>();
  for (const item of list || []) {
    const emailKey = (item?.email || '').toLowerCase().trim();
    if (!emailKey || mockEmails.has(emailKey)) continue;
    const slugId = emailKey.replace(/[@.]/g, '_');
    const existing = map.get(emailKey);
    if (!existing) {
      map.set(emailKey, { ...item, email: emailKey, id: slugId });
      continue;
    }
    const itemHasSlug = item.id === slugId;
    const existingHasSlug = existing.id === slugId;
    const itemNonCustomer = item.role && item.role !== 'customer';
    const existingNonCustomer = existing.role && existing.role !== 'customer';
    const itemTime = new Date((item as any).updatedAt || item.addedAt || (item as any).createdAt || 0).getTime();
    const existingTime = new Date((existing as any).updatedAt || existing.addedAt || (existing as any).createdAt || 0).getTime();
    const shouldReplace =
      (itemNonCustomer && !existingNonCustomer) ||
      (itemNonCustomer === existingNonCustomer && itemHasSlug && !existingHasSlug) ||
      (itemNonCustomer === existingNonCustomer && itemHasSlug === existingHasSlug && itemTime >= existingTime);
    if (shouldReplace) {
      map.set(emailKey, { ...existing, ...item, email: emailKey, id: slugId });
    }
  }
  return Array.from(map.values());
}

// Authorized Staff Emails Management
export function getAuthorizedEmails(): AuthorizedUserEmail[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AUTHORIZED_EMAILS);
    if (!raw) {
      localStorage.setItem(STORAGE_KEYS.AUTHORIZED_EMAILS, JSON.stringify(DEFAULT_AUTHORIZED_EMAILS));
      return DEFAULT_AUTHORIZED_EMAILS;
    }
    return deduplicateAuthorizedEmailsLocal(JSON.parse(raw));
  } catch {
    return DEFAULT_AUTHORIZED_EMAILS;
  }
}

export function saveAuthorizedEmails(emails: AuthorizedUserEmail[]) {
  const clean = deduplicateAuthorizedEmailsLocal(emails);
  safeSetLocalStorage(STORAGE_KEYS.AUTHORIZED_EMAILS, JSON.stringify(clean));
}

export function addOrUpdateAuthorizedEmail(emailData: AuthorizedUserEmail): AuthorizedUserEmail {
  const list = getAuthorizedEmails();
  const idx = list.findIndex((e) => e.email.toLowerCase() === emailData.email.toLowerCase());
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...emailData };
  } else {
    list.unshift(emailData);
  }
  saveAuthorizedEmails(list);
  return emailData;
}

export function deleteAuthorizedEmail(id: string) {
  const list = getAuthorizedEmails();
  const filtered = list.filter((e) => e.id !== id && e.email !== id);
  saveAuthorizedEmails(filtered);
}

export function adjustStock(productId: string, quantityDelta: number) {
  const products = getProducts();
  const product = products.find((p) => p.id === productId);
  if (product) {
    product.stock = Math.max(0, product.stock + quantityDelta);
    saveProducts(products);
  }
}

export function getShops(): Shop[] {
  if (memoryShopsCache) {
    return memoryShopsCache;
  }
  return [];
}

export function saveShops(shops: Shop[]) {
  const deletedIds = getDeletedShopIds();
  const clean = shops.filter((s) => !deletedIds.has(s.id));
  memoryShopsCache = clean;

  // Persist safely in IndexedDB (virtually unlimited capacity)
  if (isIndexedDBSupported()) {
    saveItemsToIndexedDB('shops', clean).catch(() => {});
  }
}

export function addOrUpdateShop(shop: Shop): Shop {
  try {
    const rawDel = localStorage.getItem(STORAGE_KEYS.DELETED_SHOPS);
    if (rawDel) {
      const list: string[] = JSON.parse(rawDel).filter((id: string) => id !== shop.id);
      localStorage.setItem(STORAGE_KEYS.DELETED_SHOPS, JSON.stringify(list));
    }
  } catch {
    // ignore
  }
  const stampedShop: Shop = {
    ...shop,
    updatedAt: shop.updatedAt || new Date().toISOString(),
  };
  const shops = getShops();
  const idx = shops.findIndex((s) => s.id === stampedShop.id);
  if (idx >= 0) {
    shops[idx] = stampedShop;
  } else {
    shops.unshift(stampedShop);
  }
  saveShops(shops);
  return stampedShop;
}

export function getLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toLocalDateISO(dateInput?: string | Date | number | null): string {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  }
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  return getLocalDateISO(d);
}

export function openExternalLinkSafe(url: string): void {
  if (typeof document === 'undefined' || !url) return;
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function normalizeBanglaDigits(input: string | number | undefined | null): string {
  if (input === undefined || input === null) return '';
  return String(input).replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d).toString());
}

export function parseBanglaNumber(input: string | number | undefined | null, fallback = 0): number {
  if (typeof input === 'number') return isNaN(input) ? fallback : input;
  const normalized = normalizeBanglaDigits(input).replace(/[^0-9.-]/g, '');
  if (!normalized) return fallback;
  const parsed = parseFloat(normalized);
  return isNaN(parsed) ? fallback : parsed;
}

export function deleteShop(shopId: string) {
  addDeletedShopId(shopId);
  const shops = getShops();
  const filtered = shops.filter((s) => s.id !== shopId);
  saveShops(filtered);
  if (isIndexedDBSupported()) {
    deleteItemFromIndexedDB('shops', shopId).catch(() => {});
  }
}

export function updateShopDue(shopId: string, dueDelta: number): Shop | null {
  const shops = getShops();
  const shop = shops.find((s) => s.id === shopId);
  if (shop) {
    const currentDue = Number(shop.previousDue) || 0;
    const isOffline = typeof navigator !== 'undefined' ? !navigator.onLine : false;
    shop.previousDue = Math.max(0, currentDue + dueDelta);
    shop.lastVisitDate = getLocalDateISO();
    shop.updatedAt = new Date().toISOString();
    (shop as any)._isOfflinePending = isOffline;
    saveShops(shops);
    return shop;
  }
  return null;
}

export function getOrders(): Order[] {
  if (memoryOrdersCache) {
    return memoryOrdersCache;
  }
  return [];
}

export function saveOrders(orders: Order[]) {
  const deletedIds = getDeletedOrderIds();
  const clean = orders.filter((o) => !deletedIds.has(o.id));
  memoryOrdersCache = clean;

  // Persist safely in IndexedDB (full orders history with unlimited capacity)
  if (isIndexedDBSupported()) {
    saveItemsToIndexedDB('orders', clean).catch(() => {});
  }
}

export function deleteOrder(orderId: string) {
  addDeletedOrderId(orderId);
  const orders = getOrders().filter((o) => o.id !== orderId);
  memoryOrdersCache = orders;
  if (isIndexedDBSupported()) {
    deleteItemFromIndexedDB('orders', orderId).catch(() => {});
    saveItemsToIndexedDB('orders', orders).catch(() => {});
  }
}

export function getNextMemoNumber(): string {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LAST_MEMO_NUM);
    const num = raw ? parseInt(raw, 10) + 1 : 103;
    localStorage.setItem(STORAGE_KEYS.LAST_MEMO_NUM, num.toString());
    const year = new Date().getFullYear();
    return `MEMO-${year}-${num.toString().padStart(4, '0')}`;
  } catch {
    return `MEMO-${Date.now().toString().slice(-6)}`;
  }
}

export function createOrder(orderData: Omit<Order, 'id' | 'memoNumber' | 'syncedWithSheets' | 'orderDate'>): Order {
  const id = `ord-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const memoNumber = getNextMemoNumber();
  const orderDate = new Date().toISOString();

  const newOrder: Order = {
    ...orderData,
    id,
    memoNumber,
    syncedWithSheets: false,
    orderDate,
  };

  newOrder.items.forEach((item) => {
    adjustStock(item.productId, -item.quantity);
  });

  if (newOrder.dueAmount > 0) {
    updateShopDue(newOrder.shopId, newOrder.dueAmount);
  }

  const orders = getOrders();
  orders.unshift(newOrder);
  saveOrders(orders);

  return newOrder;
}

export function updateOrderStatus(orderId: string, status: Order['deliveryStatus']): Order | null {
  const orders = getOrders();
  const order = orders.find((o) => o.id === orderId);
  if (order) {
    order.deliveryStatus = status;
    saveOrders(orders);
    return order;
  }
  return null;
}

export function getPendingSyncOrders(): Order[] {
  const orders = getOrders();
  return orders.filter((o) => !o.syncedWithSheets);
}

export function markOrdersAsSynced(orderIds: string[]) {
  const orders = getOrders();
  const now = new Date().toISOString();
  orders.forEach((o) => {
    if (orderIds.includes(o.id)) {
      o.syncedWithSheets = true;
      o.syncedAt = now;
    }
  });
  saveOrders(orders);
}

// Due collection records
export function getDueCollections(): DueCollectionRecord[] {
  if (memoryDueCollectionsCache) {
    return memoryDueCollectionsCache;
  }
  return [];
}

export function recordDuePayment(shopId: string, amount: number, paymentMethod: any, notes?: string): DueCollectionRecord {
  const updatedShop = updateShopDue(shopId, -amount);
  const shops = getShops();
  const shop = updatedShop || shops.find((s) => s.id === shopId);
  const shopName = shop ? shop.name : 'Unknown Shop';
  const remainingDueAfter = shop ? Math.max(0, Number(shop.previousDue) || 0) : 0;

  const nowIso = new Date().toISOString();
  const record: DueCollectionRecord = {
    id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    shopId,
    shopName,
    amount,
    date: nowIso,
    updatedAt: nowIso,
    paymentMethod,
    remainingDueAfter,
    notes,
  };
  unblockDeletedEntityId('dueCollections', record.id);

  const collections = getDueCollections();
  collections.unshift(record);
  saveDueCollections(collections);

  return record;
}

// Daily Metrics
export function calculateDailyMetrics(): DailyMetrics {
  const orders = getOrders();
  const products = getProducts();
  const todayStr = getLocalDateISO();

  const todayOrders = orders.filter(
    (o) => o.deliveryStatus !== 'CANCELLED' && toLocalDateISO(o.orderDate) === todayStr
  );
  const uniqueShops = new Set(todayOrders.map((o) => o.shopId)).size;

  const totalSalesToday = todayOrders.reduce(
    (sum, o) => sum + Math.max(0, (Number(o.netTotal) || 0) - (Number(o.returnAmount) || 0)),
    0
  );
  const cashCollectedToday = todayOrders.reduce((sum, o) => sum + (Number(o.paidAmount) || 0), 0);
  const dueToday = todayOrders.reduce((sum, o) => sum + (Number(o.dueAmount) || 0), 0);

  const lowStockCount = products.filter((p) => p.stock <= p.minStockAlert).length;
  const pendingSyncCount = orders.filter((o) => !o.syncedWithSheets).length;

  return {
    totalOrdersToday: todayOrders.length,
    totalSalesToday,
    cashCollectedToday,
    dueToday,
    uniqueShopsVisited: uniqueShops,
    lowStockCount,
    pendingSyncCount,
  };
}

export function initializeDefaultData() {
  getProducts();
  getShops();
  getOrders();
}

export function saveOrder(order: Order): Order {
  // Ensure order ID is not blocked in deleted set
  try {
    const rawDel = localStorage.getItem(STORAGE_KEYS.DELETED_ORDERS);
    if (rawDel) {
      const list: string[] = JSON.parse(rawDel).filter((id: string) => id !== order.id);
      localStorage.setItem(STORAGE_KEYS.DELETED_ORDERS, JSON.stringify(list));
    }
  } catch {}

  const orders = getOrders();
  const idx = orders.findIndex((o) => o.id === order.id);
  if (idx >= 0) {
    orders[idx] = order;
  } else {
    orders.unshift(order);
  }
  saveOrders(orders);
  if (isIndexedDBSupported()) {
    saveSingleItemToIndexedDB('orders', order).catch(() => {});
  }
  return order;
}

export function saveShop(shop: Shop): Shop {
  return addOrUpdateShop(shop);
}

export function saveProduct(product: Product): Product {
  return addOrUpdateProduct(product);
}

export function adjustProductStock(productId: string, quantityDelta: number) {
  adjustStock(productId, quantityDelta);
}

export function getUserProfile() {
  try {
    const raw = localStorage.getItem('munsi_user_profile');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveUserProfile(user: any) {
  if (!user) {
    localStorage.removeItem('munsi_user_profile');
  } else {
    localStorage.setItem('munsi_user_profile', JSON.stringify(user));
  }
}

// Clear all default demo/mock products, categories, routes, shops and orders permanently
export function clearAllMockDataLocal() {
  markInitialSeedDone();

  DEMO_PRODUCT_IDS.forEach((id) => addDeletedProductId(id));
  DEMO_CATEGORY_IDS.forEach((id) => addDeletedCategoryId(id));
  DEMO_ROUTE_IDS.forEach((id) => addDeletedRouteId(id));

  const mockShopIds = ['shop-1', 'shop-2', 'shop-3', 'shop-4', 'shop-5', 'shop-6'];
  mockShopIds.forEach((id) => addDeletedShopId(id));

  const mockOrderIds = ['ord-101', 'ord-102'];
  mockOrderIds.forEach((id) => addDeletedOrderId(id));

  const cleanProducts = getProducts().filter((p) => !DEMO_PRODUCT_IDS.includes(p.id));
  saveProducts(cleanProducts);

  const cleanCategories = getCategories().filter((c) => !DEMO_CATEGORY_IDS.includes(c.id));
  saveCategories(cleanCategories);

  const cleanRoutes = getRoutes().filter((r) => !DEMO_ROUTE_IDS.includes(r.id));
  saveRoutes(cleanRoutes);

  const cleanShops = getShops().filter((s) => !mockShopIds.includes(s.id));
  saveShops(cleanShops);

  const cleanOrders = getOrders().filter((o) => !mockOrderIds.includes(o.id));
  saveOrders(cleanOrders);
}

export function resetToDemoData() {
  localStorage.removeItem(STORAGE_KEYS.DELETED_PRODUCTS);
  localStorage.removeItem(STORAGE_KEYS.DELETED_SHOPS);
  localStorage.removeItem(STORAGE_KEYS.DELETED_ORDERS);
  localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(DEFAULT_PRODUCTS));
  localStorage.setItem(STORAGE_KEYS.SHOPS, JSON.stringify(DEFAULT_SHOPS));
  localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify([]));
  localStorage.removeItem(STORAGE_KEYS.COLLECTIONS);
}

// Customer Saved Delivery Address Management
export function getCustomerDeliveryAddress(): CustomerDeliveryAddress | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CUSTOMER_DELIVERY_ADDRESS);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn('Failed to parse customer delivery address from localStorage:', err);
    return null;
  }
}

export function saveCustomerDeliveryAddress(address: CustomerDeliveryAddress): void {
  try {
    const dataWithTime = {
      ...address,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEYS.CUSTOMER_DELIVERY_ADDRESS, JSON.stringify(dataWithTime));
  } catch (err) {
    console.error('Failed to save customer delivery address to localStorage:', err);
  }
}

export function deleteCustomerDeliveryAddress(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.CUSTOMER_DELIVERY_ADDRESS);
  } catch (err) {
    console.error('Failed to remove customer delivery address from localStorage:', err);
  }
}

export function saveDueCollections(collections: DueCollectionRecord[]): void {
  const deletedIds = getDeletedDueCollectionIds();
  const clean = (collections || []).filter((c) => c && !deletedIds.has(c.id));
  memoryDueCollectionsCache = clean;
  if (isIndexedDBSupported()) {
    saveItemsToIndexedDB('dueCollections', clean).catch(() => {});
  }
}

export function getDailyExpenses(): DailyExpenseRecord[] {
  if (memoryDailyExpensesCache) {
    return memoryDailyExpensesCache;
  }
  return [];
}

export function saveDailyExpenses(expenses: DailyExpenseRecord[]): void {
  const deletedIds = getDeletedDailyExpenseIds();
  const clean = (expenses || []).filter((e) => e && !deletedIds.has(e.id));
  memoryDailyExpensesCache = clean;
  if (isIndexedDBSupported()) {
    saveItemsToIndexedDB('dailyExpenses', clean).catch(() => {});
  }
}

export function saveDailyExpense(expense: DailyExpenseRecord): DailyExpenseRecord {
  unblockDeletedEntityId('dailyExpenses', expense.id);
  const stamped: DailyExpenseRecord = {
    ...expense,
    updatedAt: (expense as any).updatedAt || new Date().toISOString(),
  };
  const list = getDailyExpenses();
  const idx = list.findIndex((x) => x.id === stamped.id);
  if (idx >= 0) {
    list[idx] = stamped;
  } else {
    list.unshift(stamped);
  }
  saveDailyExpenses(list);
  return stamped;
}

export function deleteDailyExpense(id: string): void {
  addDeletedDailyExpenseId(id);
  const list = getDailyExpenses().filter((x) => x.id !== id);
  saveDailyExpenses(list);
  if (isIndexedDBSupported()) {
    deleteItemFromIndexedDB('dailyExpenses', id).catch(() => {});
  }
}

export function deleteDueCollection(id: string): void {
  addDeletedDueCollectionId(id);
  const list = getDueCollections().filter((x) => x.id !== id);
  saveDueCollections(list);
  if (isIndexedDBSupported()) {
    deleteItemFromIndexedDB('dueCollections', id).catch(() => {});
  }
}

export function deleteDueCollectionsBatchLocal(ids: string[]): DueCollectionRecord[] {
  const idsSet = new Set(ids);
  ids.forEach((id) => addDeletedDueCollectionId(id));
  const current = getDueCollections();
  const remaining = current.filter((x) => !idsSet.has(x.id));
  saveDueCollections(remaining);
  if (isIndexedDBSupported()) {
    ids.forEach((id) => deleteItemFromIndexedDB('dueCollections', id).catch(() => {}));
  }
  return remaining;
}

// 1-Click Bulk Delete Local Helpers for Admin Panel
export function deleteAllProductsLocal(): string[] {
  const current = getProducts();
  const ids = current.map((p) => p.id);
  ids.forEach((id) => addDeletedProductId(id));
  DEMO_PRODUCT_IDS.forEach((id) => addDeletedProductId(id));
  saveProducts([]);
  if (isIndexedDBSupported()) {
    saveItemsToIndexedDB('productImages', []).catch(() => {});
  }
  try {
    localStorage.removeItem(STORAGE_KEYS.PRODUCTS);
  } catch {}
  return ids;
}

export function deleteAllShopsLocal(): string[] {
  const current = getShops();
  const ids = current.map((s) => s.id);
  ids.forEach((id) => addDeletedShopId(id));
  ['shop-1', 'shop-2', 'shop-3', 'shop-4', 'shop-5', 'shop-6'].forEach((id) => addDeletedShopId(id));
  saveShops([]);
  try {
    localStorage.removeItem(STORAGE_KEYS.SHOPS);
  } catch {}
  return ids;
}

export function deleteAllOrdersLocal(): string[] {
  const current = getOrders();
  const ids = current.map((o) => o.id);
  ids.forEach((id) => addDeletedOrderId(id));
  ['ord-101', 'ord-102'].forEach((id) => addDeletedOrderId(id));
  saveOrders([]);
  try {
    localStorage.removeItem(STORAGE_KEYS.ORDERS);
  } catch {}
  return ids;
}

export function deleteAllCategoriesLocal(): string[] {
  const current = getCategories();
  const ids = current.map((c) => c.id);
  ids.forEach((id) => addDeletedCategoryId(id));
  DEMO_CATEGORY_IDS.forEach((id) => addDeletedCategoryId(id));
  saveCategories([]);
  try {
    localStorage.removeItem(STORAGE_KEYS.CATEGORIES);
  } catch {}
  return ids;
}

export function deleteAllRoutesLocal(): string[] {
  const current = getRoutes();
  const ids = current.map((r) => r.id);
  ids.forEach((id) => addDeletedRouteId(id));
  DEMO_ROUTE_IDS.forEach((id) => addDeletedRouteId(id));
  saveRoutes([]);
  try {
    localStorage.removeItem(STORAGE_KEYS.ROUTES);
  } catch {}
  return ids;
}

export function deleteAllDailyExpensesLocal(): string[] {
  const current = getDailyExpenses();
  const ids = current.map((e) => e.id);
  ids.forEach((id) => addDeletedDailyExpenseId(id));
  saveDailyExpenses([]);
  try {
    localStorage.removeItem(STORAGE_KEYS.DAILY_EXPENSES);
  } catch {}
  return ids;
}

export function deleteAllDueCollectionsLocal(): string[] {
  const current = getDueCollections();
  const ids = current.map((c) => c.id);
  ids.forEach((id) => addDeletedDueCollectionId(id));
  saveDueCollections([]);
  try {
    localStorage.removeItem(STORAGE_KEYS.COLLECTIONS);
  } catch {}
  return ids;
}

export function resetAllShopDuesLocal(): Shop[] {
  const nowIso = new Date().toISOString();
  const isOffline = typeof navigator !== 'undefined' ? !navigator.onLine : false;
  const shops = getShops().map((s) => ({
    ...s,
    previousDue: 0,
    dueResetAt: nowIso,
    updatedAt: nowIso,
    _isOfflinePending: isOffline,
  }));
  saveShops(shops);
  return shops;
}

export function resetShopDueLocal(shopId: string): Shop[] {
  const nowIso = new Date().toISOString();
  const isOffline = typeof navigator !== 'undefined' ? !navigator.onLine : false;
  const shops = getShops().map((s) => {
    if (s.id === shopId) {
      return { ...s, previousDue: 0, dueResetAt: nowIso, updatedAt: nowIso, _isOfflinePending: isOffline };
    }
    return s;
  });
  saveShops(shops);
  return shops;
}

export function resetBatchShopDuesLocal(shopIds: string[]): Shop[] {
  const idSet = new Set(shopIds);
  const nowIso = new Date().toISOString();
  const isOffline = typeof navigator !== 'undefined' ? !navigator.onLine : false;
  const shops = getShops().map((s) => {
    if (idSet.has(s.id)) {
      return { ...s, previousDue: 0, dueResetAt: nowIso, updatedAt: nowIso, _isOfflinePending: isOffline };
    }
    return s;
  });
  saveShops(shops);
  return shops;
}

export function deleteAllStaffAuthorizedEmailsLocal(): string[] {
  const current = getAuthorizedEmails();
  const superAdmins = new Set(['faridahmed6682@gmail.com', 'foridahmed6682@gmail.com', 'ahmedmdforid39@gmail.com']);
  const removedEmails: string[] = [];
  const kept = current.filter((item) => {
    const emailClean = (item.email || '').toLowerCase().trim();
    if (superAdmins.has(emailClean)) return true;
    removedEmails.push(emailClean);
    return false;
  });
  saveAuthorizedEmails(kept);
  return removedEmails;
}

export function getStaffTargets(): StaffTargetConfig[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.STAFF_TARGETS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveStaffTargets(targets: StaffTargetConfig[]): void {
  safeSetLocalStorage(STORAGE_KEYS.STAFF_TARGETS, JSON.stringify(targets));
}

export function saveStaffTarget(target: StaffTargetConfig): StaffTargetConfig {
  const list = getStaffTargets();
  const key = target.email.toLowerCase().trim();
  const idx = list.findIndex((x) => x.email.toLowerCase().trim() === key || x.id === target.id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...target };
  } else {
    list.push(target);
  }
  saveStaffTargets(list);
  return target;
}


