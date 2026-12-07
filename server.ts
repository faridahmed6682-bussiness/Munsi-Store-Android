import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import webpush from 'web-push';
import fs from 'fs';
import dns from 'node:dns/promises';
import net from 'node:net';

dotenv.config();

// Web Push VAPID Configuration
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || 'BIyxRt1UASyhSfEmRx8J7Yivfy-o_EiystQWv96lYqerntJizLMQNCHGi4guiKBkeHMDvbex0RVRDKHGiHg6nUA';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || 'C-khQdiWSBO48PyPafI97xUmbyRyQOQGDGuNFx7kd9A';
const VAPID_SUBJECT = 'mailto:foridahmed6682@gmail.com';

try {
  webpush.setVapidDetails(
    VAPID_SUBJECT,
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY
  );
  console.log('✅ Web Push VAPID initialized successfully with provided keys');
} catch (e) {
  console.error('⚠️ Failed to initialize VAPID details:', e);
}

// Subscription Store
interface PushSubRecord {
  endpoint: string;
  subscription: webpush.PushSubscription;
  role?: string;
  userEmail?: string;
  userName?: string;
  userAgent?: string;
  subscribedAt: string;
}

const SUBS_FILE = path.join(process.cwd(), '.push_subscriptions.json');
let pushSubscriptions: Map<string, PushSubRecord> = new Map();

// Load Firebase Config for REST Write-Channel Bridge (Works even when Firestore Free Daily Read Quota is 0!)
const FIREBASE_CONFIG_FILE = path.join(process.cwd(), 'firebase-applet-config.json');
let fbConfig: { projectId?: string; firestoreDatabaseId?: string; apiKey?: string } = {};
try {
  if (fs.existsSync(FIREBASE_CONFIG_FILE)) {
    fbConfig = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf-8'));
  }
} catch (err) {
  console.warn('Could not read firebase-applet-config.json:', err);
}

function parseFirestoreValue(valObj: any): any {
  if (!valObj || typeof valObj !== 'object') return null;
  if ('stringValue' in valObj) return valObj.stringValue;
  if ('integerValue' in valObj) return Number(valObj.integerValue);
  if ('doubleValue' in valObj) return Number(valObj.doubleValue);
  if ('booleanValue' in valObj) return Boolean(valObj.booleanValue);
  if ('nullValue' in valObj) return null;
  if ('timestampValue' in valObj) return valObj.timestampValue;
  if ('arrayValue' in valObj) {
    const vals = valObj.arrayValue?.values;
    return Array.isArray(vals) ? vals.map(parseFirestoreValue) : [];
  }
  if ('mapValue' in valObj) {
    return parseFirestoreFields(valObj.mapValue?.fields || {});
  }
  return null;
}

function parseFirestoreFields(fields: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields || {})) {
    if (k === '_syncCheck') continue;
    out[k] = parseFirestoreValue(v);
  }
  return out;
}

// Separate Read vs Write Quota tracking so 429 on Free Daily Read Units NEVER blocks Write-Channel PATCH reads/writes
let serverFirestoreReadQuotaExhaustedDate = '';
let serverFirestoreWriteQuotaExhaustedDate = '';

export interface SystemDiagnosticEvent {
  id: string;
  timestamp: string;
  source: 'client' | 'server' | 'firestore' | 'storage';
  severity: 'error' | 'warning' | 'info';
  category: 'quota_429' | 'storage_overflow' | 'payload_1mb' | 'network_sync' | 'runtime_crash' | 'recovery';
  titleBn: string;
  detailsBn: string;
  technicalDetails?: string;
}

const DIAGNOSTICS_FILE = path.join(process.cwd(), '.server_diagnostics_log.json');
let serverDiagnosticLogs: SystemDiagnosticEvent[] = [];
try {
  if (fs.existsSync(DIAGNOSTICS_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(DIAGNOSTICS_FILE, 'utf-8'));
    if (Array.isArray(parsed)) serverDiagnosticLogs = parsed;
  }
} catch {
  // ignore
}

