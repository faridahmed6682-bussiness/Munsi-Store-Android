import React, { useState, useEffect, useCallback } from 'react';
import {
  initializeDefaultData,
  getProducts,
  getShops,
  getOrders,
  saveOrder,
  deleteOrder,
  updateOrderStatus,
  saveShop,
  saveProduct,
  deleteProduct,
  deleteShop,
  adjustProductStock,
  recordDuePayment,
  getPendingSyncOrders,
  markOrdersAsSynced,
  getUserProfile,
  saveUserProfile,
  initializeStorageFromIndexedDB,
  getCategories,
  addOrUpdateCategory,
  deleteCategory,
  getRoutes,
  addOrUpdateRoute as addOrUpdateRouteLocal,
  deleteRoute as deleteRouteLocal,
  getAuthorizedEmails,
  addOrUpdateAuthorizedEmail,
  deleteAuthorizedEmail,
  clearAllMockDataLocal,
  saveProducts,
  saveShops,
  saveOrders,
  saveCategories,
  getSuppliers,
  addOrUpdateSupplier,
  saveRoutes,
  saveAuthorizedEmails,
  getDeletedProductIds,
  getDeletedShopIds,
  getDeletedOrderIds,
  getDeletedCategoryIds,
  getDeletedRouteIds,
  getDeletedDueCollectionIds,
  getDeletedDailyExpenseIds,
  getDueCollections,
  saveDueCollections,
  getDailyExpenses,
  saveDailyExpenses,
  saveDailyExpense,
  deleteDailyExpense,
  deleteDueCollection,
  deleteDueCollectionsBatchLocal,
  deleteAllProductsLocal,
  deleteAllShopsLocal,
  deleteAllOrdersLocal,
  deleteAllCategoriesLocal,
  deleteAllRoutesLocal,
  deleteAllDailyExpensesLocal,
  deleteAllDueCollectionsLocal,
  resetAllShopDuesLocal,
  resetShopDueLocal,
  resetBatchShopDuesLocal,
  deleteAllStaffAuthorizedEmailsLocal,
  recordDiagnosticEvent,
  prepareDeletedIdsForRestore,
  getLocalDateISO
} from './lib/storage';
import {
  subscribeToCloudShops,
  subscribeToCloudProducts,
  subscribeToCloudOrders,
  subscribeToCloudCategories,
  subscribeToAuthorizedEmails,
  subscribeToCloudDueCollections,
  subscribeToCloudDailyExpenses,
  saveOrderToCloud,
  deleteOrderFromCloud,
  saveShopToCloud,
  deleteShopFromCloud,
  saveProductToCloud,
  deleteProductFromCloud,
  saveCategoryToCloud,
  deleteCategoryFromCloud,
  saveAuthorizedEmailToCloud,
  deleteAuthorizedEmailFromCloud,
  subscribeToCloudRoutes,
  saveRouteToCloud,
  deleteRouteFromCloud,
  saveDueCollectionToCloud,
  deleteDueCollectionFromCloud,
  deleteDueCollectionsBatchFromCloud,
  saveDailyExpenseToCloud,
  deleteDailyExpenseFromCloud,
  deleteAllProductsFromCloud,
  deleteAllShopsFromCloud,
  deleteAllOrdersFromCloud,
  deleteAllCategoriesFromCloud,
  deleteAllRoutesFromCloud,
  deleteAllDailyExpensesFromCloud,
  deleteAllDueCollectionsFromCloud,
  resetBatchShopDuesInCloud,
  deleteAllStaffAuthorizedEmailsFromCloud,
  seedInitialCloudDataIfEmpty,
  clearAllCloudMockData,
  subscribeToUserProfileDoc,
  isMainSuperAdmin,
  subscribeToCloudBusinessInfo,
  onAuthChanged,
  fetchUserProfile,
  resolveRoleByEmailAndUid,
  logout,
  fetchServerDatabaseMirror,
  pushBulkDataToServerMirror,
  readFirestoreCatalogDirect,
  readFirestoreDocDirect,
  writeFirestoreCatalogDirect,
  setRestoreCooldown,
  flushOfflinePendingActionsToFirebase,
  restoreBulkDataToFirestore,
  resetFirestoreQuotaCircuitBreakers,
  applyShopDueDeltaInCloud,
  applyProductStockDeltaInCloud,
  absorbMirrorTombstones,
  getCombinedDeletedIds
} from './lib/firebase';
import { getStoredGoogleToken } from './lib/firebaseAuth';
import {
  getBusinessInfo,
  saveBusinessInfoLocal
} from './lib/storage';
import { syncOrdersToGoogleSheets, backupAllDataToGoogleDrive } from './lib/sheetsService';
import {
  sendBackupToGmail,
  downloadOrdersCSV,
  downloadInventoryCSV,
  downloadShopsCSV,
  downloadJSONFile,
  generateFullBackupObject,
  FullBackupData,
  saveAutoBackupSnapshot,
  checkAndTriggerDailyAutoDownload
} from './lib/backupService';
import { Header } from './components/Header';
import { Navigation, NavTab } from './components/Navigation';
import { OrderBookingView } from './components/OrderBookingView';
import { CustomerStoreView } from './components/CustomerStoreView';
import { PushNotificationManager } from './components/PushNotificationManager';
import { OrdersListView } from './components/OrdersListView';
import { ShopsListView } from './components/ShopsListView';
import { InventoryView } from './components/InventoryView';
import { RouteMapView } from './components/RouteMapView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AdminDashboardView } from './components/AdminDashboardView';
import { MemoModal } from './components/MemoModal';
import { DeleteConfirmModal, DeletePermissionRequest } from './components/DeleteConfirmModal';
import {
  Product,
  Shop,
  Order,
  UserProfile,
  PaymentMethod,
  UserRole,
  DueCollectionRecord,
  DailyExpenseRecord,
  Category,
  Supplier,
  AuthorizedUserEmail,
  Route,
  BusinessInfo,
  ReturnedOrderItem
} from './types';
import { CheckCircle2, AlertCircle, ExternalLink, LogIn, Lock, AlertTriangle, RefreshCw, Trash2 } from 'lucide-react';
import { usePWAInstall } from './hooks/usePWAInstall';
import { notifyNewOrderPush } from './lib/pushService';
import {
  syncAppDataToIndexedDB,
  getItemsFromIndexedDB,
  isIndexedDBSupported,
  getAllProductImagesFromIndexedDB,
  saveProductImageToIndexedDB,
  getCachedOfflineObjectUrl,
  precacheProductImagesToIndexedDB,
  clearFailedImagePrecacheHistory,
} from './lib/indexedDb';
import { clearAllOfflineQueue, getPendingOfflineActions, isEntityPendingDelete } from './lib/offlineSyncQueue';
import { setMemoryOrdersCache } from './lib/storage';
import {
  smartLoadData,
  smartSaveOrder,
  smartDeleteOrder,
  setupNetworkSyncListeners,
  syncBulkOrdersToEngine,
} from './lib/twoWaySyncEngine';

const makeDeterministicId = (prefix: string, label: string): string => {
  const normalized = label.trim().toLowerCase().replace(/\s+/g, '-');
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = ((hash << 5) - hash + normalized.charCodeAt(i)) | 0;
  }
  const asciiSlug = normalized
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  return `${prefix}-${asciiSlug || 'bn'}-${Math.abs(hash).toString(36)}`;
};

