import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Home,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  User as UserIcon,
  UtensilsCrossed,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { BrandLockup, DishImage } from './BrandLogo.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { formatPaymentMethodLabel, getPaymentStatusMeta } from '../lib/paymentUi.ts';

type MobileTab = 'home' | 'menu' | 'qr' | 'track' | 'profile';

export const MobileAppView: React.FC = () => {
  const {
    setView,
    user,
    setAuthModalOpen,
    loginWithGoogle,
    logout,
    categories,
    menuItems,
    tables,
    offers,
    selectedTableId,
    setSelectedTableId,
    setOrderMode,
    qrTableBanner,
    cart,
    cartCount,
    cartSubtotal,
    addToCart,
    updateCartQty,
    setCartOpen,
    orders,
    reservations,
    activeTrackedOrder,
    openReceiptForOrder,
    getInvoiceToken,
    apiFetch,
    refreshUserActivity,
    pushToast,
  } = useApp();

  const [tab, setTab] = useState<MobileTab>('home');
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState<number | 'all'>('all');
  const [googleBusy, setGoogleBusy] = useState(false);

  const todayStr = new Date().toISOString().slice(0, 10);
  const [resDate, setResDate] = useState(todayStr);
  const [resTime, setResTime] = useState('20:00');
  const [resGuests, setResGuests] = useState(4);
  const [resTableId, setResTableId] = useState<number | null>(null);
  const [resName, setResName] = useState(user?.name ?? '');
  const [resPhone, setResPhone] = useState(user?.phone ?? '');
  const [bookingBusy, setBookingBusy] = useState(false);

  const filteredItems = useMemo(() => {
    return menuItems.filter((m) => {
      if (selectedCat !== 'all' && m.categoryId !== selectedCat) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q);
      }
      return true;
    });
  }, [menuItems, selectedCat, search]);

  const getQty = (id: number) => cart.find((c) => c.item.id === id)?.quantity ?? 0;

  const handleGoogleSignIn = async () => {
    setGoogleBusy(true);
    try {
      await loginWithGoogle();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Google sign-in could not be completed.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleQuickReserve = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetTable = resTableId || tables.find((t) => t.capacity >= resGuests)?.id;
    if (!targetTable) {
      pushToast('error', 'Select a table for your party size.');
      return;
    }
    setBookingBusy(true);
    try {
      const res = await apiFetch('/api/reservations', {
        method: 'POST',
        body: JSON.stringify({
          tableId: targetTable,
          customerName: resName.trim() || user?.name || 'Guest',
          customerEmail: user?.email || '',
          customerPhone: resPhone.trim() || user?.phone || '',
          reservationDate: resDate,
          reservationTime: resTime,
          guestsCount: resGuests,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reservation failed.');
      await refreshUserActivity();
      pushToast('success', `Booked ${data.reservation.reservationCode}!`);
      setTab('track');
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Could not book table.');
    } finally {
      setBookingBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F7F8] text-[#111111] pb-24 lg:pb-10">
      <header className="sticky top-0 z-30 h-16 bg-[#111111] text-white border-b border-white/10 px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setView('customer')}
            className="min-h-[40px] min-w-[40px] -ml-1 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
            aria-label="Back to website"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <BrandLockup dark />
        </div>

        <div className="flex items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="min-h-[40px] px-4 rounded-lg bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            <ShoppingBag className="w-4 h-4" />
            <span className="tabular-nums">{cartCount}</span>
            {cartCount > 0 && <span className="hidden sm:inline tabular-nums">· ₹{cartSubtotal}</span>}
          </button>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <aside className="hidden lg:block lg:col-span-3 space-y-3">
          <div className="bg-white rounded-xl border border-[#E5E7EB] p-3 space-y-1">
            {[
              { id: 'home', label: 'App Home', icon: Home },
              { id: 'menu', label: 'Browse Menu', icon: UtensilsCrossed },
              { id: 'qr', label: 'QR & Reserve', icon: QrCode },
              { id: 'track', label: 'Live Tracking', icon: Clock },
              { id: 'profile', label: 'Profile & Alerts', icon: UserIcon },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as MobileTab)}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-3 transition-colors cursor-pointer ${
                    active ? 'bg-[#111111] text-white' : 'text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111111]'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? 'text-[#EA580C]' : 'text-[#EA580C]'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="bg-[#111111] text-white rounded-xl p-4 space-y-2.5">
            <p className="text-[10px] uppercase tracking-[1.4px] text-[#EA580C] font-bold">Active Table Pass</p>
            <p className="font-display font-bold text-base">
              {qrTableBanner ? `${qrTableBanner.tableNumber} · ${qrTableBanner.zone}` : 'No Table Selected'}
            </p>
            <button
              type="button"
              onClick={() => setTab('qr')}
              className="w-full py-2.5 rounded-lg bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              {qrTableBanner ? 'Switch Table (1–20)' : 'Select Table QR'}
            </button>
          </div>
        </aside>

        <main className="lg:col-span-9 space-y-5">
          {qrTableBanner && (
            <div className="p-3.5 rounded-xl bg-[#111111] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs">
                <QrCode className="w-4 h-4 text-[#EA580C] shrink-0" />
                <span>
                  Ordering at <strong>{qrTableBanner.tableNumber}</strong> ({qrTableBanner.zone})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTableId(null)}
                className="text-xs font-semibold text-[#EA580C] hover:underline cursor-pointer shrink-0"
              >
                Clear
              </button>
            </div>
          )}

          {tab === 'home' && (
            <div className="space-y-5">
              <div className="p-6 rounded-2xl bg-[#111111] text-white space-y-3 border border-black">
                <p className="text-[10px] uppercase tracking-[1.8px] text-[#EA580C] font-bold">
                  Sunflower Restaurant Mobile · Shirpur
                </p>
                <h1 className="font-display text-3xl font-bold">
                  {user ? `Namaste, ${user.name}` : 'Fresh spices. Fast table ordering.'}
                </h1>
                <p className="text-xs text-[#D1D5DB] leading-relaxed">
                  Tap a Table QR (Table 1–20), order tandoor &amp; thali favorites, or book your evening table in seconds.
                </p>
                <div className="grid grid-cols-2 gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setTab('menu')}
                    className="min-h-[44px] px-4 rounded-lg bg-white text-[#111111] hover:bg-[#F3F4F6] text-xs font-bold cursor-pointer"
                  >
                    Explore Menu
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('qr')}
                    className="min-h-[44px] px-4 rounded-lg bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    QR &amp; Book Table
                  </button>
                </div>
              </div>

              {offers[0] && (
                <div className="p-4 rounded-xl bg-white border border-[#E5E7EB] flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-[#111111]">{offers[0].title}</p>
                    <p className="text-xs text-[#6B7280]">{offers[0].description}</p>
                  </div>
                  <span className="px-3 py-1.5 rounded-lg bg-[#FFF7ED] border border-[#EA580C]/30 font-mono font-bold text-xs text-[#EA580C] shrink-0">
                    {offers[0].code}
                  </span>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display font-bold text-xl text-[#111111]">Popular Right Now</h2>
                  <button
                    type="button"
                    onClick={() => setTab('menu')}
                    className="text-xs font-bold text-[#EA580C] hover:text-[#DC2626] underline cursor-pointer"
                  >
                    View all
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {menuItems.slice(0, 4).map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-xl bg-white border border-[#E5E7EB] flex items-center gap-3.5"
                    >
                      <div className="w-20 h-20 rounded-lg overflow-hidden shrink-0 bg-[#F3F4F6]">
                        <DishImage src={item.imageUrl} alt={item.name} categoryLabel={item.categoryName} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-display font-bold text-base text-[#111111] truncate">{item.name}</p>
                        <p className="text-xs text-[#6B7280] truncate">{item.categoryName}</p>
                        <div className="flex items-center justify-between mt-2">
                          <span className="text-sm font-bold text-[#111111] tabular-nums">₹{item.price}</span>
                          <button
                            type="button"
                            onClick={() => addToCart(item)}
                            className="min-h-[34px] px-3.5 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-semibold cursor-pointer transition-colors"
                          >
                            Add +
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'menu' && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search dishes..."
                  className="w-full min-h-[44px] pl-10 pr-4 rounded-xl text-sm bg-white border border-[#E5E7EB] focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setSelectedCat('all')}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border shrink-0 cursor-pointer ${
                    selectedCat === 'all' ? 'bg-[#111111] text-white border-[#111111]' : 'bg-white border-[#E5E7EB] text-[#4B5563]'
                  }`}
                >
                  All
                </button>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCat(c.id)}
                    className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border shrink-0 cursor-pointer ${
                      selectedCat === c.id ? 'bg-[#111111] text-white border-[#111111]' : 'bg-white border-[#E5E7EB] text-[#4B5563]'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                {filteredItems.map((item) => {
                  const qty = getQty(item.id);
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-xl bg-white border border-[#E5E7EB] flex items-center gap-3.5"
                    >
                      <div className="w-20 h-20 rounded-lg overflow-hidden shrink-0 bg-[#F3F4F6]">
                        <DishImage src={item.imageUrl} alt={item.name} categoryLabel={item.categoryName} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px] uppercase tracking-wider text-[#6B7280] font-semibold">
                          {item.categoryName} · {item.isVeg ? 'Veg' : 'Non-Veg'}
                        </p>
                        <p className="font-display font-bold text-base text-[#111111] truncate">{item.name}</p>
                        <div className="flex items-center justify-between mt-2">
                          <span className="text-sm font-bold text-[#111111] tabular-nums">₹{item.price}</span>
                          {!item.isAvailable ? (
                            <span className="text-xs font-bold text-[#DC2626]">Sold out</span>
                          ) : qty > 0 ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => updateCartQty(item.id, qty - 1)}
                                className="w-8 h-8 rounded-lg border border-[#E5E7EB] flex items-center justify-center cursor-pointer hover:bg-[#F3F4F6]"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-5 text-center text-xs font-mono font-bold tabular-nums">{qty}</span>
                              <button
                                type="button"
                                onClick={() => updateCartQty(item.id, qty + 1)}
                                className="w-8 h-8 rounded-lg bg-[#EA580C] text-white flex items-center justify-center cursor-pointer hover:bg-[#DC2626]"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => addToCart(item)}
                              className="min-h-[36px] px-4 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-semibold cursor-pointer transition-colors"
                            >
                              Add +
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {cartCount > 0 && (
                <button
                  type="button"
                  onClick={() => setCartOpen(true)}
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-sm font-bold flex items-center justify-between cursor-pointer transition-colors"
                >
                  <span>{cartCount} items in order</span>
                  <span className="tabular-nums">Checkout · ₹{cartSubtotal}</span>
                </button>
              )}
            </div>
          )}

          {tab === 'qr' && (
            <div className="space-y-5">
              <div className="p-5 rounded-xl bg-white border border-[#E5E7EB] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <QrCode className="w-5 h-5 text-[#EA580C]" />
                    <h2 className="font-display font-bold text-xl">Tap a Table QR (Table 1–20)</h2>
                  </div>
                  <span className="text-xs font-mono text-[#6B7280] tabular-nums">{tables.length} tables</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {tables.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedTableId(t.id);
                        setOrderMode('qr_table');
                        setTab('menu');
                        pushToast('success', `${t.tableNumber} selected for QR ordering!`);
                      }}
                      className={`p-3 rounded-xl border text-center space-y-2 cursor-pointer transition-colors ${
                        selectedTableId === t.id
                          ? 'border-[#EA580C] bg-[#FFF7ED]'
                          : 'border-[#E5E7EB] bg-white hover:border-[#111111]'
                      }`}
                    >
                      {t.qrCodeDataUrl && (
                        <img
                          src={t.qrCodeDataUrl}
                          alt={`QR ${t.tableNumber}`}
                          className="w-20 h-20 mx-auto"
                        />
                      )}
                      <p className="font-mono font-bold text-xs text-[#111111]">{t.tableNumber}</p>
                      <p className="text-[11px] text-[#6B7280] truncate">{t.zone}</p>
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleQuickReserve} className="p-5 rounded-xl bg-white border border-[#E5E7EB] space-y-3.5">
                <div className="flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-[#EA580C]" />
                  <h2 className="font-display font-bold text-xl">Quick Table Reservation</h2>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="date"
                    min={todayStr}
                    value={resDate}
                    onChange={(e) => setResDate(e.target.value)}
                    className="px-2.5 py-2.5 rounded-lg text-xs border border-[#D1D5DB] focus:outline-none focus:border-[#EA580C]"
                  />
                  <input
                    type="time"
                    value={resTime}
                    onChange={(e) => setResTime(e.target.value)}
                    className="px-2.5 py-2.5 rounded-lg text-xs border border-[#D1D5DB] focus:outline-none focus:border-[#EA580C]"
                  />
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={resGuests}
                    onChange={(e) => setResGuests(Number(e.target.value))}
                    className="px-2.5 py-2.5 rounded-lg text-xs border border-[#D1D5DB] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <select
                  value={resTableId ?? ''}
                  onChange={(e) => setResTableId(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 rounded-lg text-sm border border-[#D1D5DB] bg-white focus:outline-none focus:border-[#EA580C]"
                >
                  <option value="">Auto-assign best table...</option>
                  {tables
                    .filter((t) => t.capacity >= resGuests)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.tableNumber} · {t.zone} ({t.capacity} seats)
                      </option>
                    ))}
                </select>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={resName}
                    onChange={(e) => setResName(e.target.value)}
                    placeholder="Your name"
                    className="min-h-[44px] px-3 rounded-lg text-sm border border-[#D1D5DB] focus:outline-none focus:border-[#EA580C]"
                  />
                  <input
                    type="tel"
                    required
                    value={resPhone}
                    onChange={(e) => setResPhone(e.target.value)}
                    placeholder="Mobile number"
                    className="min-h-[44px] px-3 rounded-lg text-sm border border-[#D1D5DB] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={bookingBusy}
                  className="w-full min-h-[46px] rounded-lg bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  {bookingBusy ? 'Submitting...' : 'Request Table Reservation'}
                </button>
              </form>
            </div>
          )}

          {tab === 'track' && (
            <div className="space-y-4">
              <div className="p-5 rounded-xl bg-white border border-[#E5E7EB] space-y-3">
                <h2 className="font-display font-bold text-xl">Order Tracking</h2>
                {(activeTrackedOrder || orders[0]) ? (() => {
                  const ord = activeTrackedOrder || orders[0];
                  const pStatus = getPaymentStatusMeta(ord.invoice?.paymentStatus ?? ord.payment?.status);
                  const canViewReceipt =
                    Boolean(ord.invoice?.invoiceNumber) &&
                    (Boolean(user) || Boolean(ord.invoice?.accessToken) || Boolean(getInvoiceToken(ord.orderCode)));
                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-sm">{ord.orderCode}</span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${pStatus.badgeClass}`}>
                            {pStatus.label}
                          </span>
                        </div>
                        <span className="text-xs font-bold uppercase text-[#EA580C]">{ord.status}</span>
                      </div>
                      <p className="text-xs text-[#6B7280] tabular-nums">
                        {ord.items.length} items · ₹{ord.totalAmount.toFixed(2)} · {formatPaymentMethodLabel(ord.payment?.method)}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {(() => {
                          const rawStatus = String(ord.invoice?.paymentStatus ?? ord.payment?.status ?? 'pending').toLowerCase();
                          const isCashMethod = ['cash', 'pay_at_table'].includes(
                            String(ord.payment?.method ?? '').toLowerCase(),
                          );
                          if (rawStatus === 'paid' || rawStatus === 'succeeded') {
                            return (
                              <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-4 h-4" />
                                <span>Payment Successful</span>
                              </div>
                            );
                          }
                          if (rawStatus === 'pending' && isCashMethod) {
                            return (
                              <div className="text-xs text-amber-800 font-semibold">
                                Please Pay at the Counter
                              </div>
                            );
                          }
                          if (rawStatus === 'failed') {
                            return (
                              <div className="text-xs text-[#DC2626] font-semibold">
                                Payment Failed · Retry in Receipt
                              </div>
                            );
                          }
                          if (rawStatus === 'refunded') {
                            return (
                              <div className="text-xs text-slate-700 font-semibold">
                                Payment Refunded
                              </div>
                            );
                          }
                          return (
                            <div className="text-xs text-amber-800 font-semibold">
                              Payment Pending · Pay in Receipt
                            </div>
                          );
                        })()}
                        {canViewReceipt && (
                          <button
                            type="button"
                            onClick={() => openReceiptForOrder(ord)}
                            className="px-3.5 py-2 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            View Receipt / PDF
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })() : (
                  <p className="text-sm text-[#6B7280]">No active orders to track right now.</p>
                )}
              </div>

              <div className="p-5 rounded-xl bg-white border border-[#E5E7EB] space-y-3">
                <h2 className="font-display font-bold text-xl">Recent Reservations</h2>
                {reservations.length === 0 ? (
                  <p className="text-sm text-[#6B7280]">Sign in or submit a table booking to track it here.</p>
                ) : (
                  reservations.map((r) => (
                    <div key={r.id} className="p-3 rounded-lg bg-[#F9FAFB] border border-[#E5E7EB] flex justify-between items-center">
                      <div>
                        <p className="font-mono font-bold text-xs">{r.reservationCode}</p>
                        <p className="text-xs text-[#6B7280]">
                          {r.tableNumber} · {r.reservationDate} {r.reservationTime}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-bold uppercase ${
                          r.status === 'accepted'
                            ? 'text-emerald-700'
                            : r.status === 'rejected'
                              ? 'text-[#DC2626]'
                              : 'text-[#EA580C]'
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'profile' && (
            <div className="space-y-4">
              <div className="p-5 rounded-xl bg-white border border-[#E5E7EB] space-y-3">
                {user ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-display font-bold text-xl">{user.name}</p>
                        <p className="text-xs text-[#6B7280]">
                          {user.email} · {user.phone || 'No phone saved'}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-md bg-[#111111] text-white text-[11px] font-bold uppercase">
                        {user.role}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={logout}
                      className="min-h-[42px] px-4 rounded-lg border border-[#FCA5A5] text-[#DC2626] hover:bg-[#FEF2F2] text-xs font-bold cursor-pointer"
                    >
                      Sign Out
                    </button>
                  </>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-[#4B5563]">
                      Sign in with Google or your email to sync orders, table reservations, and alerts across devices.
                    </p>
                    <button
                      type="button"
                      disabled={googleBusy}
                      onClick={handleGoogleSignIn}
                      className="w-full min-h-[44px] rounded-lg border border-[#111111] bg-white hover:bg-[#F9FAFB] text-[#111111] text-xs font-bold flex items-center justify-center gap-2.5 cursor-pointer"
                    >
                      <span className="w-5 h-5 rounded-full bg-[#EA580C] text-white text-[11px] font-bold flex items-center justify-center">
                        G
                      </span>
                      <span>{googleBusy ? 'Connecting Google...' : 'Continue with Google / Gmail'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthModalOpen(true)}
                      className="w-full min-h-[44px] rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      Sign In / Register with Email
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Fixed Bottom Thumb-Zone Tab Bar on Mobile */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-[#E5E7EB] grid grid-cols-5 items-center">
        {[
          { id: 'home', label: 'Home', icon: Home },
          { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
          { id: 'qr', label: 'QR/Book', icon: QrCode },
          { id: 'track', label: 'Track', icon: Clock },
          { id: 'profile', label: 'Profile', icon: UserIcon },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as MobileTab)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                active ? 'text-[#EA580C]' : 'text-[#6B7280]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-semibold tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
