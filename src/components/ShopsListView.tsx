import React, { useState, useMemo } from 'react';
import {
  Store,
  Phone,
  MapPin,
  Search,
  Plus,
  DollarSign,
  AlertCircle,
  Calendar,
  CheckCircle,
  ShoppingBag,
  ArrowRight,
  ExternalLink,
  Edit3,
  Trash2,
  Navigation as NavIcon,
  Share2,
  FileText,
  X,
  Printer,
  CheckSquare,
  Square,
  RotateCcw
} from 'lucide-react';
import { Shop, PaymentMethod, Route, Order, DueCollectionRecord } from '../types';
import { AddShopModal } from './AddShopModal';
import { getBusinessInfo, parseBanglaNumber, toLocalDateISO, normalizeBanglaDigits, openExternalLinkSafe } from '../lib/storage';
import { printShopsBatch } from '../lib/printService';

interface ShopsListViewProps {
  shops: Shop[];
  routes?: Route[];
  orders?: Order[];
  dueCollections?: DueCollectionRecord[];
  onAddShop: (shop: Shop) => void;
  onRecordDuePayment: (shopId: string, amount: number, method: PaymentMethod, notes?: string) => void;
  onSelectShopForOrder: (shopId: string) => void;
  onOpenMapForShop?: (shopId: string) => void;
  isAdmin?: boolean;
  onUpdateShop?: (shop: Shop) => void;
  onDeleteShop?: (shopId: string) => void;
  onResetShopDue?: (shopId: string, skipConfirm?: boolean) => void;
  onResetBatchShopDues?: (shopIds: string[]) => void;
}