export default function App() {
  // PWA Install Hook
  const { deferredPrompt, isInstalled: isAppInstalled, install: installPWA } = usePWAInstall();

  // Navigation
  const [activeTab, setActiveTab] = useState<NavTab>('order');
  const [targetOrderShopId, setTargetOrderShopId] = useState<string | undefined>(undefined);
  const [targetMapShopId, setTargetMapShopId] = useState<string | null>(null);
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState<boolean>(false);
  const [isPushSubscribed, setIsPushSubscribed] = useState<boolean>(
    () => typeof window !== 'undefined' && localStorage.getItem('munsi_push_subscribed') === 'true'
  );

  // Application Data State
  const [products, setProducts] = useState<Product[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => getSuppliers());
  const [routes, setRoutes] = useState<Route[]>([]);
  const [authorizedEmails, setAuthorizedEmails] = useState<AuthorizedUserEmail[]>([]);
  const [dueCollections, setDueCollections] = useState<DueCollectionRecord[]>([]);
  const [dailyExpenses, setDailyExpenses] = useState<DailyExpenseRecord[]>([]);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);

  // Network & Auth & RBAC
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [userProfile, setUserProfileState] = useState<UserProfile | null>(null);
  const [activeSimulatedRole, setActiveSimulatedRole] = useState<UserRole>('customer');
  const [businessInfo, setBusinessInfo] = useState<BusinessInfo>(getBusinessInfo());

  const isActualAdmin =
    !userProfile?.uid?.startsWith('usr_') &&
    (userProfile?.role === 'admin' ||
      isMainSuperAdmin(userProfile?.email) ||
      authorizedEmails.some(
        (a) =>
          a.email?.toLowerCase().trim() === userProfile?.email?.toLowerCase().trim() &&
          a.role === 'admin'
      ));

  // Sync state
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState<string | null>(
    localStorage.getItem('munsi_sheet_url')
  );
  const [lastDriveBackupLink, setLastDriveBackupLink] = useState<string | null>(null);

  // Toast / Notification
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);
  const toastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const idbHydratedRef = React.useRef(false);

  // Memo Modal
  const [selectedMemoOrder, setSelectedMemoOrder] = useState<Order | null>(null);
  const [isMemoOpen, setIsMemoOpen] = useState<boolean>(false);
  const [isMemoEditMode, setIsMemoEditMode] = useState<boolean>(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);

  // Global Delete Permission Modal State
  const [deletePermissionRequest, setDeletePermissionRequest] = useState<DeletePermissionRequest | null>(null);

  const requestDeletePermission = useCallback((req: Omit<DeletePermissionRequest, 'isOpen'>) => {
    setDeletePermissionRequest({
      ...req,
      isOpen: true,
    });
  }, []);

  // Cart count for badge
  const [cartCount, setCartCount] = useState<number>(0);

  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'info') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage({ text, type });
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 4000);
  };

  // Tab sync and role alignment
  useEffect(() => {
    if (activeTab === 'admin' && activeSimulatedRole !== 'admin') {
      setActiveSimulatedRole('admin');
    }
    if (activeSimulatedRole !== 'customer' && (activeTab === 'cart' || activeTab === 'account')) {
      setActiveTab('order');
    }
  }, [activeTab, activeSimulatedRole]);

  // Load and refresh state from local storage
  const reloadData = useCallback(() => {
    const prods = getProducts();
    const shps = getShops();
    const ords = getOrders();
    const cats = getCategories();
    const sups = getSuppliers();
    const rts = getRoutes();
    const auths = getAuthorizedEmails();
    const cols = getDueCollections();
    const exps = getDailyExpenses();
    const pending = getPendingSyncOrders();
    const user = getUserProfile();

    // Sync existing order items with latest product catalog suppliers
    let ordersNeedUpdate = false;
    const prodMap = new Map<string, Product>();
    const prodNameMap = new Map<string, Product>();
    prods.forEach((p) => {
      if (p.id) {
        prodMap.set(p.id, p);
        prodMap.set(p.id.toLowerCase(), p);
      }
      if (p.banglaName) prodNameMap.set(p.banglaName.trim().toLowerCase(), p);
      if (p.name) prodNameMap.set(p.name.trim().toLowerCase(), p);
    });

    const syncedOrds = ords.map((ord) => {
      let orderItemChanged = false;
      const updatedItems = ord.items.map((it) => {
        const matched =
          (it.productId ? prodMap.get(it.productId) : undefined) ||
          prodNameMap.get((it.productName || '').trim().toLowerCase()) ||
          (it.productId ? prodMap.get(it.productId.toLowerCase()) : undefined);

        if (matched) {
          const currentSup = matched.supplier || undefined;
          if (it.supplier !== currentSup) {
            orderItemChanged = true;
            return { ...it, supplier: currentSup };
          }
        }
        return it;
      });

      if (orderItemChanged) {
        ordersNeedUpdate = true;
        return { ...ord, items: updatedItems };
      }
      return ord;
    });

    const finalOrders = ordersNeedUpdate ? syncedOrds : ords;
    if (ordersNeedUpdate) {
      saveOrders(finalOrders);
    }

    setProducts(prods);
    setShops(shps);
    setOrders(finalOrders);
    setCategories(cats);
    setSuppliers(sups);
    setRoutes(rts);
    setAuthorizedEmails(auths);
    setDueCollections(cols);
    setDailyExpenses(exps);
    setPendingSyncCount(pending.length);
    setUserProfileState(user);
    if (user?.role) {
      setActiveSimulatedRole(user.role);
    } else {
      setActiveSimulatedRole('customer');
    }

    // Never clear-write IndexedDB before hydration reads it (offline wipe).
    if (!idbHydratedRef.current) return;
    syncAppDataToIndexedDB({
      products: prods,
      shops: shps,
      orders: finalOrders,
      categories: cats,
      suppliers: sups,
      routes: rts,
      dueCollections: cols,
      dailyExpenses: exps,
    });
  }, []);

  const handleAddSupplier = (sup: Supplier) => {
    const saved = addOrUpdateSupplier(sup);
    setSuppliers((prev) => {
      const idx = prev.findIndex((s) => s.id === saved.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = saved;
        return next;
      }
      return [...prev, saved];
    });
    showToast(`সাপ্লায়ার '${saved.banglaName || saved.name}' সফলভাবে সংরক্ষিত হয়েছে`, 'success');
  };

  // Initial load
  useEffect(() => {
    let isDisposed = false;
    let unsubscribeShops: (() => void) | undefined;
    let unsubscribeProducts: (() => void) | undefined;
    let unsubscribeOrders: (() => void) | undefined;
    let unsubscribeCategories: (() => void) | undefined;
    let unsubscribeRoutes: (() => void) | undefined;
    let unsubscribeAuthEmails: (() => void) | undefined;
    let unsubscribeBizInfo: (() => void) | undefined;
    let unsubscribeDueCollections: (() => void) | undefined;
    let unsubscribeDailyExpenses: (() => void) | undefined;

    // 1. Initial RAM load (if already hydrated)
    reloadData();

    const mergeIncomingEngineOrders = (freshOrders: Order[]) => {
      if (!Array.isArray(freshOrders) || freshOrders.length === 0) return;
      const deletedIds = getDeletedOrderIds();
      const existingOrders = getOrders();
      const map = new Map<string, Order>();

      existingOrders.forEach((o) => {
        if (o && o.id && !deletedIds.has(o.id) && !isEntityPendingDelete(o.id)) {
          map.set(o.id, o);
        }
      });

      freshOrders.forEach((incoming) => {
        if (!incoming || !incoming.id) return;
        if (deletedIds.has(incoming.id) || isEntityPendingDelete(incoming.id)) return;
        const local = map.get(incoming.id);
        if (!local) {
          map.set(incoming.id, incoming);
          return;
        }
        const isLocalPending = (local as any)._isOfflinePending === true;
        const localTime = Number((local as any).updatedAtMs || (local.updatedAt ? new Date(local.updatedAt).getTime() : 0));
        const incomingTime = Number((incoming as any).updatedAtMs || (incoming.updatedAt ? new Date(incoming.updatedAt).getTime() : 0));
        if (!isLocalPending && incomingTime > localTime) {
          map.set(incoming.id, incoming);
        }
      });

      const merged = Array.from(map.values()).sort(
        (a, b) => new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime()
      );
      saveOrders(merged);
      setOrders(merged);
    };

    // Background interval: Reconcile / flush any pending offline actions every 40 seconds
    const autoSyncInterval = setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        const pending = getPendingOfflineActions();
        if (pending.length > 0) {
          flushOfflinePendingActionsToFirebase().then((count) => {
            if (count > 0) {
              reloadData();
            }
          }).catch(() => {});
        }
      }
    }, 40000);

    const cleanupNetworkSync = setupNetworkSyncListeners((freshOrders) => {
      mergeIncomingEngineOrders(freshOrders);
    });

    const handleOnline = async () => {
      setIsOnline(true);
      showToast('ইন্টারনেট সংযোগ পাওয়া গেছে। ফায়ারবেস ক্লাউড সিঙ্ক চালু হয়েছে।', 'success');
      try {
        clearFailedImagePrecacheHistory();
        precacheProductImagesToIndexedDB(getProducts());
        const synced = await flushOfflinePendingActionsToFirebase();
        if (synced > 0) {
          showToast(`ইন্টারনেট সংযোগ ফিরে এসেছে: ${synced}টি অফলাইন অ্যাকশন ফায়ারবেজে সিঙ্ক হয়েছে!`, 'success');
        }
      } catch (err) {
        console.warn('Offline flush error on reconnect:', err);
      }
      reloadData();
    };
    const handleOffline = () => {
      setIsOnline(false);
      showToast('ইন্টারনেট সংযোগ বিচ্ছিন্ন। অফলাইন মোডে দ্রুত অর্ডার কাটা চালু আছে।', 'info');
    };

    const handleGlobalRuntimeError = (event: ErrorEvent) => {
      const msg = event?.message || String(event?.error || 'অজানা রানটাইম এরর');
      // Ignore benign browser/cross-origin errors, harmless extension errors, or resize observers
      if (
        !msg ||
        msg === 'Script error.' ||
        msg.includes('Script error') ||
        (event?.lineno === 0 && (!event?.error || !event?.filename)) ||
        msg.includes('ResizeObserver') ||
        msg.includes('WebSocket') ||
        msg.includes('_leaflet_pos') ||
        msg.includes('_leaflet_id') ||
        msg.includes('leaflet') ||
        msg.includes('ChunkLoadError') ||
        msg.includes('Loading chunk')
      ) return;
      recordDiagnosticEvent({
        source: 'client',
        severity: 'error',
        category: msg.toLowerCase().includes('quota') ? 'storage_overflow' : 'runtime_crash',
        titleBn: 'ব্রাউজার রানটাইম ক্র্যাশ / জাভাস্ক্রিপ্ট এরর শনাক্ত',
        detailsBn: `অ্যাপ চলার সময় একটি অপ্রত্যাশিত ত্রুটি ঘটেছে: ${msg}`,
        technicalDetails: `${msg} (${event?.filename || 'unknown'}:${event?.lineno || 0}:${event?.colno || 0})`,
      });
    };

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event?.reason;
      const msg = reason?.message || String(reason || '');
      if (
        !msg ||
        msg.includes('WebSocket') ||
        msg.includes('AbortError') ||
        msg.includes('_leaflet_pos') ||
        msg.includes('_leaflet_id')
      ) return;
      const isQuota = msg.includes('429') || msg.includes('resource-exhausted') || msg.includes('Quota');
      recordDiagnosticEvent({
        source: 'client',
        severity: isQuota ? 'warning' : 'error',
        category: isQuota ? 'quota_429' : 'network_sync',
        titleBn: isQuota
          ? 'ফায়ারবেজ ফ্রি কোটা লিমিট (429) — অটো রিকভারি মোড সক্রিয়'
          : 'ব্যাকগ্রাউন্ড নেটওয়ার্ক / ডাটা সিঙ্ক ত্রুটি',
        detailsBn: isQuota
          ? 'ফায়ারবেজের ডেইলি ফ্রি Read কোটা পূর্ণ হওয়ায় Write-Channel PATCH ও সার্ভার মিরর ব্যবহৃত হচ্ছে।'
          : `নেটওয়ার্ক বা ডাটা প্রসেসিংয়ে সমস্যা: ${msg.slice(0, 160)}`,
        technicalDetails: msg.slice(0, 400),
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('error', handleGlobalRuntimeError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    // Subscribe to Firestore Real-time Collections (if online)
    seedInitialCloudDataIfEmpty();

    // Sync with Server-Side & Firestore Write-Channel Mirror: LWW with tombstone & image priority guards
    const mergeById = <T extends Record<string, any>>(
      localArr: T[],
      remoteArr: T[],
      deletedIds: Set<string>,
      idKey = 'id',
      isServerAuthoritative = false
    ): T[] => {
      if (!Array.isArray(remoteArr)) return localArr || [];
      if (remoteArr.length === 0 && (!localArr || localArr.length === 0)) return [];

      const getItemTimeMs = (item: any): number => {
        if (!item) return 0;
        if (typeof item.updatedAtMs === 'number' && !isNaN(item.updatedAtMs) && item.updatedAtMs > 0) {
          return item.updatedAtMs;
        }
        if (item.updatedAt) {
          const parsed = new Date(item.updatedAt).getTime();
          if (!isNaN(parsed) && parsed > 0) return parsed;
        }
        return 0;
      };

      const cleanImg = (u: any): string => (typeof u === 'string' && !u.startsWith('blob:') ? u.trim() : '');
      const isPlaceholderImg = (u: string): boolean => u.includes('photo-1542838132-92c53300491e');

      const map = new Map<string, T>();
      const localMap = new Map<string, T>();

      (localArr || []).forEach((item) => {
        const key = item?.[idKey] ? String(item[idKey]) : '';
        if (key && !deletedIds.has(key) && !isEntityPendingDelete(key)) {
          localMap.set(key, item);
        }
      });

      // 1. Merge remote entries using timestamp LWW while protecting offline-pending local edits
      remoteArr.forEach((remoteItem) => {
        const key = remoteItem?.[idKey] ? String(remoteItem[idKey]) : '';
        if (!key) return;

        // Never resurrect locally deleted / tombstoned / pending-delete items
        if (deletedIds.has(key) || isEntityPendingDelete(key)) return;

        const localItem = localMap.get(key);
        if (localItem) {
          const isLocalPending = (localItem as any)._isOfflinePending === true;
          const localTime = getItemTimeMs(localItem);
          const remoteTime = getItemTimeMs(remoteItem);

          const localWins = !isServerAuthoritative
            ? true
            : isLocalPending || (localTime > 0 && (remoteTime === 0 || localTime >= remoteTime));

          const base = localWins ? remoteItem : localItem;
          const winner = localWins ? localItem : remoteItem;

          const remoteImage = cleanImg(remoteItem.imageUrl);
          const localImage = cleanImg(localItem.imageUrl);
          const isStrictlyLocalNewer = isLocalPending || (localTime > 0 && localTime > remoteTime);
          const isStrictlyRemoteNewer = !isLocalPending && remoteTime > localTime;

          let validImage = '';
          if (localWins) {
            if (localImage && !isPlaceholderImg(localImage)) {
              validImage = localImage;
            } else if (remoteImage && !isPlaceholderImg(remoteImage) && !isStrictlyLocalNewer) {
              validImage = remoteImage;
            } else if (localImage) {
              validImage = localImage;
            } else if (localImage === '' && isStrictlyLocalNewer) {
              validImage = '';
            } else if (remoteImage) {
              validImage = remoteImage;
            }
          } else {
            if (remoteImage && !isPlaceholderImg(remoteImage)) {
              validImage = remoteImage;
            } else if (localImage && !isPlaceholderImg(localImage) && !isStrictlyRemoteNewer) {
              validImage = localImage;
            } else if (remoteImage) {
              validImage = remoteImage;
            } else if (localImage.startsWith('data:')) {
              validImage = localImage;
            } else {
              validImage = '';
            }
          }

          const preservedOfflineBlob =
            validImage && validImage === localImage
              ? getCachedOfflineObjectUrl(key) || localItem._offlineBlobUrl
              : getCachedOfflineObjectUrl(key);

          const mergedObj: any = {
            ...base,
            ...winner,
            ...('imageUrl' in remoteItem || 'imageUrl' in localItem ? { imageUrl: validImage } : {}),
            _isOfflinePending: isLocalPending,
          };
          if (preservedOfflineBlob && validImage) {
            mergedObj._offlineBlobUrl = preservedOfflineBlob;
          } else {
            delete mergedObj._offlineBlobUrl;
          }
          map.set(key, mergedObj);
        } else {
          const cachedBlob = getCachedOfflineObjectUrl(key);
          const cleanRemote: any = { ...remoteItem };
          delete cleanRemote._offlineBlobUrl;
          map.set(key, cachedBlob && cleanImg(remoteItem.imageUrl) ? { ...cleanRemote, _offlineBlobUrl: cachedBlob } : cleanRemote);
        }
      });

      // 2. Keep local-only items if offline-pending or if mirror is non-authoritative fallback
      localMap.forEach((localItem, key) => {
        if (map.has(key) || deletedIds.has(key) || isEntityPendingDelete(key)) return;
        const isPending = (localItem as any)._isOfflinePending === true;
        if (!isServerAuthoritative || isPending) {
          map.set(key, localItem);
        }
      });

      return Array.from(map.values());
    };

    (async () => {
      // 2. Primary IndexedDB hydration MUST complete before mirror sync or Firestore snapshots run
      try {
        const hydrated = await initializeStorageFromIndexedDB();
        idbHydratedRef.current = true;
        if (isDisposed) return;
        setProducts([...hydrated.products]);
        setShops([...hydrated.shops]);
        setOrders([...hydrated.orders]);
        setCategories([...hydrated.categories]);
        setRoutes([...hydrated.routes]);
        setSuppliers([...hydrated.suppliers]);
        setDueCollections([...hydrated.dueCollections]);
        setDailyExpenses([...hydrated.dailyExpenses]);
        reloadData();
      } catch (err) {
        idbHydratedRef.current = true;
        console.warn('Initial IndexedDB hydration error:', err);
      }

      if (isDisposed) return;

      // 2b. Two-Way Sync Engine: Cache-first load + Zero-Read cost metadata check
      smartLoadData((freshOrders) => {
        if (!isDisposed) mergeIncomingEngineOrders(freshOrders);
      }).catch((err) => {
        console.warn('smartLoadData initial check notice:', err);
      });

      // Auto-flush pending offline actions on mount if online
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        flushOfflinePendingActionsToFirebase().then((count) => {
          if (!isDisposed && count > 0) {
            reloadData();
          }
        }).catch(() => {});
      }

      try {
        // Safe read-only sync on mount: absorb tombstones & reconcile with live mirror
        const mirror = await fetchServerDatabaseMirror();
        if (!isDisposed && mirror) {
          if (mirror.tombstones && typeof mirror.tombstones === 'object') {
            absorbMirrorTombstones(mirror.tombstones);
          }
          const isLiveMirror = Boolean(mirror._fromLiveMirror);
          let updatedAny = false;
          if (Array.isArray(mirror.products) && (isLiveMirror || mirror.products.length > 0)) {
            const merged = mergeById(getProducts(), mirror.products, getCombinedDeletedIds('products'), 'id', isLiveMirror);
            saveProducts(merged);
            setProducts(getProducts());
            updatedAny = true;
          }
          if (Array.isArray(mirror.shops) && (isLiveMirror || mirror.shops.length > 0)) {
            const merged = mergeById(getShops(), mirror.shops, getCombinedDeletedIds('shops'), 'id', isLiveMirror);
            saveShops(merged);
            setShops(merged);
            updatedAny = true;
          }
          if (Array.isArray(mirror.orders) && (isLiveMirror || mirror.orders.length > 0)) {
            const merged = mergeById(getOrders(), mirror.orders, getCombinedDeletedIds('orders'), 'id', isLiveMirror);
            merged.sort((a, b) => new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime());
            saveOrders(merged);
            setOrders(merged);
            updatedAny = true;
          }
          if (Array.isArray(mirror.categories) && (isLiveMirror || mirror.categories.length > 0)) {
            const merged = mergeById(getCategories(), mirror.categories, getCombinedDeletedIds('categories'), 'id', isLiveMirror);
            saveCategories(merged);
            setCategories(merged);
            updatedAny = true;
          }
          if (Array.isArray(mirror.routes) && (isLiveMirror || mirror.routes.length > 0)) {
            const merged = mergeById(getRoutes(), mirror.routes, getCombinedDeletedIds('routes'), 'id', isLiveMirror);
            saveRoutes(merged);
            setRoutes(merged);
            updatedAny = true;
          }
          if (Array.isArray(mirror.dueCollections) && (isLiveMirror || mirror.dueCollections.length > 0)) {
            const merged = mergeById(
              getDueCollections(),
              mirror.dueCollections,
              getCombinedDeletedIds('dueCollections'),
              'id',
              isLiveMirror
            );
            merged.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
            saveDueCollections(merged);
            setDueCollections(merged);
            updatedAny = true;
          }
          if (Array.isArray(mirror.dailyExpenses) && (isLiveMirror || mirror.dailyExpenses.length > 0)) {
            const merged = mergeById(
              getDailyExpenses(),
              mirror.dailyExpenses,
              getCombinedDeletedIds('dailyExpenses'),
              'id',
              isLiveMirror
            );
            merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
            saveDailyExpenses(merged);
            setDailyExpenses(merged);
            updatedAny = true;
          }
          if (mirror.businessInfo && typeof mirror.businessInfo === 'object') {
            const mergedBiz = { ...getBusinessInfo(), ...mirror.businessInfo };
            setBusinessInfo(mergedBiz);
            saveBusinessInfoLocal(mergedBiz);
          }
          if (updatedAny) {
            reloadData();
          }
        }
      } catch (e) {
        console.warn('Server mirror sync skipped:', e);
      }

      if (isDisposed) return;

      try {
        unsubscribeBizInfo = subscribeToCloudBusinessInfo((cloudBiz) => {
          setBusinessInfo(cloudBiz);
          saveBusinessInfoLocal(cloudBiz);
        });

        unsubscribeDueCollections = subscribeToCloudDueCollections((cloudCols) => {
          saveDueCollections(cloudCols);
          setDueCollections(cloudCols);
        });

        unsubscribeDailyExpenses = subscribeToCloudDailyExpenses((cloudExps) => {
          saveDailyExpenses(cloudExps);
          setDailyExpenses(cloudExps);
        });

        unsubscribeShops = subscribeToCloudShops((cloudShops) => {
          saveShops(cloudShops);
          setShops(cloudShops);
        });

        unsubscribeProducts = subscribeToCloudProducts((cloudProducts) => {
          saveProducts(cloudProducts);
          setProducts(getProducts());
        });

        unsubscribeOrders = subscribeToCloudOrders((cloudOrders) => {
          const sorted = [...cloudOrders].sort((a, b) => new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime());
          saveOrders(sorted);
          setOrders(sorted);
        });

        unsubscribeCategories = subscribeToCloudCategories((cloudCategories) => {
          saveCategories(cloudCategories);
          setCategories(cloudCategories);
        });

        unsubscribeRoutes = subscribeToCloudRoutes((cloudRoutes) => {
          saveRoutes(cloudRoutes);
          setRoutes(cloudRoutes);
        });

        unsubscribeAuthEmails = subscribeToAuthorizedEmails((cloudAuths) => {
          saveAuthorizedEmails(cloudAuths);
          setAuthorizedEmails(cloudAuths);

          // Reactive role check for authenticated Firebase users only (never auto-elevate unverified usr_ email profiles)
          const currentStoredUser = getUserProfile();
          if (currentStoredUser?.email && !currentStoredUser.uid?.startsWith('usr_')) {
            const emailClean = currentStoredUser.email.toLowerCase().trim();
            if (isMainSuperAdmin(emailClean)) {
              if (currentStoredUser.role !== 'admin') {
                const updated = { ...currentStoredUser, role: 'admin' as UserRole };
                saveUserProfile(updated);
                setUserProfileState(updated);
                setActiveSimulatedRole('admin');
              }
            } else {
              const matchedAuth = cloudAuths.find((a) => a.email.toLowerCase().trim() === emailClean);
              if (matchedAuth && matchedAuth.role && currentStoredUser.role !== matchedAuth.role) {
                const updated: UserProfile = {
                  ...currentStoredUser,
                  role: matchedAuth.role,
                  assignedRoute: matchedAuth.assignedRoute || currentStoredUser.assignedRoute,
                };
                saveUserProfile(updated);
                setUserProfileState(updated);
                setActiveSimulatedRole(matchedAuth.role);

                if (matchedAuth.role !== 'admin') {
                  setActiveTab((prev) => (prev === 'admin' ? 'order' : prev));
                }
              }
            }
          }
        });
      } catch (err) {
        console.warn('Firestore subscription initialized in offline mode:', err);
      }
    })();

    return () => {
      isDisposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('error', handleGlobalRuntimeError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      if (unsubscribeBizInfo) unsubscribeBizInfo();
      if (unsubscribeShops) unsubscribeShops();
      if (unsubscribeProducts) unsubscribeProducts();
      if (unsubscribeOrders) unsubscribeOrders();
      if (unsubscribeCategories) unsubscribeCategories();
      if (unsubscribeRoutes) unsubscribeRoutes();
      if (unsubscribeAuthEmails) unsubscribeAuthEmails();
      if (unsubscribeDueCollections) unsubscribeDueCollections();
      if (unsubscribeDailyExpenses) unsubscribeDailyExpenses();
      cleanupNetworkSync();
      clearInterval(autoSyncInterval);
    };
  }, [reloadData]);

  // Firebase Auth State Observer - Sync user session & accurate role on reload
  useEffect(() => {
    const unsubAuth = onAuthChanged(async (firebaseUser) => {
      if (firebaseUser) {
        try {
          const [profile, roleInfo] = await Promise.all([
            fetchUserProfile(firebaseUser.uid).catch(() => null),
            resolveRoleByEmailAndUid(firebaseUser.email, firebaseUser.uid).catch(() => ({
              role: 'customer' as UserRole,
              assignedRoute: 'সব রুট (All Routes)',
              matchedName: undefined,
            })),
          ]);
          const emailClean = (firebaseUser.email || '').toLowerCase().trim();
          const isSuper = isMainSuperAdmin(emailClean);
          const resolvedRole: UserRole = isSuper
            ? 'admin'
            : roleInfo.role || profile?.role || 'customer';

          const userObj: UserProfile = {
            uid: firebaseUser.uid,
            email: firebaseUser.email || '',
            displayName:
              firebaseUser.displayName ||
              profile?.displayName ||
              roleInfo.matchedName ||
              'ব্যবহারকারী',
            photoURL: firebaseUser.photoURL || profile?.photoURL || '',
            role: resolvedRole,
            assignedRoute:
              roleInfo.assignedRoute || profile?.assignedRoute || 'সব রুট (All Routes)',
            accessToken: getStoredGoogleToken() || undefined,
          };

          saveUserProfile(userObj);
          setUserProfileState(userObj);
          setActiveSimulatedRole(resolvedRole);
        } catch (err) {
          console.warn('Error syncing auth user on state change:', err);
          const emailClean = (firebaseUser.email || '').toLowerCase().trim();
          const fallbackRole: UserRole = isMainSuperAdmin(emailClean) ? 'admin' : 'customer';
          const fallbackUser: UserProfile = {
            uid: firebaseUser.uid,
            email: firebaseUser.email || '',
            displayName: firebaseUser.displayName || 'ব্যবহারকারী',
            photoURL: firebaseUser.photoURL || '',
            role: fallbackRole,
            assignedRoute: 'সব রুট (All Routes)',
          };
          saveUserProfile(fallbackUser);
          setUserProfileState(fallbackUser);
          setActiveSimulatedRole(fallbackRole);
        }
      } else {
        // Without a verified Firebase OAuth session, only unverified customer sessions ('usr_*') may stay active as strictly 'customer'.
        const existingLocalUser = getUserProfile();
        if (existingLocalUser && existingLocalUser.email && existingLocalUser.uid?.startsWith('usr_')) {
          const customerOnlyUser: UserProfile = {
            ...existingLocalUser,
            role: 'customer',
          };
          if (existingLocalUser.role !== 'customer') {
            saveUserProfile(customerOnlyUser);
          }
          setUserProfileState(customerOnlyUser);
          setActiveSimulatedRole('customer');
        } else {
          if (existingLocalUser) {
            saveUserProfile(null);
          }
          setUserProfileState(null);
          setActiveSimulatedRole('customer');
        }
        setActiveTab((prev) =>
          prev === 'admin' || prev === 'shops' || prev === 'map' || prev === 'inventory'
            ? 'order'
            : prev
        );
      }
    });

    return () => {
      unsubAuth();
    };
  }, []);

  // Real-time listener for active user profile document in Firestore
  useEffect(() => {
    if (!userProfile?.uid) return;
    const unsub = subscribeToUserProfileDoc(userProfile.uid, (cloudUser) => {
      if (cloudUser) {
        const emailClean = cloudUser.email ? cloudUser.email.toLowerCase().trim() : '';
        const effectiveRole: UserRole = isMainSuperAdmin(emailClean) ? 'admin' : (cloudUser.role || 'customer');
        if (userProfile.role !== effectiveRole) {
          const updated: UserProfile = {
            ...userProfile,
            role: effectiveRole,
            displayName: cloudUser.displayName || userProfile.displayName,
            assignedRoute: cloudUser.assignedRoute || userProfile.assignedRoute,
          };
          saveUserProfile(updated);
          setUserProfileState(updated);
          setActiveSimulatedRole(effectiveRole);
          if (effectiveRole !== 'admin') {
            setActiveTab((prev) => (prev === 'admin' ? 'order' : prev));
          }
        }
      }
    });
    return () => {
      unsub();
    };
  }, [userProfile?.uid, userProfile?.role]);

  // Helper for converting ordered or returned item quantity into base product unit
  const calcStockDeductionInBaseUnit = (prod: Product, itemQty: number, itemUnit: string): number => {
    const baseUnit = prod.unit || 'পিস';
    if (itemUnit === baseUnit) return itemQty;

    const getPiecesForUnit = (u: string): number => {
      if (u === baseUnit && prod.piecesPerUnit && prod.piecesPerUnit > 0) return prod.piecesPerUnit;
      if (u === 'ডজন' || u === 'প্যাকেট') return 12;
      if (u === 'পাতা') return 10;
      if (u === 'বক্স' || u === 'কার্টুন') return 24;
      if (u === 'পিস') return 1;
      return prod.piecesPerUnit && prod.piecesPerUnit > 0 ? prod.piecesPerUnit : 1;
    };

    const piecesPerBase = getPiecesForUnit(baseUnit);
    const itemPieces = itemQty * getPiecesForUnit(itemUnit);
    if (piecesPerBase <= 1) return +(itemPieces.toFixed(2));
    return +(itemPieces / piecesPerBase).toFixed(2);
  };

  // Order Creation Handler
  const handleOrderCreated = async (orderData: any) => {
    try {
      const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const memoNumber = orderData.memoNumber || `MS-${nowMs.toString().slice(-6)}`;
      const newOrder: Order = {
        ...orderData,
        id: orderData.id || `ord-${nowMs}`,
        orderDate: orderData.orderDate || nowIso,
        updatedAt: nowIso,
        updatedAtMs: nowMs,
        syncedWithSheets: false,
        bookedByUid: userProfile?.uid || orderData.bookedByUid || 'usr-local',
        bookedByName: userProfile?.displayName || orderData.bookedByName || (activeSimulatedRole === 'dsr' ? 'হাবিবুর রহমান (DSR)' : activeSimulatedRole === 'customer' ? 'অনলাইন কাস্টমার' : 'এডমিন অফিসার'),
        bookedByRole: orderData.bookedByRole || activeSimulatedRole,
        _isOfflinePending: isCurrentlyOffline,
        memoNumber,
      };

      // 1. Save to local storage (instant offline persistence)
      saveOrder(newOrder);
      smartSaveOrder(newOrder).catch((err) => console.log('smartSaveOrder deferred:', err));

      // 2. Automatically deduct inventory stock for each ordered item (accumulated cleanly per product)
      const latestProducts = getProducts();
      const deductionMap = new Map<string, number>();
      for (const item of newOrder.items) {
        const prod = latestProducts.find(
          (p) =>
            p.id === item.productId ||
            p.banglaName === item.productName ||
            p.name === item.productName
        );
        const prodId = prod?.id || item.productId;
        const rawQty = (Number(item.quantity) || 0) + (Number(item.tradeOfferQty) || 0);
        const totalDeducted = prod ? calcStockDeductionInBaseUnit(prod, rawQty, item.unit) : rawQty;
        deductionMap.set(prodId, (deductionMap.get(prodId) || 0) + totalDeducted);
      }

      const updatedProdsMap = new Map<string, Product>();
      deductionMap.forEach((totalDeducted, prodId) => {
        if (totalDeducted === 0) return;
        adjustProductStock(prodId, -totalDeducted);
        const prod = latestProducts.find((p) => p.id === prodId);
        if (prod) {
          const updatedProd: Product = {
            ...prod,
            stock: Math.max(0, +(Number(prod.stock || 0) - totalDeducted).toFixed(2)),
            updatedAt: nowIso,
            updatedAtMs: nowMs,
            _isOfflinePending: isCurrentlyOffline,
          };
          saveProduct(updatedProd);
          applyProductStockDeltaInCloud(prodId, -totalDeducted)
            .then((cloudProd) => {
              if (!cloudProd) {
                return saveProductToCloud(updatedProd);
              }
              setProducts((prev) => prev.map((p) => (p.id === prodId ? cloudProd : p)));
            })
            .catch(() => {});
          updatedProdsMap.set(prodId, updatedProd);
        }
      });
      if (updatedProdsMap.size > 0) {
        setProducts((prev) => prev.map((p) => updatedProdsMap.get(p.id) || p));
      }

      // 3. Update shop's last visit date at booking time (Due is only added upon delivery!)
      if (newOrder.shopId && newOrder.shopId !== 'shop-direct-customer') {
        const shopToUpdate = getShops().find((s) => s.id === newOrder.shopId);
        if (shopToUpdate) {
          const addedDueNow = newOrder.deliveryStatus === 'DELIVERED' ? (newOrder.dueAmount || 0) : 0;
          const visitDate = getLocalDateISO();
          const updatedShop: Shop = {
            ...shopToUpdate,
            previousDue: Math.max(0, (shopToUpdate.previousDue || 0) + addedDueNow),
            lastVisitDate: visitDate,
            updatedAt: nowIso,
            updatedAtMs: nowMs,
            _isOfflinePending: isCurrentlyOffline,
          };
          saveShop(updatedShop);
          applyShopDueDeltaInCloud(newOrder.shopId, addedDueNow, { lastVisitDate: visitDate })
            .then((cloudShop) => {
              if (!cloudShop) {
                return saveShopToCloud(updatedShop);
              }
              setShops((prev) => prev.map((s) => (s.id === cloudShop.id ? cloudShop : s)));
            })
            .catch(() => {});
          setShops((prev) => prev.map((s) => (s.id === updatedShop.id ? updatedShop : s)));
        }
      }

      // 4. Save order to Firebase Firestore in background
      saveOrderToCloud(newOrder).catch((err) => console.log('Firestore cloud sync deferred:', err));

      // Trigger Web Push Notification to all subscribed devices
      notifyNewOrderPush({
        memoNumber: newOrder.memoNumber,
        customerName: newOrder.customerName || newOrder.shopName,
        shopName: newOrder.shopName,
        totalAmount: newOrder.netTotal,
        itemsCount: newOrder.items.length,
        isCustomerOrder: newOrder.orderType === 'b2c_customer' || newOrder.bookedByRole === 'customer',
      });

      // Reload state
      reloadData();

      // Show toast
      showToast(`মেমো #${newOrder.memoNumber} সফলভাবে তৈরি ও সংরক্ষিত হয়েছে!`, 'success');

      // 5. Background auto-sync to Sheets if online and token available
      if (navigator.onLine && userProfile?.accessToken) {
        syncOrdersToGoogleSheets([newOrder], products, userProfile.accessToken)
          .then((result) => {
            if (result.success) {
              markOrdersAsSynced([newOrder.id]);
              if (result.spreadsheetUrl) {
                setSpreadsheetUrl(result.spreadsheetUrl);
                localStorage.setItem('munsi_sheet_url', result.spreadsheetUrl);
              }
              reloadData();
            }
          })
          .catch((err) => console.log('Auto-sync deferred to next online sync:', err));
      }

      // Open printable memo modal if not customer checkout (customer has its own success screen)
      if (activeSimulatedRole !== 'customer') {
        setSelectedMemoOrder(newOrder);
        setIsMemoEditMode(false);
        setIsMemoOpen(true);
      }
    } catch (err: any) {
      console.error('Error creating order:', err);
      showToast(`অর্ডার তৈরিতে ত্রুটি: ${err.message}`, 'error');
    }
  };

  // Due Payment Collection Handler
  const handleRecordDuePayment = (
    shopId: string,
    amount: number,
    method: PaymentMethod,
    notes?: string
  ) => {
    try {
      const cleanAmount = +(Number(amount) || 0).toFixed(2);
      if (isNaN(cleanAmount) || cleanAmount <= 0) {
        showToast('সঠিক টাকার অংক লিখুন', 'error');
        return;
      }
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      const localRecord = recordDuePayment(shopId, cleanAmount, method, notes);

      // Use freshly updated shop from storage (which already had previousDue reduced by amount)
      const targetShop = getShops().find((s) => s.id === shopId);
      const collectionRecord: DueCollectionRecord = {
        ...localRecord,
        shopName: targetShop?.name || localRecord.shopName || 'শপ',
        remainingDueAfter: targetShop ? Math.max(0, Number(targetShop.previousDue) || 0) : (localRecord.remainingDueAfter || 0),
        collectedBy: userProfile?.displayName || (activeSimulatedRole === 'dsr' ? 'ডিএসআর হাবিব' : activeSimulatedRole === 'admin' ? 'এডমিন' : 'সেলস এজেন্ট'),
        collectedByUid: userProfile?.uid,
        collectorRole: activeSimulatedRole,
        updatedAt: nowIso,
        updatedAtMs: nowMs,
        _isOfflinePending: isCurrentlyOffline,
      };

      // Ensure local memory cache & IndexedDB have the full record with shop name and collector
      const existingCols = getDueCollections();
      const updatedCols = existingCols.map((c) => (c.id === localRecord.id ? collectionRecord : c));
      saveDueCollections(updatedCols);
      setDueCollections(updatedCols);

      saveDueCollectionToCloud(collectionRecord).catch(() => {});

      if (targetShop) {
        const updatedShop: Shop = {
          ...targetShop,
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        saveShop(updatedShop);
        applyShopDueDeltaInCloud(shopId, -cleanAmount)
          .then((cloudShop) => {
            if (!cloudShop) {
              return saveShopToCloud(updatedShop);
            }
            setShops((prev) => prev.map((s) => (s.id === shopId ? cloudShop : s)));
          })
          .catch(() => {});
        setShops((prev) => prev.map((s) => (s.id === shopId ? updatedShop : s)));
      }

      reloadData();
      showToast(`৳${amount.toLocaleString()} বকেয়া আদায় সফলভাবে লিপিবদ্ধ হয়েছে।`, 'success');
    } catch (e: any) {
      showToast('বকেয়া পরিশোধ রেকর্ড ব্যর্থ হয়েছে', 'error');
    }
  };

  // Add Shop Handler (also auto-creates Route deterministically if custom/new routeArea)
  const handleAddShop = (shop: Shop) => {
    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const finalShop: Shop = {
      ...shop,
      createdAt: shop.createdAt || nowIso,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
      _isOfflinePending: isCurrentlyOffline,
    };
    setShops((prev) => [finalShop, ...prev.filter((s) => s.id !== finalShop.id)]);
    saveShop(finalShop);
    saveShopToCloud(finalShop).catch(() => {});
    if (finalShop.routeArea && finalShop.routeArea.trim()) {
      const cleanArea = finalShop.routeArea.trim();
      const exists = getRoutes().some(
        (r) =>
          r.banglaName.trim() === cleanArea ||
          r.name.trim().toLowerCase() === cleanArea.toLowerCase()
      );
      if (!exists) {
        const newRoute: Route = {
          id: makeDeterministicId('route', cleanArea),
          name: cleanArea,
          banglaName: cleanArea,
          description: `${cleanArea} এরিয়া ও বাজার জোন`,
          createdAt: nowIso,
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        addOrUpdateRouteLocal(newRoute);
        saveRouteToCloud(newRoute).catch(() => {});
      }
    }
    reloadData();
    showToast(`দোকান "${finalShop.name}" সফলভাবে যুক্ত হয়েছে!`, 'success');
  };

  // Update Shop Handler (also auto-creates Route deterministically if custom/new routeArea)
  const handleUpdateShop = (shop: Shop) => {
    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const finalShop: Shop = {
      ...shop,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
      _isOfflinePending: isCurrentlyOffline,
    };
    setShops((prev) => {
      const idx = prev.findIndex((s) => s.id === finalShop.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = finalShop;
        return next;
      }
      return [finalShop, ...prev];
    });
    saveShop(finalShop);
    saveShopToCloud(finalShop).catch(() => {});
    if (shop.routeArea && shop.routeArea.trim()) {
      const cleanArea = shop.routeArea.trim();
      const exists = getRoutes().some(
        (r) =>
          r.banglaName.trim() === cleanArea ||
          r.name.trim().toLowerCase() === cleanArea.toLowerCase()
      );
      if (!exists) {
        const newRoute: Route = {
          id: makeDeterministicId('route', cleanArea),
          name: cleanArea,
          banglaName: cleanArea,
          description: `${cleanArea} এরিয়া ও বাজার জোন`,
          createdAt: nowIso,
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        addOrUpdateRouteLocal(newRoute);
        saveRouteToCloud(newRoute).catch(() => {});
      }
    }
    reloadData();
    showToast(`দোকান "${shop.name}" সফলভাবে আপডেট হয়েছে!`, 'success');
  };

  // Delete Shop Handler (with Permission Prompt)
  const executeDeleteShop = (shopId: string) => {
    deleteShop(shopId);
    setShops((prev) => prev.filter((s) => s.id !== shopId));
    deleteShopFromCloud(shopId).catch(() => {});
    showToast('দোকানটি সফলভাবে ডিলিট করা হয়েছে!', 'info');
  };

  const handleDeleteShop = (shopId: string, skipConfirm = false) => {
    const target = shops.find((s) => s.id === shopId);
    if (skipConfirm) {
      executeDeleteShop(shopId);
      return;
    }
    requestDeletePermission({
      title: 'দোকান ডিলিট করার পারমিশন',
      itemLabel: target ? `${target.name} (${target.routeArea || 'রুট নেই'})` : `দোকান ID: ${shopId}`,
      message: `আপনি কি নিশ্চিতভাবে "${target?.name || 'এই দোকান'}" দোকানটি তালিকা ও ক্লাউড থেকে ডিলিট করতে চান?`,
      confirmButtonText: 'হ্যাঁ, দোকান ডিলিট করুন',
      onConfirm: () => executeDeleteShop(shopId),
    });
  };

  // Clean All Mock/Demo Data from both Cloud and Local Storage Permanently
  const handleCleanAllMockData = async (skipConfirm = false) => {
    const doClean = async () => {
      try {
        clearAllMockDataLocal();
        await clearAllCloudMockData().catch(() => {});
        reloadData();
        showToast('সকল ডেমো পণ্য ও টেস্ট ডাটা স্থায়ীভাবে মুছে ফেলা হয়েছে! রিফ্রেশ করলেও আর ডেমো ডাটা ফিরে আসবে না।', 'success');
      } catch (e) {
        showToast('মক ডাটা মুছতে ব্যর্থ হয়েছে', 'error');
      }
    };
    if (skipConfirm) {
      await doClean();
      return;
    }
    requestDeletePermission({
      title: 'সকল ডেমো ডাটা স্থায়ীভাবে মুছে ফেলার পারমিশন',
      itemLabel: 'ডেমো পণ্য, ডেমো দোকান ও টেস্ট মেমো সমূহ',
      isBulk: true,
      message: 'আপনি কি অ্যাপের সকল ডিফল্ট ডেমো/টেস্ট ডাটা স্থায়ীভাবে মুছে ফেলতে চান?',
      confirmButtonText: 'হ্যাঁ, ডেমো ডাটা ডিলিট করুন',
      onConfirm: () => {
        doClean();
      },
    });
  };

  // Add Product Handler
  const handleAddProduct = (product: Product) => {
    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const finalProduct: Product = {
      ...product,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
      _isOfflinePending: isCurrentlyOffline,
    };
    saveProduct(finalProduct);
    setProducts((prev) => [finalProduct, ...prev.filter((p) => p.id !== finalProduct.id)]);
    saveProductToCloud(finalProduct).catch((err) => {
      console.warn('Could not sync added product to cloud:', err);
    });
    if (finalProduct.category && finalProduct.category.trim()) {
      const cleanCat = finalProduct.category.trim();
      const catExists = getCategories().some(
        (c) =>
          c.banglaName.trim() === cleanCat ||
          c.name.trim().toLowerCase() === cleanCat.toLowerCase()
      );
      if (!catExists) {
        const newCat: Category = {
          id: makeDeterministicId('cat', cleanCat),
          name: cleanCat,
          banglaName: cleanCat,
          description: `${cleanCat} পণ্য সমূহ`,
          color: '#10b981',
          createdAt: nowIso,
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        addOrUpdateCategory(newCat);
        saveCategoryToCloud(newCat).catch(() => {});
      }
    }
    reloadData();
    showToast(`পণ্য "${finalProduct.banglaName}" সফলভাবে যুক্ত হয়েছে!`, 'success');
  };

  // Bulk / Batch Add Products Handler
  const handleBatchAddProducts = (newProducts: Product[]) => {
    if (!newProducts || newProducts.length === 0) return;
    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const existing = getProducts();
    const existingMap = new Map(existing.map((p) => [p.id, p]));
    const knownCategories = [...getCategories()];

    newProducts.forEach((p) => {
      const finalP: Product = {
        ...p,
        updatedAt: nowIso,
        updatedAtMs: nowMs,
        _isOfflinePending: isCurrentlyOffline,
      };
      existingMap.set(finalP.id, finalP);
      saveProductToCloud(finalP).catch((err) => {
        console.warn('Could not sync bulk product to cloud:', finalP.banglaName, err);
      });
      // Auto register category deterministically if new
      if (finalP.category && finalP.category.trim()) {
        const cleanCat = finalP.category.trim();
        const catExists = knownCategories.some(
          (c) =>
            c.banglaName.trim() === cleanCat ||
            c.name.trim().toLowerCase() === cleanCat.toLowerCase()
        );
        if (!catExists) {
          const newCat: Category = {
            id: makeDeterministicId('cat', cleanCat),
            name: cleanCat,
            banglaName: cleanCat,
            description: `${cleanCat} পণ্য সমূহ`,
            color: '#10b981',
            createdAt: nowIso,
            updatedAt: nowIso,
            updatedAtMs: nowMs,
            _isOfflinePending: isCurrentlyOffline,
          };
          knownCategories.push(newCat);
          addOrUpdateCategory(newCat);
          saveCategoryToCloud(newCat).catch(() => {});
        }
      }
    });

    const combined = Array.from(existingMap.values());
    saveProducts(combined);
    setProducts(combined);
    reloadData();
    showToast(`একত্রে ${newProducts.length}টি পণ্য সফলভাবে ইনভেন্টরিতে যুক্ত করা হয়েছে!`, 'success');
  };

  // Update Product Handler
  const handleUpdateProduct = (product: Product) => {
    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const finalProduct: Product = {
      ...product,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
      _isOfflinePending: isCurrentlyOffline,
    };
    saveProduct(finalProduct);
    setProducts((prev) => {
      const idx = prev.findIndex((p) => p.id === finalProduct.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = finalProduct;
        return next;
      }
      return [finalProduct, ...prev];
    });
    saveProductToCloud(finalProduct).catch((err) => {
      console.warn('Could not sync updated product to cloud:', err);
    });

    // Also synchronize supplier and product name in matching items of existing orders
    setOrders((prevOrders) => {
      const changedOrders: Order[] = [];
      const updatedOrders = prevOrders.map((ord) => {
        let itemsChanged = false;
        const newItems = ord.items.map((it) => {
          const isMatch =
            it.productId === product.id ||
            it.productId?.toLowerCase() === product.id?.toLowerCase() ||
            (it.productName &&
              (it.productName.trim().toLowerCase() === product.banglaName.trim().toLowerCase() ||
                it.productName.trim().toLowerCase() === product.name.trim().toLowerCase()));

          if (isMatch) {
            const nextSup = product.supplier || undefined;
            if (it.supplier !== nextSup) {
              itemsChanged = true;
              return { ...it, supplier: nextSup };
            }
          }
          return it;
        });

        if (itemsChanged) {
          const nextOrd = {
            ...ord,
            items: newItems,
            updatedAt: nowIso,
            updatedAtMs: nowMs,
            _isOfflinePending: isCurrentlyOffline,
          };
          changedOrders.push(nextOrd);
          return nextOrd;
        }
        return ord;
      });

      if (changedOrders.length > 0) {
        saveOrders(updatedOrders);
        changedOrders.forEach((o) => {
          saveOrderToCloud(o).catch(() => {});
          smartSaveOrder(o).catch(() => {});
        });
        return updatedOrders;
      }
      return prevOrders;
    });

    reloadData();
    showToast(`পণ্য "${product.banglaName}" সফলভাবে আপডেট হয়েছে!`, 'success');
  };

  // Delete Product Handler (with Permission Prompt)
  const executeDeleteProduct = (productId: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== productId));
    deleteProduct(productId);
    deleteProductFromCloud(productId).catch(() => {});
    showToast('পণ্যটি সফলভাবে মুছে ফেলা হয়েছে', 'info');
  };

  const handleDeleteProduct = (productId: string, skipConfirm = false) => {
    const target = products.find((p) => p.id === productId);
    if (skipConfirm) {
      executeDeleteProduct(productId);
      return;
    }
    requestDeletePermission({
      title: 'পণ্য ডিলিট করার পারমিশন',
      itemLabel: target ? `${target.banglaName} (${target.name}) - ৳${target.unitPrice}` : `পণ্য ID: ${productId}`,
      message: `আপনি কি নিশ্চিতভাবে "${target?.banglaName || 'এই পণ্য'}" পণ্যটি গোডাউন ও ক্যাটালগ থেকে স্থায়ীভাবে ডিলিট করতে চান?`,
      confirmButtonText: 'হ্যাঁ, পণ্য ডিলিট করুন',
      onConfirm: () => executeDeleteProduct(productId),
    });
  };

  // Category Handlers
  const handleAddCategory = (category: Category) => {
    const saved = addOrUpdateCategory(category);
    saveCategoryToCloud(saved).catch(() => {});
    reloadData();
    showToast(`ক্যাটাগরি "${saved.banglaName}" তৈরি হয়েছে!`, 'success');
  };

  const handleUpdateCategory = (category: Category) => {
    const saved = addOrUpdateCategory(category);
    saveCategoryToCloud(saved).catch(() => {});
    reloadData();
    showToast(`ক্যাটাগরি "${saved.banglaName}" আপডেট হয়েছে!`, 'success');
  };

  const executeDeleteCategory = (categoryId: string) => {
    deleteCategory(categoryId);
    setCategories((prev) => prev.filter((c) => c.id !== categoryId));
    deleteCategoryFromCloud(categoryId).catch(() => {});
    showToast('ক্যাটাগরি মুছে ফেলা হয়েছে', 'info');
  };

  const handleDeleteCategory = (categoryId: string, skipConfirm = false) => {
    const target = categories.find((c) => c.id === categoryId);
    if (skipConfirm) {
      executeDeleteCategory(categoryId);
      return;
    }
    requestDeletePermission({
      title: 'ক্যাটাগরি ডিলিট করার পারমিশন',
      itemLabel: target ? `${target.banglaName} (${target.name})` : `ক্যাটাগরি ID: ${categoryId}`,
      message: `আপনি কি নিশ্চিতভাবে "${target?.banglaName || 'এই ক্যাটাগরি'}" ক্যাটাগরিটি ডিলিট করতে চান?`,
      confirmButtonText: 'হ্যাঁ, ক্যাটাগরি ডিলিট করুন',
      onConfirm: () => executeDeleteCategory(categoryId),
    });
  };

  // Route Handlers
  const handleAddRoute = (route: Route) => {
    const saved = addOrUpdateRouteLocal(route);
    saveRouteToCloud(saved).catch(() => {});
    reloadData();
    showToast(`রুট "${saved.banglaName}" তৈরি হয়েছে!`, 'success');
  };

  const handleUpdateRoute = (route: Route) => {
    const isShopDerived = route.id.startsWith('shop-route-');
    const oldShopRouteName = isShopDerived ? route.id.replace('shop-route-', '') : '';
    const oldRoute = routes.find((r) => r.id === route.id);
    const labelForId = (route.banglaName || route.name || '').trim();

    const routeToSave: Route = isShopDerived
      ? { ...route, id: makeDeterministicId('route', labelForId || String(Date.now())) }
      : route;

    const saved = addOrUpdateRouteLocal(routeToSave);
    saveRouteToCloud(saved).catch(() => {});

    // If route banglaName changed, update any shops using the old route name
    const oldNameToMatch = oldRoute?.banglaName || oldShopRouteName;
    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nowIso = new Date().toISOString();
    if (oldNameToMatch && oldNameToMatch !== saved.banglaName) {
      const updatedShopIds = new Map<string, Shop>();
      shops.forEach((s) => {
        if (
          s.routeArea?.trim() === oldNameToMatch.trim() ||
          (oldRoute?.name && s.routeArea?.trim() === oldRoute.name.trim())
        ) {
          const updatedShop = {
            ...s,
            routeArea: saved.banglaName,
            updatedAt: nowIso,
            _isOfflinePending: isCurrentlyOffline,
          };
          saveShop(updatedShop);
          saveShopToCloud(updatedShop).catch(() => {});
          updatedShopIds.set(updatedShop.id, updatedShop);
        }
      });
      if (updatedShopIds.size > 0) {
        setShops((prev) => prev.map((s) => updatedShopIds.get(s.id) || s));
      }
    }

    reloadData();
    showToast(`রুট "${saved.banglaName}" আপডেট হয়েছে!`, 'success');
  };

  const executeDeleteRoute = (routeId: string) => {
    const isShopDerived = routeId.startsWith('shop-route-');
    const shopDerivedName = isShopDerived ? routeId.replace('shop-route-', '') : '';
    const targetRoute = routes.find((r) => r.id === routeId);

    if (!isShopDerived) {
      deleteRouteLocal(routeId);
      deleteRouteFromCloud(routeId).catch(() => {});
    }
    setRoutes((prev) => prev.filter((r) => r.id !== routeId));

    const deletedBanglaName = targetRoute?.banglaName || shopDerivedName;
    const deletedEngName = targetRoute?.name || shopDerivedName;

    if (deletedBanglaName) {
      const remainingRoutes = getRoutes().filter(
        (r) => r.id !== routeId && r.banglaName.trim() !== deletedBanglaName.trim()
      );
      const fallbackRouteName = remainingRoutes[0]?.banglaName || 'পলাশবাড়ী';
      const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      const nowIso = new Date().toISOString();
      const updatedShopMap = new Map<string, Shop>();
      shops.forEach((s) => {
        if (
          s.routeArea?.trim() === deletedBanglaName.trim() ||
          s.routeArea?.trim() === deletedEngName.trim()
        ) {
          const updatedShop = {
            ...s,
            routeArea: fallbackRouteName,
            updatedAt: nowIso,
            _isOfflinePending: isCurrentlyOffline,
          };
          saveShop(updatedShop);
          saveShopToCloud(updatedShop).catch(() => {});
          updatedShopMap.set(updatedShop.id, updatedShop);
        }
      });
      if (updatedShopMap.size > 0) {
        setShops((prev) => prev.map((s) => updatedShopMap.get(s.id) || s));
      }
    }

    showToast('রুট সফলভাবে মুছে ফেলা হয়েছে', 'info');
  };

  const handleDeleteRoute = (routeId: string, skipConfirm = false) => {
    const isShopDerived = routeId.startsWith('shop-route-');
    const shopDerivedName = isShopDerived ? routeId.replace('shop-route-', '') : '';
    const targetRoute = routes.find((r) => r.id === routeId);
    const label = targetRoute?.banglaName || shopDerivedName || routeId;
    if (skipConfirm) {
      executeDeleteRoute(routeId);
      return;
    }
    requestDeletePermission({
      title: 'রুট / এরিয়া ডিলিট করার পারমিশন',
      itemLabel: `রুট: ${label}`,
      message: `আপনি কি নিশ্চিতভাবে "${label}" রুটটি ডিলিট করতে চান?`,
      confirmButtonText: 'হ্যাঁ, রুট ডিলিট করুন',
      onConfirm: () => executeDeleteRoute(routeId),
    });
  };

  // Logout Handler
  const handleLogout = async () => {
    try {
      await logout();
    } catch (err) {
      console.warn('SignOut error:', err);
    }
    localStorage.removeItem('munsi_google_access_token');
    saveUserProfile(null);
    setUserProfileState(null);
    setActiveSimulatedRole('customer');
    setActiveTab('order');
    showToast('আপনি সফলভাবে লগআউট করেছেন।', 'info');
  };

  // Authorized Staff Emails (Email-based RBAC) Handlers
  const handleAddAuthorizedEmail = (authEmail: AuthorizedUserEmail) => {
    addOrUpdateAuthorizedEmail(authEmail);
    saveAuthorizedEmailToCloud(authEmail).catch(() => {});
    reloadData();
    showToast(`মেইল "${authEmail.email}" এর জন্য ${authEmail.role.toUpperCase()} অ্যাক্সেস যোগ হয়েছে!`, 'success');
  };

  const handleUpdateAuthorizedEmail = (authEmail: AuthorizedUserEmail) => {
    addOrUpdateAuthorizedEmail(authEmail);
    saveAuthorizedEmailToCloud(authEmail).catch(() => {});
    reloadData();
    showToast(`মেইল "${authEmail.email}" এর তথ্য আপডেট হয়েছে!`, 'success');
  };

  const executeDeleteAuthorizedEmail = (email: string) => {
    deleteAuthorizedEmail(email);
    deleteAuthorizedEmailFromCloud(email).catch(() => {});
    reloadData();
    showToast(`"${email}" এর পারমিশন বাতিল করা হয়েছে`, 'info');
  };

  const handleDeleteAuthorizedEmail = (email: string, skipConfirm = false) => {
    const target = authorizedEmails.find((a) => a.email.toLowerCase() === email.toLowerCase());
    if (skipConfirm) {
      executeDeleteAuthorizedEmail(email);
      return;
    }
    requestDeletePermission({
      title: 'স্টাফ/ইউজার অ্যাক্সেস ডিলিট পারমিশন',
      itemLabel: target ? `${target.fullName || target.email} (${target.email})` : email,
      message: `আপনি কি নিশ্চিতভাবে "${email}" এর স্টাফ/রোলের অ্যাক্সেস ডিলিট করতে চান?`,
      confirmButtonText: 'হ্যাঁ, অ্যাক্সেস ডিলিট করুন',
      onConfirm: () => executeDeleteAuthorizedEmail(email),
    });
  };

  // Stock Adjustment Handler
  const handleAdjustStock = (productId: string, delta: number) => {
    adjustProductStock(productId, delta);
    const prod = getProducts().find((p) => p.id === productId) || products.find((p) => p.id === productId);
    if (prod) {
      const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const updatedProd: Product = {
        ...prod,
        stock: Math.max(0, +(Number(prod.stock || 0) + delta).toFixed(2)),
        updatedAt: nowIso,
        updatedAtMs: nowMs,
        _isOfflinePending: isCurrentlyOffline,
      };
      saveProduct(updatedProd);
      setProducts((prev) => prev.map((p) => (p.id === productId ? updatedProd : p)));
      applyProductStockDeltaInCloud(productId, delta)
        .then((cloudProd) => {
          if (!cloudProd) {
            return saveProductToCloud(updatedProd);
          }
          setProducts((prev) => prev.map((p) => (p.id === productId ? cloudProd : p)));
        })
        .catch(() => {});
    }
    showToast('স্টক সফলভাবে আপডেট করা হয়েছে', 'success');
  };

  // Daily Field Expense Handlers (Tool #3)
  const handleAddDailyExpense = (expenseInput: Omit<DailyExpenseRecord, 'id' | 'createdAt'>) => {
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const newExpense: DailyExpenseRecord = {
      ...expenseInput,
      id: `exp-${nowMs}`,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
      _isOfflinePending: isCurrentlyOffline,
      recordedBy: userProfile?.displayName || expenseInput.recordedBy || 'ডিএসআর / স্টাফ',
    };
    saveDailyExpense(newExpense);
    saveDailyExpenseToCloud(newExpense).catch(() => {});
    reloadData();
    showToast(`খরচ "${newExpense.note || newExpense.category}" (৳${newExpense.amount.toLocaleString()}) যুক্ত হয়েছে!`, 'success');
  };

  const executeDeleteDailyExpense = (id: string) => {
    deleteDailyExpense(id);
    deleteDailyExpenseFromCloud(id).catch(() => {});
    reloadData();
    showToast('খরচের এন্ট্রি মুছে ফেলা হয়েছে', 'info');
  };

  const handleDeleteDailyExpense = (id: string, skipConfirm = false) => {
    const target = dailyExpenses.find((e) => e.id === id);
    if (skipConfirm) {
      executeDeleteDailyExpense(id);
      return;
    }
    requestDeletePermission({
      title: 'দৈনিক খরচের এন্ট্রি ডিলিট পারমিশন',
      itemLabel: target ? `${target.note || target.category} - ৳${target.amount}` : `খরচ ID: ${id}`,
      message: 'আপনি কি নিশ্চিতভাবে এই খরচের হিসাবটি ডিলিট করতে চান?',
      confirmButtonText: 'হ্যাঁ, খরচ ডিলিট করুন',
      onConfirm: () => executeDeleteDailyExpense(id),
    });
  };

  // Due Collection Record Delete Handler (reverses collected amount back to shop due unless already reset after collection)
  const executeDeleteDueCollection = (id: string) => {
    const target = getDueCollections().find((c) => c.id === id) || dueCollections.find((c) => c.id === id);
    let skippedDueReset = false;
    if (target && target.shopId && target.shopId !== 'shop-direct-customer' && Number(target.amount || 0) > 0) {
      const refundAmount = Number(target.amount || 0);
      const targetShop = getShops().find((s) => s.id === target.shopId) || shops.find((s) => s.id === target.shopId);
      const resetMs = targetShop?.dueResetAt ? new Date(targetShop.dueResetAt).getTime() : 0;
      const colMs = new Date(target.date || target.updatedAt || 0).getTime();
      const wasBeforeReset = resetMs > 0 && Number.isFinite(colMs) && colMs <= resetMs;

      if (wasBeforeReset) {
        skippedDueReset = true;
      } else if (targetShop) {
        const nowIso = new Date().toISOString();
        const nowMs = Date.now();
        const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
        const updatedShop: Shop = {
          ...targetShop,
          previousDue: Math.max(0, +(Number(targetShop.previousDue || 0) + refundAmount).toFixed(2)),
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        saveShop(updatedShop);
        setShops((prev) => prev.map((s) => (s.id === updatedShop.id ? updatedShop : s)));
        applyShopDueDeltaInCloud(target.shopId, refundAmount)
          .then((cloudShop) => {
            if (!cloudShop) {
              return saveShopToCloud(updatedShop);
            }
            setShops((prev) => prev.map((s) => (s.id === cloudShop.id ? cloudShop : s)));
          })
          .catch(() => {});
      }
    }
    deleteDueCollection(id);
    deleteDueCollectionFromCloud(id).catch(() => {});
    reloadData();
    showToast(
      skippedDueReset
        ? 'পুরনো রেকর্ড মুছে ফেলা হয়েছে (দোকানের বকেয়া আগেই রিসেট থাকায় বকেয়া যোগ করা হয়নি)'
        : 'বকেয়া আদায়ের রেকর্ড মুছে দোকানের বকেয়া সমন্বয় করা হয়েছে',
      'info'
    );
  };

  const handleDeleteDueCollection = (id: string, skipConfirm = false) => {
    const target = dueCollections.find((c) => c.id === id);
    if (skipConfirm) {
      executeDeleteDueCollection(id);
      return;
    }
    requestDeletePermission({
      title: 'বকেয়া আদায় রেকর্ড ডিলিট পারমিশন',
      itemLabel: target ? `${target.shopName} - ৳${target.amount}` : `কালেকশন ID: ${id}`,
      message: 'আপনি কি নিশ্চিতভাবে এই বকেয়া জমার রেকর্ডটি মুছে ফেলতে চান? ডিলিট করলে আদায়কৃত টাকা দোকানের বকেয়ায় পুনরায় যোগ হবে।',
      confirmButtonText: 'হ্যাঁ, রেকর্ড ডিলিট করুন',
      onConfirm: () => executeDeleteDueCollection(id),
    });
  };

  const handleDeleteDueCollectionsBatch = (ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const count = ids.length;
    const allCols = getDueCollections();
    const targetCollections = allCols.filter((c) => ids.includes(c.id));
    const totalAmount = targetCollections.reduce((sum, c) => sum + (c.amount || 0), 0);

    requestDeletePermission({
      title: `নির্বাচিত ${count}টি বকেয়া হিস্ট্রি বাল্ক ডিলিট পারমিশন`,
      itemLabel: `মোট ${count} টি রেকর্ড (সর্বমোট আদায়ের পরিমাণ: ৳${totalAmount.toLocaleString()})`,
      isBulk: true,
      message: `আপনি কি নিশ্চিতভাবে নির্বাচিত ${count}টি বকেয়া আদায়ের রেকর্ড একসাথে ডিলিট করতে চান? ডিলিট করলে আদায়কৃত টাকা সংশ্লিষ্ট দোকানের বকেয়ায় সমন্বয় হয়ে রেকর্ডগুলো ক্লাউড ও ডিভাইস থেকে স্থায়ীভাবে মুছে যাবে।`,
      confirmButtonText: `হ্যাঁ, ${count}টি রেকর্ড বাল্ক ডিলিট করুন`,
      onConfirm: async () => {
        const latestShops = getShops();
        const refundByShop = new Map<string, number>();
        for (const col of targetCollections) {
          if (col.shopId && col.shopId !== 'shop-direct-customer' && Number(col.amount || 0) > 0) {
            const targetShop = latestShops.find((s) => s.id === col.shopId);
            const resetMs = targetShop?.dueResetAt ? new Date(targetShop.dueResetAt).getTime() : 0;
            const colMs = new Date(col.date || col.updatedAt || 0).getTime();
            const wasBeforeReset = resetMs > 0 && Number.isFinite(colMs) && colMs <= resetMs;
            if (!wasBeforeReset) {
              refundByShop.set(col.shopId, (refundByShop.get(col.shopId) || 0) + Number(col.amount || 0));
            }
          }
        }

        if (refundByShop.size > 0) {
          const nowIso = new Date().toISOString();
          const nowMs = Date.now();
          const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
          const updatedShopsMap = new Map<string, Shop>();

          refundByShop.forEach((refundAmt, shopId) => {
            const targetShop = latestShops.find((s) => s.id === shopId);
            if (!targetShop) return;
            const updatedShop: Shop = {
              ...targetShop,
              previousDue: Math.max(0, +(Number(targetShop.previousDue || 0) + refundAmt).toFixed(2)),
              updatedAt: nowIso,
              updatedAtMs: nowMs,
              _isOfflinePending: isCurrentlyOffline,
            };
            saveShop(updatedShop);
            updatedShopsMap.set(shopId, updatedShop);
            applyShopDueDeltaInCloud(shopId, refundAmt)
              .then((cloudShop) => {
                if (!cloudShop) {
                  return saveShopToCloud(updatedShop);
                }
                setShops((prev) => prev.map((s) => (s.id === cloudShop.id ? cloudShop : s)));
              })
              .catch(() => {});
          });

          if (updatedShopsMap.size > 0) {
            setShops((prev) => prev.map((s) => updatedShopsMap.get(s.id) || s));
          }
        }

        const remaining = deleteDueCollectionsBatchLocal(ids);
        setDueCollections(remaining);
        await deleteDueCollectionsBatchFromCloud(ids).catch(() => {});
        reloadData();
        showToast(`${count} টি বকেয়া হিস্ট্রি রেকর্ড ডিলিট ও দোকানের বকেয়া সমন্বয় সম্পন্ন!`, 'info');
      },
    });
  };

  // Next-Day Delivery & Cash/Due Settlement Handler
  const handleSettleOrderDelivery = (
    orderId: string,
    paidAmount: number,
    dueAmount: number,
    paymentMethod: PaymentMethod,
    notes?: string,
    returnAmount?: number,
    returnReason?: string,
    returnedItems?: ReturnedOrderItem[],
    settlementChannel?: PaymentMethod
  ) => {
    const ord = getOrders().find((o) => o.id === orderId) || orders.find((o) => o.id === orderId);
    if (!ord) return;

    const prevOrderDueApplied = ord.deliveryStatus === 'DELIVERED' ? ord.dueAmount || 0 : 0;
    const dueDelta = dueAmount - prevOrderDueApplied;

    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const visitDate = getLocalDateISO();

    let updatedShopDue = ord.totalOutstandingAfterOrder || 0;
    if (ord.shopId && ord.shopId !== 'shop-direct-customer') {
      const targetShop = getShops().find((s) => s.id === ord.shopId) || shops.find((s) => s.id === ord.shopId);
      if (targetShop) {
        updatedShopDue = Math.max(0, +(Number(targetShop.previousDue || 0) + dueDelta).toFixed(2));
        const updatedShop: Shop = {
          ...targetShop,
          previousDue: updatedShopDue,
          lastVisitDate: visitDate,
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        saveShop(updatedShop);
        applyShopDueDeltaInCloud(ord.shopId, dueDelta, { lastVisitDate: visitDate })
          .then((cloudShop) => {
            if (!cloudShop) {
              return saveShopToCloud(updatedShop);
            }
            setShops((prev) => prev.map((s) => (s.id === cloudShop.id ? cloudShop : s)));
          })
          .catch(() => {});
        setShops((prev) => prev.map((s) => (s.id === updatedShop.id ? updatedShop : s)));
      }
    }

    // Reconcile returned non-damaged stock by net diff (prevents double-restoration on re-settlement!)
    const latestProducts = getProducts();
    const buildRestoreMap = (list?: ReturnedOrderItem[]) => {
      const m = new Map<string, number>();
      if (!list || list.length === 0) return m;
      for (const ret of list) {
        if (ret.quantity > 0 && ret.actionNote !== 'ড্যামেজ / নষ্ট') {
          const prod = latestProducts.find(
            (p) =>
              p.id === ret.productId ||
              p.banglaName === ret.productName ||
              p.name === ret.productName
          );
          if (prod) {
            const restoreQty = calcStockDeductionInBaseUnit(prod, ret.quantity, ret.unit);
            if (restoreQty > 0) {
              m.set(prod.id, (m.get(prod.id) || 0) + restoreQty);
            }
          }
        }
      }
      return m;
    };

    const prevRestoreMap = ord.deliveryStatus === 'DELIVERED' ? buildRestoreMap(ord.returnedItems) : new Map<string, number>();
    const effectiveReturnedItems = returnedItems !== undefined ? returnedItems : ord.returnedItems;
    const newRestoreMap = buildRestoreMap(effectiveReturnedItems);
    const allProdIds = new Set<string>([...prevRestoreMap.keys(), ...newRestoreMap.keys()]);

    if (allProdIds.size > 0) {
      const updatedProdsMap = new Map<string, Product>();
      allProdIds.forEach((prodId) => {
        const netDelta = +(Number(newRestoreMap.get(prodId) || 0) - Number(prevRestoreMap.get(prodId) || 0)).toFixed(2);
        if (Math.abs(netDelta) < 0.0001) return;
        const prod = latestProducts.find((p) => p.id === prodId);
        if (!prod) return;
        adjustProductStock(prod.id, netDelta);
        const updatedProd: Product = {
          ...prod,
          stock: Math.max(0, +(Number(prod.stock || 0) + netDelta).toFixed(2)),
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        saveProduct(updatedProd);
        applyProductStockDeltaInCloud(prod.id, netDelta)
          .then((cloudProd) => {
            if (!cloudProd) {
              return saveProductToCloud(updatedProd);
            }
            setProducts((prev) => prev.map((p) => (p.id === prod.id ? cloudProd : p)));
          })
          .catch(() => {});
        updatedProdsMap.set(prodId, updatedProd);
      });
      if (updatedProdsMap.size > 0) {
        setProducts((prev) => prev.map((p) => updatedProdsMap.get(p.id) || p));
      }
    }

    const updatedOrder: Order = {
      ...ord,
      deliveryStatus: 'DELIVERED',
      deliveredAt: ord.deliveredAt || nowIso,
      paidAmount,
      dueAmount,
      paymentMethod,
      settlementChannel:
        settlementChannel ||
        (paymentMethod === 'BKASH' || paymentMethod === 'NAGAD' || paymentMethod === 'CASH'
          ? paymentMethod
          : ord.settlementChannel || 'CASH'),
      returnAmount: returnAmount !== undefined ? returnAmount : ord.returnAmount,
      returnReason: returnReason !== undefined ? returnReason : ord.returnReason,
      returnedItems: effectiveReturnedItems,
      totalOutstandingAfterOrder: updatedShopDue,
      notes: notes !== undefined ? notes : ord.notes,
      syncedWithSheets: false,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
      _isOfflinePending: isCurrentlyOffline,
    };

    saveOrder(updatedOrder);
    saveOrderToCloud(updatedOrder).catch(() => {});
    smartSaveOrder(updatedOrder).catch(() => {});
    if (selectedMemoOrder?.id === orderId) {
      setSelectedMemoOrder(updatedOrder);
    }
    reloadData();

    if (dueAmount > 0) {
      showToast(
        `ডেলিভারি সম্পন্ন! নগদ জমা: ৳${paidAmount.toLocaleString()}${(returnAmount || 0) > 0 ? `, রিটার্ন বাদ: ৳${(returnAmount || 0).toLocaleString()}` : ''} এবং বাকি ৳${dueAmount.toLocaleString()} দোকানের খাতায় যোগ হয়েছে।`,
        'success'
      );
    } else {
      showToast(
        `ডেলিভারি সম্পন্ন! সম্পূর্ণ নিট বিল ৳${paidAmount.toLocaleString()} নগদ আদায় হয়েছে।`,
        'success'
      );
    }
  };

  // Delivery status update
  const handleUpdateDeliveryStatus = (orderId: string, status: Order['deliveryStatus']) => {
    const ord = getOrders().find((o) => o.id === orderId) || orders.find((o) => o.id === orderId);
    if (!ord) return;

    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    // If reverting from DELIVERED to PENDING/CANCELLED, remove added shop due AND reverse restored return stock
    if (ord.deliveryStatus === 'DELIVERED' && status !== 'DELIVERED') {
      const prevDueFromOrder = ord.dueAmount || 0;
      if (prevDueFromOrder > 0 && ord.shopId && ord.shopId !== 'shop-direct-customer') {
        const targetShop = getShops().find((s) => s.id === ord.shopId) || shops.find((s) => s.id === ord.shopId);
        if (targetShop) {
          const updatedShop: Shop = {
            ...targetShop,
            previousDue: Math.max(0, +(Number(targetShop.previousDue || 0) - prevDueFromOrder).toFixed(2)),
            updatedAt: nowIso,
            updatedAtMs: nowMs,
            _isOfflinePending: isCurrentlyOffline,
          };
          saveShop(updatedShop);
          setShops((prev) => prev.map((s) => (s.id === updatedShop.id ? updatedShop : s)));
          applyShopDueDeltaInCloud(ord.shopId, -prevDueFromOrder)
            .then((cloudShop) => {
              if (!cloudShop) {
                return saveShopToCloud(updatedShop);
              }
              setShops((prev) => prev.map((s) => (s.id === cloudShop.id ? cloudShop : s)));
            })
            .catch(() => {});
        }
      }

      if (ord.returnedItems && ord.returnedItems.length > 0) {
        const latestProducts = getProducts();
        const revertMap = new Map<string, number>();
        for (const ret of ord.returnedItems) {
          if (ret.quantity > 0 && ret.actionNote !== 'ড্যামেজ / নষ্ট') {
            const prod = latestProducts.find(
              (p) =>
                p.id === ret.productId ||
                p.banglaName === ret.productName ||
                p.name === ret.productName
            );
            if (prod) {
              const qty = calcStockDeductionInBaseUnit(prod, ret.quantity, ret.unit);
              if (qty > 0) {
                revertMap.set(prod.id, (revertMap.get(prod.id) || 0) + qty);
              }
            }
          }
        }
        if (revertMap.size > 0) {
          const updatedProdsMap = new Map<string, Product>();
          revertMap.forEach((revertQty, prodId) => {
            const prod = latestProducts.find((p) => p.id === prodId);
            if (!prod) return;
            adjustProductStock(prodId, -revertQty);
            const updatedProd: Product = {
              ...prod,
              stock: Math.max(0, +(Number(prod.stock || 0) - revertQty).toFixed(2)),
              updatedAt: nowIso,
              updatedAtMs: nowMs,
              _isOfflinePending: isCurrentlyOffline,
            };
            saveProduct(updatedProd);
            applyProductStockDeltaInCloud(prodId, -revertQty)
              .then((cloudProd) => {
                if (!cloudProd) {
                  return saveProductToCloud(updatedProd);
                }
                setProducts((prev) => prev.map((p) => (p.id === prodId ? cloudProd : p)));
              })
              .catch(() => {});
            updatedProdsMap.set(prodId, updatedProd);
          });
          setProducts((prev) => prev.map((p) => updatedProdsMap.get(p.id) || p));
        }
      }

      const resetOrder: Order = {
        ...ord,
        deliveryStatus: status,
        deliveredAt: undefined,
        settlementChannel: undefined,
        paidAmount: 0,
        dueAmount: 0,
        returnAmount: 0,
        returnReason: '',
        returnedItems: [],
        syncedWithSheets: false,
        updatedAt: nowIso,
        updatedAtMs: nowMs,
        _isOfflinePending: isCurrentlyOffline,
      };
      saveOrder(resetOrder);
      saveOrderToCloud(resetOrder).catch(() => {});
      smartSaveOrder(resetOrder).catch(() => {});
    } else {
      updateOrderStatus(orderId, status);
      const nextOrder: Order = {
        ...ord,
        deliveryStatus: status,
        deliveredAt: status === 'DELIVERED' ? (ord.deliveredAt || nowIso) : ord.deliveredAt,
        updatedAt: nowIso,
        updatedAtMs: nowMs,
        _isOfflinePending: isCurrentlyOffline,
      };
      saveOrder(nextOrder);
      saveOrderToCloud(nextOrder).catch(() => {});
      smartSaveOrder(nextOrder).catch(() => {});
    }

    reloadData();
    showToast(
      status === 'DELIVERED'
        ? 'অর্ডারের ডেলিভারি সম্পন্ন হিসেবে চিহ্নিত হয়েছে'
        : 'অর্ডার অপেক্ষমান স্ট্যাটাসে রাখা হয়েছে',
      'info'
    );
  };

  // Start Memo Edit Handler (Navigates directly to Order Booking page in Edit Mode)
  const handleStartEditOrder = (order: Order) => {
    setIsMemoOpen(false);
    setIsMemoEditMode(false);
    setEditingOrder(order);
    setTargetOrderShopId(order.shopId);
    setActiveTab('order');
    showToast(`মেমো #${order.memoNumber} এডিট মোডে লোড করা হয়েছে`, 'info');
  };

  // Cancel Memo Edit Handler
  const handleCancelEditOrder = () => {
    setEditingOrder(null);
    setTargetOrderShopId(undefined);
    showToast('মেমো এডিট বাতিল করা হয়েছে', 'info');
  };

  // Update Order / Memo Edit Handler
  const handleUpdateOrder = (updatedOrder: Order) => {
    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    const latestOrders = getOrders();
    const oldOrder = latestOrders.find((o) => o.id === updatedOrder.id) || orders.find((o) => o.id === updatedOrder.id);
    const latestProducts = getProducts();

    // 1. Net inventory stock reconciliation across added, edited, AND removed items
    if (oldOrder) {
      const stockDeltaMap = new Map<string, number>();

      for (const item of oldOrder.items) {
        const prod = latestProducts.find(
          (p) =>
            p.id === item.productId ||
            p.banglaName === item.productName ||
            p.name === item.productName
        );
        if (prod) {
          const rawOldQty = (Number(item.quantity) || 0) + (Number(item.tradeOfferQty) || 0);
          const oldQty = calcStockDeductionInBaseUnit(prod, rawOldQty, item.unit);
          stockDeltaMap.set(prod.id, (stockDeltaMap.get(prod.id) || 0) + oldQty);
        }
      }

      for (const item of updatedOrder.items) {
        const prod = latestProducts.find(
          (p) =>
            p.id === item.productId ||
            p.banglaName === item.productName ||
            p.name === item.productName
        );
        if (prod) {
          const rawNewQty = (Number(item.quantity) || 0) + (Number(item.tradeOfferQty) || 0);
          const newQty = calcStockDeductionInBaseUnit(prod, rawNewQty, item.unit);
          stockDeltaMap.set(prod.id, (stockDeltaMap.get(prod.id) || 0) - newQty);
        }
      }

      const updatedProductsMap = new Map<string, Product>();
      stockDeltaMap.forEach((netDelta, prodId) => {
        if (Math.abs(netDelta) < 0.0001) return;
        const prod = latestProducts.find((p) => p.id === prodId);
        if (!prod) return;
        const nextStock = Math.max(0, +(Number(prod.stock || 0) + netDelta).toFixed(2));
        adjustProductStock(prod.id, netDelta);
        const updatedProd: Product = {
          ...prod,
          stock: nextStock,
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        saveProduct(updatedProd);
        applyProductStockDeltaInCloud(prod.id, netDelta)
          .then((cloudProd) => {
            if (!cloudProd) {
              return saveProductToCloud(updatedProd);
            }
            setProducts((prev) => prev.map((p) => (p.id === prod.id ? cloudProd : p)));
          })
          .catch(() => {});
        updatedProductsMap.set(prodId, updatedProd);
      });

      if (updatedProductsMap.size > 0) {
        setProducts((prev) => prev.map((p) => updatedProductsMap.get(p.id) || p));
      }
    }

    // 2. Reconcile DELIVERED shop due cleanly for same shop AND shop changes
    const latestShops = getShops();
    let finalOutstanding = updatedOrder.totalOutstandingAfterOrder || 0;
    const oldWasDeliveredWithShop =
      oldOrder &&
      oldOrder.deliveryStatus === 'DELIVERED' &&
      oldOrder.shopId &&
      oldOrder.shopId !== 'shop-direct-customer';
    const newIsDeliveredWithShop =
      updatedOrder.deliveryStatus === 'DELIVERED' &&
      updatedOrder.shopId &&
      updatedOrder.shopId !== 'shop-direct-customer';

    const oldDue = oldWasDeliveredWithShop ? Number(oldOrder.dueAmount || 0) : 0;
    const newDue = newIsDeliveredWithShop ? Number(updatedOrder.dueAmount || 0) : 0;

    const shopDueDeltaMap = new Map<string, number>();
    if (oldWasDeliveredWithShop && oldDue !== 0) {
      shopDueDeltaMap.set(oldOrder.shopId, (shopDueDeltaMap.get(oldOrder.shopId) || 0) - oldDue);
    }
    if (newIsDeliveredWithShop && newDue !== 0) {
      shopDueDeltaMap.set(updatedOrder.shopId, (shopDueDeltaMap.get(updatedOrder.shopId) || 0) + newDue);
    }

    if (shopDueDeltaMap.size > 0) {
      const updatedShopsMap = new Map<string, Shop>();
      shopDueDeltaMap.forEach((dueDelta, shopId) => {
        if (Math.abs(dueDelta) < 0.0001) return;
        const targetShop = latestShops.find((s) => s.id === shopId);
        if (!targetShop) return;
        const nextDue = Math.max(0, +(Number(targetShop.previousDue || 0) + dueDelta).toFixed(2));
        const updatedShop: Shop = {
          ...targetShop,
          previousDue: nextDue,
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        saveShop(updatedShop);
        applyShopDueDeltaInCloud(shopId, dueDelta)
          .then((cloudShop) => {
            if (!cloudShop) {
              return saveShopToCloud(updatedShop);
            }
            setShops((prev) => prev.map((s) => (s.id === cloudShop.id ? cloudShop : s)));
          })
          .catch(() => {});
        updatedShopsMap.set(shopId, updatedShop);
        if (shopId === updatedOrder.shopId) {
          finalOutstanding = nextDue;
        }
      });

      if (updatedShopsMap.size > 0) {
        setShops((prev) => prev.map((s) => updatedShopsMap.get(s.id) || s));
      }
    } else if (newIsDeliveredWithShop) {
      const targetShop = latestShops.find((s) => s.id === updatedOrder.shopId);
      if (targetShop) {
        finalOutstanding = Number(targetShop.previousDue || 0);
      }
    }

    const finalOrder: Order = {
      ...updatedOrder,
      totalOutstandingAfterOrder: finalOutstanding,
      syncedWithSheets: false,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
      _isOfflinePending: isCurrentlyOffline,
    };

    saveOrder(finalOrder);
    saveOrderToCloud(finalOrder).catch(() => {});
    smartSaveOrder(finalOrder).catch(() => {});
    setOrders((prev) => prev.map((o) => (o.id === finalOrder.id ? finalOrder : o)));
    setEditingOrder(null);
    setTargetOrderShopId(undefined);
    setSelectedMemoOrder(finalOrder);
    setIsMemoOpen(true);
    reloadData();
    showToast(`মেমো #${finalOrder.memoNumber} সফলভাবে আপডেট ও সংরক্ষিত হয়েছে!`, 'success');
  };

  // Delete Order Handler (Admin, with Permission Prompt)
  const executeDeleteOrder = (orderId: string) => {
    const target = getOrders().find((o) => o.id === orderId) || orders.find((o) => o.id === orderId);
    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    // 1. Reverse shop due if the deleted order had applied due when delivered
    if (
      target &&
      target.deliveryStatus === 'DELIVERED' &&
      (target.dueAmount || 0) > 0 &&
      target.shopId &&
      target.shopId !== 'shop-direct-customer'
    ) {
      const targetShop = getShops().find((s) => s.id === target.shopId) || shops.find((s) => s.id === target.shopId);
      if (targetShop) {
        const dueReversal = -(target.dueAmount || 0);
        const updatedShop: Shop = {
          ...targetShop,
          previousDue: Math.max(0, +(Number(targetShop.previousDue || 0) + dueReversal).toFixed(2)),
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        saveShop(updatedShop);
        applyShopDueDeltaInCloud(target.shopId, dueReversal)
          .then((cloudShop) => {
            if (!cloudShop) {
              return saveShopToCloud(updatedShop);
            }
            setShops((prev) => prev.map((s) => (s.id === cloudShop.id ? cloudShop : s)));
          })
          .catch(() => {});
        setShops((prev) => prev.map((s) => (s.id === updatedShop.id ? updatedShop : s)));
      }
    }

    // 2. Restore unreturned inventory stock back to warehouse when deleting a non-cancelled order
    if (target && target.deliveryStatus !== 'CANCELLED' && Array.isArray(target.items) && target.items.length > 0) {
      const latestProducts = getProducts();
      const restoreMap = new Map<string, number>();

      for (const item of target.items) {
        const prod = latestProducts.find(
          (p) =>
            p.id === item.productId ||
            p.banglaName === item.productName ||
            p.name === item.productName
        );
        if (prod) {
          const rawQty = (Number(item.quantity) || 0) + (Number(item.tradeOfferQty) || 0);
          const deductedBase = calcStockDeductionInBaseUnit(prod, rawQty, item.unit);
          if (deductedBase > 0) {
            restoreMap.set(prod.id, (restoreMap.get(prod.id) || 0) + deductedBase);
          }
        }
      }

      // Subtract non-damaged returned items that were already restored upon delivery settlement
      if (target.deliveryStatus === 'DELIVERED' && Array.isArray(target.returnedItems)) {
        for (const ret of target.returnedItems) {
          if (ret.quantity > 0 && ret.actionNote !== 'ড্যামেজ / নষ্ট') {
            const prod = latestProducts.find(
              (p) =>
                p.id === ret.productId ||
                p.banglaName === ret.productName ||
                p.name === ret.productName
            );
            if (prod) {
              const alreadyRestored = calcStockDeductionInBaseUnit(prod, ret.quantity, ret.unit);
              if (alreadyRestored > 0) {
                const prevAmt = restoreMap.get(prod.id) || 0;
                restoreMap.set(prod.id, Math.max(0, +(prevAmt - alreadyRestored).toFixed(2)));
              }
            }
          }
        }
      }

      const updatedProdsMap = new Map<string, Product>();
      restoreMap.forEach((restoreQty, prodId) => {
        if (restoreQty <= 0.0001) return;
        const prod = latestProducts.find((p) => p.id === prodId);
        if (!prod) return;
        adjustProductStock(prod.id, restoreQty);
        const updatedProd: Product = {
          ...prod,
          stock: Math.max(0, +(Number(prod.stock || 0) + restoreQty).toFixed(2)),
          updatedAt: nowIso,
          updatedAtMs: nowMs,
          _isOfflinePending: isCurrentlyOffline,
        };
        saveProduct(updatedProd);
        applyProductStockDeltaInCloud(prod.id, restoreQty)
          .then((cloudProd) => {
            if (!cloudProd) {
              return saveProductToCloud(updatedProd);
            }
            setProducts((prev) => prev.map((p) => (p.id === prod.id ? cloudProd : p)));
          })
          .catch(() => {});
        updatedProdsMap.set(prodId, updatedProd);
      });
      if (updatedProdsMap.size > 0) {
        setProducts((prev) => prev.map((p) => updatedProdsMap.get(p.id) || p));
      }
    }

    deleteOrder(orderId);
    deleteOrderFromCloud(orderId).catch(() => {});
    smartDeleteOrder(orderId).catch(() => {});
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    if (selectedMemoOrder?.id === orderId) {
      setIsMemoOpen(false);
      setSelectedMemoOrder(null);
    }
    showToast(`মেমো ${target?.memoNumber ? `#${target.memoNumber}` : ''} ডিলিট ও স্টক/বকেয়া সমন্বয় হয়েছে`, 'info');
  };

  const handleDeleteOrder = (orderId: string, skipConfirm = false) => {
    const target = orders.find((o) => o.id === orderId);
    if (skipConfirm) {
      executeDeleteOrder(orderId);
      return;
    }
    requestDeletePermission({
      title: 'অর্ডার / মেমো ডিলিট করার পারমিশন',
      itemLabel: target
        ? `মেমো #${target.memoNumber} — ${target.shopName} (৳${target.netTotal.toLocaleString()})`
        : `অর্ডার ID: ${orderId}`,
      message: `আপনি কি নিশ্চিতভাবে মেমো ${target?.memoNumber ? `#${target.memoNumber}` : ''} ডিলিট করতে চান? ডিলিট করলে এটি অর্ডার লিস্ট ও ক্লাউড থেকে স্থায়ীভাবে মুছে যাবে।`,
      confirmButtonText: 'হ্যাঁ, মেমো ডিলিট করুন',
      onConfirm: () => executeDeleteOrder(orderId),
    });
  };

  // ============================================================================
  // 1-Click Bulk Delete Handlers for Admin Panel (each with Permission Prompt)
  // ============================================================================
  const handleDeleteAllProducts = () => {
    requestDeletePermission({
      title: '১-ক্লিকে সকল পণ্য (Products) ডিলিট পারমিশন',
      itemLabel: `মোট ${products.length} টি পণ্য স্থায়ীভাবে ডিলিট হবে`,
      isBulk: true,
      message: `আপনি কি নিশ্চিতভাবে ইনভেন্টরি ও গোডাউনের সকল (${products.length}টি) পণ্য ১ ক্লিকে ডিলিট করতে চান?`,
      confirmButtonText: `হ্যাঁ, সব পণ্য (${products.length}টি) ডিলিট করুন`,
      onConfirm: async () => {
        const ids = deleteAllProductsLocal();
        setProducts([]);
        await deleteAllProductsFromCloud(ids).catch(() => {});
        reloadData();
        showToast('সকল পণ্য সফলভাবে ১-ক্লিকে ডিলিট করা হয়েছে!', 'info');
      },
    });
  };

  const handleDeleteAllShops = () => {
    requestDeletePermission({
      title: '১-ক্লিকে সকল দোকান (Shops) ডিলিট পারমিশন',
      itemLabel: `মোট ${shops.length} টি দোকান স্থায়ীভাবে ডিলিট হবে`,
      isBulk: true,
      message: `আপনি কি নিশ্চিতভাবে তালিকার সকল (${shops.length}টি) দোকান ১ ক্লিকে ডিলিট করতে চান?`,
      confirmButtonText: `হ্যাঁ, সব দোকান (${shops.length}টি) ডিলিট করুন`,
      onConfirm: async () => {
        const ids = deleteAllShopsLocal();
        setShops([]);
        await deleteAllShopsFromCloud(ids).catch(() => {});
        reloadData();
        showToast('সকল দোকান সফলভাবে ১-ক্লিকে ডিলিট করা হয়েছে!', 'info');
      },
    });
  };

  const handleDeleteAllOrders = () => {
    requestDeletePermission({
      title: '১-ক্লিকে সকল অর্ডার ও মেমো (Orders) ডিলিট পারমিশন',
      itemLabel: `মোট ${orders.length} টি অর্ডার/মেমো স্থায়ীভাবে ডিলিট হবে`,
      isBulk: true,
      message: `আপনি কি নিশ্চিতভাবে সিস্টেমের সকল (${orders.length}টি) অর্ডার ও মেমো ১ ক্লিকে ডিলিট করতে চান?`,
      confirmButtonText: `হ্যাঁ, সব মেমো (${orders.length}টি) ডিলিট করুন`,
      onConfirm: async () => {
        const ids = deleteAllOrdersLocal();
        setOrders([]);
        await deleteAllOrdersFromCloud(ids).catch(() => {});
        reloadData();
        showToast('সকল অর্ডার ও মেমো সফলভাবে ১-ক্লিকে ডিলিট করা হয়েছে!', 'info');
      },
    });
  };

  const handleDeleteAllCategories = () => {
    requestDeletePermission({
      title: '১-ক্লিকে সকল ক্যাটাগরি (Categories) ডিলিট পারমিশন',
      itemLabel: `মোট ${categories.length} টি ক্যাটাগরি স্থায়ীভাবে ডিলিট হবে`,
      isBulk: true,
      message: `আপনি কি নিশ্চিতভাবে সকল (${categories.length}টি) ক্যাটাগরি ১ ক্লিকে ডিলিট করতে চান?`,
      confirmButtonText: `হ্যাঁ, সব ক্যাটাগরি (${categories.length}টি) ডিলিট করুন`,
      onConfirm: async () => {
        const ids = deleteAllCategoriesLocal();
        setCategories([]);
        await deleteAllCategoriesFromCloud(ids).catch(() => {});
        reloadData();
        showToast('সকল ক্যাটাগরি সফলভাবে ১-ক্লিকে ডিলিট করা হয়েছে!', 'info');
      },
    });
  };

  const handleDeleteAllRoutes = () => {
    requestDeletePermission({
      title: '১-ক্লিকে সকল রুট ও এরিয়া (Routes) ডিলিট পারমিশন',
      itemLabel: `মোট ${routes.length} টি রুট স্থায়ীভাবে ডিলিট হবে`,
      isBulk: true,
      message: `আপনি কি নিশ্চিতভাবে সকল (${routes.length}টি) রুট/এরিয়া ১ ক্লিকে ডিলিট করতে চান?`,
      confirmButtonText: `হ্যাঁ, সব রুট (${routes.length}টি) ডিলিট করুন`,
      onConfirm: async () => {
        const ids = deleteAllRoutesLocal();
        setRoutes([]);
        await deleteAllRoutesFromCloud(ids).catch(() => {});
        reloadData();
        showToast('সকল রুট সফলভাবে ১-ক্লিকে ডিলিট করা হয়েছে!', 'info');
      },
    });
  };

  const handleDeleteAllDailyExpenses = () => {
    requestDeletePermission({
      title: '১-ক্লিকে সকল দৈনিক খরচ (Expenses) ডিলিট পারমিশন',
      itemLabel: `মোট ${dailyExpenses.length} টি খরচের হিসাব ডিলিট হবে`,
      isBulk: true,
      message: `আপনি কি নিশ্চিতভাবে সকল (${dailyExpenses.length}টি) দৈনিক খরচের এন্ট্রি ১ ক্লিকে ডিলিট করতে চান?`,
      confirmButtonText: `হ্যাঁ, সব খরচ (${dailyExpenses.length}টি) ডিলিট করুন`,
      onConfirm: async () => {
        const ids = deleteAllDailyExpensesLocal();
        setDailyExpenses([]);
        await deleteAllDailyExpensesFromCloud(ids).catch(() => {});
        reloadData();
        showToast('সকল দৈনিক খরচের হিসাব ১-ক্লিকে ডিলিট করা হয়েছে!', 'info');
      },
    });
  };

  const handleDeleteAllDueCollections = () => {
    requestDeletePermission({
      title: '১-ক্লিকে সকল বকেয়া আদায় হিস্ট্রি ডিলিট পারমিশন',
      itemLabel: `মোট ${dueCollections.length} টি বকেয়া আদায় রেকর্ড ডিলিট হবে`,
      isBulk: true,
      message: `আপনি কি নিশ্চিতভাবে সকল (${dueCollections.length}টি) বকেয়া আদায়ের হিস্ট্রি ১ ক্লিকে ডিলিট করতে চান?`,
      confirmButtonText: `হ্যাঁ, সব কালেকশন হিস্ট্রি ডিলিট করুন`,
      onConfirm: async () => {
        const ids = deleteAllDueCollectionsLocal();
        setDueCollections([]);
        await deleteAllDueCollectionsFromCloud(ids).catch(() => {});
        reloadData();
        showToast('সকল বকেয়া আদায় হিস্ট্রি ১-ক্লিকে ডিলিট করা হয়েছে!', 'info');
      },
    });
  };

  const handleResetAllShopDues = () => {
    const shopsWithDue = shops.filter((s) => (s.previousDue || 0) > 0).length;
    requestDeletePermission({
      title: '১-ক্লিকে সকল দোকানের বকেয়া (Due) জিরো/রিসেট পারমিশন',
      itemLabel: `${shopsWithDue} টি দোকানের বকেয়া ৳০ করা হবে`,
      isBulk: true,
      message: 'আপনি কি নিশ্চিতভাবে সকল দোকানের পূর্বের বকেয়া (Previous Due) ১ ক্লিকে মুছে ৳০ (শূন্য) করতে চান?',
      confirmButtonText: 'হ্যাঁ, সব বকেয়া ৳০ করুন',
      onConfirm: async () => {
        const updated = resetAllShopDuesLocal();
        setShops(updated);
        const allIds = updated.map((s) => s.id);
        await resetBatchShopDuesInCloud(allIds, updated).catch(() => {});
        reloadData();
        showToast('সকল দোকানের বকেয়া সফলভাবে ৳০ (রিসেট) করা হয়েছে!', 'success');
      },
    });
  };

  const handleResetSingleShopDue = (shopId: string, skipConfirm = false) => {
    const target = shops.find((s) => s.id === shopId);
    if (!target) return;
    const execute = () => {
      const updated = resetShopDueLocal(shopId);
      setShops(updated);
      const updatedShop = updated.find((s) => s.id === shopId);
      if (updatedShop) {
        saveShopToCloud(updatedShop).catch(() => {});
      }
      showToast(`${target.name}-এর বকেয়া সফলভাবে ৳০ (শূন্য) করা হয়েছে!`, 'success');
    };

    if (skipConfirm) {
      execute();
      return;
    }

    requestDeletePermission({
      title: 'দোকানের বকেয়া মুছে ৳০ (শূন্য) করার পারমিশন',
      itemLabel: `${target.name} • বর্তমান বকেয়া: ৳${(target.previousDue || 0).toLocaleString()}`,
      message: `আপনি কি নিশ্চিতভাবে ${target.name}-এর বর্তমান বকেয়া ৳${(target.previousDue || 0).toLocaleString()} মুছে ৳০ (শূন্য) করতে চান? দোকানটি তালিকায় থাকবে, শুধু বকেয়ার অঙ্ক ০ হবে।`,
      confirmButtonText: 'হ্যাঁ, বকেয়া ৳০ করুন',
      onConfirm: execute,
    });
  };

  const handleResetBatchShopDues = (shopIds: string[], skipConfirm = false) => {
    if (!shopIds || shopIds.length === 0) return;
    const targetShops = shops.filter((s) => shopIds.includes(s.id));
    const totalDue = targetShops.reduce((sum, s) => sum + (s.previousDue || 0), 0);

    const execute = async () => {
      const updated = resetBatchShopDuesLocal(shopIds);
      setShops(updated);
      await resetBatchShopDuesInCloud(shopIds, updated).catch(() => {});
      showToast(`বাছাইকৃত ${shopIds.length}টি দোকানের বকেয়া সফলভাবে ৳০ (শূন্য) করা হয়েছে!`, 'success');
    };

    if (skipConfirm) {
      execute();
      return;
    }

    requestDeletePermission({
      title: 'বাছাইকৃত দোকানের বকেয়া বাল্ক ৳০ (শূন্য) করার পারমিশন',
      itemLabel: `মোট ${shopIds.length}টি দোকান (সর্বমোট বকেয়া: ৳${totalDue.toLocaleString()})`,
      isBulk: true,
      message: `আপনি কি নিশ্চিতভাবে নির্বাচিত ${shopIds.length}টি দোকানের সকল বকেয়া (মোট ৳${totalDue.toLocaleString()}) একসাথে মুছে ৳০ (শূন্য) করতে চান? দোকানগুলো তালিকায় বহাল থাকবে, শুধু বকেয়ার অঙ্ক ০ হবে।`,
      confirmButtonText: `হ্যাঁ, ${shopIds.length}টি দোকানের বকেয়া ৳০ করুন`,
      onConfirm: execute,
    });
  };

  const handleDeleteAllStaffEmails = () => {
    const removableCount = authorizedEmails.filter((a) => !isMainSuperAdmin(a.email)).length;
    requestDeletePermission({
      title: '১-ক্লিকে সকল স্টাফ ইমেইল (SR/DSR) ডিলিট পারমিশন',
      itemLabel: `${removableCount} টি স্টাফ ইমেইল ডিলিট হবে (সুপার এডমিন সুরক্ষিত থাকবে)`,
      isBulk: true,
      message: `আপনি কি নিশ্চিতভাবে প্রধান সুপার এডমিন ব্যতীত বাকি সকল (${removableCount}টি) স্টাফ ইমেইল ১ ক্লিকে ডিলিট করতে চান?`,
      confirmButtonText: 'হ্যাঁ, সব স্টাফ ইমেইল ডিলিট করুন',
      onConfirm: async () => {
        const removed = deleteAllStaffAuthorizedEmailsLocal();
        await deleteAllStaffAuthorizedEmailsFromCloud(removed).catch(() => {});
        reloadData();
        showToast('সকল স্টাফ ইমেইল সফলভাবে ডিলিট করা হয়েছে!', 'info');
      },
    });
  };

  const handleDeleteEverythingAllAtOnce = () => {
    requestDeletePermission({
      title: '১-ক্লিকে সম্পূর্ণ সিস্টেমের সকল ডাটা ক্লিয়ার পারমিশন',
      itemLabel: `পণ্য (${products.length}), দোকান (${shops.length}), মেমো (${orders.length}), ক্যাটাগরি (${categories.length}), রুট (${routes.length}), খরচ (${dailyExpenses.length})`,
      isBulk: true,
      message:
        'মহা সতর্কতা: আপনি কি নিশ্চিতভাবে ১-ক্লিকে সিস্টেমের সকল পণ্য, সকল দোকান, সকল অর্ডার/মেমো, ক্যাটাগরি, রুট, দৈনিক খরচ এবং বকেয়া হিস্ট্রি একসাথে মুছে ফেলতে চান?',
      confirmButtonText: 'হ্যাঁ, ১-ক্লিকে সবকিছু ডিলিট করুন',
      onConfirm: async () => {
        const pIds = deleteAllProductsLocal();
        const sIds = deleteAllShopsLocal();
        const oIds = deleteAllOrdersLocal();
        const cIds = deleteAllCategoriesLocal();
        const rIds = deleteAllRoutesLocal();
        const eIds = deleteAllDailyExpensesLocal();
        const dIds = deleteAllDueCollectionsLocal();
        clearAllMockDataLocal();

        await Promise.all([
          deleteAllProductsFromCloud(pIds).catch(() => {}),
          deleteAllShopsFromCloud(sIds).catch(() => {}),
          deleteAllOrdersFromCloud(oIds).catch(() => {}),
          deleteAllCategoriesFromCloud(cIds).catch(() => {}),
          deleteAllRoutesFromCloud(rIds).catch(() => {}),
          deleteAllDailyExpensesFromCloud(eIds).catch(() => {}),
          deleteAllDueCollectionsFromCloud(dIds).catch(() => {}),
          clearAllCloudMockData().catch(() => {}),
        ]);

        reloadData();
        showToast('সম্পূর্ণ সিস্টেমের সকল ডাটা সফলভাবে ১-ক্লিকে ক্লিয়ার করা হয়েছে!', 'success');
      },
    });
  };

  // Manual Sync with Google Sheets
  const handleSyncWithSheets = async () => {
    if (!isOnline) {
      showToast('ইন্টারনেট সংযোগ নেই। অনলাইন হয়ে আবার চেষ্টা করুন।', 'error');
      return;
    }

    const pendingOrders = getPendingSyncOrders();
    const ordersToSync = pendingOrders.length > 0 ? pendingOrders : orders;

    if (ordersToSync.length === 0) {
      showToast('সিঙ্ক করার মতো কোনো অর্ডার নেই', 'info');
      return;
    }

    setIsSyncing(true);
    try {
      const result = await syncOrdersToGoogleSheets(
        ordersToSync,
        products,
        userProfile?.accessToken
      );

      if (result.success) {
        markOrdersAsSynced(ordersToSync.map((o) => o.id));
        if (result.spreadsheetUrl) {
          setSpreadsheetUrl(result.spreadsheetUrl);
          localStorage.setItem('munsi_sheet_url', result.spreadsheetUrl);
        }
        reloadData();
        showToast(
          `গুগল শিটে ${ordersToSync.length}টি অর্ডার সফলভাবে সিঙ্ক হয়েছে!`,
          'success'
        );
      } else {
        throw new Error(result.error || 'গুগল শিট সিঙ্ক ব্যর্থ হয়েছে');
      }
    } catch (e: any) {
      console.error('Sync failed:', e);
      showToast(e.message || 'গুগল শিট সিঙ্ক ব্যর্থ হয়েছে। অনুগ্রহ করে গুগল লগইন চেক করুন।', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  // Manual Google Drive Backup
  const handleBackupToDrive = async () => {
    if (!isOnline) {
      showToast('ড্রাইভ ব্যাকআপের জন্য ইন্টারনেট সংযোগ প্রয়োজন', 'error');
      return;
    }

    setIsSyncing(true);
    try {
      const result = await backupAllDataToGoogleDrive(userProfile?.accessToken);
      if (result.success) {
        if (result.fileUrl) {
          setLastDriveBackupLink(result.fileUrl);
        }
        showToast('গুগল ড্রাইভে সম্পূর্ণ ডাটাবেজ সফলভাবে ব্যাকআপ হয়েছে!', 'success');
      } else {
        throw new Error(result.error || 'ড্রাইভ ব্যাকআপ ব্যর্থ হয়েছে');
      }
    } catch (e: any) {
      console.error('Drive backup failed:', e);
      showToast(e.message || 'ড্রাইভে ব্যাকআপ ব্যর্থ হয়েছে', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  // Gmail & Email Backup
  const handleSendEmailBackup = async (recipientEmail?: string) => {
    try {
      const email = recipientEmail || userProfile?.email || 'foridahmed6682@gmail.com';
      const res = await sendBackupToGmail(orders, products, shops, categories, routes, email);
      showToast(res.message, 'success');
    } catch (e: any) {
      console.error('Email backup failed:', e);
      showToast('জিমেইল ব্যাকআপ পাঠাতে সমস্যা হয়েছে', 'error');
    }
  };

  // 1-Click Orders CSV Download
  const handleDownloadOrdersCSV = () => {
    try {
      downloadOrdersCSV(orders);
      showToast('দৈনিক সকল অর্ডার এক্সেল (CSV) ফাইলে ডাউনলোড হয়েছে!', 'success');
    } catch (e: any) {
      showToast('CSV ফাইল তৈরি করতে সমস্যা হয়েছে', 'error');
    }
  };

  // 1-Click Inventory CSV Download
  const handleDownloadInventoryCSV = () => {
    try {
      downloadInventoryCSV(products);
      showToast('ইনভেন্টরি ও স্টক রিপোর্ট (CSV) ডাউনলোড হয়েছে!', 'success');
    } catch (e: any) {
      showToast('ইনভেন্টরি রিপোর্ট তৈরি করতে সমস্যা হয়েছে', 'error');
    }
  };

  // 1-Click Shops CSV Download
  const handleDownloadShopsCSV = () => {
    try {
      downloadShopsCSV(shops);
      showToast('দোকান ও বাকি খাতার তালিকা (CSV) ডাউনলোড হয়েছে!', 'success');
    } catch (e: any) {
      showToast('দোকান তালিকা তৈরি করতে সমস্যা হয়েছে', 'error');
    }
  };

  // Full Database Backup JSON Download
  const handleDownloadFullBackupJSON = () => {
    try {
      const backup = generateFullBackupObject(orders, products, shops, categories, routes, {
        dueCollections,
        dailyExpenses,
        authorizedEmails,
        businessInfo,
        triggerReason: 'ম্যানুয়াল ফুল ব্যাকআপ',
      });
      saveAutoBackupSnapshot(backup, 'ম্যানুয়াল ব্যাকআপ ডাউনলোড');
      const today = getLocalDateISO();
      downloadJSONFile(backup, `MunsiStore_FullBackup_${today}.json`);
      showToast('সম্পূর্ণ ডাটাবেজ ব্যাকআপ (JSON) সফলভাবে ডাউনলোড হয়েছে!', 'success');
    } catch (e: any) {
      showToast('ব্যাকআপ ফাইল তৈরিতে সমস্যা হয়েছে', 'error');
    }
  };

  // Automatic Background Rolling Snapshot & 3x Daily Scheduled Auto-Download (9:00 AM, 8:00 PM, 10:00 PM)
  useEffect(() => {
    if (activeSimulatedRole !== 'admin') return;
    if (orders.length === 0 && products.length === 0 && shops.length === 0) return;

    const runScheduledBackupCheck = (saveSnap = false) => {
      const fullBackup = generateFullBackupObject(orders, products, shops, categories, routes, {
        dueCollections,
        dailyExpenses,
        authorizedEmails,
        businessInfo,
        triggerReason: 'স্বয়ংক্রিয় ব্যাকআপ',
      });
      if (saveSnap) {
        saveAutoBackupSnapshot(fullBackup, 'স্বয়ংক্রিয় ব্যাকআপ');
      }
      const slotLabel = checkAndTriggerDailyAutoDownload(fullBackup);
      if (slotLabel) {
        saveAutoBackupSnapshot(fullBackup, `অটো-ডাউনলোড (${slotLabel})`);
        showToast(`অটো-ব্যাকআপ ফাইল (${slotLabel}) ডিভাইসে স্বয়ংক্রিয়ভাবে ডাউনলোড হয়েছে!`, 'success');
      }
    };

    const timer = setTimeout(() => {
      runScheduledBackupCheck(true);
    }, 3000);

    // Check every 25 seconds so if the clock reaches 9:00 AM, 8:00 PM, or 10:00 PM while app is open, it downloads on time
    const interval = setInterval(() => {
      runScheduledBackupCheck(false);
    }, 25000);

    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [orders, products, shops, categories, routes, dueCollections, dailyExpenses, authorizedEmails, businessInfo, activeSimulatedRole]);

  // 1-Click Force Deep Cloud & Server Mirror Recovery
  const handleForceCloudRecovery = async () => {
    try {
      showToast('ফায়ারবেজ Write-Channel ও সার্ভার মিরর থেকে সকল ডাটা রিকভারি হচ্ছে...', 'info');
      const [recoverRes, tombDoc, catProds, catShops, catOrders, catCats, catRoutes, catDues, catExps] = await Promise.all([
        fetch('/api/diagnostics/recover', { method: 'POST' })
          .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('application/json') ? r.json() : null))
          .catch(() => null),
        readFirestoreDocDirect('settings/cloud_catalog_tombstones'),
        readFirestoreCatalogDirect<Product>('products'),
        readFirestoreCatalogDirect<Shop>('shops'),
        readFirestoreCatalogDirect<Order>('orders'),
        readFirestoreCatalogDirect<Category>('categories'),
        readFirestoreCatalogDirect<Route>('routes'),
        readFirestoreCatalogDirect<DueCollectionRecord>('dueCollections'),
        readFirestoreCatalogDirect<DailyExpenseRecord>('dailyExpenses'),
      ]);

      const mirror = recoverRes?.mirror || (await fetchServerDatabaseMirror());
      if (mirror?.tombstones && typeof mirror.tombstones === 'object') {
        absorbMirrorTombstones(mirror.tombstones);
      }
      if (tombDoc?.tombstonesJson && typeof tombDoc.tombstonesJson === 'string') {
        try {
          const parsedTomb = JSON.parse(tombDoc.tombstonesJson);
          if (parsedTomb && typeof parsedTomb === 'object') {
            absorbMirrorTombstones(parsedTomb);
          }
        } catch {}
      }

      const getTimeMs = (it: any): number => {
        if (!it) return 0;
        if (typeof it.updatedAtMs === 'number' && !isNaN(it.updatedAtMs) && it.updatedAtMs > 0) return it.updatedAtMs;
        if (it.updatedAt) {
          const parsed = new Date(it.updatedAt).getTime();
          if (!isNaN(parsed) && parsed > 0) return parsed;
        }
        return 0;
      };
      const cleanImg = (u: any): string => (typeof u === 'string' && !u.startsWith('blob:') ? u.trim() : '');
      const isPlaceholderImg = (u: string): boolean => u.includes('photo-1542838132-92c53300491e');

      const mergeList = <T extends Record<string, any>>(a: T[], b: T[], c: T[], del: Set<string>, idKey = 'id'): T[] => {
        const map = new Map<string, T>();
        for (const list of [a, b, c]) {
          for (const item of list || []) {
            const k = item?.[idKey] ? String(item[idKey]) : '';
            if (!k || del.has(k) || isEntityPendingDelete(k)) continue;
            const prev = map.get(k);
            if (!prev) {
              const cleanFirst: any = { ...item };
              delete cleanFirst._offlineBlobUrl;
              map.set(k, cleanFirst);
              continue;
            }
            const prevPending = Boolean((prev as any)._isOfflinePending);
            const itemPending = Boolean((item as any)._isOfflinePending);
            const prevTime = getTimeMs(prev);
            const itemTime = getTimeMs(item);
            const itemWins =
              itemPending ||
              (!prevPending && (itemTime > prevTime || (itemTime === prevTime && prevTime === 0)));
            const base = itemWins ? prev : item;
            const winner = itemWins ? item : prev;
            const prevImg = cleanImg(prev.imageUrl);
            const itemImg = cleanImg(item.imageUrl);
            const winnerImg = itemWins ? itemImg : prevImg;
            const loserImg = itemWins ? prevImg : itemImg;
            const isStrictlyWinnerNewer = itemWins
              ? itemPending || itemTime > prevTime
              : prevPending || prevTime > itemTime;

            let finalImg = '';
            if (winnerImg && !isPlaceholderImg(winnerImg)) {
              finalImg = winnerImg;
            } else if (loserImg && !isPlaceholderImg(loserImg) && !isStrictlyWinnerNewer) {
              finalImg = loserImg;
            } else if (winnerImg) {
              finalImg = winnerImg;
            } else if (loserImg.startsWith('data:') && !isStrictlyWinnerNewer) {
              finalImg = loserImg;
            } else if (!winnerImg && loserImg && itemTime === prevTime) {
              finalImg = loserImg;
            }

            const mergedRow: any = {
              ...base,
              ...winner,
              ...('imageUrl' in prev || 'imageUrl' in item ? { imageUrl: finalImg } : {}),
              _isOfflinePending: prevPending || itemPending,
            };
            delete mergedRow._offlineBlobUrl;
            map.set(k, mergedRow);
          }
        }
        return Array.from(map.values());
      };

      const mergedProds = mergeList(getProducts(), mirror?.products || [], catProds, getCombinedDeletedIds('products'));
      const mergedShops = mergeList(getShops(), mirror?.shops || [], catShops, getCombinedDeletedIds('shops'));
      const mergedOrders = mergeList(getOrders(), mirror?.orders || [], catOrders, getCombinedDeletedIds('orders')).sort(
        (a, b) => new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime()
      );
      const mergedCats = mergeList(getCategories(), mirror?.categories || [], catCats, getCombinedDeletedIds('categories'));
      const mergedRoutes = mergeList(getRoutes(), mirror?.routes || [], catRoutes, getCombinedDeletedIds('routes'));
      const mergedDues = mergeList(getDueCollections(), mirror?.dueCollections || [], catDues, getCombinedDeletedIds('dueCollections')).sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      const mergedExps = mergeList(getDailyExpenses(), mirror?.dailyExpenses || [], catExps, getCombinedDeletedIds('dailyExpenses')).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

      saveProducts(mergedProds);
      setProducts(mergedProds);
      saveShops(mergedShops);
      setShops(mergedShops);
      saveOrders(mergedOrders);
      setOrders(mergedOrders);
      saveCategories(mergedCats);
      setCategories(mergedCats);
      saveRoutes(mergedRoutes);
      setRoutes(mergedRoutes);
      saveDueCollections(mergedDues);
      setDueCollections(mergedDues);
      saveDailyExpenses(mergedExps);
      setDailyExpenses(mergedExps);

      await pushBulkDataToServerMirror({
        products: mergedProds,
        shops: mergedShops,
        orders: mergedOrders,
        categories: mergedCats,
        routes: mergedRoutes,
        dueCollections: mergedDues,
        dailyExpenses: mergedExps,
      });

      reloadData();
      showToast(
        `ডাটা রিকভারি সম্পন্ন! মোট পণ্য: ${mergedProds.length}টি, দোকান: ${mergedShops.length}টি, মেমো: ${mergedOrders.length}টি পাওয়া গেছে।`,
        'success'
      );
    } catch (err: any) {
      showToast('ডাটা রিকভারি করার সময় সমস্যা হয়েছে', 'error');
    }
  };

  // Restore Database from JSON Backup or Snapshot (Race-Condition-Free & Unblocks Deleted Tombstones)
  const handleRestoreFromBackupJSON = async (
    rawBackupData: FullBackupData,
    mode: 'replace' | 'merge' = 'replace'
  ) => {
    try {
      setRestoreCooldown(20000);
      resetFirestoreQuotaCircuitBreakers();

      // Unwrap if a snapshot wrapper object was passed directly
      const backupData: FullBackupData =
        (rawBackupData as any)?.data && typeof (rawBackupData as any).data === 'object'
          ? (rawBackupData as any).data
          : rawBackupData;

      const existingProducts = getProducts();
      const existingShops = getShops();
      const existingOrders = getOrders();
      const existingCategories = getCategories();
      const existingRoutes = getRoutes();

      // 1. Unblock all IDs in the backup/snapshot from DELETED_* tombstones in storage
      prepareDeletedIdsForRestore(
        {
          products: Array.isArray(backupData.products) ? backupData.products : undefined,
          shops: Array.isArray(backupData.shops) ? backupData.shops : undefined,
          orders: Array.isArray(backupData.orders) ? backupData.orders : undefined,
          categories: Array.isArray(backupData.categories) ? backupData.categories : undefined,
          routes: Array.isArray(backupData.routes) ? backupData.routes : undefined,
          dueCollections: Array.isArray(backupData.dueCollections) ? backupData.dueCollections : undefined,
          dailyExpenses: Array.isArray(backupData.dailyExpenses) ? backupData.dailyExpenses : undefined,
        },
        mode
      );

      const mergeItems = <T extends Record<string, any>>(base: T[], incoming: T[], idKey = 'id'): T[] => {
        const map = new Map<string, T>();
        for (const item of base || []) {
          const k = item?.[idKey] ? String(item[idKey]) : '';
          if (k) map.set(k, item);
        }
        for (const item of incoming || []) {
          const k = item?.[idKey] ? String(item[idKey]) : '';
          if (k) {
            const prev = map.get(k);
            map.set(
              k,
              prev
                ? {
                    ...prev,
                    ...item,
                    ...(prev.imageUrl && !item.imageUrl ? { imageUrl: prev.imageUrl } : {}),
                  }
                : item
            );
          }
        }
        return Array.from(map.values());
      };

      const incomingProducts = Array.isArray(backupData.products) ? backupData.products : [];
      const finalProducts = (
        mode === 'merge' ? mergeItems(existingProducts, incomingProducts) : incomingProducts
      ).map((p) => {
        if (!p.imageUrl) {
          const match = existingProducts.find((ep) => ep.id === p.id);
          if (match?.imageUrl) return { ...p, imageUrl: match.imageUrl };
        }
        return p;
      });

      const incomingShops = Array.isArray(backupData.shops) ? backupData.shops : [];
      const finalShops = mode === 'merge' ? mergeItems(existingShops, incomingShops) : incomingShops;

      const incomingOrders = Array.isArray(backupData.orders) ? backupData.orders : [];
      const finalOrders = (
        mode === 'merge' ? mergeItems(existingOrders, incomingOrders) : incomingOrders
      ).sort((a, b) => new Date(b.orderDate || 0).getTime() - new Date(a.orderDate || 0).getTime());

      const incomingCategories = Array.isArray(backupData.categories) ? backupData.categories : [];
      const finalCategories =
        mode === 'merge'
          ? mergeItems(existingCategories, incomingCategories)
          : incomingCategories.length > 0
          ? incomingCategories
          : existingCategories;

      const incomingRoutes = Array.isArray(backupData.routes) ? backupData.routes : [];
      const finalRoutes =
        mode === 'merge'
          ? mergeItems(existingRoutes, incomingRoutes)
          : incomingRoutes.length > 0
          ? incomingRoutes
          : existingRoutes;

      const incomingDueCollections = Array.isArray(backupData.dueCollections) ? backupData.dueCollections : [];
      const finalDueCollections =
        mode === 'merge' ? mergeItems(getDueCollections(), incomingDueCollections) : incomingDueCollections;

      const incomingDailyExpenses = Array.isArray(backupData.dailyExpenses) ? backupData.dailyExpenses : [];
      const finalDailyExpenses =
        mode === 'merge' ? mergeItems(getDailyExpenses(), incomingDailyExpenses) : incomingDailyExpenses;

      const incomingAuthEmails = Array.isArray(backupData.authorizedEmails) ? backupData.authorizedEmails : [];
      const finalAuthEmails =
        mode === 'merge'
          ? mergeItems(getAuthorizedEmails(), incomingAuthEmails, 'email')
          : incomingAuthEmails.length > 0
          ? incomingAuthEmails
          : getAuthorizedEmails();

      const finalBizInfo = backupData.businessInfo
        ? { ...getBusinessInfo(), ...backupData.businessInfo }
        : getBusinessInfo();

      // 2. Clear old offline queue to prevent stale offline overwrites
      clearAllOfflineQueue();

      // 3. STEP 1: UPLOAD TO FIREBASE FIRST (Exact cloud synchronization)
      showToast('ব্যাকআপ ফাইল ফায়ারবেজে আপলোড হচ্ছে...', 'info');
      try {
        await restoreBulkDataToFirestore({
          products: finalProducts,
          shops: finalShops,
          orders: finalOrders,
          categories: finalCategories,
          routes: finalRoutes,
          dueCollections: finalDueCollections,
          dailyExpenses: finalDailyExpenses,
          authorizedEmails: finalAuthEmails,
          businessInfo: finalBizInfo,
          mode,
        });

        await pushBulkDataToServerMirror({
          replaceAll: mode === 'replace',
          products: finalProducts,
          shops: finalShops,
          orders: finalOrders,
          categories: finalCategories,
          routes: finalRoutes,
          dueCollections: finalDueCollections,
          dailyExpenses: finalDailyExpenses,
          authorizedEmails: finalAuthEmails,
          businessInfo: finalBizInfo,
        });
      } catch (cloudErr) {
        console.warn('Direct cloud restore warning (proceeding with local & idb):', cloudErr);
      }

      // 4. STEP 2: SAVE TO BROWSER INDEXEDDB (High-capacity offline persistence)
      if (isIndexedDBSupported()) {
        try {
          await syncAppDataToIndexedDB({
            products: finalProducts,
            shops: finalShops,
            orders: finalOrders,
            categories: finalCategories,
            routes: finalRoutes,
            dueCollections: finalDueCollections,
            dailyExpenses: finalDailyExpenses,
          });
          for (const p of finalProducts) {
            if (p.id && p.imageUrl) {
              saveProductImageToIndexedDB(p.id, p.imageUrl).catch(() => {});
            }
          }
        } catch (idbErr) {
          console.warn('IndexedDB backup sync warning:', idbErr);
        }
      }

      // Sync into Two-Way Sync Engine IndexedDB store
      syncBulkOrdersToEngine(finalOrders).catch(() => {});

      // 5. STEP 3: UPDATE IN-MEMORY STORAGE & REACT APP STATE
      saveProducts(finalProducts);
      setProducts([...finalProducts]);

      saveShops(finalShops);
      setShops([...finalShops]);

      saveOrders(finalOrders);
      setOrders([...finalOrders]);

      saveCategories(finalCategories);
      setCategories([...finalCategories]);

      saveRoutes(finalRoutes);
      setRoutes([...finalRoutes]);

      saveDueCollections(finalDueCollections);
      setDueCollections([...finalDueCollections]);

      saveDailyExpenses(finalDailyExpenses);
      setDailyExpenses([...finalDailyExpenses]);

      saveAuthorizedEmails(finalAuthEmails);
      setAuthorizedEmails([...finalAuthEmails]);

      saveBusinessInfoLocal(finalBizInfo);
      setBusinessInfo(finalBizInfo);

      recordDiagnosticEvent({
        source: 'client',
        severity: 'info',
        category: 'recovery',
        titleBn: `ব্যাকআপ ফাইল ফায়ারবেজে আপলোড ও সিঙ্ক সম্পন্ন (${mode === 'replace' ? 'হুবহু প্রতিস্থাপন' : 'মার্জ'})`,
        detailsBn: `মোট মেমো: ${finalOrders.length}টি, পণ্য: ${finalProducts.length}টি, দোকান: ${finalShops.length}টি ফায়ারবেজে আপলোড ও ইনডেক্সডিবিতে সেভ হয়েছে।`,
      });

      reloadData();
      showToast(
        `ব্যাকআপ ফাইল সফলভাবে ফায়ারবেজে আপলোড হয়েছে এবং ইনডেক্সডিবি সহ সর্বত্র সক্রিয় হয়েছে! (মেমো: ${finalOrders.length}টি, পণ্য: ${finalProducts.length}টি, দোকান: ${finalShops.length}টি)`,
        'success'
      );
    } catch (e: any) {
      console.error('Restore failed:', e);
      showToast('ডাটা রিস্টোর করতে সমস্যা হয়েছে', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-neutral-100/70 text-neutral-900 flex flex-col font-sans pb-18 md:pb-8">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl shadow-xl border text-xs font-bold flex items-center gap-2 animate-in fade-in slide-in-from-top duration-200 ${
            toastMessage.type === 'success'
              ? 'bg-emerald-800 text-white border-emerald-700 shadow-emerald-900/20'
              : toastMessage.type === 'error'
              ? 'bg-rose-800 text-white border-rose-700 shadow-rose-900/20'
              : 'bg-neutral-900 text-white border-neutral-800'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Main Header */}
      <Header
        isOnline={isOnline}
        pendingSyncCount={pendingSyncCount}
        onSyncClick={handleSyncWithSheets}
        isSyncing={isSyncing}
        userProfile={userProfile}
        activeRole={activeSimulatedRole}
        isAdmin={isActualAdmin}
        installPrompt={deferredPrompt}
        isAppInstalled={isAppInstalled}
        businessInfo={businessInfo}
        onInstallApp={async () => {
          const res = await installPWA();
          if (res) {
            showToast('অ্যাপ সফলভাবে ফোনে ইনস্টল হয়েছে!', 'success');
          }
        }}
        onSwitchRole={(role) => {
          setActiveSimulatedRole(role);
          if (role === 'admin') {
            setActiveTab('admin');
          } else if (activeTab === 'admin') {
            setActiveTab('order');
          }
          showToast(`${role === 'admin' ? 'এডমিন' : role === 'sr' ? 'এসআর' : 'ডিএসআর'} রোল প্যানেল সক্রিয়`, 'info');
        }}
        onOpenAdmin={() => {
          setActiveSimulatedRole('admin');
          setActiveTab('admin');
          showToast('এডমিন কন্ট্রোল প্যানেল সক্রিয়', 'success');
        }}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (tab === 'admin') {
            setActiveSimulatedRole('admin');
          }
          setActiveTab(tab);
        }}
        isPushSubscribed={isPushSubscribed}
        onOpenNotificationModal={() => setIsNotificationModalOpen(true)}
        onLogout={handleLogout}
        onShowToast={(msg, type) => showToast(msg, type || 'info')}
        setUserProfile={(user: UserProfile | null) => {
          setUserProfileState(user);
          saveUserProfile(user);
          if (user?.role) {
            setActiveSimulatedRole(user.role);
          } else {
            setActiveSimulatedRole('customer');
            setActiveTab('order');
          }
        }}
      />

      {/* Site-wide Admin Announcement Notice Banner */}
      {businessInfo?.isNoticeActive !== false && businessInfo?.siteNotice && (
        <div className="bg-emerald-900 text-emerald-100 text-xs font-medium py-1.5 px-3 border-b border-emerald-950 shadow-inner">
          <div className="max-w-7xl mx-auto w-full flex items-center justify-center gap-2 text-center">
            <span className="text-amber-400 font-bold shrink-0">📢 নোটিশ:</span>
            <span className="truncate">{businessInfo.siteNotice}</span>
          </div>
        </div>
      )}

      {/* Navigation Tabs (Sticky Desktop + Mobile Bottom) */}
      <Navigation
        activeTab={activeTab}
        setActiveTab={(tab) => {
          if (tab === 'admin') {
            setActiveSimulatedRole('admin');
          }
          setActiveTab(tab);
        }}
        cartCount={cartCount}
        userRole={activeSimulatedRole}
        isLoggedIn={!!userProfile || activeSimulatedRole === 'admin'}
        isPushSubscribed={isPushSubscribed}
        onOpenNotificationModal={() => setIsNotificationModalOpen(true)}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl mx-auto w-full px-3 sm:px-4 pt-4">
        {/* Web Push Notification Controller (Modals only, no inline banner on Order/Cart page) */}
        <PushNotificationManager
          currentRole={activeSimulatedRole}
          userEmail={userProfile?.email}
          userName={userProfile?.displayName}
          products={products}
          externalIsOpen={isNotificationModalOpen}
          onExternalClose={() => setIsNotificationModalOpen(false)}
          onSubscriptionChange={(subState) => setIsPushSubscribed(subState)}
          onShowToast={(msg, type) => showToast(msg, type || 'info')}
        />

        {activeSimulatedRole === 'customer' ? (
          <CustomerStoreView
            products={products}
            categories={categories}
            onOrderCreated={handleOrderCreated}
            currentUser={userProfile}
            onLogout={handleLogout}
            onUserLoggedIn={(userObj) => {
              setUserProfileState(userObj);
              saveUserProfile(userObj);
              if (userObj?.role) {
                setActiveSimulatedRole(userObj.role);
              }
              showToast('গুগল অ্যাকাউন্টে সফলভাবে লগইন সম্পন্ন হয়েছে!', 'success');
            }}
            businessInfo={businessInfo}
            businessName={businessInfo?.banglaName || businessInfo?.name}
            hotline={businessInfo?.hotline}
            onViewMemo={(order) => {
              setSelectedMemoOrder(order);
              setIsMemoOpen(true);
            }}
            pastOrders={orders}
            activeCustomerTab={
              activeTab === 'cart'
                ? 'cart'
                : activeTab === 'orders'
                ? 'orders'
                : activeTab === 'account'
                ? 'account'
                : 'order'
            }
            onCustomerTabChange={(tab) => {
              setActiveTab(tab as NavTab);
            }}
            onCartCountChange={(count) => setCartCount(count)}
          />
        ) : (
          <>
            {activeTab === 'order' && (
              <OrderBookingView
                products={products}
                shops={shops}
                routes={routes}
                orders={orders}
                selectedShopIdProp={targetOrderShopId}
                onOrderCreated={handleOrderCreated}
                onAddShop={handleAddShop}
                onCartCountChange={(count) => setCartCount(count)}
                editingOrder={editingOrder}
                onCancelEditOrder={handleCancelEditOrder}
                onUpdateOrder={handleUpdateOrder}
              />
            )}

            {activeTab === 'orders' && (
              <OrdersListView
                orders={orders}
                shops={shops}
                products={products}
                suppliers={suppliers}
                dueCollections={dueCollections}
                dailyExpenses={dailyExpenses}
                onAddDailyExpense={handleAddDailyExpense}
                onDeleteDailyExpense={handleDeleteDailyExpense}
                onViewMemo={(order, editMode = false) => {
                  if (editMode) {
                    handleStartEditOrder(order);
                  } else {
                    setSelectedMemoOrder(order);
                    setIsMemoEditMode(false);
                    setIsMemoOpen(true);
                  }
                }}
                onEditOrder={handleStartEditOrder}
                onUpdateDeliveryStatus={handleUpdateDeliveryStatus}
                onSettleOrderDelivery={handleSettleOrderDelivery}
                isAdmin={activeSimulatedRole === 'admin'}
                onSyncWithSheets={handleSyncWithSheets}
                onBackupToDrive={handleBackupToDrive}
                onSendEmailBackup={handleSendEmailBackup}
                onDownloadOrdersCSV={handleDownloadOrdersCSV}
                isSyncing={isSyncing}
                spreadsheetUrl={spreadsheetUrl}
                lastDriveBackupLink={lastDriveBackupLink}
              />
            )}

            {activeTab === 'shops' && (
              <ShopsListView
                shops={shops}
                routes={routes}
                orders={orders}
                dueCollections={dueCollections}
                onAddShop={handleAddShop}
                onRecordDuePayment={handleRecordDuePayment}
                onSelectShopForOrder={(shopId) => {
                  setTargetOrderShopId(shopId);
                  setActiveTab('order');
                }}
                onOpenMapForShop={(shopId) => {
                  setTargetMapShopId(shopId);
                  setActiveTab('map');
                }}
                isAdmin={activeSimulatedRole === 'admin'}
                onUpdateShop={handleUpdateShop}
                onDeleteShop={handleDeleteShop}
                onResetShopDue={handleResetSingleShopDue}
                onResetBatchShopDues={handleResetBatchShopDues}
              />
            )}

            {activeTab === 'map' && (
              <RouteMapView
                shops={shops}
                routes={routes}
                targetShopId={targetMapShopId}
                onClearTargetShop={() => setTargetMapShopId(null)}
                onSelectShopForOrder={(shopId) => {
                  setTargetOrderShopId(shopId);
                  setActiveTab('order');
                }}
                onRecordDuePayment={handleRecordDuePayment}
                onUpdateShopCoordinates={(shopId, lat, lng) => {
                  const targetShop = getShops().find((s) => s.id === shopId) || shops.find((s) => s.id === shopId);
                  if (targetShop) {
                    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
                    const updatedShop: Shop = {
                      ...targetShop,
                      lat,
                      lng,
                      updatedAt: new Date().toISOString(),
                      updatedAtMs: Date.now(),
                      _isOfflinePending: isCurrentlyOffline,
                    };
                    saveShop(updatedShop);
                    saveShopToCloud(updatedShop).catch(() => {});
                    setShops((prev) => prev.map((s) => (s.id === shopId ? updatedShop : s)));
                    showToast(`'${targetShop.name}' এর বর্তমান জিপিএস লোকেশন আপডেট করা হয়েছে`, 'success');
                  }
                }}
              />
            )}

            {activeTab === 'inventory' && (
              <InventoryView
                products={products}
                categoriesList={categories}
                suppliersList={suppliers}
                onAddProduct={handleAddProduct}
                onBatchAddProducts={handleBatchAddProducts}
                onUpdateProduct={handleUpdateProduct}
                onDeleteProduct={handleDeleteProduct}
                onAdjustStock={handleAdjustStock}
                onCleanAllMockData={handleCleanAllMockData}
                onAddSupplier={handleAddSupplier}
              />
            )}

            {activeTab === 'admin' && (
              <ErrorBoundary
                fallback={(error, reset) => (
                  <div className="bg-white rounded-3xl border border-red-200 shadow-xl p-6 sm:p-8 text-center max-w-lg mx-auto my-8">
                    <div className="w-14 h-14 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
                      <AlertTriangle className="w-7 h-7" />
                    </div>
                    <h3 className="text-lg font-black text-slate-800 mb-2">
                      এডমিন প্যানেল লোড হতে সাময়িক সমস্যা হয়েছে
                    </h3>
                    <p className="text-xs text-slate-600 mb-4 leading-relaxed">
                      এডমিন প্যানেলের কোনো একটি ডেটা ফরম্যাটে অসঙ্গতি থাকায় এটি লোড হতে পারেনি। নিচের বাটনে ক্লিক করে পুনরায় চেষ্টা করুন অথবা নিরাপদ মোডে রিফ্রেশ দিন।
                    </p>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-left mb-5 overflow-hidden">
                      <p className="text-[11px] font-mono text-red-700 truncate">
                        {error.message || 'Unknown admin dashboard error'}
                      </p>
                    </div>
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={reset}
                        className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-xs transition cursor-pointer shadow-sm active:scale-95 flex items-center justify-center gap-2"
                      >
                        <RefreshCw className="w-4 h-4" />
                        <span>পুনরায় চেষ্টা করুন (Try Again)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          sessionStorage.clear();
                          window.location.reload();
                        }}
                        className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition cursor-pointer flex items-center justify-center gap-2"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>ক্যাশ ক্লিন করে রিফ্রেশ দিন</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('order')}
                        className="w-full py-2 px-4 text-slate-500 hover:text-slate-800 rounded-xl text-xs font-semibold transition cursor-pointer"
                      >
                        মূল পাতায় ফিরে যান
                      </button>
                    </div>
                  </div>
                )}
              >
                <AdminDashboardView
                products={products}
                shops={shops}
                orders={orders}
                categories={categories}
                suppliers={suppliers}
                onAddSupplier={handleAddSupplier}
                authorizedEmails={authorizedEmails}
                routes={routes}
                currentUser={userProfile}
                activeSimulatedRole={activeSimulatedRole}
                onAddProduct={handleAddProduct}
                onUpdateProduct={handleUpdateProduct}
                onDeleteProduct={handleDeleteProduct}
                onAdjustStock={handleAdjustStock}
                onAddShop={handleAddShop}
                onUpdateShop={handleUpdateShop}
                onDeleteShop={handleDeleteShop}
                onAddCategory={handleAddCategory}
                onUpdateCategory={handleUpdateCategory}
                onDeleteCategory={handleDeleteCategory}
                onAddRoute={handleAddRoute}
                onUpdateRoute={handleUpdateRoute}
                onDeleteRoute={handleDeleteRoute}
                onAddAuthorizedEmail={handleAddAuthorizedEmail}
                onUpdateAuthorizedEmail={handleUpdateAuthorizedEmail}
                onDeleteAuthorizedEmail={handleDeleteAuthorizedEmail}
                onSimulatedRoleChange={(role) => {
                  setActiveSimulatedRole(role);
                  showToast(`${role === 'admin' ? 'এডমিন' : role === 'sr' ? 'এসআর' : 'ডিএসআর'} রোল ভিউ সক্রিয়`, 'info');
                }}
                onSyncWithSheets={handleSyncWithSheets}
                onBackupToDrive={handleBackupToDrive}
                isSyncing={isSyncing}
                spreadsheetUrl={spreadsheetUrl}
                lastDriveBackupLink={lastDriveBackupLink}
                onNavigateTab={(tab) => setActiveTab(tab)}
                onCleanAllMockData={handleCleanAllMockData}
                onSendEmailBackup={handleSendEmailBackup}
                onDownloadFullBackupJSON={handleDownloadFullBackupJSON}
                onDownloadOrdersCSV={handleDownloadOrdersCSV}
                onDownloadInventoryCSV={handleDownloadInventoryCSV}
                onDownloadShopsCSV={handleDownloadShopsCSV}
                onRestoreFromBackupJSON={handleRestoreFromBackupJSON}
                onViewMemo={(order, editMode = false) => {
                  if (editMode) {
                    handleStartEditOrder(order);
                  } else {
                    setSelectedMemoOrder(order);
                    setIsMemoEditMode(false);
                    setIsMemoOpen(true);
                  }
                }}
                onEditOrder={handleStartEditOrder}
                onDeleteOrder={handleDeleteOrder}
                dueCollections={dueCollections}
                dailyExpenses={dailyExpenses}
                onDeleteDailyExpense={handleDeleteDailyExpense}
                onDeleteDueCollection={handleDeleteDueCollection}
                onDeleteBatchDueCollections={handleDeleteDueCollectionsBatch}
                onDeleteAllProducts={handleDeleteAllProducts}
                onDeleteAllShops={handleDeleteAllShops}
                onDeleteAllOrders={handleDeleteAllOrders}
                onDeleteAllCategories={handleDeleteAllCategories}
                onDeleteAllRoutes={handleDeleteAllRoutes}
                onDeleteAllDailyExpenses={handleDeleteAllDailyExpenses}
                onDeleteAllDueCollections={handleDeleteAllDueCollections}
                onResetAllShopDues={handleResetAllShopDues}
                onResetShopDue={handleResetSingleShopDue}
                onResetBatchShopDues={handleResetBatchShopDues}
                onDeleteAllStaffEmails={handleDeleteAllStaffEmails}
                onDeleteEverythingAllAtOnce={handleDeleteEverythingAllAtOnce}
                onRequestDeletePermission={requestDeletePermission}
                onForceDeepCloudRecovery={handleForceCloudRecovery}
                onReloadData={reloadData}
              />
              </ErrorBoundary>
            )}
          </>
        )}
      </main>

      {/* Global Delete Permission Confirmation Modal */}
      <DeleteConfirmModal
        request={deletePermissionRequest}
        onCancel={() => setDeletePermissionRequest(null)}
      />

      {/* Printable Memo Modal */}
      <MemoModal
        order={selectedMemoOrder}
        isOpen={isMemoOpen}
        onClose={() => {
          setIsMemoOpen(false);
          setIsMemoEditMode(false);
        }}
        onUpdateOrder={handleUpdateOrder}
        onDeleteOrder={handleDeleteOrder}
        isAdmin={activeSimulatedRole === 'admin'}
        products={products}
        initialEditMode={isMemoEditMode}
        allOrders={orders}
        onEditInOrderBooking={handleStartEditOrder}
      />
    </div>
  );
}