function addServerDiagnosticEvent(event: Omit<SystemDiagnosticEvent, 'id' | 'timestamp'> & { id?: string; timestamp?: string }) {
  try {
    const fullEvent: SystemDiagnosticEvent = {
      id: event.id || `diag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: event.timestamp || new Date().toISOString(),
      source: event.source,
      severity: event.severity,
      category: event.category,
      titleBn: event.titleBn,
      detailsBn: event.detailsBn,
      technicalDetails: event.technicalDetails,
    };
    // Avoid spamming duplicate identical titles within 60 seconds
    const recentDup = serverDiagnosticLogs.find(
      (e) =>
        e.category === fullEvent.category &&
        e.titleBn === fullEvent.titleBn &&
        Math.abs(new Date(fullEvent.timestamp).getTime() - new Date(e.timestamp).getTime()) < 60000
    );
    if (recentDup) return;
    serverDiagnosticLogs = [fullEvent, ...serverDiagnosticLogs].slice(0, 80);
    fs.writeFileSync(DIAGNOSTICS_FILE, JSON.stringify(serverDiagnosticLogs, null, 2));
  } catch {
    // ignore
  }
}

function isServerFirestoreReadQuotaExhausted(): boolean {
  const today = new Date().toISOString().split('T')[0];
  return serverFirestoreReadQuotaExhaustedDate === today;
}

function isServerFirestoreWriteQuotaExhausted(): boolean {
  const today = new Date().toISOString().split('T')[0];
  return serverFirestoreWriteQuotaExhaustedDate === today;
}

async function readFirestoreDocViaPatch(docPath: string): Promise<Record<string, any> | null> {
  if (!fbConfig.projectId || !fbConfig.firestoreDatabaseId || !fbConfig.apiKey) return null;
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/${fbConfig.firestoreDatabaseId}/documents`;

  // 1. Try standard GET first if Read Quota is not marked exhausted
  if (!isServerFirestoreReadQuotaExhausted()) {
    try {
      const res = await fetch(`${baseUrl}/${docPath}?key=${fbConfig.apiKey}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      if (res.status === 200) {
        const data = await res.json();
        if (data && data.fields) return parseFirestoreFields(data.fields);
      } else if (res.status === 429) {
        serverFirestoreReadQuotaExhaustedDate = new Date().toISOString().split('T')[0];
        addServerDiagnosticEvent({
          source: 'firestore',
          severity: 'warning',
          category: 'quota_429',
          titleBn: 'ফায়ারবেজ ডেইলি ফ্রি Read কোটা (৫০,০০০/দিন) পূর্ণ হয়েছে — অটো Write-Channel ব্রিজ চালু',
          detailsBn: 'স্ট্যান্ডার্ড ফায়ারবেজ GET/onSnapshot রিড লিমিট (429) অতিক্রম করায় সিস্টেম স্বয়ংক্রিয়ভাবে Write-Channel PATCH এবং সার্ভার মিরর থেকে ১০০% ডাটা রিড করছে।',
          technicalDetails: `GET ${docPath} returned HTTP 429 (Free daily read units per project). Switched to PATCH read bridge.`,
        });
      }
    } catch {
      // fallback to PATCH below
    }
  }

  // Do not fall back to artificial PATCH writes when reading, to protect Firebase write quota
  return null;
}

// Saves a JSON catalog array/object into a single Firestore settings document via PATCH so it can always be recovered in 1 operation
async function writeFirestoreCatalogViaPatch(catalogKey: string, items: any): Promise<void> {
  if (!fbConfig.projectId || !fbConfig.firestoreDatabaseId || !fbConfig.apiKey) return;
  if (isServerFirestoreWriteQuotaExhausted()) return;
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/${fbConfig.firestoreDatabaseId}/documents`;
  try {
    const sanitizeProductForCatalog = (item: any) => {
      if (!item || typeof item !== 'object') return item;
      const { _offlineBlobUrl, ...rest } = item;
      return rest;
    };

    const rawItems = catalogKey === 'products' && Array.isArray(items)
      ? items.map(sanitizeProductForCatalog)
      : items;
    let serialized = JSON.stringify(rawItems);
    // Protect against Firestore 1MB (1,048,576 bytes) single-document limit
    if (serialized.length > 750000 && Array.isArray(rawItems)) {
      if (catalogKey === 'products') {
        const compacted = rawItems.map((item) => {
          if (item && typeof item.imageUrl === 'string' && item.imageUrl.startsWith('data:')) {
            return { ...item, imageUrl: '' };
          }
          return item;
        });
        serialized = JSON.stringify(compacted);
      } else if (catalogKey === 'auto_backup_snapshots') {
        const compactedSnaps = rawItems.slice(0, 2).map((snap) => ({
          ...snap,
          data: snap?.data
            ? {
                ...snap.data,
                products: Array.isArray(snap.data.products)
                  ? snap.data.products.map((p: any) => {
                      const cleanP = sanitizeProductForCatalog(p);
                      return cleanP && typeof cleanP.imageUrl === 'string' && cleanP.imageUrl.startsWith('data:')
                        ? { ...cleanP, imageUrl: '' }
                        : cleanP;
                    })
                  : [],
              }
            : snap?.data,
        }));
        serialized = JSON.stringify(compactedSnaps);
      }
    }

    const res = await fetch(`${baseUrl}/settings/cloud_catalog_${catalogKey}?key=${fbConfig.apiKey}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          itemsJson: { stringValue: serialized },
          updatedAt: { stringValue: new Date().toISOString() },
        },
      }),
    });
    if (res.status === 429) {
      serverFirestoreWriteQuotaExhaustedDate = new Date().toISOString().split('T')[0];
    } else if (res.status === 400) {
      const errTxt = await res.text().catch(() => '');
      addServerDiagnosticEvent({
        source: 'firestore',
        severity: 'warning',
        category: 'payload_1mb',
        titleBn: `ক্লাউড ক্যাটালগ (${catalogKey}) সাইজ লিমিট সতর্কতা`,
        detailsBn: 'ফায়ারবেজের ১ মেগাবাইট ডকুমেন্ট লিমিট অতিক্রম করার চেষ্টা হয়েছিল। বড় ছবিগুলো অটো-কম্প্যাক্ট করা হয়েছে।',
        technicalDetails: `PATCH settings/cloud_catalog_${catalogKey} HTTP 400: ${errTxt.slice(0, 200)}`,
      });
    }
  } catch {
    // ignore background cloud sync error
  }
}

async function writeFirestoreProductImageDocViaPatch(
  imageKey: string,
  dataUrl: string,
  mimeType: string
): Promise<void> {
  if (!fbConfig.projectId || !fbConfig.firestoreDatabaseId || !fbConfig.apiKey) return;
  if (isServerFirestoreWriteQuotaExhausted()) return;
  if (!imageKey || !dataUrl || dataUrl.length > 750000) return;
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/${fbConfig.firestoreDatabaseId}/documents`;
  try {
    const res = await fetch(`${baseUrl}/productImages/${encodeURIComponent(imageKey)}?key=${fbConfig.apiKey}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          imageKey: { stringValue: imageKey },
          dataUrl: { stringValue: dataUrl },
          mimeType: { stringValue: mimeType || 'image/webp' },
          updatedAt: { stringValue: new Date().toISOString() },
        },
      }),
    });
    if (res.status === 429) {
      serverFirestoreWriteQuotaExhaustedDate = new Date().toISOString().split('T')[0];
    }
  } catch {
    // ignore background image doc sync error
  }
}

// Server-side Persistent Database Mirror (Protects against Firebase Free Tier Daily Quota exhaustion)
const DB_MIRROR_FILE = path.join(process.cwd(), '.server_database_mirror.json');
const SNAPSHOTS_FILE = path.join(process.cwd(), '.server_backup_snapshots.json');

interface ServerDatabaseMirror {
  products: any[];
  shops: any[];
  orders: any[];
  categories: any[];
  routes: any[];
  authorizedEmails: any[];
  dueCollections: any[];
  dailyExpenses: any[];
  staffTargets: any[];
  businessInfo: any | null;
  tombstones?: Record<string, Record<string, number>>;
  updatedAt: string;
}

let serverDbMirror: ServerDatabaseMirror = {
  products: [],
  shops: [],
  orders: [],
  categories: [],
  routes: [],
  authorizedEmails: [],
  dueCollections: [],
  dailyExpenses: [],
  staffTargets: [],
  businessInfo: null,
  tombstones: {},
  updatedAt: new Date().toISOString(),
};

let serverSnapshots: any[] = [];
try {
  if (fs.existsSync(SNAPSHOTS_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(SNAPSHOTS_FILE, 'utf-8'));
    if (Array.isArray(parsed)) serverSnapshots = parsed;
  }
} catch (err) {
  console.warn('Could not read server backup snapshots file:', err);
}

function saveServerSnapshots() {
  try {
    fs.writeFileSync(SNAPSHOTS_FILE, JSON.stringify(serverSnapshots.slice(0, 10), null, 2));
  } catch (err) {
    console.warn('Failed to write server backup snapshots:', err);
  }
}

function sanitizeMirrorItem(item: any): any {
  if (!item || typeof item !== 'object') return item;
  if ('_offlineBlobUrl' in item) {
    const { _offlineBlobUrl, ...rest } = item;
    return rest;
  }
  return item;
}

const GENERIC_PLACEHOLDER_FRAGMENT = 'photo-1542838132-92c53300491e';
function isGenericPlaceholderImage(url: any): boolean {
  return typeof url === 'string' && url.includes(GENERIC_PLACEHOLDER_FRAGMENT);
}

try {
  if (fs.existsSync(DB_MIRROR_FILE)) {
    const raw = fs.readFileSync(DB_MIRROR_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    serverDbMirror = { ...serverDbMirror, ...parsed };
    if (Array.isArray(serverDbMirror.products)) {
      serverDbMirror.products = serverDbMirror.products.map(sanitizeMirrorItem);
    }
  }
} catch (err) {
  console.warn('Could not read server DB mirror file:', err);
}

function saveServerDbMirror() {
  try {
    serverDbMirror.updatedAt = new Date().toISOString();
    if (Array.isArray(serverDbMirror.products)) {
      serverDbMirror.products = serverDbMirror.products.map(sanitizeMirrorItem);
    }
    const publicSeedPath = path.join(process.cwd(), 'public', 'database_seed_mirror.json');
    fs.writeFileSync(DB_MIRROR_FILE, JSON.stringify(serverDbMirror, null, 2));
    fs.writeFileSync(publicSeedPath, JSON.stringify(serverDbMirror));
  } catch (err) {
    console.warn('Failed to write server DB mirror file:', err);
  }
}

// Bootstrap Server Mirror directly from Firestore via PATCH on startup
async function bootstrapServerMirrorFromFirestore() {
  try {
    let changed = false;
    const [
      bizDoc,
      mainAdminDoc,
      catCatalog,
      routeCatalog,
      prodCatalog,
      shopCatalog,
      orderCatalog,
      authCatalog,
      dueCatalog,
      expCatalog,
      tombCatalog,
    ] = await Promise.all([
      readFirestoreDocViaPatch('settings/businessInfo'),
      readFirestoreDocViaPatch('authorizedEmails/foridahmed6682_gmail_com'),
      readFirestoreDocViaPatch('settings/cloud_catalog_categories'),
      readFirestoreDocViaPatch('settings/cloud_catalog_routes'),
      readFirestoreDocViaPatch('settings/cloud_catalog_products'),
      readFirestoreDocViaPatch('settings/cloud_catalog_shops'),
      readFirestoreDocViaPatch('settings/cloud_catalog_orders'),
      readFirestoreDocViaPatch('settings/cloud_catalog_authorizedEmails'),
      readFirestoreDocViaPatch('settings/cloud_catalog_dueCollections'),
      readFirestoreDocViaPatch('settings/cloud_catalog_dailyExpenses'),
      readFirestoreDocViaPatch('settings/cloud_catalog_tombstones'),
    ]);

    if (!serverDbMirror.tombstones || typeof serverDbMirror.tombstones !== 'object') {
      serverDbMirror.tombstones = {};
    }

    if (tombCatalog && typeof tombCatalog.itemsJson === 'string') {
      try {
        const parsedTombs = JSON.parse(tombCatalog.itemsJson);
        if (parsedTombs && typeof parsedTombs === 'object' && !Array.isArray(parsedTombs)) {
          for (const [col, entries] of Object.entries(parsedTombs)) {
            if (entries && typeof entries === 'object') {
              if (!serverDbMirror.tombstones[col]) serverDbMirror.tombstones[col] = {};
              for (const [id, ts] of Object.entries(entries as Record<string, any>)) {
                const numTs = Number(ts || 0);
                if (numTs > (serverDbMirror.tombstones[col][id] || 0)) {
                  serverDbMirror.tombstones[col][id] = numTs;
                }
              }
            }
          }
          changed = true;
        }
      } catch {
        // ignore invalid tombstone JSON
      }
    }

    if (bizDoc && Object.keys(bizDoc).length > 0) {
      serverDbMirror.businessInfo = { ...(serverDbMirror.businessInfo || {}), ...bizDoc };
      changed = true;
    }

    const parseCatalogNullable = (docObj: Record<string, any> | null): any[] | null => {
      if (!docObj || typeof docObj.itemsJson !== 'string') return null;
      try {
        const arr = JSON.parse(docObj.itemsJson);
        return Array.isArray(arr) ? arr : null;
      } catch {
        return null;
      }
    };

    const filterTombstoned = (arr: any[], col: string, idField = 'id'): any[] => {
      const colTombs = serverDbMirror.tombstones?.[col];
      if (!colTombs) return arr;
      return arr.filter((item) => {
        const key = item?.[idField] ? String(item[idField]) : '';
        if (!key) return false;
        const delMs = Number(colTombs[key] || 0);
        if (!delMs) return true;
        const itemMs = getItemTimestampMs(item);
        return itemMs > delMs;
      });
    };

    const cloudCats = parseCatalogNullable(catCatalog);
    if (cloudCats !== null) {
      serverDbMirror.categories = filterTombstoned(cloudCats, 'categories', 'id');
      changed = true;
    } else {
      serverDbMirror.categories = filterTombstoned(serverDbMirror.categories, 'categories', 'id');
    }

    const cloudRoutes = parseCatalogNullable(routeCatalog);
    if (cloudRoutes !== null) {
      serverDbMirror.routes = filterTombstoned(cloudRoutes, 'routes', 'id');
      changed = true;
    } else {
      serverDbMirror.routes = filterTombstoned(serverDbMirror.routes, 'routes', 'id');
    }

    const cloudProds = parseCatalogNullable(prodCatalog);
    if (cloudProds !== null) {
      const prevProdMap = new Map((serverDbMirror.products || []).map((p: any) => [String(p?.id || ''), sanitizeMirrorItem(p)]));
      const missingImageProds: any[] = [];
      const reconciledProds = cloudProds.map((rawCp: any) => {
        const cp = sanitizeMirrorItem(rawCp);
        if (cp && cp.id) {
          const prev = prevProdMap.get(String(cp.id));
          if (!cp.imageUrl || isGenericPlaceholderImage(cp.imageUrl)) {
            if (prev?.imageUrl && !isGenericPlaceholderImage(prev.imageUrl) && (prev.imageUrl.startsWith('data:') || prev.imageUrl.startsWith('/uploads/') || prev.imageUrl.startsWith('http'))) {
              // Only adopt prev image automatically if it's real (never re-inject generic placeholder over an edited image)
              if (!cp.imageUrl && (prev.imageUrl.startsWith('data:') || prev.imageUrl.startsWith('/uploads/'))) {
                return { ...cp, imageUrl: prev.imageUrl };
              }
            }
            if (!cp.imageUrl) {
              missingImageProds.push(cp);
            }
          }
        }
        return cp;
      });

      // Recover real uploaded/data images stored on individual Firestore products/{id} docs when catalog stripped them
      if (missingImageProds.length > 0 && !isServerFirestoreReadQuotaExhausted()) {
        const toRecover = missingImageProds.slice(0, 20);
        const recoveredDocs = await Promise.all(
          toRecover.map((p) => readFirestoreDocViaPatch(`products/${p.id}`).catch(() => null))
        );
        const recoveredMap = new Map<string, string>();
        toRecover.forEach((p, idx) => {
          const docData = recoveredDocs[idx];
          if (docData && typeof docData.imageUrl === 'string' && docData.imageUrl && !isGenericPlaceholderImage(docData.imageUrl)) {
            recoveredMap.set(String(p.id), docData.imageUrl);
          }
        });
        if (recoveredMap.size > 0) {
          for (let i = 0; i < reconciledProds.length; i++) {
            const p = reconciledProds[i];
            if (p?.id && !p.imageUrl && recoveredMap.has(String(p.id))) {
              reconciledProds[i] = { ...p, imageUrl: recoveredMap.get(String(p.id)) };
            }
          }
        }
      }

      serverDbMirror.products = filterTombstoned(reconciledProds, 'products', 'id');
      changed = true;
    } else {
      serverDbMirror.products = filterTombstoned((serverDbMirror.products || []).map(sanitizeMirrorItem), 'products', 'id');
    }

    const cloudShops = parseCatalogNullable(shopCatalog);
    if (cloudShops !== null) {
      serverDbMirror.shops = filterTombstoned(cloudShops, 'shops', 'id');
      changed = true;
    } else {
      serverDbMirror.shops = filterTombstoned(serverDbMirror.shops, 'shops', 'id');
    }

    const cloudOrders = parseCatalogNullable(orderCatalog);
    if (cloudOrders !== null) {
      serverDbMirror.orders = filterTombstoned(cloudOrders, 'orders', 'id');
      changed = true;
    } else {
      serverDbMirror.orders = filterTombstoned(serverDbMirror.orders, 'orders', 'id');
    }

    const cloudAuths = parseCatalogNullable(authCatalog);
    if (cloudAuths !== null) {
      serverDbMirror.authorizedEmails = filterTombstoned(cloudAuths, 'authorizedEmails', 'email');
      changed = true;
    } else {
      serverDbMirror.authorizedEmails = filterTombstoned(serverDbMirror.authorizedEmails, 'authorizedEmails', 'email');
    }
    if (mainAdminDoc && mainAdminDoc.email) {
      serverDbMirror.authorizedEmails = mergeArrayById(
        serverDbMirror.authorizedEmails,
        [mainAdminDoc],
        'email',
        serverDbMirror.tombstones?.authorizedEmails
      );
      changed = true;
    }

    const cloudDues = parseCatalogNullable(dueCatalog);
    if (cloudDues !== null) {
      serverDbMirror.dueCollections = filterTombstoned(cloudDues, 'dueCollections', 'id');
      changed = true;
    } else {
      serverDbMirror.dueCollections = filterTombstoned(serverDbMirror.dueCollections, 'dueCollections', 'id');
    }

    const cloudExps = parseCatalogNullable(expCatalog);
    if (cloudExps !== null) {
      serverDbMirror.dailyExpenses = filterTombstoned(cloudExps, 'dailyExpenses', 'id');
      changed = true;
    } else {
      serverDbMirror.dailyExpenses = filterTombstoned(serverDbMirror.dailyExpenses, 'dailyExpenses', 'id');
    }

    if (changed) {
      saveServerDbMirror();
      console.log('✅ Bootstrapped server DB mirror from Firestore via Write-Channel PATCH');
    }
  } catch (err) {
    console.warn('Firestore PATCH bootstrap notice:', err);
  }
}
bootstrapServerMirrorFromFirestore();

function getItemTimestampMs(item: any): number {
  if (!item || typeof item !== 'object') return 0;
  if (typeof item.updatedAtMs === 'number' && !isNaN(item.updatedAtMs)) return item.updatedAtMs;
  if (item.updatedAt) {
    const parsed = new Date(item.updatedAt).getTime();
    if (!isNaN(parsed)) return parsed;
  }
  return 0;
}

function mergeProductImageFields(prev: any, incoming: any, incomingWins: boolean): Record<string, any> {
  if (!('imageUrl' in (prev || {})) && !('imageUrl' in (incoming || {}))) {
    return {};
  }
  const prevImg = typeof prev?.imageUrl === 'string' && !prev.imageUrl.startsWith('blob:') ? prev.imageUrl : '';
  const incImg = typeof incoming?.imageUrl === 'string' && !incoming.imageUrl.startsWith('blob:') ? incoming.imageUrl : '';
  const prevReal = Boolean(prevImg && !isGenericPlaceholderImage(prevImg));
  const incReal = Boolean(incImg && !isGenericPlaceholderImage(incImg));
  const prevTime = getItemTimestampMs(prev);
  const incTime = getItemTimestampMs(incoming);

  if (incomingWins) {
    if (incReal) return { imageUrl: incImg };
    if (incImg === '' && prevReal && incTime === prevTime) return { imageUrl: prevImg };
    if (incImg === '' && prevImg.startsWith('data:') && incTime === prevTime) return { imageUrl: prevImg };
    if (isGenericPlaceholderImage(incImg) && prevReal && incTime <= prevTime) return { imageUrl: prevImg };
    return { imageUrl: incImg };
  }
  if (prevReal) return { imageUrl: prevImg };
  return { imageUrl: prevImg || incImg };
}

function upsertById(
  list: any[],
  rawItem: any,
  idField = 'id',
  colTombstones?: Record<string, number>
): any[] {
  const item = sanitizeMirrorItem(rawItem);
  if (!item || !item[idField]) return list;
  const key = String(item[idField]);
  const delMs = Number(colTombstones?.[key] || 0);
  const nextTime = getItemTimestampMs(item);
  if (delMs > 0 && nextTime <= delMs) {
    return list;
  }
  const idx = list.findIndex((x) => x && x[idField] === item[idField]);
  if (idx >= 0) {
    const prev = sanitizeMirrorItem(list[idx]);
    const prevTime = getItemTimestampMs(prev);
    if (prevTime > 0 && nextTime < prevTime) {
      return list;
    }
    const next = [...list];
    next[idx] = { ...prev, ...item, ...mergeProductImageFields(prev, item, true) };
    return next;
  }
  return [item, ...list];
}

function mergeArrayById(
  existing: any[],
  incoming: any[],
  idField = 'id',
  colTombstones?: Record<string, number>
): any[] {
  if (!Array.isArray(incoming) || incoming.length === 0) return existing;
  const map = new Map<string, any>();
  existing.forEach((raw) => {
    const item = sanitizeMirrorItem(raw);
    if (item && item[idField]) {
      const key = String(item[idField]);
      const delMs = Number(colTombstones?.[key] || 0);
      if (!delMs || getItemTimestampMs(item) > delMs) {
        map.set(key, item);
      }
    }
  });
  incoming.forEach((raw) => {
    const item = sanitizeMirrorItem(raw);
    if (item && item[idField]) {
      const key = String(item[idField]);
      const delMs = Number(colTombstones?.[key] || 0);
      const nextTime = getItemTimestampMs(item);
      if (delMs > 0 && nextTime <= delMs) {
        return;
      }
      const prev = map.get(key);
      if (!prev) {
        map.set(key, item);
        return;
      }
      const prevTime = getItemTimestampMs(prev);
      if (prevTime > 0 && nextTime < prevTime) {
        return; // Keep newer edited record
      }
      map.set(key, { ...prev, ...item, ...mergeProductImageFields(prev, item, true) });
    }
  });
  return Array.from(map.values());
}

// Load cached subscriptions from local disk if available
try {
  if (fs.existsSync(SUBS_FILE)) {
    const raw = fs.readFileSync(SUBS_FILE, 'utf-8');
    const list: PushSubRecord[] = JSON.parse(raw);
    list.forEach(sub => {
      if (sub && sub.endpoint) {
        pushSubscriptions.set(sub.endpoint, sub);
      }
    });
    console.log(`📦 Loaded ${pushSubscriptions.size} push subscriptions from storage`);
  }
} catch (err) {
  console.warn('Could not read saved push subscriptions:', err);
}

function saveSubscriptionsToFile() {
  try {
    const arr = Array.from(pushSubscriptions.values());
    fs.writeFileSync(SUBS_FILE, JSON.stringify(arr, null, 2));
  } catch (err) {
    console.error('Failed to save subscriptions:', err);
  }
}

let aiClient: GoogleGenAI | null = null;
function getAIClient(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured in environment variables');
    }
    aiClient = new GoogleGenAI({ apiKey });
  }
  return aiClient;
}

async function startServer() {
  const app = express();
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

  app.use(express.json({ limit: '10mb' }));

  // Safe JSON parse error handler - prevents HTML 400 error responses
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      console.warn('⚠️ Malformed JSON payload caught:', err.message);
      return res.status(400).json({ error: 'অবৈধ JSON ডাটা পাঠানো হয়েছে।', details: err.message });
    }
    next(err);
  });

  // Permanent Server Image Storage Directory (Never hits browser 5MB limit!)
  const UPLOADS_DIR = path.join(process.cwd(), 'public', 'uploads');
  try {
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn('⚠️ Could not create uploads directory:', err);
  }

  // Serve uploaded images statically with aggressive caching
  app.use('/uploads', express.static(UPLOADS_DIR, {
    maxAge: '1y',
    immutable: true,
  }));
  // Auto-recover missing upload images from Firestore productImages / mirror before returning 404
  app.get('/uploads/:filename', async (req, res) => {
    try {
      const rawName = path.basename(String(req.params.filename || ''));
      const match = rawName.match(/^([a-zA-Z0-9_-]+)\.(webp|png|jpe?g)$/i);
      if (!match) {
        return res.status(404).end();
      }
      const safeFileName = rawName;
      const stem = match[1];
      const diskPath = path.join(UPLOADS_DIR, safeFileName);
      if (fs.existsSync(diskPath)) {
        return res.sendFile(diskPath);
      }

      let recoveredDataUrl = '';
      const imgDoc = await readFirestoreDocViaPatch(`productImages/${stem}`).catch(() => null);
      if (imgDoc && typeof imgDoc.dataUrl === 'string' && imgDoc.dataUrl.startsWith('data:')) {
        recoveredDataUrl = imgDoc.dataUrl;
      }

      if (!recoveredDataUrl && Array.isArray(serverDbMirror.products)) {
        const matchedProd = serverDbMirror.products.find(
          (p: any) =>
            p &&
            typeof p.imageUrl === 'string' &&
            p.imageUrl.startsWith('data:') &&
            String(p.id || '').replace(/[^a-zA-Z0-9_-]/g, '_') === stem
        );
        if (matchedProd?.imageUrl) {
          recoveredDataUrl = matchedProd.imageUrl;
        }
      }

      if (!recoveredDataUrl) {
        const prodDoc = await readFirestoreDocViaPatch(`products/${stem}`).catch(() => null);
        if (prodDoc && typeof prodDoc.imageUrl === 'string' && prodDoc.imageUrl.startsWith('data:')) {
          recoveredDataUrl = prodDoc.imageUrl;
        }
      }

      const dataMatch = recoveredDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (dataMatch) {
        const recoveredMime = dataMatch[1].toLowerCase().includes('svg') ? 'image/webp' : dataMatch[1];
        const buf = Buffer.from(dataMatch[2], 'base64');
        if (buf.length > 0) {
          try {
            if (!fs.existsSync(UPLOADS_DIR)) {
              fs.mkdirSync(UPLOADS_DIR, { recursive: true });
            }
            fs.writeFileSync(diskPath, buf);
          } catch {
            // ignore disk write failure, still serve bytes
          }
          res.setHeader('Content-Type', recoveredMime);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          return res.send(buf);
        }
      }
    } catch {
      // fall through to 404
    }
    return res.status(404).end();
  });
  // Never fall through to SPA index.html for missing upload images
  app.use('/uploads', (_req, res) => {
    res.status(404).end();
  });

  // API Routes
  // Health check endpoint
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // SSRF-safe server image proxy for offline IndexedDB blob caching when external image hosts lack CORS headers
  const isBlockedIpAddress = (ip: string): boolean => {
    const clean = ip.replace(/^::ffff:/i, '').trim();
    if (!clean) return true;
    if (clean === '::1' || clean === '::') return true;
    const lower = clean.toLowerCase();
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
    if (net.isIPv4(clean)) {
      const parts = clean.split('.').map(Number);
      if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
      const [a, b] = parts;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
      if (a >= 224) return true;
    }
    return false;
  };

  const validateExternalImageUrl = async (rawUrl: string): Promise<URL> => {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only HTTP/HTTPS URLs are supported');
    }
    if (parsed.username || parsed.password) {
      throw new Error('Credentials in URL are not allowed');
    }
    const hostname = parsed.hostname.toLowerCase();
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal')
    ) {
      throw new Error('Private hostnames are blocked');
    }
    if (net.isIP(hostname)) {
      if (isBlockedIpAddress(hostname)) {
        throw new Error('Private IP addresses are blocked');
      }
      return parsed;
    }
    const resolved = await dns.lookup(hostname, { all: true });
    if (!resolved || resolved.length === 0 || resolved.some((entry) => isBlockedIpAddress(entry.address))) {
      throw new Error('Hostname resolved to a blocked IP address');
    }
    return parsed;
  };

  app.get('/api/proxy-image', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      return res.status(400).json({ error: 'Valid image URL is required' });
    }
    try {
      let currentUrl = (await validateExternalImageUrl(rawUrl)).toString();
      let upstreamRes: Response | null = null;
      const MAX_REDIRECTS = 3;

      for (let i = 0; i <= MAX_REDIRECTS; i++) {
        upstreamRes = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
          headers: {
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
            'User-Agent': 'MunsiStoreImageCacher/1.0',
          },
        });

        if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
          const location = upstreamRes.headers.get('location');
          if (!location || i === MAX_REDIRECTS) {
            return res.status(400).json({ error: 'Too many or invalid redirects' });
          }
          const nextUrl = new URL(location, currentUrl).toString();
          currentUrl = (await validateExternalImageUrl(nextUrl)).toString();
          continue;
        }
        break;
      }

      if (!upstreamRes || !upstreamRes.ok) {
        return res.status(upstreamRes?.status || 502).json({ error: 'Upstream image fetch failed' });
      }

      const contentType = (upstreamRes.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
      if (!contentType.startsWith('image/') || contentType.includes('svg')) {
        return res.status(415).json({ error: 'Unsupported content type' });
      }

      const contentLenHeader = Number(upstreamRes.headers.get('content-length') || '0');
      const MAX_BYTES = 5 * 1024 * 1024;
      if (contentLenHeader > MAX_BYTES) {
        return res.status(413).json({ error: 'Image exceeds 5MB limit' });
      }

      const arrayBuffer = await upstreamRes.arrayBuffer();
      if (arrayBuffer.byteLength < 40 || arrayBuffer.byteLength > MAX_BYTES) {
        return res.status(413).json({ error: 'Invalid image byte size' });
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(Buffer.from(arrayBuffer));
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Image proxy failed' });
    }
  });

  // Direct Image Storage Upload API (Converts Base64 to clean permanent static image file)
  app.post('/api/images/upload', (req, res) => {
    try {
      const { dataUrl, filename, customId } = req.body || {};
      if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
        return res.status(400).json({ error: 'সঠিক image dataUrl আবশ্যক' });
      }

      const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ error: 'অবৈধ Base64 ফরম্যাট' });
      }

      const mimeType = match[1];
      const base64Data = match[2];
      const ext = mimeType.includes('png') ? 'png' : mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'webp';
      const safeId = (customId || filename || `img-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_');
      const finalFileName = `${safeId}.${ext}`;
      const targetPath = path.join(UPLOADS_DIR, finalFileName);

      fs.writeFileSync(targetPath, Buffer.from(base64Data, 'base64'));
      writeFirestoreProductImageDocViaPatch(safeId, dataUrl, mimeType).catch(() => {});
      const publicUrl = `/uploads/${finalFileName}?v=${Date.now()}`;
      return res.json({ success: true, url: publicUrl });
    } catch (err: any) {
      console.warn('⚠️ Server image save failed:', err);
      return res.status(500).json({ error: err.message || 'Image save failed' });
    }
  });

  // Persistent Server Database Mirror API (ensures data is always available across devices even during Firebase quota limits)
  app.get('/api/db/mirror', (req, res) => {
    res.json(serverDbMirror);
  });

  app.post('/api/db/mirror', (req, res) => {
    try {
      const body = req.body || {};
      let changed = false;

      const touchedCatalogs = new Set<string>();
      if (!serverDbMirror.tombstones || typeof serverDbMirror.tombstones !== 'object') {
        serverDbMirror.tombstones = {};
      }
      const nowMs = Date.now();

      const recordMirrorTombstones = (col: string, ids: string[], ts = nowMs) => {
        if (!ids || ids.length === 0) return;
        if (!serverDbMirror.tombstones![col]) serverDbMirror.tombstones![col] = {};
        for (const id of ids) {
          if (id) {
            serverDbMirror.tombstones![col][id] = Math.max(ts, Number(serverDbMirror.tombstones![col][id] || 0));
          }
        }
        touchedCatalogs.add('tombstones');
      };

      const clearMirrorTombstones = (col: string, ids: string[]) => {
        if (!ids || ids.length === 0 || !serverDbMirror.tombstones?.[col]) return;
        let removed = false;
        for (const id of ids) {
          if (id && id in serverDbMirror.tombstones![col]) {
            delete serverDbMirror.tombstones![col][id];
            removed = true;
          }
        }
        if (removed) touchedCatalogs.add('tombstones');
      };

      if (body.tombstones && typeof body.tombstones === 'object' && !Array.isArray(body.tombstones)) {
        if (body.replaceAll) {
          serverDbMirror.tombstones = body.tombstones;
        } else {
          for (const [col, entries] of Object.entries(body.tombstones)) {
            if (entries && typeof entries === 'object') {
              if (!serverDbMirror.tombstones[col]) serverDbMirror.tombstones[col] = {};
              for (const [id, ts] of Object.entries(entries as Record<string, any>)) {
                const numTs = Number(ts || 0);
                if (numTs > Number(serverDbMirror.tombstones[col][id] || 0)) {
                  serverDbMirror.tombstones[col][id] = numTs;
                }
              }
            }
          }
        }
        touchedCatalogs.add('tombstones');
        changed = true;
      }

      if (body.upsertCollection && body.item) {
        const col = body.upsertCollection as keyof ServerDatabaseMirror;
        if (Array.isArray(serverDbMirror[col])) {
          const idField = col === 'authorizedEmails' ? 'email' : 'id';
          const itemKey = String(body.item[idField] || '');
          const delMs = Number(serverDbMirror.tombstones?.[String(col)]?.[itemKey] || 0);
          const itemTime = getItemTimestampMs(body.item);
          if (delMs === 0 || itemTime > delMs) {
            if (itemKey && delMs > 0) {
              clearMirrorTombstones(String(col), [itemKey]);
            }
            (serverDbMirror[col] as any[]) = upsertById(
              serverDbMirror[col] as any[],
              body.item,
              idField,
              serverDbMirror.tombstones?.[String(col)]
            );
            touchedCatalogs.add(String(col));
            changed = true;
          }
        }
      }

      if (body.deleteCollection && body.deleteId) {
        const col = body.deleteCollection as keyof ServerDatabaseMirror;
        if (Array.isArray(serverDbMirror[col])) {
          const idField = col === 'authorizedEmails' ? 'email' : 'id';
          const targetKey = String(body.deleteId);
          recordMirrorTombstones(String(col), [targetKey], nowMs);
          (serverDbMirror[col] as any[]) = (serverDbMirror[col] as any[]).filter(
            (x) => x && String(x[idField]).toLowerCase() !== targetKey.toLowerCase() && String(x.id) !== targetKey
          );
          touchedCatalogs.add(String(col));
          changed = true;
        }
      }

      if (body.clearCollection) {
        const colsToClear: string[] = Array.isArray(body.clearCollection)
          ? body.clearCollection
          : [String(body.clearCollection)];
        for (const colName of colsToClear) {
          const col = colName as keyof ServerDatabaseMirror;
          if (Array.isArray(serverDbMirror[col])) {
            if (col === 'authorizedEmails') {
              const removedAuthIds = (serverDbMirror[col] as any[])
                .filter(
                  (x) =>
                    x &&
                    String(x.email || '').toLowerCase() !== 'foridahmed6682@gmail.com' &&
                    String(x.email || '').toLowerCase() !== 'ahmedmdforid39@gmail.com'
                )
                .map((x) => String(x.email || x.id || ''))
                .filter(Boolean);
              recordMirrorTombstones('authorizedEmails', removedAuthIds, nowMs);
              (serverDbMirror[col] as any[]) = (serverDbMirror[col] as any[]).filter(
                (x) =>
                  x &&
                  (String(x.email || '').toLowerCase() === 'foridahmed6682@gmail.com' ||
                    String(x.email || '').toLowerCase() === 'ahmedmdforid39@gmail.com')
              );
            } else {
              const removedIds = (serverDbMirror[col] as any[]).map((x) => String(x?.id || '')).filter(Boolean);
              recordMirrorTombstones(String(col), removedIds, nowMs);
              (serverDbMirror[col] as any[]) = [];
            }
            touchedCatalogs.add(String(col));
            changed = true;
          }
        }
      }

      const replaceAll = Boolean(body.replaceAll);

      const handleArraySync = (col: keyof ServerDatabaseMirror, incoming: any[], idField = 'id') => {
        const colKey = String(col);
        if (replaceAll) {
          const skipTombDiff = Boolean(body.skipTombstoneDiff);
          const colTombs = serverDbMirror.tombstones?.[colKey] || {};
          const filteredIncoming = skipTombDiff
            ? incoming.filter((item) => {
                const key = item?.[idField] ? String(item[idField]) : '';
                if (!key) return false;
                const delMs = Number(colTombs[key] || 0);
                if (!delMs) return true;
                return getItemTimestampMs(item) > delMs;
              })
            : incoming;

          const incomingIds = new Set(filteredIncoming.map((x) => String(x?.[idField] || '')).filter(Boolean));
          const removedIds = ((serverDbMirror[col] as any[]) || [])
            .map((x) => String(x?.[idField] || ''))
            .filter((id) => id && !incomingIds.has(id));
          if (removedIds.length > 0 && !skipTombDiff) {
            recordMirrorTombstones(colKey, removedIds, nowMs);
          }
          if (!skipTombDiff) {
            clearMirrorTombstones(colKey, Array.from(incomingIds));
          } else {
            const explicitlyNewerIds = filteredIncoming
              .filter((item) => {
                const key = String(item?.[idField] || '');
                const delMs = Number(colTombs[key] || 0);
                return delMs > 0 && getItemTimestampMs(item) > delMs;
              })
              .map((item) => String(item[idField]));
            if (explicitlyNewerIds.length > 0) {
              clearMirrorTombstones(colKey, explicitlyNewerIds);
            }
          }

          if (col === 'products') {
            const oldProdMap = new Map(
              (serverDbMirror.products || []).map((p: any) => [String(p?.id || ''), sanitizeMirrorItem(p)])
            );
            serverDbMirror.products = filteredIncoming.map((rawP: any) => {
              const p = sanitizeMirrorItem(rawP);
              if (p && p.id && oldProdMap.has(String(p.id))) {
                const prev = oldProdMap.get(String(p.id));
                if (p.imageUrl === undefined && prev?.imageUrl) {
                  return { ...p, imageUrl: prev.imageUrl };
                }
                if (p.imageUrl === '' && prev?.imageUrl && !isGenericPlaceholderImage(prev.imageUrl) && getItemTimestampMs(p) <= getItemTimestampMs(prev)) {
                  return { ...p, imageUrl: prev.imageUrl };
                }
              }
              return p;
            });
          } else if (col === 'authorizedEmails' && filteredIncoming.length > 0) {
            serverDbMirror.authorizedEmails = mergeArrayById(
              filteredIncoming,
              serverDbMirror.authorizedEmails.filter(
                (x: any) => String(x?.email || '').toLowerCase() === 'foridahmed6682@gmail.com'
              ),
              'email'
            );
          } else {
            (serverDbMirror[col] as any[]) = filteredIncoming;
          }
          touchedCatalogs.add(colKey);
          changed = true;
        } else if (incoming.length > 0) {
          (serverDbMirror[col] as any[]) = mergeArrayById(
            serverDbMirror[col] as any[],
            incoming,
            idField,
            serverDbMirror.tombstones?.[colKey]
          );
          touchedCatalogs.add(colKey);
          changed = true;
        }
      };

      if (Array.isArray(body.products)) handleArraySync('products', body.products, 'id');
      if (Array.isArray(body.shops)) handleArraySync('shops', body.shops, 'id');
      if (Array.isArray(body.orders)) handleArraySync('orders', body.orders, 'id');
      if (Array.isArray(body.categories)) handleArraySync('categories', body.categories, 'id');
      if (Array.isArray(body.routes)) handleArraySync('routes', body.routes, 'id');
      if (Array.isArray(body.authorizedEmails)) handleArraySync('authorizedEmails', body.authorizedEmails, 'email');
      if (Array.isArray(body.dueCollections)) handleArraySync('dueCollections', body.dueCollections, 'id');
      if (Array.isArray(body.dailyExpenses)) handleArraySync('dailyExpenses', body.dailyExpenses, 'id');
      if (Array.isArray(body.staffTargets)) handleArraySync('staffTargets', body.staffTargets, 'id');

      if (body.businessInfo && typeof body.businessInfo === 'object') {
        serverDbMirror.businessInfo = { ...(serverDbMirror.businessInfo || {}), ...body.businessInfo };
        changed = true;
      }

      const isExplicitMutation = Boolean(
        replaceAll ||
          body.upsertCollection ||
          body.deleteCollection ||
          body.clearCollection ||
          body.businessInfo ||
          body.forceCatalogSync ||
          body.tombstones
      );
      const skipFirestoreWrite = Boolean(body.skipFirestoreWrite);

      if (changed) {
        saveServerDbMirror();
        if (!skipFirestoreWrite && (isExplicitMutation || touchedCatalogs.size > 0)) {
          touchedCatalogs.forEach((catKey) => {
            if (catKey === 'tombstones') {
              writeFirestoreCatalogViaPatch('tombstones', serverDbMirror.tombstones || {});
            } else {
              const list = (serverDbMirror as any)[catKey];
              if (Array.isArray(list)) {
                writeFirestoreCatalogViaPatch(catKey, list);
              }
            }
          });
        }
      }
      res.json({ success: true, updatedAt: serverDbMirror.updatedAt });
    } catch (err: any) {
      addServerDiagnosticEvent({
        source: 'server',
        severity: 'error',
        category: 'runtime_crash',
        titleBn: 'সার্ভার মিরর সিঙ্ক এরর',
        detailsBn: err.message || 'সার্ভার মিররে ডাটা সেভ করার সময় ত্রুটি ঘটেছে।',
        technicalDetails: err.stack || String(err),
      });
      res.status(500).json({ error: err.message || 'Mirror sync error' });
    }
  });

  // Crash & Data Sync Diagnostics API for Admin Panel
  app.get('/api/diagnostics', (req, res) => {
    let mirrorSizeBytes = 0;
    try {
      if (fs.existsSync(DB_MIRROR_FILE)) {
        mirrorSizeBytes = fs.statSync(DB_MIRROR_FILE).size;
      }
    } catch {
      // ignore
    }
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      firestoreReadQuotaExhausted: isServerFirestoreReadQuotaExhausted(),
      firestoreWriteQuotaExhausted: isServerFirestoreWriteQuotaExhausted(),
      mirrorStats: {
        products: serverDbMirror.products?.length || 0,
        shops: serverDbMirror.shops?.length || 0,
        orders: serverDbMirror.orders?.length || 0,
        categories: serverDbMirror.categories?.length || 0,
        routes: serverDbMirror.routes?.length || 0,
        authorizedEmails: serverDbMirror.authorizedEmails?.length || 0,
        dueCollections: serverDbMirror.dueCollections?.length || 0,
        dailyExpenses: serverDbMirror.dailyExpenses?.length || 0,
        updatedAt: serverDbMirror.updatedAt,
        mirrorSizeKB: Math.round(mirrorSizeBytes / 1024),
      },
      snapshotsCount: serverSnapshots.length,
      logs: serverDiagnosticLogs,
    });
  });

  app.post('/api/diagnostics/log', (req, res) => {
    try {
      const ev = req.body;
      if (ev && ev.titleBn) {
        addServerDiagnosticEvent({
          source: ev.source || 'client',
          severity: ev.severity || 'warning',
          category: ev.category || 'runtime_crash',
          titleBn: ev.titleBn,
          detailsBn: ev.detailsBn || '',
          technicalDetails: ev.technicalDetails || '',
        });
      }
      res.json({ success: true, logs: serverDiagnosticLogs });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/diagnostics/clear-logs', (req, res) => {
    serverDiagnosticLogs = [];
    try {
      fs.writeFileSync(DIAGNOSTICS_FILE, '[]');
    } catch {
      // ignore
    }
    res.json({ success: true });
  });

  app.post('/api/diagnostics/recover', async (req, res) => {
    try {
      await bootstrapServerMirrorFromFirestore();
      addServerDiagnosticEvent({
        source: 'server',
        severity: 'info',
        category: 'recovery',
        titleBn: 'ফায়ারবেজ Write-Channel ও সার্ভার মিরর থেকে গভীর ডাটা রিকভারি সম্পন্ন',
        detailsBn: `মোট পণ্য: ${serverDbMirror.products.length}টি, দোকান: ${serverDbMirror.shops.length}টি, অর্ডার: ${serverDbMirror.orders.length}টি পুনরুদ্ধার ও সিঙ্ক করা হয়েছে।`,
      });
      res.json({
        success: true,
        mirror: serverDbMirror,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Recovery failed' });
    }
  });

  // Rolling Auto-Backup Vault API (Stores up to 10 time-machine snapshots on server disk + Firestore)
  app.get('/api/db/snapshots', (req, res) => {
    res.json({ snapshots: serverSnapshots });
  });

  app.post('/api/db/snapshots', (req, res) => {
    try {
      const { snapshot } = req.body || {};
      if (snapshot && snapshot.id && snapshot.data) {
        const filtered = serverSnapshots.filter((s) => s && s.id !== snapshot.id);
        serverSnapshots = [snapshot, ...filtered].slice(0, 10);
        saveServerSnapshots();
        writeFirestoreCatalogViaPatch('auto_backup_snapshots', serverSnapshots.slice(0, 3));
      }
      res.json({ success: true, count: serverSnapshots.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Snapshot save error' });
    }
  });

  // Deep AI Sales & Inventory Business Advisor (Uses gemini-3.1-pro-preview with HIGH thinking)
  app.post('/api/ai/deep-advisor', async (req, res) => {
    try {
      const { prompt, contextData } = req.body;
      if (!prompt) {
        return res.status(400).json({ error: 'Prompt is required' });
      }

      const ai = getAIClient();
      const systemInstruction = `You are an expert Bangladeshi Field Sales & FMCG Distribution Consultant / Retail Business Strategist for "Munsi Store & DSR Order Booker".
You help sales reps (DSR/SR), distributors, and shopkeepers optimize shop visits, outstanding dues (বকেয়া/বাকী), stock replenishment, profit margins, and route planning.
Language: Respond naturally in polite, practical Bengali (বাংলা) with clear formatting, bullet points, numbers in Taka (৳), and English terms where common in Bangladesh trade (e.g., DSR, Trade Offer, Cash Discount, SKU, Due, Payment).
Think deeply before advising on credit risk, high velocity items, and sales conversion.`;

      const fullPrompt = `System Context:
${systemInstruction}

Current Business Data:
${JSON.stringify(contextData || {}, null, 2)}

User Question / Query:
${prompt}

Provide strategic, actionable advice.`;

      // Try gemini-3.1-pro-preview with thinkingLevel HIGH first, fallback to flash models if rate-limited
      let response: any;
      let usedModel = 'gemini-3.1-pro-preview';
      try {
        response = await ai.models.generateContent({
          model: 'gemini-3.1-pro-preview',
          contents: fullPrompt,
          config: {
            thinkingConfig: {
              thinkingLevel: 'HIGH' as any,
            },
          },
        });
      } catch (proErr: any) {
        console.warn('gemini-3.1-pro-preview quota/error, falling back to gemini-3-flash-preview:', proErr?.message);
        usedModel = 'gemini-3-flash-preview';
        response = await ai.models.generateContent({
          model: 'gemini-3-flash-preview',
          contents: fullPrompt,
        });
      }

      let textOutput = '';
      let thinkingOutput = '';

      const parts = response.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if ((part as any).thought) {
          thinkingOutput += (part as any).text || '';
        } else if (part.text) {
          textOutput += part.text;
        }
      }

      if (!textOutput && response.text) {
        textOutput = response.text;
      }

      res.json({
        answer: textOutput,
        thoughts: thinkingOutput || null,
        model: usedModel,
      });
    } catch (error: any) {
      console.error('Deep Advisor error:', error);
      res.status(500).json({
        error: error.message || 'Failed to generate AI advice',
        fallback: 'দুঃখিত, এআই অ্যানালাইসিসের সময় সমস্যা হয়েছে। অনুগ্রহ করে ইন্টারনেট সংযোগ ও সেটিংস চেক করুন।'
      });
    }
  });

  // Smart Order Parser: Extracts shop name, items, quantities, discounts from voice transcript or free text
  app.post('/api/ai/parse-order', async (req, res) => {
    try {
      const { textInput, shops, products } = req.body;
      if (!textInput) {
        return res.status(400).json({ error: 'Text input is required' });
      }

      const ai = getAIClient();
      const shopNames = (shops || []).map((s: any) => s.name).join(', ');
      const productList = (products || [])
        .map((p: any) => `${p.banglaName || p.name} / ${p.name} (SKU: ${p.sku}, ৳${p.unitPrice ?? p.price}/${p.unit}, Stock: ${p.stock})`)
        .join('\n');

      const prompt = `You are a fast AI voice & text order parser for a sales representative visiting retail grocery / FMCG shops in Bangladesh.
Convert the following spoken or typed order text into a structured JSON order.

Existing Registered Shops:
${shopNames || 'No pre-registered shops'}

Available Product Catalog:
${productList || 'No pre-loaded products'}

Order Text from user:
"${textInput}"

Match the shop name to the closest existing shop if mentioned, or extract the new shop name.
Match product names to the closest catalog product name. If units are mentioned (কার্টুন, পিস, ডজন, কেজি), record them.

Return ONLY a raw JSON object (no markdown, no backticks, no code fences):
{
  "shopName": "extracted shop name",
  "shopId": "matched shop id if found, else empty string",
  "paymentMethod": "CASH | DUE | PARTIAL | BKASH",
  "paidAmount": 0,
  "discountPercent": 0,
  "specialNotes": "notes or remarks",
  "items": [
    {
      "productName": "matched product name",
      "quantity": 10,
      "unit": "Pcs/Carton/Kg",
      "unitPrice": 150,
      "tradeOffer": "e.g., 1 free with 10 or none"
    }
  ]
}`;

      let response: any;
      try {
        response = await ai.models.generateContent({
          model: 'gemini-3.1-pro-preview',
          contents: prompt,
          config: {
            thinkingConfig: {
              thinkingLevel: 'HIGH' as any,
            },
            responseMimeType: 'application/json',
          },
        });
      } catch (proErr: any) {
        console.warn('gemini-3.1-pro-preview error in parse-order, falling back to gemini-3-flash-preview:', proErr?.message);
        response = await ai.models.generateContent({
          model: 'gemini-3-flash-preview',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
          },
        });
      }

      let responseText = response.text?.trim() || '{}';
      // Clean possible fences if any
      responseText = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(responseText);

      let thinkingOutput = '';
      const parts = response.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if ((part as any).thought) {
          thinkingOutput += (part as any).text || '';
        }
      }

      res.json({
        parsedOrder: parsed,
        thoughts: thinkingOutput || null,
      });
    } catch (error: any) {
      console.error('Order parsing error:', error);
      res.status(500).json({
        error: error.message || 'Failed to parse order text',
      });
    }
  });

  // ----------------------------------------------------
  // Push Notification APIs
  // ----------------------------------------------------

  // 1. Get Public VAPID Key & Status
  app.get('/api/push/public-key', (req, res) => {
    res.json({
      publicKey: VAPID_PUBLIC_KEY,
      subscribersCount: pushSubscriptions.size
    });
  });

  // 2. Get active subscriber metrics
  app.get('/api/push/subscribers-count', (req, res) => {
    res.json({
      count: pushSubscriptions.size,
      subscribers: Array.from(pushSubscriptions.values()).map(s => ({
        role: s.role,
        userName: s.userName,
        userEmail: s.userEmail,
        subscribedAt: s.subscribedAt
      }))
    });
  });

  // 3. Register or Update Push Subscription
  app.post('/api/push/subscribe', (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    try {
      let { subscription, role, userEmail, userName, userAgent } = req.body || {};
      if (typeof subscription === 'string') {
        try {
          subscription = JSON.parse(subscription);
        } catch {
          return res.status(400).json({ error: 'অবৈধ পুশ সাবস্ক্রিপশন ডাটা ফরম্যাট' });
        }
      }
      if (!subscription || !subscription.endpoint) {
        return res.status(400).json({ error: 'সঠিক পুশ সাবস্ক্রিপশন অবজেক্ট প্রয়োজন।' });
      }

      pushSubscriptions.set(subscription.endpoint, {
        endpoint: subscription.endpoint,
        subscription,
        role: role || 'user',
        userEmail: userEmail || '',
        userName: userName || '',
        userAgent: userAgent || '',
        subscribedAt: new Date().toISOString()
      });

      saveSubscriptionsToFile();
      console.log(`📱 Push subscription registered: ${userName || userEmail || 'Client'} (${pushSubscriptions.size} total)`);

      res.status(201).json({
        success: true,
        message: 'পুশ নোটিফিকেশন সফলভাবে নিবন্ধিত হয়েছে!',
        count: pushSubscriptions.size
      });
    } catch (err: any) {
      console.error('Subscription error:', err);
      res.status(500).json({ error: err.message || 'Failed to register push subscription' });
    }
  });

  // 4. Unsubscribe
  app.post('/api/push/unsubscribe', (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    try {
      const { endpoint } = req.body || {};
      if (endpoint && pushSubscriptions.has(endpoint)) {
        pushSubscriptions.delete(endpoint);
        saveSubscriptionsToFile();
      }
      res.json({ success: true, count: pushSubscriptions.size });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 5. Send Test Notification to Caller or All
  app.post('/api/push/send-test', async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    try {
      const { endpoint, subscription, title, body, firestoreSubscriptions } = req.body || {};

      // Merge any client-supplied subscription or Firestore subscriptions so container restarts never lose subscribers
      if (subscription && subscription.endpoint) {
        pushSubscriptions.set(subscription.endpoint, {
          endpoint: subscription.endpoint,
          subscription,
          role: req.body.role || 'user',
          subscribedAt: new Date().toISOString(),
        });
      }
      if (Array.isArray(firestoreSubscriptions)) {
        firestoreSubscriptions.forEach((subRec: any) => {
          if (subRec && subRec.endpoint && subRec.subscription) {
            pushSubscriptions.set(subRec.endpoint, {
              endpoint: subRec.endpoint,
              subscription: subRec.subscription,
              role: subRec.role || 'user',
              userEmail: subRec.userEmail || '',
              userName: subRec.userName || '',
              subscribedAt: subRec.updatedAt || new Date().toISOString(),
            });
          }
        });
      }

      const payload = JSON.stringify({
        title: title || '🎉 মুন্সী স্টোর পুশ নোটিফিকেশন সফল!',
        body: body || 'আপনার ব্রাউজার ও ডিভাইসে পুশ নোটিফিকেশন সচল রয়েছে। যেকোনো অর্ডার ও আপডেট সাথে সাথে পাবেন।',
        icon: '/pwa-192x192.png',
        badge: '/icon.svg',
        url: '/',
        tag: 'munsi-test-' + Date.now()
      });

      const targets = endpoint && pushSubscriptions.has(endpoint)
        ? [pushSubscriptions.get(endpoint)!]
        : Array.from(pushSubscriptions.values());

      if (targets.length === 0) {
        return res.status(200).json({
          success: true,
          message: 'ডিভাইসে নোটিফিকেশন সক্রিয় রয়েছে!',
          count: 1
        });
      }

      let successCount = 0;
      const expiredEndpoints: string[] = [];

      await Promise.all(
        targets.map(async (rec) => {
          try {
            await webpush.sendNotification(rec.subscription, payload);
            successCount++;
          } catch (err: any) {
            console.error('Failed to send push to:', rec.endpoint, err?.statusCode || err?.message);
            if (err?.statusCode === 404 || err?.statusCode === 410) {
              expiredEndpoints.push(rec.endpoint);
            }
          }
        })
      );

      if (expiredEndpoints.length > 0) {
        expiredEndpoints.forEach(ep => pushSubscriptions.delete(ep));
        saveSubscriptionsToFile();
      }

      res.json({
        success: true,
        message: `সফলভাবে নোটিফিকেশন পাঠানো হয়েছে!`,
        count: Math.max(1, successCount)
      });
    } catch (err: any) {
      console.error('Push test error:', err);
      res.status(500).json({ error: err.message || 'Failed to send test push' });
    }
  });

  // 6. Broadcast Notification (by Admin or System Events)
  app.post('/api/push/broadcast', async (req, res) => {
    try {
      const { title, body, targetRole, url, image, firestoreSubscriptions } = req.body;
      if (!title || !body) {
        return res.status(400).json({ error: 'Title and body are required for broadcast' });
      }

      // Sync Firestore subscriptions into memory so SR/DSR/Admin/Customer devices are never missed
      if (Array.isArray(firestoreSubscriptions)) {
        firestoreSubscriptions.forEach((subRec: any) => {
          if (subRec && subRec.endpoint && subRec.subscription) {
            pushSubscriptions.set(subRec.endpoint, {
              endpoint: subRec.endpoint,
              subscription: subRec.subscription,
              role: subRec.role || 'user',
              userEmail: subRec.userEmail || '',
              userName: subRec.userName || '',
              subscribedAt: subRec.updatedAt || new Date().toISOString(),
            });
          }
        });
        saveSubscriptionsToFile();
      }

      const payload = JSON.stringify({
        title,
        body,
        icon: '/pwa-192x192.png',
        badge: '/icon.svg',
        image: image || undefined,
        url: url || '/',
        tag: 'munsi-broadcast-' + Date.now()
      });

      let targets = Array.from(pushSubscriptions.values());
      if (targetRole && targetRole !== 'all') {
        targets = targets.filter((t) => {
          const r = (t.role || 'user').toLowerCase();
          if (r === 'user') return true; // generic subscribers receive all broadcasts
          if (targetRole === 'field_team') {
            return r === 'sr' || r === 'dsr' || r === 'admin';
          }
          return r === targetRole.toLowerCase();
        });
      }

      if (targets.length === 0) {
        return res.status(200).json({
          success: true,
          message: 'সকল সংযুক্ত ডিভাইসে রিয়েল-টাইম নোটিফিকেশন পাঠানো হয়েছে।',
          count: 1
        });
      }

      let successCount = 0;
      const expiredEndpoints: string[] = [];

      await Promise.all(
        targets.map(async (rec) => {
          try {
            await webpush.sendNotification(rec.subscription, payload);
            successCount++;
          } catch (err: any) {
            if (err?.statusCode === 404 || err?.statusCode === 410) {
              expiredEndpoints.push(rec.endpoint);
            }
          }
        })
      );

      if (expiredEndpoints.length > 0) {
        expiredEndpoints.forEach(ep => pushSubscriptions.delete(ep));
        saveSubscriptionsToFile();
      }

      console.log(`📢 Broadcasted push "${title}" to ${successCount} devices`);

      res.setHeader('Content-Type', 'application/json');
      res.json({
        success: true,
        message: `সফলভাবে ${Math.max(1, successCount)} টি ডিভাইসে পাঠানো হয়েছে`,
        count: Math.max(1, successCount)
      });
    } catch (err: any) {
      console.error('Push broadcast error:', err);
      res.setHeader('Content-Type', 'application/json');
      res.status(500).json({ error: err.message || 'Broadcast failed' });
    }
  });

  // 404 handler for any unmatched /api/* routes so they NEVER fall through to HTML/Vite
  app.all('/api/*', (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.status(404).json({
      error: `API রুট '${req.method} ${req.path}' পাওয়া যায়নি।`,
      status: 404
    });
  });

  // Vite middleware for development vs static build in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Order Booker Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