export const ShopsListView: React.FC<ShopsListViewProps> = ({
  shops,
  routes: configuredRoutes = [],
  orders = [],
  dueCollections = [],
  onAddShop,
  onRecordDuePayment,
  onSelectShopForOrder,
  onOpenMapForShop,
  isAdmin = false,
  onUpdateShop,
  onDeleteShop,
  onResetShopDue,
  onResetBatchShopDues,
}) => {
  const [search, setSearch] = useState('');
  const [selectedRoute, setSelectedRoute] = useState('all');
  const [dueFilter, setDueFilter] = useState<'ALL' | 'DUE' | 'PAID'>('ALL');
  const [dateFilter, setDateFilter] = useState('');
  const [editingShop, setEditingShop] = useState<Shop | null>(null);
  const [selectedShopIds, setSelectedShopIds] = useState<Set<string>>(new Set());

  const toggleSelectShop = (id: string) => {
    setSelectedShopIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Due collection modal
  const [collectingShop, setCollectingShop] = useState<Shop | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState<PaymentMethod>('CASH');
  const [collectNotes, setCollectNotes] = useState('');
  const [collectError, setCollectError] = useState<string | null>(null);

  // Tool #4: Shop Ledger / Khata Statement Modal
  const [ledgerShop, setLedgerShop] = useState<Shop | null>(null);

  // Add shop modal
  const [isAddOpen, setIsAddOpen] = useState(false);

  const formatWhatsAppPhone = (rawPhone?: string) => {
    if (!rawPhone) return '';
    const banglaToEng = rawPhone.replace(/[০-৯]/g, (d) =>
      '০১২৩৪৫৬৭৮৯'.indexOf(d).toString()
    );
    const digitsOnly = banglaToEng.replace(/[^0-9]/g, '');
    if (!digitsOnly) return '';
    if (digitsOnly.startsWith('880')) return digitsOnly;
    if (digitsOnly.startsWith('0')) return `88${digitsOnly}`;
    return `880${digitsOnly}`;
  };

  const sendWhatsAppDueReminder = (shop: Shop) => {
    const biz = getBusinessInfo();
    const cleanPhone = formatWhatsAppPhone(shop.phone);
    const lines = [
      `আসসালামু আলাইকুম, *${shop.name}* (${shop.ownerName || 'প্রোপ্রাইটর'})`,
      `*${biz.banglaName}* এর পক্ষ থেকে শুভেচ্ছা।`,
      `---------------------------------`,
      `আপনার দোকানের বর্তমান বকেয়া হিসাব: *৳${(Number(shop.previousDue) || 0).toLocaleString()}*`,
      shop.lastVisitDate ? `সর্বশেষ লেনদেন/ভিজিট: ${shop.lastVisitDate}` : '',
      `---------------------------------`,
      `অনুগ্রহ করে সুবিধাজনক সময়ে অথবা আমাদের ডিএসআর (DSR) ভিজিটের সময় বকেয়া পরিশোধ করার অনুরোধ করা হলো।`,
      biz.bkashNumber ? `বিকাশ পেমেন্ট: ${biz.bkashNumber}` : '',
      biz.nagadNumber ? `নগদ পেমেন্ট: ${biz.nagadNumber}` : '',
      `যোগাযোগ: ${biz.hotline}`,
    ].filter(Boolean);

    const text = encodeURIComponent(lines.join('\n'));
    const url = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${text}`
      : `https://wa.me/?text=${text}`;
    openExternalLinkSafe(url);
  };

  // Distinct routes (configured routes + routes on existing shops)
  const routes = useMemo(() => {
    const set = new Set<string>();
    if (configuredRoutes && configuredRoutes.length > 0) {
      configuredRoutes.forEach((r) => {
        if (r?.banglaName?.trim()) set.add(r.banglaName.trim());
      });
    }
    shops.forEach((s) => {
      if (s?.routeArea?.trim()) set.add(s.routeArea.trim());
    });
    return Array.from(set);
  }, [shops, configuredRoutes]);

  const baseMatchedShops = useMemo(() => {
    const q = (search || '').trim().toLowerCase();
    const qNorm = normalizeBanglaDigits(q);
    const selRoute = selectedRoute.trim();
    return shops.filter((s) => {
      if (!s) return false;
      const sRoute = (s.routeArea || '').trim();
      const matchRoute = selectedRoute === 'all' || sRoute === selRoute;
      const rawPhone = s.phone || '';
      const matchText =
        q === '' ||
        (s.name || '').toLowerCase().includes(q) ||
        (s.ownerName || '').toLowerCase().includes(q) ||
        rawPhone.includes(q) ||
        normalizeBanglaDigits(rawPhone).includes(qNorm) ||
        (s.address || '').toLowerCase().includes(q) ||
        sRoute.toLowerCase().includes(q);

      let matchDate = true;
      if (dateFilter) {
        const shopDateStr = s.createdAt ? toLocalDateISO(s.createdAt) : (s.lastVisitDate || '');
        matchDate = shopDateStr === dateFilter;
      }
      return matchRoute && matchText && matchDate;
    });
  }, [shops, selectedRoute, search, dateFilter]);

  const dueCounts = useMemo(() => {
    let due = 0;
    let paid = 0;
    baseMatchedShops.forEach((s) => {
      if ((Number(s.previousDue) || 0) > 0) due += 1;
      else paid += 1;
    });
    return { all: baseMatchedShops.length, due, paid };
  }, [baseMatchedShops]);

  const filteredShops = useMemo(() => {
    return baseMatchedShops.filter((s) => {
      const due = Number(s.previousDue) || 0;
      if (dueFilter === 'DUE') return due > 0;
      if (dueFilter === 'PAID') return due <= 0;
      return true;
    });
  }, [baseMatchedShops, dueFilter]);

  const totalMarketDue = useMemo(() => {
    return shops.reduce((sum, s) => sum + (Number(s.previousDue) || 0), 0);
  }, [shops]);

  const liveCollectingShop = useMemo(
    () => (collectingShop ? shops.find((s) => s.id === collectingShop.id) || collectingShop : null),
    [collectingShop, shops]
  );

  const handleDueSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveCollectingShop) return;
    const amount = +(parseBanglaNumber(collectAmount, 0)).toFixed(2);
    if (isNaN(amount) || amount <= 0) {
      setCollectError('সঠিক টাকার অংক লিখুন');
      return;
    }
    const maxDue = Math.max(0, Number(liveCollectingShop.previousDue) || 0);
    if (maxDue <= 0) {
      setCollectError('এই দোকানে কোনো বকেয়া বাকি নেই (৳০)');
      return;
    }
    if (amount > maxDue) {
      setCollectError(`মোট বকেয়া ৳${maxDue.toLocaleString()}-এর চেয়ে বেশি টাকা আদায় করা যাবে না`);
      return;
    }

    setCollectError(null);
    onRecordDuePayment(liveCollectingShop.id, amount, collectMethod, collectNotes);
    setCollectingShop(null);
    setCollectAmount('');
    setCollectNotes('');
  };

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 space-y-4">
      {/* Top Banner & Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl p-4 border border-neutral-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs text-neutral-500 font-medium">রেজিস্টার্ড দোকান</p>
            <p className="text-2xl font-black text-neutral-900 mt-1">{shops.length}টি</p>
            <p className="text-[11px] text-emerald-600 mt-0.5">{routes.length}টি সক্রিয় রুটে</p>
          </div>
          <div className="w-12 h-12 bg-emerald-50 rounded-2xl flex items-center justify-center text-emerald-700">
            <Store className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-neutral-200 shadow-xs flex items-center justify-between sm:col-span-2">
          <div>
            <p className="text-xs text-neutral-500 font-medium">মার্কেটে মোট বকেয়া (Total Market Dues)</p>
            <p className="text-2xl sm:text-3xl font-black text-rose-600 mt-1">
              ৳{totalMarketDue.toLocaleString()}
            </p>
            <p className="text-[11px] text-neutral-500 mt-0.5">
              দোকানদারদের কাছ থেকে আদায়যোগ্য মোট বাকি টাকা
            </p>
          </div>
          <button
            onClick={() => setIsAddOpen(true)}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl font-bold text-xs shadow-md transition-all shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>+ নতুন দোকান</span>
          </button>
        </div>
      </div>

      {/* Filter & Search - Sticky Header for easy searching while scrolling */}
      <div className="sticky top-[48px] sm:top-[53px] md:top-[98px] z-20 bg-white/98 backdrop-blur-md rounded-2xl p-3 border border-neutral-200/90 shadow-md flex flex-col lg:flex-row gap-2 transition-all">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-neutral-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="দোকানের নাম, মালিক বা ফোন নম্বর দিয়ে খুঁজুন..."
            className="w-full text-xs pl-9 pr-3 py-2 border border-neutral-300 rounded-xl focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-2 shrink-0">
          <select
            value={selectedRoute}
            onChange={(e) => setSelectedRoute(e.target.value)}
            className="text-xs py-2 px-3 border border-neutral-300 rounded-xl bg-neutral-50 font-medium text-neutral-800 focus:ring-2 focus:ring-emerald-600 w-full sm:w-auto"
          >
            <option value="all">সকল রুট / মার্কেট ({shops.length} দোকান)</option>
            {routes.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          {/* Date Picker for finding registered shops by date */}
          <div className="flex items-center gap-1.5 border border-neutral-300 rounded-xl bg-neutral-50 px-3 py-1.5 shrink-0">
            <Calendar className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="text-[11px] text-neutral-500 font-bold sm:hidden">তারিখ:</span>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="text-xs border-none focus:outline-hidden bg-transparent font-bold text-neutral-800"
              title="তৈরির তারিখ অনুযায়ী খুঁজুন"
            />
            {dateFilter && (
              <button
                onClick={() => setDateFilter('')}
                className="text-[10px] text-rose-500 hover:text-rose-700 font-extrabold px-1"
                title="ফিল্টার মুছুন"
              >
                মুছুন
              </button>
            )}
          </div>
        </div>

        {/* Due Filter Chips */}
        <div className="flex items-center gap-1.5 text-xs shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => setDueFilter('ALL')}
            className={`px-2.5 py-1.5 rounded-xl font-bold transition-colors cursor-pointer ${
              dueFilter === 'ALL'
                ? 'bg-neutral-900 text-white'
                : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
            }`}
          >
            সব ({dueCounts.all})
          </button>
          <button
            type="button"
            onClick={() => setDueFilter('DUE')}
            className={`px-2.5 py-1.5 rounded-xl font-bold transition-colors cursor-pointer ${
              dueFilter === 'DUE'
                ? 'bg-rose-600 text-white'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            বকেয়া রয়েছে ({dueCounts.due})
          </button>
          <button
            type="button"
            onClick={() => setDueFilter('PAID')}
            className={`px-2.5 py-1.5 rounded-xl font-bold transition-colors cursor-pointer ${
              dueFilter === 'PAID'
                ? 'bg-emerald-600 text-white'
                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
            }`}
          >
            পরিশোধিত ({dueCounts.paid})
          </button>
        </div>
      </div>

      {/* Bulk & Select Print Bar for Shops */}
      {filteredShops.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xs">
          <div>
            <p className="text-xs font-extrabold text-blue-950 flex items-center gap-1.5">
              <Printer className="w-4 h-4 text-blue-600" />
              <span>১-ক্লিকে অথবা সিলেক্ট করে দোকান ও বকেয়া তালিকা প্রিন্ট ({filteredShops.length}টি দোকান)</span>
            </p>
            <p className="text-[11px] text-blue-700">
              দোকানের কার্ডে টিক দিয়ে নির্দিষ্ট দোকানগুলোর তালিকা প্রিন্ট করুন অথবা ১-ক্লিকে সব দোকানের বকেয়া শীট প্রিন্ট করুন।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const allSelected =
                  filteredShops.length > 0 &&
                  filteredShops.every((s) => selectedShopIds.has(s.id));
                if (allSelected) {
                  setSelectedShopIds(new Set());
                } else {
                  setSelectedShopIds(new Set(filteredShops.map((s) => s.id)));
                }
              }}
              className="px-3 py-1.5 bg-white hover:bg-blue-100 text-blue-900 border border-blue-300 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {filteredShops.length > 0 &&
              filteredShops.every((s) => selectedShopIds.has(s.id)) ? (
                <CheckSquare className="w-4 h-4 text-blue-600" />
              ) : (
                <Square className="w-4 h-4 text-blue-400" />
              )}
              <span>
                {filteredShops.length > 0 &&
                filteredShops.every((s) => selectedShopIds.has(s.id))
                  ? 'সব আন-সিলেক্ট'
                  : `সব সিলেক্ট (${filteredShops.length})`}
              </span>
            </button>

            {selectedShopIds.size > 0 && (
              <button
                type="button"
                onClick={() => {
                  const chosen = shops.filter((s) => selectedShopIds.has(s.id));
                  printShopsBatch(chosen, `(নির্বাচিত ${chosen.length} টি দোকান)`);
                }}
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>নির্বাচিত ({selectedShopIds.size}টি) প্রিন্ট</span>
              </button>
            )}

            {isAdmin && selectedShopIds.size > 0 && onResetBatchShopDues && (
              <button
                type="button"
                onClick={() => {
                  const targetIds = Array.from(selectedShopIds).filter((id) => {
                    const s = shops.find((shop) => shop.id === id);
                    return s && (s.previousDue || 0) > 0;
                  });
                  if (targetIds.length > 0) {
                    onResetBatchShopDues(targetIds);
                  }
                }}
                className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-neutral-950 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition-all active:scale-95"
                title="বাছাইকৃত দোকানগুলোর বকেয়া মুছে ৳০ (শূন্য) করুন"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>নির্বাচিত ({selectedShopIds.size}টি) বকেয়া ৳০ করুন</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => printShopsBatch(filteredShops, `(${filteredShops.length} টি দোকান)`)}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>১-ক্লিকে সব প্রিন্ট ({filteredShops.length}টি)</span>
            </button>
          </div>
        </div>
      )}

      {/* Shops Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {filteredShops.map((shop) => {
          const shopDue = Number(shop.previousDue) || 0;
          const hasHighDue = shopDue >= 8000;
          const isSelected = selectedShopIds.has(shop.id);
          const hasExactGps =
            typeof shop.lat === 'number' &&
            typeof shop.lng === 'number' &&
            !isNaN(shop.lat) &&
            !isNaN(shop.lng) &&
            (shop.lat !== 0 || shop.lng !== 0);

          return (
            <div
              key={shop.id}
              className={`bg-white rounded-2xl p-4 border transition-all flex flex-col justify-between ${
                isSelected
                  ? 'border-blue-500 bg-blue-50/20 ring-1 ring-blue-500/30'
                  : hasHighDue
                  ? 'border-rose-200 shadow-xs'
                  : 'border-neutral-200 hover:border-neutral-300'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleSelectShop(shop.id)}
                      className="text-neutral-400 hover:text-blue-600 cursor-pointer"
                      title="প্রিন্টের জন্য সিলেক্ট করুন"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-blue-600" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                      {shop.routeArea}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-neutral-500 font-medium">{shop.category}</span>
                    <div className="flex items-center gap-1 ml-1 bg-neutral-100 px-1 py-0.5 rounded-md shrink-0">
                      <button
                        type="button"
                        onClick={() => printShopsBatch([shop], `(${shop.name})`)}
                        className="p-1 hover:text-blue-600 text-neutral-500 rounded transition-colors cursor-pointer"
                        title="এই দোকানের তথ্য ১-ক্লিকে প্রিন্ট করুন"
                      >
                        <Printer className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => setEditingShop(shop)}
                        className="p-1 hover:text-emerald-700 text-neutral-500 rounded transition-colors"
                        title="দোকান এডিট করুন"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      {onDeleteShop && isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteShop(shop.id);
                          }}
                          className="p-1 hover:text-rose-600 text-neutral-500 rounded transition-colors cursor-pointer"
                          title="দোকান ডিলিট করুন"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <h4 className="font-extrabold text-base text-neutral-900 mt-2">{shop.name}</h4>
                <p className="text-xs text-neutral-600 font-medium mt-0.5">মালিক: {shop.ownerName}</p>

                <div className="mt-2 space-y-1 text-xs text-neutral-500">
                  <a
                    href={`tel:${shop.phone}`}
                    className="flex items-center gap-1.5 text-neutral-700 hover:text-emerald-700 font-medium"
                  >
                    <Phone className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{shop.phone}</span>
                  </a>
                  <p className="flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0 mt-0.5" />
                    <span className="truncate">{shop.address}</span>
                  </p>
                  {shop.lastVisitDate && (
                    <p className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>সর্বশেষ ভিজিট: {shop.lastVisitDate}</span>
                    </p>
                  )}
                  {hasExactGps && (
                    <div className="flex items-center justify-between gap-1 pt-1 mt-1 border-t border-dashed border-neutral-200 text-[10px]">
                      <span className="text-emerald-700 font-semibold flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-emerald-600" />
                        জিপিএস: {(shop.lat as number).toFixed(4)}, {(shop.lng as number).toFixed(4)}
                      </span>
                      <a
                        href={`https://www.google.com/maps?q=${shop.lat},${shop.lng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-emerald-800 hover:underline font-bold flex items-center gap-0.5"
                      >
                        <span>গুগল ম্যাপ</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                  )}
                </div>
              </div>

              {/* Outstanding Due & Actions */}
              <div className="mt-4 pt-3 border-t border-neutral-100">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs text-neutral-500">বর্তমান বকেয়া:</span>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-sm sm:text-base font-black font-mono ${
                        hasHighDue
                          ? 'text-rose-600'
                          : shopDue > 0
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      ৳{shopDue.toLocaleString()}
                    </span>
                    {shopDue > 0 && (
                      <button
                        type="button"
                        onClick={() => sendWhatsAppDueReminder(shop)}
                        className="px-2 py-0.5 rounded-lg bg-[#25D366]/15 hover:bg-[#25D366]/25 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                        title="এক ক্লিকে হোয়াটসঅ্যাপে বকেয়া পরিশোধের তাগাদা মেসেজ পাঠান"
                      >
                        <Share2 className="w-3 h-3 text-emerald-700" />
                        <span>তাগাদা</span>
                      </button>
                    )}
                    {isAdmin && shopDue > 0 && onResetShopDue && (
                      <button
                        type="button"
                        onClick={() => onResetShopDue(shop.id)}
                        className="px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 text-amber-950 border border-amber-300 text-[10px] font-black flex items-center gap-1 cursor-pointer transition-colors active:scale-95"
                        title="এডমিন: এই দোকানের বকেয়া মুছে ৳০ (শূন্য) করুন"
                      >
                        <RotateCcw className="w-3 h-3 text-amber-700" />
                        <span>বকেয়া ৳০</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    onClick={() => setCollectingShop(shop)}
                    className="py-2 px-1.5 rounded-xl text-[11px] font-bold bg-neutral-100 hover:bg-neutral-200 text-neutral-800 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <DollarSign className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span className="truncate">বকেয়া আদায়</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLedgerShop(shop)}
                    className="py-2 px-1.5 rounded-xl text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-200 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    title="দোকানের সকল অর্ডার ও বকেয়া জমার খতিয়ান দেখুন"
                  >
                    <FileText className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span className="truncate">খতিয়ান</span>
                  </button>

                  <button
                    onClick={() => onSelectShopForOrder(shop.id)}
                    className="py-2 px-1.5 rounded-xl text-[11px] font-bold bg-emerald-700 hover:bg-emerald-600 text-white transition-colors flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                  >
                    <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">অর্ডার কাটুন</span>
                  </button>
                </div>

                {/* Map & Google Directions Buttons */}
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {onOpenMapForShop && (
                    <button
                      type="button"
                      onClick={() => onOpenMapForShop(shop.id)}
                      className="py-1.5 px-2 rounded-xl text-[11px] font-black bg-emerald-700 hover:bg-emerald-600 text-white transition-all flex items-center justify-center gap-1 active:scale-95 cursor-pointer shadow-xs"
                      title="ম্যাপ বাটনে টার্ন-বাই-টার্ন লাইভ জিপিএস নেভিগেশন ও দিকনির্দেশনা দেখে দেখে দোকানে যান"
                    >
                      <NavIcon className="w-3.5 h-3.5 text-emerald-200" />
                      <span>🧭 টার্ন-বাই-টার্ন নেভিগেশন</span>
                    </button>
                  )}
                  <a
                    href={
                      hasExactGps
                        ? `https://www.google.com/maps/dir/?api=1&destination=${shop.lat},${shop.lng}&dir_action=navigate`
                        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.name + ' ' + (shop.address || shop.routeArea || ''))}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1.5 px-2 rounded-xl text-[11px] font-bold bg-neutral-900 hover:bg-neutral-800 text-white transition-colors flex items-center justify-center gap-1 active:scale-95 cursor-pointer shadow-2xs"
                    title="গুগল ম্যাপে লাইভ টার্ন-বাই-টার্ন জিপিএস নেভিগেশন খুলুন"
                  >
                    <NavIcon className="w-3.5 h-3.5 text-blue-400" />
                    <span>গুগল নেভিগেশন</span>
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Tool #4: Shop Ledger / Khata Statement Modal */}
      {ledgerShop && (() => {
        const currentShop = shops.find((s) => s.id === ledgerShop.id) || ledgerShop;
        const normalizedShopName = currentShop.name.trim().toLowerCase();
        const shopOrders = orders.filter(
          (o) =>
            o.deliveryStatus !== 'CANCELLED' &&
            (o.shopId
              ? o.shopId === currentShop.id
              : (o.shopName || '').trim().toLowerCase() === normalizedShopName)
        );
        const deliveredShopOrders = shopOrders.filter((o) => o.deliveryStatus === 'DELIVERED');
        const shopCollections = dueCollections.filter(
          (c) =>
            c.shopId
              ? c.shopId === currentShop.id
              : (c.shopName || '').trim().toLowerCase() === normalizedShopName
        );

        const totalOrderedBilled = deliveredShopOrders.reduce(
          (s, o) => s + Math.max(0, (Number(o.netTotal) || 0) - (Number(o.returnAmount) || 0)),
          0
        );
        const totalOrderCashPaid = deliveredShopOrders.reduce(
          (s, o) => s + (Number(o.paidAmount) || 0),
          0
        );
        const totalSeparateDueCollected = shopCollections.reduce((s, c) => s + (Number(c.amount) || 0), 0);
        const totalPaidAll = totalOrderCashPaid + totalSeparateDueCollected;
        const currentShopDue = Number(currentShop.previousDue) || 0;
        const netFromHistory = +(totalOrderedBilled - totalPaidAll).toFixed(2);
        const ledgerAdjustment = +(currentShopDue - netFromHistory).toFixed(2);
        const hasLedgerAdjustment = Math.abs(ledgerAdjustment) >= 1;

        const ledgerEntries = [
          ...shopOrders.map((o) => {
            const netAfterReturn = Math.max(0, (Number(o.netTotal) || 0) - (Number(o.returnAmount) || 0));
            return {
              id: o.id,
              date: o.orderDate,
              type: 'ORDER' as const,
              title: `মেমো #${o.memoNumber}`,
              subtitle: `${o.items.length} পদ পণ্য (${
                o.deliveryStatus === 'DELIVERED' ? 'ডেলিভারি সম্পন্ন' : 'অপেক্ষমান (বিলে যুক্ত নয়)'
              })${(o.returnAmount || 0) > 0 ? ` • রিটার্ন বাদ: ৳${o.returnAmount}` : ''}`,
              billAmount: netAfterReturn,
              paidAmount: o.deliveryStatus === 'DELIVERED' ? o.paidAmount : 0,
              dueAdded: o.deliveryStatus === 'DELIVERED' ? o.dueAmount : 0,
            };
          }),
          ...shopCollections.map((c) => ({
            id: c.id,
            date: c.date,
            type: 'COLLECTION' as const,
            title: `বকেয়া জমা (${c.paymentMethod})`,
            subtitle: c.notes || 'বাকি খাতা থেকে নগদ আদায়',
            billAmount: 0,
            paidAmount: c.amount,
            dueAdded: -c.amount,
          })),
        ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        const sendFullStatementWhatsApp = () => {
          const biz = getBusinessInfo();
          const cleanPhone = formatWhatsAppPhone(currentShop.phone);
          const lines = [
            `*${biz.banglaName} — দোকানের লেনদেন ও বকেয়া খতিয়ান*`,
            `দোকান: *${currentShop.name}* (${currentShop.ownerName})`,
            `রুট: ${currentShop.routeArea} | মোবাইল: ${currentShop.phone}`,
            `---------------------------------`,
            `মোট ডেলিভারি বিল (${deliveredShopOrders.length}টি মেমো): ৳${totalOrderedBilled.toLocaleString()}`,
            `মোট জমা/পরিশোধ: ৳${totalPaidAll.toLocaleString()}`,
            ...(hasLedgerAdjustment
              ? [
                  `${ledgerAdjustment > 0 ? 'পূর্বের জের / ওপেনিং বকেয়া' : 'এডমিন রিসেট / বকেয়া সমন্বয়'}: ${
                    ledgerAdjustment > 0 ? '+' : '-'
                  }৳${Math.abs(ledgerAdjustment).toLocaleString()}`,
                ]
              : []),
            `*বর্তমান মোট বকেয়া: ৳${currentShopDue.toLocaleString()}*`,
            `---------------------------------`,
            `সাম্প্রতিক লেনদেন:`,
            ...ledgerEntries.slice(0, 8).map(
              (en) =>
                `• ${new Date(en.date).toLocaleDateString('en-GB')} - ${en.title}: ${
                  en.type === 'ORDER'
                    ? `বিল ৳${en.billAmount}, জমা ৳${en.paidAmount}`
                    : `বকেয়া জমা ৳${en.paidAmount}`
                }`
            ),
            `---------------------------------`,
            `যোগাযোগ: ${biz.hotline}`,
          ];
          const url = cleanPhone
            ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines.join('\n'))}`
            : `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
          openExternalLinkSafe(url);
        };

        return (
          <div className="fixed inset-0 z-50 bg-neutral-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in overflow-y-auto">
            <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-neutral-200 overflow-hidden my-auto">
              <div className="bg-neutral-900 text-white px-5 py-4 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-500 text-neutral-950 flex items-center justify-center">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-sm sm:text-base">
                      {currentShop.name} — বকেয়া ও লেনদেন খতিয়ান
                    </h3>
                    <p className="text-[11px] text-neutral-300">
                      মালিক: {currentShop.ownerName} • {currentShop.phone} • {currentShop.routeArea}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLedgerShop(null)}
                  className="p-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 sm:p-5 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
                {/* Summary KPI Cards */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-3">
                    <span className="text-[10px] text-neutral-500 block">মোট অর্ডার বিল ({deliveredShopOrders.length}টি ডেলিভারি)</span>
                    <span className="text-base font-black text-neutral-900 font-mono">
                      ৳{totalOrderedBilled.toLocaleString()}
                    </span>
                  </div>
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                    <span className="text-[10px] text-emerald-800 block">মোট নগদ ও বকেয়া জমা</span>
                    <span className="text-base font-black text-emerald-800 font-mono">
                      ৳{totalPaidAll.toLocaleString()}
                    </span>
                  </div>
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
                    <span className="text-[10px] text-rose-800 block">বর্তমান নিট বকেয়া</span>
                    <span className="text-base font-black text-rose-700 font-mono">
                      ৳{currentShopDue.toLocaleString()}
                    </span>
                  </div>
                </div>

                {(hasLedgerAdjustment || currentShop.dueResetAt) && (
                  <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                    <span>
                      {ledgerAdjustment > 0
                        ? 'পূর্বের জের / ওপেনিং বকেয়া (সিস্টেমের আগের হিসাব বা ম্যানুয়াল সমন্বয়):'
                        : 'এডমিন কর্তৃক বকেয়া সমন্বয় / রিসেট:'}
                    </span>
                    <span className="font-mono font-black">
                      {ledgerAdjustment >= 0 ? '+' : '-'}৳{Math.abs(ledgerAdjustment).toLocaleString()}
                      {currentShop.dueResetAt ? ` (রিসেট: ${new Date(currentShop.dueResetAt).toLocaleDateString('en-GB')})` : ''}
                    </span>
                  </div>
                )}

                {/* Quick Actions inside Ledger */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-neutral-50 p-3 rounded-2xl border border-neutral-200">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLedgerShop(null);
                        setCollectingShop(currentShop);
                      }}
                      className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <DollarSign className="w-3.5 h-3.5" />
                      <span>বকেয়া জমা নিন</span>
                    </button>
                    {(Number(currentShop.previousDue) || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => sendWhatsAppDueReminder(currentShop)}
                        className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>হোয়াটসঅ্যাপ তাগাদা পাঠান</span>
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={sendFullStatementWhatsApp}
                    className="px-3.5 py-2 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>পূর্ণ খতিয়ান শেয়ার করুন</span>
                  </button>
                </div>

                {/* Chronological Ledger Table */}
                <div className="border border-neutral-200 rounded-2xl overflow-hidden">
                  <div className="bg-neutral-100 px-3.5 py-2.5 border-b border-neutral-200 font-extrabold text-neutral-800">
                    লেনদেনের বিস্তারিত বিবরণ ({ledgerEntries.length}টি এন্ট্রি)
                  </div>
                  {ledgerEntries.length === 0 ? (
                    <div className="p-6 text-center text-neutral-400">
                      এই দোকানের কোনো অর্ডার বা বকেয়া জমার রেকর্ড পাওয়া যায়নি।
                    </div>
                  ) : (
                    <div className="divide-y divide-neutral-100 max-h-72 overflow-y-auto">
                      {ledgerEntries.map((en) => (
                        <div key={en.id} className="p-3 flex items-center justify-between hover:bg-neutral-50">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-neutral-900">{en.title}</span>
                              <span className="text-[10px] text-neutral-400">
                                {new Date(en.date).toLocaleDateString('en-GB')}
                              </span>
                            </div>
                            <p className="text-[11px] text-neutral-500 mt-0.5">{en.subtitle}</p>
                          </div>
                          <div className="text-right font-mono">
                            {en.type === 'ORDER' ? (
                              <>
                                <span className="font-bold text-neutral-900 block">
                                  বিল: ৳{en.billAmount.toLocaleString()}
                                </span>
                                <span className="text-[10px] text-emerald-700 font-bold">
                                  জমা: ৳{en.paidAmount.toLocaleString()} | বাকি: ৳{Math.max(0, en.dueAdded).toLocaleString()}
                                </span>
                              </>
                            ) : (
                              <span className="font-black text-emerald-700 text-sm">
                                + জমা: ৳{en.paidAmount.toLocaleString()}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Due Collection Modal */}
      {liveCollectingShop && (
        <div className="fixed inset-0 z-50 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-neutral-200">
            <h3 className="font-bold text-base text-neutral-900 mb-1">বকেয়া টাকা জমা / আদায়</h3>
            <p className="text-xs text-neutral-500 mb-3">{liveCollectingShop.name}</p>

            <div className="bg-rose-50 p-2.5 rounded-xl border border-rose-200 mb-3 text-xs flex justify-between items-center">
              <span className="text-neutral-600 font-medium">বর্তমান মোট বকেয়া:</span>
              <span className="font-bold text-rose-700 text-sm">
                ৳{(Number(liveCollectingShop.previousDue) || 0).toLocaleString()}
              </span>
            </div>

            <form onSubmit={handleDueSubmit} className="space-y-3 text-xs">
              {collectError && (
                <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold text-[11px]">
                  {collectError}
                </div>
              )}
              <div>
                <label className="font-bold text-neutral-700 block mb-1">আদায়কৃত টাকার পরিমাণ (৳) *</label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={collectAmount}
                  onChange={(e) => {
                    setCollectAmount(e.target.value);
                    if (collectError) setCollectError(null);
                  }}
                  placeholder="যেমন: ২০০০"
                  className="w-full p-2.5 border border-neutral-300 rounded-xl text-sm font-bold text-neutral-900"
                />
              </div>

              <div>
                <label className="font-bold text-neutral-700 block mb-1">পেমেন্ট মাধ্যম</label>
                <div className="grid grid-cols-3 gap-1">
                  {(['CASH', 'BKASH', 'NAGAD'] as PaymentMethod[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCollectMethod(m)}
                      className={`py-1.5 rounded-lg font-bold text-[11px] border ${
                        collectMethod === m
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-neutral-50 text-neutral-700 border-neutral-200'
                      }`}
                    >
                      {m === 'CASH' ? 'নগদ' : m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="font-bold text-neutral-700 block mb-1">মন্তব্য (ঐচ্ছিক)</label>
                <input
                  type="text"
                  value={collectNotes}
                  onChange={(e) => setCollectNotes(e.target.value)}
                  placeholder="যেমন: কিস্তির টাকা / চেক নং"
                  className="w-full p-2 border border-neutral-300 rounded-xl"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setCollectingShop(null);
                    setCollectError(null);
                  }}
                  className="px-4 py-2 text-neutral-600 hover:bg-neutral-100 rounded-xl font-semibold"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl font-bold shadow"
                >
                  জমা নিশ্চিত করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add New / Edit Shop Modal with Map Location & Route Name */}
      <AddShopModal
        isOpen={isAddOpen || !!editingShop}
        onClose={() => {
          setIsAddOpen(false);
          setEditingShop(null);
        }}
        onSaveShop={(shop) => {
          if (editingShop && onUpdateShop) {
            onUpdateShop(shop);
          } else {
            onAddShop(shop);
            setSearch('');
            setDateFilter('');
            if (selectedRoute !== 'all' && selectedRoute !== shop.routeArea) {
              setSelectedRoute('all');
            }
          }
          setIsAddOpen(false);
          setEditingShop(null);
        }}
        existingShops={shops}
        routes={configuredRoutes}
        editShop={editingShop}
        initialRoute={selectedRoute !== 'all' ? selectedRoute : undefined}
      />
    </div>
  );
};
