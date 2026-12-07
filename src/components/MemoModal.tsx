import React, { useState, useEffect } from 'react';
import {
  Download,
  Printer,
  Share2,
  Copy,
  Check,
  X,
  Phone,
  MapPin,
  Edit3,
  Trash2,
  Plus,
  Save,
  Send
} from 'lucide-react';
import { Order, OrderItem, Product } from '../types';
import { getBusinessInfo, parseBanglaNumber, openExternalLinkSafe } from '../lib/storage';
import {
  PrintOrientation,
  PrintPaperSize,
  getSavedPrintPaperSize,
  setSavedPrintPaperSize,
  printOrdersBatch,
} from '../lib/printService';

interface MemoModalProps {
  order: Order | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdateOrder?: (updatedOrder: Order) => void;
  onDeleteOrder?: (orderId: string) => void;
  isAdmin?: boolean;
  products?: Product[];
  initialEditMode?: boolean;
  allOrders?: Order[];
  onEditInOrderBooking?: (order: Order) => void;
}

export const MemoModal: React.FC<MemoModalProps> = ({
  order,
  isOpen,
  onClose,
  onUpdateOrder,
  onDeleteOrder,
  isAdmin = false,
  products = [],
  initialEditMode = false,
  allOrders = [],
  onEditInOrderBooking,
}) => {
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isPairModalOpen, setIsPairModalOpen] = useState(false);
  const [pairTargetOrderId, setPairTargetOrderId] = useState('');
  const [pairMode, setPairMode] = useState<'another' | 'same'>('another');
  const [printOrientation, setPrintOrientation] = useState<PrintOrientation>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('preferred_print_orientation');
      if (saved === 'landscape' || saved === 'portrait') return saved;
    }
    return 'portrait';
  });
  const [printPaperSize, setPrintPaperSize] = useState<PrintPaperSize>(() => getSavedPrintPaperSize());

  // Editable state
  const [editShopName, setEditShopName] = useState('');
  const [editShopPhone, setEditShopPhone] = useState('');
  const [editShopAddress, setEditShopAddress] = useState('');
  const [editShopRoute, setEditShopRoute] = useState('');
  const [editDiscountPercent, setEditDiscountPercent] = useState(0);
  const [editPaidAmount, setEditPaidAmount] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [editItems, setEditItems] = useState<OrderItem[]>([]);
  const [selectedAddProductId, setSelectedAddProductId] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    if (order && isOpen) {
      setIsEditing(initialEditMode);
      setEditError(null);
      setEditShopName(order.shopName || '');
      setEditShopPhone(order.shopPhone || '');
      setEditShopAddress(order.shopAddress || '');
      setEditShopRoute(order.shopRoute || '');
      setEditDiscountPercent(Number(order.discountPercent || 0));
      setEditPaidAmount(order.deliveryStatus === 'DELIVERED' ? String(order.paidAmount ?? 0) : '0');
      setEditNotes(order.notes || '');
      setEditItems(order.items.map((it) => ({ ...it })));
    }
  }, [order, isOpen, initialEditMode]);

  if (!isOpen || !order) return null;

  const biz = getBusinessInfo();

  const handlePrint = () => {
    printOrdersBatch([order], 'slips', '(সিঙ্গেল মেমো)', {
      orientation: printOrientation,
      paperSize: printPaperSize,
    });
  };

  const handleOpenPairModal = () => {
    const others = allOrders.filter((o) => o.id !== order.id);
    if (others.length > 0) {
      setPairTargetOrderId(others[0].id);
      setPairMode('another');
    } else {
      setPairTargetOrderId(order.id);
      setPairMode('same');
    }
    setIsPairModalOpen(true);
  };

  const normalizePhoneForWhatsApp = (rawPhone: string) => {
    const banglaToEng = (rawPhone || '').replace(/[০-৯]/g, (d) =>
      '০১২৩৪৫৬৭৮৯'.indexOf(d).toString()
    );
    const digitsOnly = banglaToEng.replace(/[^0-9]/g, '');
    if (!digitsOnly) return '';
    if (digitsOnly.startsWith('880')) return digitsOnly;
    if (digitsOnly.startsWith('0')) return `88${digitsOnly}`;
    return `880${digitsOnly}`;
  };

  const getMemoShareText = () => {
    const returnAmt = Number(order.returnAmount || 0);
    const finalBill = Math.max(0, Number(order.netTotal || 0) - returnAmt);
    const lines = [
      `*${biz.banglaName} - সেলস অর্ডার মেমো*`,
      `মেমো নং: ${order.memoNumber}`,
      `তারিখ: ${new Date(order.orderDate).toLocaleString('en-GB')}`,
      `---------------------------------`,
      `দোকান/ক্রেতা: ${order.shopName}`,
      `মোবাইল: ${order.shopPhone}`,
      `ঠিকানা: ${order.shopAddress}${order.shopRoute ? ` (${order.shopRoute})` : ''}`,
      `---------------------------------`,
      `পণ্যসমূহ:`,
      ...order.items.map(
        (it, idx) =>
          `${idx + 1}. ${it.productName} - ${it.quantity} ${it.unit}${it.tradeOfferQty ? ` (+${it.tradeOfferQty} ফ্রি)` : ''} @ ৳${it.unitPrice} = ৳${it.lineTotal}`
      ),
      `---------------------------------`,
      (order.discountAmount || 0) > 0 ? `ডিসকাউন্ট ছাড় (${order.discountPercent}%): -৳${order.discountAmount}` : '',
      returnAmt > 0 ? `রিটার্ন/ফেরত বাদ: -৳${returnAmt}` : '',
      `*মোট বিল: ৳${finalBill}*`,
      `অগ্রিম / জমা: ${order.deliveryStatus === 'DELIVERED' ? `৳${order.paidAmount}` : ''}`,
      `বাঁকী: ${order.deliveryStatus === 'DELIVERED' ? `৳${order.dueAmount}` : ''}`,
      order.notes ? `নোট: ${order.notes}` : '',
    ].filter(Boolean);

    return lines.join('\n');
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(getMemoShareText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error(e);
    }
  };

  const handleShareWhatsApp = () => {
    const text = encodeURIComponent(getMemoShareText());
    const cleanPhone = normalizePhoneForWhatsApp(order.shopPhone || order.customerPhone || '');
    const url = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${text}`
      : `https://wa.me/?text=${text}`;
    openExternalLinkSafe(url);
  };

  // Edit Item Handlers
  const handleItemChange = (index: number, field: keyof OrderItem, value: any) => {
    setEditItems((prev) => {
      const next = [...prev];
      const item = { ...next[index], [field]: value };
      if (field === 'quantity' || field === 'unitPrice') {
        const qty = Number(field === 'quantity' ? value : item.quantity) || 0;
        const price = Number(field === 'unitPrice' ? value : item.unitPrice) || 0;
        item.quantity = qty;
        item.unitPrice = price;
        item.lineTotal = qty * price;
      }
      next[index] = item;
      return next;
    });
  };

  const handleRemoveItem = (index: number) => {
    if (editItems.length <= 1) {
      setEditError('মেমোতে অন্তত ১টি পণ্য থাকতে হবে।');
      return;
    }
    setEditError(null);
    setEditItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAddProductToMemo = () => {
    if (!selectedAddProductId) return;
    const prod = products.find((p) => p.id === selectedAddProductId);
    if (!prod) return;

    setEditItems((prev) => {
      const existingIdx = prev.findIndex((i) => i.productId === prod.id);
      if (existingIdx >= 0) {
        const next = [...prev];
        const cur = next[existingIdx];
        const nextQty = (Number(cur.quantity) || 0) + 1;
        const unitPrice = Number(cur.unitPrice) || 0;
        next[existingIdx] = {
          ...cur,
          quantity: nextQty,
          lineTotal: +(nextQty * unitPrice).toFixed(2),
        };
        return next;
      }
      return [
        ...prev,
        {
          productId: prod.id,
          productName: prod.banglaName || prod.name,
          unit: prod.unit,
          unitPrice: prod.unitPrice,
          quantity: 1,
          lineTotal: prod.unitPrice,
          supplier: prod.supplier,
        },
      ];
    });
    setSelectedAddProductId('');
  };

  const handleAddCustomRow = () => {
    setEditItems((prev) => [
      ...prev,
      {
        productId: `custom-${Date.now()}`,
        productName: 'নতুন পণ্য',
        unit: 'পিস',
        unitPrice: 100,
        quantity: 1,
        lineTotal: 100,
      },
    ]);
  };

  const editedSubTotal = +(editItems.reduce((sum, it) => sum + (Number(it.lineTotal) || 0), 0)).toFixed(2);
  const editedDiscountAmount =
    editDiscountPercent > 0 ? Math.round((editedSubTotal * editDiscountPercent) / 100) : 0;
  const editedNetTotal = Math.max(0, +(editedSubTotal - editedDiscountAmount).toFixed(2));
  const existingReturnAmount = Math.max(0, Number(order.returnAmount || 0));
  const effectiveDeliverableBill = Math.max(0, +(editedNetTotal - existingReturnAmount).toFixed(2));
  const isDeliveredOrder = order.deliveryStatus === 'DELIVERED';
  const parsedEditPaid = isDeliveredOrder
    ? Math.max(0, Math.min(effectiveDeliverableBill, +(parseBanglaNumber(editPaidAmount, 0) || 0).toFixed(2)))
    : 0;
  const editedDueAmount = isDeliveredOrder
    ? Math.max(0, +(effectiveDeliverableBill - parsedEditPaid).toFixed(2))
    : 0;

  const handleSaveMemoEdits = () => {
    if (!editShopName.trim()) {
      setEditError('দোকান বা ক্রেতার নাম লিখুন');
      return;
    }
    if (editItems.length === 0) {
      setEditError('অন্তত ১টি পণ্য যোগ করুন');
      return;
    }
    setEditError(null);

    const resolvedChannel =
      order.settlementChannel && order.settlementChannel !== 'DUE' && order.settlementChannel !== 'PARTIAL'
        ? order.settlementChannel
        : 'CASH';
    const nextPaymentMethod = isDeliveredOrder
      ? editedDueAmount === 0
        ? order.paymentMethod === 'DUE' || order.paymentMethod === 'PARTIAL'
          ? resolvedChannel
          : order.paymentMethod
        : parsedEditPaid > 0
        ? 'PARTIAL'
        : 'DUE'
      : order.paymentMethod;

    const updatedOrder: Order = {
      ...order,
      shopName: editShopName.trim(),
      shopPhone: editShopPhone.trim(),
      shopAddress: editShopAddress.trim(),
      shopRoute: editShopRoute.trim() || order.shopRoute,
      items: editItems,
      subTotal: editedSubTotal,
      discountPercent: editDiscountPercent,
      discountAmount: editedDiscountAmount,
      netTotal: editedNetTotal,
      paidAmount: parsedEditPaid,
      dueAmount: editedDueAmount,
      paymentMethod: nextPaymentMethod,
      settlementChannel:
        nextPaymentMethod === 'BKASH' || nextPaymentMethod === 'NAGAD' || nextPaymentMethod === 'CASH'
          ? nextPaymentMethod
          : order.settlementChannel,
      notes: editNotes.trim(),
      totalOutstandingAfterOrder: (order.previousDueAtBooking || 0) + editedDueAmount,
      syncedWithSheets: false,
      updatedAt: new Date().toISOString(),
    };

    if (onUpdateOrder) {
      onUpdateOrder(updatedOrder);
    }
    setIsEditing(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl border border-neutral-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Top Action Bar (Hidden in Print) */}
        <div className="bg-neutral-800 text-white px-4 py-3 flex items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold bg-emerald-600 px-2 py-0.5 rounded text-white shrink-0">
              {isEditing ? 'মেমো এডিট মোড' : 'অর্ডার মেমো'}
            </span>
            <span className="text-sm font-semibold text-neutral-200 truncate">{order.memoNumber}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onUpdateOrder && !isEditing && (
              <button
                onClick={() => {
                  if (onEditInOrderBooking && order) {
                    onClose();
                    onEditInOrderBooking(order);
                  } else {
                    setIsEditing(true);
                  }
                }}
                className="p-1.5 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs flex items-center gap-1 font-extrabold shadow-xs shrink-0 cursor-pointer"
                title="মেমো এডিট করুন (অর্ডার কাটার পেজে)"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>মেমো এডিট</span>
              </button>
            )}
            <button
              onClick={handleCopyText}
              className="p-1.5 rounded-lg hover:bg-neutral-700 text-neutral-300 hover:text-white text-xs flex items-center gap-1 cursor-pointer"
              title="মেমো কপি করুন"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            </button>
            <button
              onClick={handleShareWhatsApp}
              className="p-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs flex items-center gap-1 font-bold shadow-xs shrink-0 cursor-pointer"
              title="এক ক্লিকে হোয়াটসঅ্যাপে মেমো পাঠান"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>হোয়াটসঅ্যাপ</span>
            </button>
            {/* Orientation Toggle: Portrait vs Landscape */}
            <div className="flex items-center bg-neutral-900 border border-neutral-700 rounded-lg p-0.5 shrink-0" title="প্রিন্ট ওরিয়েন্টেশন">
              <button
                type="button"
                onClick={() => {
                  setPrintOrientation('portrait');
                  if (typeof window !== 'undefined') localStorage.setItem('preferred_print_orientation', 'portrait');
                }}
                className={`p-1 px-1.5 rounded text-[10px] font-bold cursor-pointer transition-colors flex items-center gap-1 ${
                  printOrientation === 'portrait'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-neutral-400 hover:text-white'
                }`}
                title="পোর্ট্রেট (Portrait - খাড়া পেজ)"
              >
                <span className="inline-block border border-current rounded-2xs w-2 h-3"></span>
                <span>পোর্ট্রেট</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPrintOrientation('landscape');
                  if (typeof window !== 'undefined') localStorage.setItem('preferred_print_orientation', 'landscape');
                }}
                className={`p-1 px-1.5 rounded text-[10px] font-bold cursor-pointer transition-colors flex items-center gap-1 ${
                  printOrientation === 'landscape'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-neutral-400 hover:text-white'
                }`}
                title="ল্যান্ডস্কেপ (Landscape - আড়াআড়ি পেজ)"
              >
                <span className="inline-block border border-current rounded-2xs w-3 h-2"></span>
                <span>ল্যান্ডস্কেপ</span>
              </button>
            </div>

            {/* Paper Size Selector */}
            <div className="flex items-center bg-neutral-900 border border-neutral-700 rounded-lg p-0.5 shrink-0" title="কাগজের সাইজ (Paper Size)">
              {(['A4', 'A5', 'Letter', 'Legal', 'auto'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => {
                    setPrintPaperSize(sz);
                    setSavedPrintPaperSize(sz);
                  }}
                  className={`p-1 px-1.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                    printPaperSize === sz
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                  title={`কাগজের সাইজ: ${sz === 'auto' ? 'প্রিন্টার অটো' : sz}`}
                >
                  {sz === 'auto' ? 'Auto' : sz}
                </button>
              ))}
            </div>

            <button
              onClick={handlePrint}
              className="p-1.5 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs flex items-center gap-1 font-bold shadow-xs shrink-0 cursor-pointer"
              title="সরাসরি পুরো পেইজে প্রিন্ট বা পিডিএফ সেভ করুন"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট / PDF</span>
            </button>
            <button
              onClick={handleOpenPairModal}
              className="p-1.5 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs flex items-center gap-1 font-bold shadow-xs shrink-0 cursor-pointer"
              title="১টি পেপারে ২টি মেমো (আলাদা আলাদা দোকান কপি) প্রিন্ট করুন"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>২-ইন-১ ({printPaperSize})</span>
            </button>
            {isAdmin && onDeleteOrder && (
              <button
                type="button"
                onClick={() => {
                  onDeleteOrder(order.id);
                }}
                className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs flex items-center gap-1 font-bold shadow-xs shrink-0 cursor-pointer"
                title="মেমো ডিলিট করুন (এডমিন)"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-neutral-700 text-neutral-400 hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 1-Click WhatsApp Prominent Quick Banner right after Order Creation (Hidden in Print & Edit) */}
        {!isEditing && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2.5 flex flex-col sm:flex-row items-center justify-between gap-2 no-print">
            <div className="text-xs text-emerald-900 font-semibold flex items-center gap-1.5">
              <Send className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>অর্ডার মেমোটি সরাসরি হোয়াটসঅ্যাপে পাঠাতে ক্লিক করুন:</span>
            </div>
            <button
              onClick={handleShareWhatsApp}
              className="w-full sm:w-auto px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-sm transition active:scale-95 cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>এক ক্লিকে হোয়াটসঅ্যাপে মেমো দিন ({order.shopPhone || 'WhatsApp'})</span>
            </button>
          </div>
        )}

        {/* EDIT MODE VIEW */}
        {isEditing ? (
          <div className="p-4 sm:p-6 overflow-y-auto space-y-4 text-xs">
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-center justify-between">
              <span className="font-bold text-amber-900">
                ✏️ মেমো #{order.memoNumber} এডিট করছেন — পরিবর্তন শেষে নিচে সেভ বাটনে ক্লিক করুন
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditError(null);
                  setIsEditing(false);
                }}
                className="text-neutral-600 hover:text-neutral-900 font-bold underline"
              >
                বাতিল
              </button>
            </div>

            {editError && (
              <div className="bg-rose-50 border border-rose-300 text-rose-800 rounded-xl px-3 py-2 text-xs font-bold flex items-center justify-between gap-2">
                <span>{editError}</span>
                <button
                  type="button"
                  onClick={() => setEditError(null)}
                  className="text-rose-500 hover:text-rose-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Customer / Shop Metadata Edit */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-neutral-50 p-3.5 rounded-xl border border-neutral-200">
              <div>
                <label className="block font-bold text-neutral-700 mb-1">দোকান / ক্রেতার নাম *</label>
                <input
                  type="text"
                  value={editShopName}
                  onChange={(e) => setEditShopName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-neutral-300 bg-white font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-neutral-700 mb-1">মোবাইল নম্বর *</label>
                <input
                  type="text"
                  value={editShopPhone}
                  onChange={(e) => setEditShopPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-neutral-300 bg-white font-mono font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-neutral-700 mb-1">ঠিকানা</label>
                <input
                  type="text"
                  value={editShopAddress}
                  onChange={(e) => setEditShopAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-neutral-300 bg-white"
                />
              </div>
              <div>
                <label className="block font-bold text-neutral-700 mb-1">রুট / এলাকা</label>
                <input
                  type="text"
                  value={editShopRoute}
                  onChange={(e) => setEditShopRoute(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-neutral-300 bg-white"
                />
              </div>
            </div>

            {/* Items Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-neutral-900 text-sm">মেমোর পণ্য তালিকা এডিট করুন</h4>
                <button
                  type="button"
                  onClick={handleAddCustomRow}
                  className="px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 rounded-lg font-bold text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> কাস্টম সারি যোগ
                </button>
              </div>

              {products.length > 0 && (
                <div className="flex gap-2">
                  <select
                    value={selectedAddProductId}
                    onChange={(e) => setSelectedAddProductId(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-medium"
                  >
                    <option value="">-- ক্যাটালগ থেকে নতুন পণ্য মেমোতে যোগ করুন --</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.banglaName || p.name} (৳{p.unitPrice}/{p.unit})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddProductToMemo}
                    disabled={!selectedAddProductId}
                    className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg font-bold disabled:opacity-50 cursor-pointer"
                  >
                    + যোগ করুন
                  </button>
                </div>
              )}

              <div className="border border-neutral-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-neutral-100 text-neutral-700 font-bold border-b border-neutral-200">
                    <tr>
                      <th className="p-2">পণ্যের নাম</th>
                      <th className="p-2 w-20 text-center">পরিমাণ</th>
                      <th className="p-2 w-20 text-center">একক</th>
                      <th className="p-2 w-24 text-right">দর (৳)</th>
                      <th className="p-2 w-24 text-right">মোট (৳)</th>
                      <th className="p-2 w-10 text-center">বাদ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 bg-white">
                    {editItems.map((it, idx) => (
                      <tr key={idx}>
                        <td className="p-2">
                          <input
                            type="text"
                            value={it.productName}
                            onChange={(e) => handleItemChange(idx, 'productName', e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-neutral-300 rounded-lg text-sm sm:text-base font-bold text-neutral-900"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="1"
                            value={it.quantity}
                            onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                            className="w-full px-2 py-1.5 border border-neutral-300 rounded-lg text-center text-sm sm:text-base font-black text-neutral-950"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={it.unit}
                            onChange={(e) => handleItemChange(idx, 'unit', e.target.value)}
                            className="w-full px-2 py-1.5 border border-neutral-300 rounded-lg text-center text-xs sm:text-sm font-bold text-neutral-700"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            value={it.unitPrice}
                            onChange={(e) => handleItemChange(idx, 'unitPrice', e.target.value)}
                            className="w-full px-2 py-1.5 border border-neutral-300 rounded-lg text-right font-mono text-sm sm:text-base font-bold text-neutral-900"
                          />
                        </td>
                        <td className="p-2 text-right font-mono text-sm sm:text-base font-black text-neutral-950">
                          ৳{it.lineTotal.toLocaleString()}
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            className="text-rose-500 hover:text-rose-700 p-1"
                            title="আইটেম মুছুন"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between text-neutral-700 font-semibold">
                  <span>সাবটোটাল:</span>
                  <span className="font-mono font-bold">৳{editedSubTotal.toLocaleString()}</span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-neutral-700">ক্যাশ ডিসকাউন্ট (%):</span>
                  <div className="flex items-center gap-1">
                    {[0, 2, 3, 5].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setEditDiscountPercent(pct)}
                        className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                          editDiscountPercent === pct
                            ? 'bg-emerald-700 text-white'
                            : 'bg-white border border-neutral-300 text-neutral-700 hover:bg-neutral-100'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                {editedDiscountAmount > 0 && (
                  <div className="flex items-center justify-between text-emerald-700 font-semibold">
                    <span>ডিসকাউন্ট ছাড় ({editDiscountPercent}%):</span>
                    <span className="font-mono">-৳{editedDiscountAmount.toLocaleString()}</span>
                  </div>
                )}

                {existingReturnAmount > 0 && (
                  <div className="flex items-center justify-between text-rose-700 font-semibold">
                    <span>আগের রিটার্ন/ফেরত বাদ:</span>
                    <span className="font-mono">-৳{existingReturnAmount.toLocaleString()}</span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-neutral-200 font-black text-sm text-neutral-900">
                  <span>পরিবর্তিত সর্বমোট বিল:</span>
                  <span className="text-emerald-700 font-mono text-base">৳{editedNetTotal.toLocaleString()}</span>
                </div>

                {isDeliveredOrder && (
                  <div className="pt-2 border-t border-neutral-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-bold text-neutral-800">নগদ জমা / অগ্রিম (৳):</label>
                      <input
                        type="number"
                        min="0"
                        max={effectiveDeliverableBill}
                        value={editPaidAmount}
                        onChange={(e) => setEditPaidAmount(e.target.value)}
                        className="w-32 px-2.5 py-1 border border-emerald-300 rounded-lg bg-white text-right font-mono font-extrabold text-emerald-800"
                      />
                    </div>
                    <div className="flex items-center justify-between font-bold text-rose-700">
                      <span>হিসাবকৃত বাঁকী:</span>
                      <span className="font-mono">৳{editedDueAmount.toLocaleString()}</span>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block font-bold text-neutral-700 mb-1">মন্তব্য / নোট:</label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="মেমোর নোট বা মন্তব্য..."
                    className="w-full px-3 py-1.5 rounded-lg border border-neutral-300 bg-white"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-neutral-200">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 rounded-xl font-bold"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleSaveMemoEdits}
                className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-black flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>মেমো সেভ করুন</span>
              </button>
            </div>
          </div>
        ) : (
          /* PRINTABLE MEMO CONTENT */
          <div id="printable-memo" className="p-4 sm:p-6 overflow-y-auto font-sans text-neutral-800">
            {/* Slip Header */}
            <div className="text-center pb-3 border-b border-dashed border-neutral-300">
              <h2 className="text-xl font-bold tracking-tight text-neutral-900">{biz.banglaName}</h2>
              <p className="text-xs text-neutral-600 font-medium">{biz.tagline}</p>
              <p className="text-[11px] text-neutral-500">
                {biz.address} | হটলাইন: {biz.hotline}
              </p>
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-2 gap-2 py-3.5 text-xs sm:text-sm border-b border-neutral-300">
              <div>
                <p className="font-black text-neutral-950 text-base sm:text-lg leading-snug">{order.shopName}</p>
                <p className="text-neutral-800 font-semibold flex items-center gap-1 mt-1 text-xs sm:text-sm">
                  <Phone className="w-3.5 h-3.5 text-neutral-500 shrink-0" /> {order.shopPhone}
                </p>
                <p className="text-neutral-600 flex items-center gap-1 mt-0.5 text-xs sm:text-sm">
                  <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0" /> {order.shopAddress} {order.shopRoute ? `(${order.shopRoute})` : ''}
                </p>
              </div>
              <div className="text-right space-y-1">
                <p className="font-black text-neutral-950 text-sm sm:text-base">মেমো: #{order.memoNumber}</p>
                <p className="text-neutral-600 font-medium text-xs sm:text-sm">
                  {new Date(order.orderDate).toLocaleDateString('en-GB')}{' '}
                  {new Date(order.orderDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
                <p className={`text-xs sm:text-sm font-bold ${order.deliveryStatus === 'DELIVERED' ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {order.deliveryStatus === 'DELIVERED' ? '● ডেলিভারি সম্পন্ন' : '○ অপেক্ষমান'}
                </p>
              </div>
            </div>

            {/* Items Table */}
            <div className="py-3">
              <table className="w-full text-left border-collapse border border-neutral-300">
                <thead>
                  <tr className="border-b-2 border-neutral-400 bg-neutral-100 text-neutral-900 font-black text-xs sm:text-sm">
                    <th className="py-2.5 px-2.5 w-8 text-center">#</th>
                    <th className="py-2.5 px-3">পণ্যের বিবরণ ও অফার</th>
                    <th className="py-2.5 px-2.5 text-center w-24">পরিমাণ</th>
                    <th className="py-2.5 px-2.5 text-right w-24">দর (৳)</th>
                    <th className="py-2.5 px-3 text-right w-28">মোট (৳)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200">
                  {order.items.map((item, idx) => (
                    <tr key={idx} className="hover:bg-neutral-50/50 transition-colors">
                      <td className="py-2.5 px-2.5 text-center text-xs sm:text-sm font-bold text-neutral-500">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="text-sm sm:text-base font-extrabold text-neutral-950 leading-snug">
                          {item.productName}
                        </div>
                        {item.tradeOfferQty ? (
                          <span className="inline-block mt-1 text-xs text-emerald-800 font-extrabold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-300">
                            + ফ্রি: {item.tradeOfferQty} {item.unit}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                        <span className="text-sm sm:text-base font-black text-neutral-950">{item.quantity}</span>{' '}
                        <span className="text-xs font-bold text-neutral-600 ml-0.5">{item.unit}</span>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-sm sm:text-base font-bold text-neutral-800 whitespace-nowrap">
                        ৳{Number(item.unitPrice || 0).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-sm sm:text-base font-black text-neutral-950 whitespace-nowrap">
                        ৳{Number(item.lineTotal || 0).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Financial Breakdown */}
            <div className="border-t-2 border-neutral-300 pt-3 text-sm">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                {order.notes ? (
                  <div className="text-xs text-neutral-700 bg-neutral-50 border border-neutral-200 rounded-lg px-2.5 py-1.5 max-w-xs">
                    <span className="font-bold text-neutral-900">নোট:</span> {order.notes}
                  </div>
                ) : (
                  <div></div>
                )}
                <table className="w-64 border-collapse border-2 border-neutral-400 text-sm font-bold ml-auto">
                  <tbody>
                    {(order.discountAmount || 0) > 0 && (
                      <tr className="border-b border-neutral-300 text-xs">
                        <td className="border-r border-neutral-300 px-3 py-1 bg-neutral-50 text-emerald-800 text-left font-bold">
                          ছাড় ({order.discountPercent}%)
                        </td>
                        <td className="px-3 py-1 text-right font-mono text-emerald-700 font-bold">
                          -৳{Number(order.discountAmount || 0).toLocaleString()}
                        </td>
                      </tr>
                    )}
                    {(order.returnAmount || 0) > 0 && (
                      <tr className="border-b border-neutral-300 text-xs">
                        <td className="border-r border-neutral-300 px-3 py-1 bg-neutral-50 text-rose-700 text-left font-bold">
                          রিটার্ন বাদ
                        </td>
                        <td className="px-3 py-1 text-right font-mono text-rose-700 font-bold">
                          -৳{Number(order.returnAmount || 0).toLocaleString()}
                        </td>
                      </tr>
                    )}
                    <tr className="border-b border-neutral-400">
                      <td className="border-r border-neutral-400 px-3 py-2 bg-neutral-100 text-neutral-900 text-left w-28 font-bold">
                        মোট বিল
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-neutral-950 text-base sm:text-xl font-black">
                        ৳{Math.max(0, Number(order.netTotal || 0) - Number(order.returnAmount || 0)).toLocaleString()}
                      </td>
                    </tr>
                    <tr className="border-b border-neutral-400">
                      <td className="border-r border-neutral-400 px-3 py-2 bg-neutral-50 text-neutral-700 text-left font-bold">
                        অগ্রিম / জমা
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-sm sm:text-base font-bold text-emerald-700 h-8">
                        {order.deliveryStatus === 'DELIVERED' ? `৳${Number(order.paidAmount || 0).toLocaleString()}` : ''}
                      </td>
                    </tr>
                    <tr>
                      <td className="border-r border-neutral-400 px-3 py-2 bg-neutral-50 text-neutral-700 text-left font-bold">
                        বাঁকী
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-sm sm:text-base font-bold text-rose-700 h-8">
                        {order.deliveryStatus === 'DELIVERED' ? `৳${Number(order.dueAmount || 0).toLocaleString()}` : ''}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Footer Signature Only - Placed further down below Total, with Buyer & Seller signature */}
            <div className="mt-24 pt-6 grid grid-cols-2 text-center text-xs text-neutral-800 font-bold">
              <div>
                <div className="w-32 border-b border-neutral-500 mx-auto mb-1.5"></div>
                <span>ক্রেতার স্বাক্ষর</span>
              </div>
              <div>
                <div className="w-32 border-b border-neutral-500 mx-auto mb-1.5"></div>
                <span>বিক্রেতার স্বাক্ষর</span>
              </div>
            </div>
          </div>
        )}

        {/* Modal Bottom Footer (Hidden in Print) */}
        <div className="bg-neutral-50 border-t border-neutral-200 p-3 flex flex-wrap items-center justify-between gap-2 no-print">
          <button
            onClick={handleShareWhatsApp}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            <span>হোয়াটসঅ্যাপে মেমো পাঠান</span>
          </button>

          <div className="flex items-center gap-2">
            {onUpdateOrder && !isEditing && (
              <button
                onClick={() => {
                  if (onEditInOrderBooking && order) {
                    onClose();
                    onEditInOrderBooking(order);
                  } else {
                    setIsEditing(true);
                  }
                }}
                className="px-4 py-2 bg-amber-100 hover:bg-amber-200 text-amber-950 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                title="মেমো এডিট করুন (অর্ডার কাটার পেজে)"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>এডিট</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="px-5 py-2 bg-neutral-800 hover:bg-neutral-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              সম্পন্ন / বন্ধ করুন
            </button>
          </div>
        </div>
      </div>

      {/* 2-in-1 Memos on single A4 Pairing Dialog */}
      {isPairModalOpen && (
        <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-neutral-200 overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95">
            <div className="bg-gradient-to-r from-blue-900 to-indigo-950 text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-amber-300" />
                <h4 className="font-black text-sm text-white">২টি মেমো ১টি পেপারে প্রিন্ট ({printPaperSize})</h4>
              </div>
              <button
                type="button"
                onClick={() => setIsPairModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 text-xs">
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3">
                <span className="font-black text-blue-900 block text-xs">
                  ১ম মেমো (শীর্ষার্ধ): 🏪 {order.shopName}
                </span>
                <span className="text-blue-700 font-mono text-[11px]">
                  #{order.memoNumber} • বিল: ৳{order.netTotal.toLocaleString()}
                </span>
              </div>

              <div className="w-full border-t border-dashed border-neutral-300 my-2"></div>

              <div className="space-y-2">
                <span className="font-black text-neutral-800 block">২য় মেমো (নিম্নার্ধ):</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPairMode('another')}
                    className={`p-2 rounded-xl border text-left cursor-pointer transition-all ${
                      pairMode === 'another'
                        ? 'border-indigo-600 bg-indigo-50 font-black text-indigo-950'
                        : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100'
                    }`}
                  >
                    <div>🏪 অন্য দোকানের মেমো</div>
                    <div className="text-[10px] opacity-75">আলাদা দোকান কপি</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPairMode('same');
                      setPairTargetOrderId(order.id);
                    }}
                    className={`p-2 rounded-xl border text-left cursor-pointer transition-all ${
                      pairMode === 'same'
                        ? 'border-indigo-600 bg-indigo-50 font-black text-indigo-950'
                        : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100'
                    }`}
                  >
                    <div>📑 এই মেমোর ২ কপি</div>
                    <div className="text-[10px] opacity-75">দোকান কপি ডুপ্লিকেট</div>
                  </button>
                </div>

                {pairMode === 'another' && (
                  <div className="pt-1 space-y-1">
                    <label className="text-[11px] font-bold text-neutral-600">অন্য দোকান বাছাই করুন:</label>
                    <select
                      value={pairTargetOrderId}
                      onChange={(e) => setPairTargetOrderId(e.target.value)}
                      className="w-full p-2 bg-white border border-neutral-300 rounded-xl font-bold text-xs text-neutral-900"
                    >
                      {allOrders
                        .filter((o) => o.id !== order.id)
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.shopName} (#{o.memoNumber}) — ৳{o.netTotal.toLocaleString()}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                {/* Orientation Selector: Portrait vs Landscape */}
                <div className="space-y-1.5 pt-2">
                  <label className="text-[11px] font-bold text-neutral-700 block">পেপারের দিক (Orientation):</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPrintOrientation('portrait')}
                      className={`p-2 rounded-xl border text-left cursor-pointer transition-all flex items-center gap-2 ${
                        printOrientation === 'portrait'
                          ? 'border-indigo-600 bg-indigo-50 font-black text-indigo-950 ring-1 ring-indigo-500'
                          : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100'
                      }`}
                    >
                      <span className="inline-block border-2 border-current rounded-2xs w-3 h-4 shrink-0"></span>
                      <div>
                        <div className="font-bold text-xs">পোর্ট্রেট (Portrait)</div>
                        <div className="text-[10px] opacity-75">উপরে ও নিচে ২টি মেমো</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintOrientation('landscape')}
                      className={`p-2 rounded-xl border text-left cursor-pointer transition-all flex items-center gap-2 ${
                        printOrientation === 'landscape'
                          ? 'border-indigo-600 bg-indigo-50 font-black text-indigo-950 ring-1 ring-indigo-500'
                          : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100'
                      }`}
                    >
                      <span className="inline-block border-2 border-current rounded-2xs w-4 h-3 shrink-0"></span>
                      <div>
                        <div className="font-bold text-xs">ল্যান্ডস্কেপ (Landscape)</div>
                        <div className="text-[10px] opacity-75">পাশাপাশি ২টি মেমো</div>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Paper Size Selector */}
                <div className="space-y-1.5 pt-2">
                  <label className="text-[11px] font-bold text-neutral-700 block">কাগজের সাইজ (Paper Size):</label>
                  <div className="grid grid-cols-5 gap-1.5">
                    {(['A4', 'A5', 'Letter', 'Legal', 'auto'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => {
                          setPrintPaperSize(sz);
                          setSavedPrintPaperSize(sz);
                        }}
                        className={`p-2 rounded-xl border text-center cursor-pointer transition-all ${
                          printPaperSize === sz
                            ? 'border-indigo-600 bg-indigo-50 font-black text-indigo-950 ring-1 ring-indigo-500'
                            : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100 font-bold'
                        }`}
                      >
                        <div className="text-xs">{sz === 'auto' ? 'অটো' : sz}</div>
                        <div className="text-[9px] opacity-75">{sz === 'auto' ? 'ডিফল্ট' : 'সাইজ'}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-neutral-50 border-t border-neutral-200 p-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsPairModalOpen(false)}
                className="px-3 py-1.5 bg-neutral-200 hover:bg-neutral-300 text-neutral-800 rounded-xl font-bold text-xs"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetSecond = pairMode === 'same'
                    ? order
                    : (allOrders.find((o) => o.id === pairTargetOrderId) || order);
                  printOrdersBatch(
                    [order, targetSecond],
                    'slips_2in1',
                    pairMode === 'same' ? '(২টি দোকান কপি - ডুপ্লিকেট)' : '(২টি আলাদা দোকান কপি)',
                    { orientation: printOrientation, paperSize: printPaperSize }
                  );
                  setIsPairModalOpen(false);
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs rounded-xl shadow-md flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>১টি {printPaperSize === 'auto' ? '' : `${printPaperSize} `}পেপারে ২টি মেমো প্রিন্ট ({printOrientation === 'landscape' ? 'ল্যান্ডস্কেপ' : 'পোর্ট্রেট'})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
