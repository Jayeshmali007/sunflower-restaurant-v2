import React, { useMemo, useState } from 'react';
import {
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Flame,
  Landmark,
  MapPin,
  Menu as MenuIcon,
  Minus,
  Phone,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  User as UserIcon,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import type { MenuItem, Order, PaymentMethodType, Reservation, RestaurantTable } from '../types.ts';
import { BrandLockup, BrandLogoMark, DishImage } from './BrandLogo.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { formatPaymentMethodLabel, getPaymentStatusMeta, isOnlinePaymentMethodClient } from '../lib/paymentUi.ts';

const DEFAULT_HERO_IMAGE = '/src/assets/images/hero_tadkatimes_feast_1797097231080.jpg';
const EXPERIENCE_IMAGE = '/src/assets/images/dish_tandoori_platter_1797097233438.jpg';

export const CustomerWebsite: React.FC = () => {
  const {
    setView,
    user,
    setAuthModalOpen,
    loginWithGoogle,
    logout,
    setCartOpen,
    cart,
    cartCount,
    cartSubtotal,
    addToCart,
    updateCartQty,
    removeFromCart,
    categories,
    menuItems,
    tables,
    offers,
    reviews,
    settings,
    selectedTableId,
    setSelectedTableId,
    qrTableBanner,
    orderMode,
    setOrderMode,
    orders,
    reservations,
    activeTrackedOrder,
    setActiveTrackedOrder,
    openReceiptForOrder,
    getInvoiceToken,
    selectedPaymentMethod,
    setSelectedPaymentMethod,
    apiFetch,
    refreshBootstrap,
    refreshUserActivity,
    pushToast,
  } = useApp();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Toast Menu search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState<number | 'all'>('all');
  const [vegOnly, setVegOnly] = useState(false);

  // Toast Dish Customization Modal
  const [detailDish, setDetailDish] = useState<MenuItem | null>(null);
  const [modalQty, setModalQty] = useState(1);
  const [modalSpice, setModalSpice] = useState('Medium');
  const [modalNotes, setModalNotes] = useState('');

  // QR Modal + Table Floor Filter
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [tableStatusFilter, setTableStatusFilter] = useState<'all' | 'available' | 'reserved' | 'occupied'>('all');

  // Table Reservation form & availability state
  const todayStr = new Date().toISOString().slice(0, 10);
  const [resDate, setResDate] = useState(todayStr);
  const [resTime, setResTime] = useState('20:00');
  const [resGuests, setResGuests] = useState(2);
  const [resTableId, setResTableId] = useState<number | null>(null);
  const [resName, setResName] = useState('');
  const [resEmail, setResEmail] = useState('');
  const [resPhone, setResPhone] = useState('');
  const [resNotes, setResNotes] = useState('');
  const [availableTables, setAvailableTables] = useState<RestaurantTable[] | null>(null);
  const [checkingAvail, setCheckingAvail] = useState(false);
  const [resSubmitting, setResSubmitting] = useState(false);
  const [resFeedback, setResFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [latestReservation, setLatestReservation] = useState<Reservation | null>(null);

  // Order & Reservation Lookup + Account Panel
  const [trackCodeInput, setTrackCodeInput] = useState('');
  const [lookupError, setLookupError] = useState('');
  const [resLookupInput, setResLookupInput] = useState('');
  const [resLookupResult, setResLookupResult] = useState<Reservation | null>(null);
  const [accountTab, setAccountTab] = useState<'track' | 'history' | 'profile'>('track');

  // Review form
  const [revName, setRevName] = useState('');
  const [revRating, setRevRating] = useState(5);
  const [revComment, setRevComment] = useState('');
  const [revSubmitting, setRevSubmitting] = useState(false);

  // Profile edit
  const [profileName, setProfileName] = useState(user?.name ?? '');
  const [profilePhone, setProfilePhone] = useState(user?.phone ?? '');
  const [profileAddress, setProfileAddress] = useState(user?.address ?? '');
  const [profileSaving, setProfileSaving] = useState(false);

  React.useEffect(() => {
    if (user) {
      setProfileName(user.name);
      setProfilePhone(user.phone || '');
      setProfileAddress(user.address || '');
      setResName((p) => p || user.name);
      setResEmail((p) => p || user.email);
      setResPhone((p) => p || user.phone || '');
      setRevName((p) => p || user.name);
    }
  }, [user]);

  const openDishModal = (dish: MenuItem) => {
    setDetailDish(dish);
    setModalQty(1);
    setModalSpice(dish.spiceLevel || 'Medium');
    setModalNotes('');
  };

  const activeCategories = useMemo(() => categories.filter((c) => c.isActive), [categories]);

  const filteredMenu = useMemo(() => {
    return menuItems.filter((item) => {
      if (activeCategoryId !== 'all' && item.categoryId !== activeCategoryId) return false;
      if (vegOnly && !item.isVeg) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.name.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          (item.categoryName ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [menuItems, activeCategoryId, vegOnly, searchQuery]);

  const groupedMenu = useMemo(() => {
    const groups: Array<{ id: number; name: string; description: string; items: MenuItem[] }> = [];
    for (const cat of activeCategories) {
      const catItems = filteredMenu.filter((i) => i.categoryId === cat.id);
      if (catItems.length > 0) {
        groups.push({
          id: cat.id,
          name: cat.name,
          description: cat.description,
          items: catItems,
        });
      }
    }
    const uncategorized = filteredMenu.filter((i) => !activeCategories.some((c) => c.id === i.categoryId));
    if (uncategorized.length > 0) {
      groups.push({ id: 0, name: 'Chef Specials', description: 'Fresh from the Sunflower Restaurant kitchen', items: uncategorized });
    }
    return groups;
  }, [activeCategories, filteredMenu]);

  const featuredItems = useMemo(
    () => menuItems.filter((m) => m.isFeatured && m.isAvailable).slice(0, 4),
    [menuItems],
  );

  const filteredTables = useMemo(() => {
    if (tableStatusFilter === 'all') return tables;
    return tables.filter((t) => t.status === tableStatusFilter);
  }, [tables, tableStatusFilter]);

  const getCartQty = (id: number) => cart.find((c) => c.item.id === id)?.quantity ?? 0;

  const taxPercent = settings?.taxPercent ?? 5;
  const estTax = Number(((cartSubtotal * taxPercent) / 100).toFixed(2));
  const estTotal = Number((cartSubtotal + estTax).toFixed(2));

  const avgRating = useMemo(() => {
    if (reviews.length === 0) return '4.9';
    const avg = reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
    return avg.toFixed(1);
  }, [reviews]);

  const scrollToSection = (id: string) => {
    setMobileNavOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleCategoryTabClick = (catId: number | 'all') => {
    setActiveCategoryId(catId);
    if (catId === 'all') {
      document.getElementById('menu-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const checkAvailability = async () => {
    setCheckingAvail(true);
    setResFeedback(null);
    try {
      const res = await fetch(
        `/api/tables/availability?date=${encodeURIComponent(resDate)}&time=${encodeURIComponent(resTime)}&guests=${resGuests}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Availability check failed.');
      setAvailableTables(data.tables ?? []);
      const firstOpen = (data.tables as RestaurantTable[]).find((t) => t.isAvailableForSlot);
      setResTableId(firstOpen ? firstOpen.id : null);
    } catch (err: unknown) {
      setResFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Could not check availability.' });
    } finally {
      setCheckingAvail(false);
    }
  };

  const submitReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    setResFeedback(null);
    const chosenTableId = resTableId || tables.find((t) => t.capacity >= resGuests)?.id;
    if (!chosenTableId) {
      setResFeedback({ type: 'error', text: 'No table matches that guest count. Please select another option.' });
      return;
    }
    setResSubmitting(true);
    try {
      const res = await apiFetch('/api/reservations', {
        method: 'POST',
        body: JSON.stringify({
          tableId: chosenTableId,
          customerName: resName.trim(),
          customerEmail: resEmail.trim(),
          customerPhone: resPhone.trim(),
          reservationDate: resDate,
          reservationTime: resTime,
          guestsCount: resGuests,
          specialRequests: resNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reservation submission failed.');
      setLatestReservation(data.reservation);
      setResFeedback({
        type: 'success',
        text: `Reservation ID: ${data.reservation.reservationCode} · ${data.reservation.reservationDate} at ${data.reservation.reservationTime} · ${data.reservation.guestsCount} guests. Status: ${data.reservation.status}.`,
      });
      setResNotes('');
      await refreshUserActivity();
      await checkAvailability();
      pushToast('success', `Reservation ${data.reservation.reservationCode} submitted.`);
    } catch (err: unknown) {
      setResFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Could not submit reservation.' });
    } finally {
      setResSubmitting(false);
    }
  };

  const handleTrackOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError('');
    const code = trackCodeInput.trim().toUpperCase();
    if (!code) return;
    try {
      const res = await fetch(`/api/orders/track/${encodeURIComponent(code)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Order not found.');
      setActiveTrackedOrder(data.order);
    } catch (err: unknown) {
      setLookupError(err instanceof Error ? err.message : 'Order not found.');
    }
  };

  const handleTrackReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = resLookupInput.trim().toUpperCase();
    if (!code) return;
    try {
      const res = await fetch(`/api/reservations/lookup?code=${encodeURIComponent(code)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reservation not found.');
      setResLookupResult(data.reservation);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Reservation not found.');
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revName.trim() || !revComment.trim()) return;
    setRevSubmitting(true);
    try {
      const res = await apiFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({ customerName: revName.trim(), rating: revRating, comment: revComment.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to post review.');
      setRevComment('');
      await refreshBootstrap();
      pushToast('success', 'Thank you for sharing your review!');
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Could not post review.');
    } finally {
      setRevSubmitting(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    try {
      const res = await apiFetch('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name: profileName.trim(),
          phone: profilePhone.trim(),
          address: profileAddress.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update profile.');
      pushToast('success', 'Profile saved.');
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Profile update failed.');
    } finally {
      setProfileSaving(false);
    }
  };

  const displayedOrder: Order | null = activeTrackedOrder || orders[0] || null;
  const orderStages = ['pending', 'preparing', 'ready', 'completed'];
  const currentStageIdx = displayedOrder ? orderStages.indexOf(displayedOrder.status) : -1;

  const isStaff = user && (user.role === 'owner' || user.role === 'manager');

  return (
    <div id="top" className="min-h-screen bg-white text-[#111111] flex flex-col">
      {/* Top Black Brand Navigation Bar (Toast-style top utility bar) */}
      <header className="bg-[#111111] text-white border-b border-white/10">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <a href="#top" className="shrink-0">
            <BrandLockup dark />
          </a>

          <nav className="hidden lg:flex items-center gap-7 text-[13px] font-medium text-gray-300">
            <button type="button" onClick={() => scrollToSection('menu-workspace')} className="hover:text-[#EA580C] transition-colors cursor-pointer">
              Order Online
            </button>
            <button type="button" onClick={() => scrollToSection('smart-ordering')} className="hover:text-[#EA580C] transition-colors cursor-pointer">
              Tables &amp; QR (20)
            </button>
            <button type="button" onClick={() => scrollToSection('reserve')} className="hover:text-[#EA580C] transition-colors cursor-pointer">
              Reserve Table
            </button>
            <button type="button" onClick={() => scrollToSection('track')} className="hover:text-[#EA580C] transition-colors cursor-pointer">
              Track Order
            </button>
            <button type="button" onClick={() => scrollToSection('story')} className="hover:text-[#EA580C] transition-colors cursor-pointer">
              About Us
            </button>
          </nav>

          <div className="flex items-center gap-2.5 text-xs">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setView('mobile')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 hover:border-[#EA580C] text-gray-200 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5 text-[#EA580C]" />
              Mobile App
            </button>
            <button
              type="button"
              onClick={() => setView('kitchen')}
              className="hidden md:inline-flex px-3 py-1.5 rounded-lg border border-white/15 hover:border-[#EA580C] text-gray-200 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Kitchen
            </button>
            <button
              type="button"
              onClick={() => setView('manager')}
              className="hidden sm:inline-flex px-3 py-1.5 rounded-lg bg-white/10 hover:bg-[#EA580C] text-white font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {isStaff ? (user.role === 'owner' ? 'Owner Console' : 'Manager Console') : 'Owner / Manager'}
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => {
                  setAccountTab('profile');
                  scrollToSection('track');
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 hover:border-[#EA580C] text-white cursor-pointer max-w-[160px]"
              >
                <UserIcon className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                <span className="truncate">{user.name}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-3.5 py-2 rounded-lg bg-white text-[#111111] hover:bg-orange-50 font-bold cursor-pointer whitespace-nowrap"
              >
                Sign In
              </button>
            )}

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="lg:hidden px-3 py-2 rounded-lg bg-[#EA580C] hover:bg-[#DC2626] text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">{cartCount}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileNavOpen((p) => !p)}
              className="lg:hidden p-2 rounded-lg hover:bg-white/10 cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <MenuIcon className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <div className="lg:hidden border-t border-white/10 px-4 py-4 space-y-2.5 text-sm bg-[#171717]">
            <button type="button" onClick={() => scrollToSection('menu-workspace')} className="block w-full text-left py-1.5 text-gray-200">
              Order Online
            </button>
            <button type="button" onClick={() => scrollToSection('smart-ordering')} className="block w-full text-left py-1.5 text-gray-200">
              Tables &amp; QR (Table 1 – Table 20)
            </button>
            <button type="button" onClick={() => scrollToSection('reserve')} className="block w-full text-left py-1.5 text-gray-200">
              Reserve Table
            </button>
            <button type="button" onClick={() => scrollToSection('track')} className="block w-full text-left py-1.5 text-gray-200">
              Track Order &amp; Profile
            </button>
            <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
              <button type="button" onClick={() => setView('mobile')} className="px-3 py-2 rounded-lg bg-white/10 text-xs font-semibold">
                Mobile App
              </button>
              <button type="button" onClick={() => setView('kitchen')} className="px-3 py-2 rounded-lg bg-white/10 text-xs font-semibold">
                Kitchen Display
              </button>
              <button type="button" onClick={() => setView('manager')} className="px-3 py-2 rounded-lg bg-[#EA580C] text-xs font-semibold">
                Owner / Manager
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Toast-Inspired Restaurant Hero Cover + Info Header */}
      <section className="relative bg-[#111111] border-b border-gray-200">
        <div className="relative h-52 sm:h-64 w-full overflow-hidden">
          <img
            src={settings?.heroBannerUrl || DEFAULT_HERO_IMAGE}
            alt="Sunflower Restaurant Feast"
            className="w-full h-full object-cover opacity-75"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#111111] via-[#111111]/45 to-transparent" />
        </div>

        <div className="bg-white">
          <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 pb-6">
            <div className="-mt-14 relative z-10 bg-white border border-gray-200 rounded-2xl p-5 sm:p-6 shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="flex items-start gap-4">
                <BrandLogoMark className="w-16 h-16 sm:w-20 sm:h-20 shadow-md" />
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111111]">
                      {settings?.restaurantName || 'Sunflower Restaurant'}
                    </h1>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                        settings?.acceptingOrders !== false
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-red-50 text-[#DC2626] border border-red-200'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          settings?.acceptingOrders !== false ? 'bg-emerald-600' : 'bg-[#DC2626]'
                        }`}
                      />
                      {settings?.acceptingOrders !== false ? 'Accepting Online Orders' : 'Kitchen Paused'}
                    </span>
                  </div>
                  <p className="text-sm text-gray-600">
                    {settings?.tagline || 'Wood-Fired Tandoor & Authentic Maharashtrian Kitchen'}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 pt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#EA580C]" />
                      {settings?.address || 'Main Road, Karvand Naka, Shirpur, Dhule'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#EA580C]" />
                      {settings?.openingHours || '11:00 AM - 11:30 PM Daily'}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#111111]">
                      <Star className="w-3.5 h-3.5 text-[#EA580C] fill-[#EA580C]" />
                      {avgRating} ({reviews.length} reviews)
                    </span>
                  </div>
                </div>
              </div>

              {/* Toast Fulfillment & Table Selection Bar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
                <div className="inline-flex p-1 rounded-xl bg-gray-100 border border-gray-200">
                  {[
                    { id: 'takeaway', label: 'Takeout' },
                    { id: 'delivery', label: 'Delivery' },
                    { id: 'dine_in', label: 'Dine-In' },
                    { id: 'qr_table', label: 'QR Table' },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setOrderMode(mode.id as typeof orderMode)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        orderMode === mode.id
                          ? 'bg-[#111111] text-white shadow-xs'
                          : 'text-gray-600 hover:text-[#111111]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setQrModalOpen(true)}
                  className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white hover:border-[#EA580C] text-xs font-bold text-[#111111] inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4 text-[#EA580C]" />
                  {qrTableBanner ? `${qrTableBanner.tableNumber} Active` : 'Select Table (1–20)'}
                </button>
              </div>
            </div>

            {/* Active Promo Offers Strip */}
            {offers.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 mr-1">
                  Active Deals:
                </span>
                {offers.map((offer) => (
                  <button
                    key={offer.id}
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(offer.code);
                      pushToast('info', `Promo ${offer.code} copied — ${offer.discountPercent}% off ₹${offer.minOrderAmount}+`);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-orange-50 border border-orange-200 hover:border-[#EA580C] text-xs text-[#111111] inline-flex items-center gap-2 cursor-pointer"
                  >
                    <span className="font-mono font-bold text-[#DC2626]">{offer.code}</span>
                    <span className="text-gray-700">
                      {offer.title} · {offer.discountPercent}% OFF (min ₹{offer.minOrderAmount})
                    </span>
                  </button>
                ))}
              </div>
            )}

            {qrTableBanner && (
              <div className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Ordering for <strong>{qrTableBanner.tableNumber}</strong> ({qrTableBanner.zone} ·{' '}
                  {qrTableBanner.capacity} seats) via QR Dine-In
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedTableId(null)}
                  className="font-bold underline text-emerald-800 cursor-pointer"
                >
                  Switch table
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Sticky Toast Category Navigation + Search + Veg Filter */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 shadow-xs">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 md:pb-0">
            <button
              type="button"
              onClick={() => handleCategoryTabClick('all')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeCategoryId === 'all'
                  ? 'bg-[#111111] text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              All Menu
            </button>
            {activeCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryTabClick(cat.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  activeCategoryId === cat.id
                    ? 'bg-[#EA580C] text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative flex-1 md:w-64">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search dishes, curries, thalis..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-gray-200 bg-gray-50 focus:bg-white focus:outline-none focus:border-[#EA580C]"
              />
            </div>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs font-bold text-[#111111] cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={vegOnly}
                onChange={(e) => setVegOnly(e.target.checked)}
                className="accent-emerald-600"
              />
              Veg Only
            </label>
          </div>
        </div>
      </div>

      {/* Main Toast-Style Two-Column Ordering Workspace */}
      <main className="flex-1">
        <section
          id="menu-workspace"
          className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
        >
          {/* Left 8 Columns: Popular Highlights + Categorized Menu Sections */}
          <div className="lg:col-span-8 space-y-10">
            {/* Popular Items Highlight Strip (Toast "Popular Items" row) */}
            {activeCategoryId === 'all' && !searchQuery && !vegOnly && featuredItems.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-display text-xl font-extrabold text-[#111111] flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#EA580C]" />
                      Popular Items
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">Guest favourites across Shirpur</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {featuredItems.map((dish) => {
                    const finalPrice =
                      dish.discountPercent > 0 ? Math.round(dish.price * (1 - dish.discountPercent / 100)) : dish.price;
                    const qty = getCartQty(dish.id);
                    return (
                      <article
                        key={`pop-${dish.id}`}
                        onClick={() => openDishModal(dish)}
                        className="group border border-gray-200 hover:border-[#EA580C] rounded-xl overflow-hidden bg-white shadow-xs hover:shadow-md transition-all flex cursor-pointer"
                      >
                        <div className="w-28 sm:w-32 shrink-0 bg-gray-100 relative overflow-hidden">
                          <DishImage src={dish.imageUrl} alt={dish.name} categoryLabel={dish.categoryName} />
                          {dish.discountPercent > 0 && (
                            <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-[#DC2626] text-white text-[10px] font-bold">
                              {dish.discountPercent}% OFF
                            </span>
                          )}
                        </div>
                        <div className="p-3.5 flex-1 min-w-0 flex flex-col justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
                              <span
                                className={`w-2.5 h-2.5 rounded-xs border flex items-center justify-center ${
                                  dish.isVeg ? 'border-emerald-600' : 'border-[#DC2626]'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    dish.isVeg ? 'bg-emerald-600' : 'bg-[#DC2626]'
                                  }`}
                                />
                              </span>
                              <span className="text-gray-500">{dish.categoryName}</span>
                            </div>
                            <h3 className="font-display font-bold text-[15px] text-[#111111] group-hover:text-[#EA580C] transition-colors mt-1 truncate">
                              {dish.name}
                            </h3>
                            <p className="text-xs text-gray-500 line-clamp-2 mt-0.5">{dish.description}</p>
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <span className="font-mono font-bold text-sm text-[#111111] tabular-nums">
                              ₹{finalPrice}
                            </span>
                            {qty > 0 ? (
                              <span className="px-2.5 py-1 rounded-lg bg-[#EA580C] text-white text-[11px] font-bold tabular-nums">
                                {qty} in bag
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  addToCart(dish);
                                }}
                                className="px-3 py-1 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-[11px] font-bold cursor-pointer"
                              >
                                + Add
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Categorized Menu Grid (Toast 2-column horizontal dish cards) */}
            {groupedMenu.length === 0 ? (
              <div className="p-12 text-center bg-gray-50 border border-gray-200 rounded-2xl">
                <UtensilsCrossed className="w-8 h-8 text-[#EA580C] mx-auto mb-2" />
                <p className="font-display font-bold text-lg text-[#111111]">No dishes matched your filter</p>
                <p className="text-xs text-gray-500 mt-1">Clear your search or switch to All Menu.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setVegOnly(false);
                    setActiveCategoryId('all');
                  }}
                  className="mt-4 px-4 py-2 rounded-lg bg-[#111111] text-white text-xs font-bold cursor-pointer"
                >
                  Show All Dishes
                </button>
              </div>
            ) : (
              groupedMenu.map((group) => (
                <div key={group.id} id={`cat-${group.id}`} className="space-y-4">
                  <div className="pb-2 border-b border-gray-200 flex items-end justify-between gap-4">
                    <div>
                      <h2 className="font-display text-xl sm:text-2xl font-extrabold text-[#111111]">
                        {group.name}
                      </h2>
                      {group.description && <p className="text-xs text-gray-500 mt-0.5">{group.description}</p>}
                    </div>
                    <span className="text-xs font-mono font-semibold text-gray-400 tabular-nums">
                      {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {group.items.map((dish) => {
                      const qty = getCartQty(dish.id);
                      const finalPrice =
                        dish.discountPercent > 0
                          ? Math.round(dish.price * (1 - dish.discountPercent / 100))
                          : dish.price;

                      return (
                        <article
                          key={dish.id}
                          onClick={() => openDishModal(dish)}
                          className={`group rounded-xl border border-gray-200 bg-white p-4 flex justify-between gap-3.5 transition-all cursor-pointer ${
                            dish.isAvailable
                              ? 'hover:border-[#EA580C] hover:shadow-md'
                              : 'opacity-60 bg-gray-50'
                          }`}
                        >
                          <div className="flex-1 min-w-0 flex flex-col justify-between">
                            <div>
                              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
                                <span
                                  className={`w-2.5 h-2.5 rounded-xs border flex items-center justify-center shrink-0 ${
                                    dish.isVeg ? 'border-emerald-600' : 'border-[#DC2626]'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      dish.isVeg ? 'bg-emerald-600' : 'bg-[#DC2626]'
                                    }`}
                                  />
                                </span>
                                <span className={dish.isVeg ? 'text-emerald-700' : 'text-[#DC2626]'}>
                                  {dish.isVeg ? 'Veg' : 'Non-Veg'}
                                </span>
                                <span className="text-gray-300">·</span>
                                <span className="text-[#EA580C] inline-flex items-center gap-0.5">
                                  <Flame className="w-3 h-3" /> {dish.spiceLevel}
                                </span>
                              </div>
                              <h3 className="font-display font-bold text-[15px] text-[#111111] group-hover:text-[#EA580C] transition-colors mt-1.5">
                                {dish.name}
                              </h3>
                              <p className="text-xs text-gray-500 leading-relaxed line-clamp-2 mt-1">
                                {dish.description}
                              </p>
                            </div>

                            <div className="flex items-center gap-2.5 pt-3">
                              <span className="font-mono font-bold text-sm text-[#111111] tabular-nums">
                                ₹{finalPrice}
                              </span>
                              {dish.discountPercent > 0 && (
                                <span className="text-xs text-gray-400 line-through tabular-nums">
                                  ₹{dish.price}
                                </span>
                              )}
                              {dish.offerLabel && (
                                <span className="text-[10px] font-bold uppercase text-[#DC2626]">
                                  {dish.offerLabel}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="w-28 shrink-0 flex flex-col items-end justify-between gap-2">
                            <div className="w-28 h-24 rounded-lg overflow-hidden bg-gray-100 border border-gray-100">
                              <DishImage src={dish.imageUrl} alt={dish.name} categoryLabel={dish.categoryName} />
                            </div>
                            {!dish.isAvailable ? (
                              <span className="text-[11px] font-bold text-[#DC2626]">Sold Out</span>
                            ) : qty > 0 ? (
                              <div
                                className="inline-flex items-center gap-1 bg-white border border-gray-200 rounded-lg p-0.5 shadow-xs"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => updateCartQty(dish.id, qty - 1)}
                                  className="w-6 h-6 rounded flex items-center justify-center hover:bg-gray-100 text-[#111111] cursor-pointer"
                                  aria-label={`Decrease ${dish.name}`}
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-5 text-center text-xs font-mono font-bold tabular-nums">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateCartQty(dish.id, qty + 1)}
                                  className="w-6 h-6 rounded bg-[#EA580C] text-white flex items-center justify-center hover:bg-[#DC2626] cursor-pointer"
                                  aria-label={`Increase ${dish.name}`}
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  addToCart(dish);
                                }}
                                className="w-full py-1.5 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold transition-colors cursor-pointer"
                              >
                                + Add
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Right 4 Columns: Persistent Toast Desktop Order Cart & Summary Sidebar */}
          <aside className="hidden lg:block lg:col-span-4 sticky top-20">
            <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-5 py-4 bg-[#111111] text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-[#EA580C]" />
                  <h2 className="font-display font-bold text-base">Your Order</h2>
                </div>
                <span className="text-xs font-mono text-gray-300 tabular-nums">
                  {cartCount} {cartCount === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="p-5 space-y-4">
                <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-gray-500 block">Fulfillment</span>
                    <strong className="text-[#111111] capitalize">
                      {orderMode.replace('_', ' ')}
                      {qrTableBanner ? ` · ${qrTableBanner.tableNumber}` : ''}
                    </strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQrModalOpen(true)}
                    className="text-[#EA580C] font-bold hover:underline cursor-pointer"
                  >
                    {qrTableBanner ? 'Change Table' : 'Pick Table'}
                  </button>
                </div>

                {cart.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <ShoppingBag className="w-8 h-8 text-gray-300 mx-auto" />
                    <p className="font-display font-bold text-sm text-[#111111]">Your order bag is empty</p>
                    <p className="text-xs text-gray-500 max-w-[230px] mx-auto">
                      Click any dish on the menu to customize spice levels and add it to your Sunflower Restaurant order.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="divide-y divide-gray-100 max-h-[300px] overflow-y-auto pr-1">
                      {cart.map(({ item, quantity, spiceLevel, notes }) => {
                        const unit =
                          item.discountPercent > 0
                            ? Math.round(item.price * (1 - item.discountPercent / 100))
                            : item.price;
                        return (
                          <div key={item.id} className="py-3 flex items-start justify-between gap-2.5 text-xs">
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-[#111111] truncate">{item.name}</p>
                              {(spiceLevel || notes) && (
                                <p className="text-[11px] text-gray-500 truncate">
                                  {[spiceLevel, notes].filter(Boolean).join(' · ')}
                                </p>
                              )}
                              <p className="text-gray-500 tabular-nums mt-0.5">₹{unit} each</p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => updateCartQty(item.id, quantity - 1)}
                                className="w-6 h-6 rounded border border-gray-200 flex items-center justify-center hover:bg-gray-100 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-5 text-center font-mono font-bold tabular-nums">{quantity}</span>
                              <button
                                type="button"
                                onClick={() => updateCartQty(item.id, quantity + 1)}
                                className="w-6 h-6 rounded bg-[#111111] text-white flex items-center justify-center hover:bg-[#EA580C] cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeFromCart(item.id)}
                                className="w-6 h-6 text-gray-400 hover:text-[#DC2626] flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="pt-3 border-t border-gray-200 space-y-2">
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#111111]">
                        Choose Payment Method
                      </p>
                      <div className="space-y-1.5">
                        {(
                          [
                            { id: 'upi', title: 'UPI Payment', sub: 'GPay, PhonePe, Paytm, BHIM', icon: Smartphone },
                            { id: 'credit_card', title: 'Credit Card', sub: 'Visa, Mastercard, RuPay', icon: CreditCard },
                            { id: 'debit_card', title: 'Debit Card', sub: 'All Bank Debit Cards', icon: CreditCard },
                            { id: 'net_banking', title: 'Net Banking', sub: 'All Major Indian Banks', icon: Landmark },
                            { id: 'cash', title: 'Cash Payment', sub: 'Pay at Counter', icon: Banknote },
                          ] as Array<{
                            id: PaymentMethodType;
                            title: string;
                            sub: string;
                            icon: React.FC<{ className?: string }>;
                          }>
                        ).map((opt) => {
                          const Icon = opt.icon;
                          const active = selectedPaymentMethod === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setSelectedPaymentMethod(opt.id)}
                              className={`w-full px-2.5 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                active
                                  ? 'border-[#EA580C] bg-orange-50/70 ring-1 ring-[#EA580C]'
                                  : 'border-gray-200 bg-white hover:border-[#EA580C]/60'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <div
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                    active ? 'bg-[#EA580C] text-white' : 'bg-gray-100 text-[#111111]'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-[#111111] truncate">{opt.title}</p>
                                  <p className="text-[10px] text-gray-500 truncate">{opt.sub}</p>
                                </div>
                              </div>
                              <span
                                className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                                  active ? 'border-[#EA580C] bg-[#EA580C]' : 'border-gray-300'
                                }`}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-gray-200 space-y-1.5 text-xs">
                      <div className="flex justify-between text-gray-600">
                        <span>Subtotal</span>
                        <span className="tabular-nums font-medium">₹{cartSubtotal.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-gray-600">
                        <span>Estimated GST ({taxPercent}%)</span>
                        <span className="tabular-nums font-medium">₹{estTax.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-sm font-extrabold text-[#111111] pt-1.5 border-t border-gray-100">
                        <span>Estimated Total</span>
                        <span className="tabular-nums">₹{estTotal.toFixed(2)}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setCartOpen(true)}
                      className="w-full py-3.5 px-4 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {isOnlinePaymentMethodClient(selectedPaymentMethod)
                        ? `Checkout & Pay Now · ₹${estTotal.toFixed(2)}`
                        : `Checkout · Confirm Cash · ₹${estTotal.toFixed(2)}`}
                    </button>
                  </>
                )}
              </div>
            </div>
          </aside>
        </section>

        {/* 20 Restaurant Tables & QR Code Ordering Section */}
        <section id="smart-ordering" className="bg-gray-50 border-t border-gray-200 py-14">
          <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#EA580C]">
                  Dine-In &amp; QR Table Ordering
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#111111] mt-1">
                  All {tables.length} Dining Tables (Table 1 – Table 20)
                </h2>
                <p className="text-sm text-gray-600 mt-1">
                  Tap your table or scan the table QR code to order directly from your seat.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(['all', 'available', 'reserved', 'occupied'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTableStatusFilter(st)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold capitalize cursor-pointer ${
                      tableStatusFilter === st
                        ? 'bg-[#111111] text-white'
                        : 'bg-white border border-gray-200 text-gray-700 hover:border-[#EA580C]'
                    }`}
                  >
                    {st === 'all' ? `All (${tables.length})` : st}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3.5">
              {filteredTables.map((t) => {
                const isSelected = selectedTableId === t.id;
                return (
                  <div
                    key={t.id}
                    className={`rounded-xl border p-3.5 bg-white flex flex-col justify-between gap-2.5 transition-all ${
                      isSelected ? 'border-[#EA580C] ring-2 ring-[#EA580C]/20' : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-display font-bold text-sm text-[#111111]">{t.tableNumber}</p>
                        <p className="text-[11px] text-gray-500">{t.zone}</p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          t.status === 'available'
                            ? 'bg-emerald-50 text-emerald-700'
                            : t.status === 'reserved'
                              ? 'bg-orange-50 text-[#EA580C]'
                              : 'bg-red-50 text-[#DC2626]'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>
                    <p className="text-xs text-gray-600 tabular-nums">{t.capacity} seats</p>
                    <div className="flex gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTableId(t.id);
                          setOrderMode('qr_table');
                          scrollToSection('menu-workspace');
                          pushToast('success', `${t.tableNumber} selected for dine-in ordering!`);
                        }}
                        className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold cursor-pointer ${
                          isSelected
                            ? 'bg-[#EA580C] text-white'
                            : 'bg-[#111111] hover:bg-[#EA580C] text-white'
                        }`}
                      >
                        {isSelected ? 'Active' : 'Order'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setQrModalOpen(true)}
                        className="p-1.5 rounded-lg border border-gray-200 hover:border-[#EA580C] text-gray-700 cursor-pointer"
                        aria-label={`View QR for ${t.tableNumber}`}
                      >
                        <QrCode className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Online Table Reservation Section */}
        <section id="reserve" className="bg-white border-t border-gray-200 py-14">
          <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-5 space-y-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#EA580C] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" /> Online Table Reservation
                </p>
                <h2 className="font-display text-3xl font-extrabold text-[#111111] mt-1.5">
                  Reserve your table in Shirpur
                </h2>
                <p className="text-sm text-gray-600 mt-2 leading-relaxed">
                  Check real-time availability across Table 1 through Table 20, select your party size, and get live
                  approval notifications from our restaurant manager.
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-[#111111] text-white space-y-3">
                <p className="text-xs uppercase tracking-wider text-[#EA580C] font-bold">Dining Zones</p>
                <ul className="text-xs text-gray-300 space-y-1.5">
                  <li>• <strong className="text-white">Window Alcove:</strong> Intimate 2-seat tables</li>
                  <li>• <strong className="text-white">Main Dining Hall:</strong> Classic 4-seat family dining</li>
                  <li>• <strong className="text-white">Garden Patio:</strong> Open-air evening seating</li>
                  <li>• <strong className="text-white">Family Lounge &amp; Pavilion:</strong> 6 to 10 guest celebrations</li>
                </ul>
              </div>
            </div>

            <form
              onSubmit={submitReservation}
              className="lg:col-span-7 bg-gray-50 border border-gray-200 rounded-2xl p-6 sm:p-8 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block text-xs font-semibold text-gray-700">
                  Full Name
                  <input
                    type="text"
                    required
                    value={resName}
                    onChange={(e) => setResName(e.target.value)}
                    placeholder="e.g. Aarav Deshmukh"
                    className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  />
                </label>
                <label className="block text-xs font-semibold text-gray-700">
                  Phone Number
                  <input
                    type="tel"
                    required
                    value={resPhone}
                    onChange={(e) => setResPhone(e.target.value)}
                    placeholder="+91 98234 56789"
                    className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="block text-xs font-semibold text-gray-700">
                  Email (Optional)
                  <input
                    type="email"
                    value={resEmail}
                    onChange={(e) => setResEmail(e.target.value)}
                    placeholder="guest@gmail.com"
                    className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  />
                </label>
                <label className="block text-xs font-semibold text-gray-700">
                  Date
                  <input
                    type="date"
                    required
                    min={todayStr}
                    value={resDate}
                    onChange={(e) => setResDate(e.target.value)}
                    className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  />
                </label>
                <label className="block text-xs font-semibold text-gray-700">
                  Time
                  <input
                    type="time"
                    required
                    value={resTime}
                    onChange={(e) => setResTime(e.target.value)}
                    className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                <label className="block text-xs font-semibold text-gray-700">
                  Guests
                  <select
                    value={resGuests}
                    onChange={(e) => setResGuests(Number(e.target.value))}
                    className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 10].map((n) => (
                      <option key={n} value={n}>
                        {n} {n === 1 ? 'guest' : 'guests'}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-semibold text-gray-700">
                  Preferred Table
                  <select
                    value={resTableId ?? ''}
                    onChange={(e) => setResTableId(e.target.value ? Number(e.target.value) : null)}
                    className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  >
                    <option value="">Auto-assign open table</option>
                    {(availableTables ?? tables)
                      .filter((t) => t.capacity >= resGuests)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.tableNumber} · {t.zone} ({t.capacity} seats)
                          {t.conflictReason ? ` — ${t.conflictReason}` : ''}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={checkAvailability}
                  disabled={checkingAvail}
                  className="py-2.5 px-4 rounded-xl border border-gray-300 bg-white hover:border-[#111111] text-xs font-bold text-[#111111] cursor-pointer"
                >
                  {checkingAvail ? 'Checking...' : 'Check Availability'}
                </button>
              </div>

              <label className="block text-xs font-semibold text-gray-700">
                Special Requests
                <textarea
                  rows={2}
                  value={resNotes}
                  onChange={(e) => setResNotes(e.target.value)}
                  placeholder="Anniversary setup, high chair, jain food, patio seating..."
                  className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-[#111111] focus:outline-none focus:border-[#EA580C]"
                />
              </label>

              {resFeedback && (
                <div
                  className={`p-3.5 rounded-xl text-xs border font-medium ${
                    resFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-[#DC2626]'
                  }`}
                >
                  {resFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={resSubmitting}
                className="w-full py-3.5 px-5 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-sm font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                {resSubmitting ? 'Submitting Reservation...' : 'Request Table Reservation'}
              </button>
            </form>
          </div>
        </section>

        {/* Live Kitchen Tracker, Booking Lookup, History, Notifications, Reviews & Customer Profile */}
        <section id="track" className="bg-gray-50 border-t border-gray-200 py-14">
          <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#EA580C]">
                  Live Kitchen &amp; Guest Hub
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#111111] mt-1">
                  Track Orders, Bookings, Reviews &amp; Profile
                </h2>
              </div>

              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'track', label: 'Live Tracker & Reviews' },
                  { id: 'history', label: `Order History (${orders.length})` },
                  { id: 'profile', label: 'Profile' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setAccountTab(tab.id as typeof accountTab)}
                    className={`px-4 py-2 rounded-lg text-xs font-bold border cursor-pointer ${
                      accountTab === tab.id
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-white text-gray-700 border-gray-200 hover:border-[#EA580C]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {accountTab === 'track' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display font-bold text-lg text-[#111111]">Live Order Tracker</h3>
                    <Clock className="w-4 h-4 text-[#EA580C]" />
                  </div>
                  <form onSubmit={handleTrackOrder} className="flex gap-2">
                    <input
                      type="text"
                      value={trackCodeInput}
                      onChange={(e) => setTrackCodeInput(e.target.value.toUpperCase())}
                      placeholder="Order Code (e.g. SR-1041)"
                      className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-mono uppercase focus:outline-none focus:border-[#EA580C]"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2.5 rounded-xl bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer"
                    >
                      Track
                    </button>
                  </form>
                  {lookupError && <p className="text-xs text-[#DC2626]">{lookupError}</p>}

                  {displayedOrder ? (
                    <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-3">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-mono font-bold text-sm text-[#111111]">{displayedOrder.orderCode}</p>
                            {(() => {
                              const pStatus = getPaymentStatusMeta(
                                displayedOrder.invoice?.paymentStatus ?? displayedOrder.payment?.status,
                              );
                              return (
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${pStatus.badgeClass}`}>
                                  {pStatus.label}
                                </span>
                              );
                            })()}
                          </div>
                          <p className="text-xs text-gray-500 mt-0.5">
                            {displayedOrder.customerName} ·{' '}
                            {displayedOrder.tableNumber || displayedOrder.orderType.replace('_', ' ')} ·{' '}
                            {formatPaymentMethodLabel(displayedOrder.payment?.method)}
                          </p>
                          {displayedOrder.invoice?.invoiceNumber && (
                            <p className="text-[11px] font-mono text-gray-500 mt-0.5">
                              Invoice: {displayedOrder.invoice.invoiceNumber}
                            </p>
                          )}
                        </div>
                        <strong className="text-sm font-mono tabular-nums text-[#EA580C]">
                          ₹{displayedOrder.totalAmount.toFixed(2)}
                        </strong>
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {orderStages.map((stage, idx) => {
                          const active = currentStageIdx >= idx;
                          return (
                            <div key={stage}>
                              <div className={`h-2 rounded-full ${active ? 'bg-[#EA580C]' : 'bg-gray-200'}`} />
                              <p
                                className={`text-[11px] capitalize mt-1 ${
                                  active ? 'font-bold text-[#111111]' : 'text-gray-400'
                                }`}
                              >
                                {stage}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                      {displayedOrder.invoice?.invoiceNumber &&
                        (Boolean(user) ||
                          Boolean(displayedOrder.invoice.accessToken) ||
                          Boolean(getInvoiceToken(displayedOrder.orderCode))) && (
                          <div className="pt-2 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2">
                            {(() => {
                              const rawStatus = String(
                                displayedOrder.invoice?.paymentStatus ?? displayedOrder.payment?.status ?? 'pending',
                              ).toLowerCase();
                              const isCashMethod = ['cash', 'pay_at_table'].includes(
                                String(displayedOrder.payment?.method ?? '').toLowerCase(),
                              );
                              if (rawStatus === 'paid' || rawStatus === 'succeeded') {
                                return (
                                  <span className="text-[11px] font-bold text-emerald-700">
                                    Payment Successful · Digital Receipt ready
                                  </span>
                                );
                              }
                              if (rawStatus === 'pending' && isCashMethod) {
                                return (
                                  <span className="text-[11px] font-bold text-amber-800">
                                    Please Pay at the Counter
                                  </span>
                                );
                              }
                              if (rawStatus === 'failed') {
                                return (
                                  <span className="text-[11px] font-bold text-[#DC2626]">
                                    Payment Failed · Retry in Receipt
                                  </span>
                                );
                              }
                              if (rawStatus === 'refunded') {
                                return (
                                  <span className="text-[11px] font-bold text-slate-700">
                                    Payment Refunded
                                  </span>
                                );
                              }
                              return (
                                <span className="text-[11px] text-amber-800 font-semibold">
                                  Payment Pending · Complete payment in Receipt
                                </span>
                              );
                            })()}
                            <button
                              type="button"
                              onClick={() => openReceiptForOrder(displayedOrder)}
                              className="px-3.5 py-1.5 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              View Receipt / PDF
                            </button>
                          </div>
                        )}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500">Enter your SR order code or sign in to follow active orders.</p>
                  )}
                </div>

                <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
                  <h3 className="font-display font-bold text-lg text-[#111111]">Reservation Status &amp; Guest Reviews</h3>
                  <form onSubmit={handleTrackReservation} className="flex gap-2">
                    <input
                      type="text"
                      value={resLookupInput}
                      onChange={(e) => setResLookupInput(e.target.value.toUpperCase())}
                      placeholder="Booking Code (e.g. RES-501)"
                      className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-mono uppercase focus:outline-none focus:border-[#EA580C]"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2.5 rounded-xl bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer"
                    >
                      Lookup
                    </button>
                  </form>

                  {(resLookupResult || latestReservation || reservations[0]) && (() => {
                    const target = resLookupResult || latestReservation || reservations[0];
                    return (
                      <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 text-xs space-y-1">
                        <div className="flex justify-between font-bold">
                          <span className="font-mono">{target.reservationCode}</span>
                          <span className="uppercase text-[#EA580C]">{target.status}</span>
                        </div>
                        <p className="text-gray-600">
                          {target.customerName} · {target.tableNumber} · {target.reservationDate} at{' '}
                          {target.reservationTime}
                        </p>
                      </div>
                    );
                  })()}

                  <div className="pt-3 border-t border-gray-200 space-y-3">
                    {reviews.slice(0, 3).map((rev) => (
                      <div key={rev.id} className="text-xs space-y-1">
                        <div className="flex items-center justify-between font-bold">
                          <span className="text-[#111111]">{rev.customerName}</span>
                          <span className="inline-flex items-center gap-1 text-[#EA580C]">
                            <Star className="w-3 h-3 fill-[#EA580C]" /> {rev.rating}.0
                          </span>
                        </div>
                        <p className="text-gray-600">{rev.comment}</p>
                      </div>
                    ))}
                    <form onSubmit={handleSubmitReview} className="flex flex-wrap gap-2 pt-2">
                      <input
                        type="text"
                        required
                        value={revName}
                        onChange={(e) => setRevName(e.target.value)}
                        placeholder="Your name"
                        className="px-3 py-2 rounded-lg border border-gray-200 text-xs w-32 focus:outline-none focus:border-[#EA580C]"
                      />
                      <select
                        value={revRating}
                        onChange={(e) => setRevRating(Number(e.target.value))}
                        className="px-2 py-2 rounded-lg border border-gray-200 text-xs bg-white"
                      >
                        <option value={5}>5★</option>
                        <option value={4}>4★</option>
                        <option value={3}>3★</option>
                      </select>
                      <input
                        type="text"
                        required
                        value={revComment}
                        onChange={(e) => setRevComment(e.target.value)}
                        placeholder="Share your dining experience..."
                        className="flex-1 min-w-[160px] px-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none focus:border-[#EA580C]"
                      />
                      <button
                        type="submit"
                        disabled={revSubmitting}
                        className="px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer"
                      >
                        Post Review
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            )}

            {accountTab === 'history' && (
              <div className="bg-white border border-gray-200 rounded-2xl p-6">
                {!user ? (
                  <div className="text-center py-8 space-y-3">
                    <p className="text-sm text-gray-600">Sign in with Google or email to view your orders &amp; bookings.</p>
                    <div className="flex flex-wrap justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => loginWithGoogle().catch(() => {})}
                        className="px-5 py-2.5 rounded-xl border-2 border-gray-200 hover:border-[#EA580C] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                      >
                        Continue with Google
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthModalOpen(true)}
                        className="px-5 py-2.5 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer"
                      >
                        Email Sign In
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                    <div className="space-y-2.5">
                      <h4 className="font-display font-bold text-base text-[#111111]">Your Orders</h4>
                      {orders.length === 0 ? (
                        <p className="text-gray-500">No orders placed yet.</p>
                      ) : (
                        orders.map((o) => {
                          const pStatus = getPaymentStatusMeta(o.invoice?.paymentStatus ?? o.payment?.status);
                          return (
                            <div key={o.id} className="p-3.5 rounded-xl border border-gray-200 flex flex-wrap justify-between items-center gap-2">
                              <div>
                                <div className="flex items-center gap-2">
                                  <strong className="font-mono text-[#111111]">{o.orderCode}</strong>
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${pStatus.badgeClass}`}>
                                    {pStatus.label}
                                  </span>
                                </div>
                                <p className="text-gray-500 mt-0.5">
                                  {o.items.length} items · Kitchen: {o.status} · {formatPaymentMethodLabel(o.payment?.method)}
                                </p>
                              </div>
                              <div className="flex items-center gap-2.5">
                                <span className="font-mono font-bold text-[#EA580C] tabular-nums">
                                  ₹{o.totalAmount.toFixed(2)}
                                </span>
                                {o.invoice?.invoiceNumber && (
                                  <button
                                    type="button"
                                    onClick={() => openReceiptForOrder(o)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                                  >
                                    <FileText className="w-3 h-3" />
                                    Receipt
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                    <div className="space-y-2.5">
                      <h4 className="font-display font-bold text-base text-[#111111]">Table Reservations</h4>
                      {reservations.length === 0 ? (
                        <p className="text-gray-500">No reservations found.</p>
                      ) : (
                        reservations.map((r) => (
                          <div key={r.id} className="p-3.5 rounded-xl border border-gray-200 flex justify-between items-center">
                            <div>
                              <strong className="font-mono text-[#111111]">{r.reservationCode}</strong>
                              <p className="text-gray-500">
                                {r.tableNumber} · {r.reservationDate} {r.reservationTime}
                              </p>
                            </div>
                            <span className="uppercase font-bold text-[#EA580C]">{r.status}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {accountTab === 'profile' && (
              <div className="bg-white border border-gray-200 rounded-2xl p-6 max-w-lg">
                {!user ? (
                  <div className="space-y-3">
                    <p className="text-sm text-gray-600">Sign in with Google or email to save your delivery details.</p>
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() => loginWithGoogle().catch(() => {})}
                        className="px-4 py-2.5 rounded-xl border-2 border-gray-200 hover:border-[#EA580C] text-xs font-bold cursor-pointer"
                      >
                        Continue with Google
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthModalOpen(true)}
                        className="px-4 py-2.5 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer"
                      >
                        Sign In / Register
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
                    <div className="flex justify-between items-center pb-3 border-b border-gray-200">
                      <div>
                        <span className="font-bold text-[#111111]">{user.email}</span>
                        <span className="ml-2 px-2 py-0.5 rounded bg-orange-50 text-[#EA580C] font-bold uppercase text-[10px]">
                          {user.role}
                        </span>
                      </div>
                      <button type="button" onClick={logout} className="text-[#DC2626] font-bold underline cursor-pointer">
                        Sign out
                      </button>
                    </div>
                    <input
                      type="text"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      placeholder="Full name"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:border-[#EA580C]"
                    />
                    <input
                      type="tel"
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      placeholder="Phone number"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:border-[#EA580C]"
                    />
                    <input
                      type="text"
                      value={profileAddress}
                      onChange={(e) => setProfileAddress(e.target.value)}
                      placeholder="Shirpur address"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:border-[#EA580C]"
                    />
                    <button
                      type="submit"
                      disabled={profileSaving}
                      className="px-5 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white font-bold cursor-pointer"
                    >
                      {profileSaving ? 'Saving...' : 'Save Profile'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </section>

        {/* About Us & Shirpur Contact Section */}
        <section id="story" className="bg-white border-t border-gray-200 py-14">
          <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-gray-200 aspect-[16/10] bg-gray-100">
              <img src={EXPERIENCE_IMAGE} alt="Sunflower Restaurant Tandoori Platter" className="w-full h-full object-cover" />
            </div>
            <div id="contact" className="lg:col-span-6 space-y-5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#EA580C]">About Sunflower Restaurant · Shirpur</p>
              <h2 className="font-display text-3xl font-extrabold text-[#111111]">
                Wood-fired craft meets modern hospitality.
              </h2>
              <p className="text-sm text-gray-600 leading-relaxed">
                {settings?.aboutText ||
                  'Hand-ground Khandeshi spices, live charcoal tandoor, and slow-simmered family recipes served fresh in Shirpur, Dhule.'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 text-xs">
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-1">
                  <p className="font-bold text-[#111111] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#EA580C]" /> Address
                  </p>
                  <p className="text-gray-600">{settings?.address || 'Main Road, Karvand Naka, Shirpur, Dhule'}</p>
                </div>
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-1">
                  <p className="font-bold text-[#111111] flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-[#EA580C]" /> Contact
                  </p>
                  <p className="text-gray-600">{settings?.phone || '+91 98234 56789'}</p>
                  <p className="text-gray-600">{settings?.email || 'hello@sunflowerrestaurant.in'}</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Mobile Sticky Cart Bar */}
      {cartCount > 0 && (
        <div className="lg:hidden sticky bottom-0 z-30 bg-[#111111] text-white px-4 py-3 flex items-center justify-between gap-4 border-t border-white/10">
          <div className="text-xs tabular-nums">
            <strong className="text-sm">{cartCount} items</strong> ·{' '}
            <strong className="text-[#EA580C]">₹{cartSubtotal}</strong>
            {qrTableBanner && <span className="block text-[11px] text-gray-400">{qrTableBanner.tableNumber}</span>}
          </div>
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="px-5 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer"
          >
            Review Order
          </button>
        </div>
      )}

      {/* Dark Footer */}
      <footer className="bg-[#111111] text-white border-t border-white/10 py-8">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-4 text-xs text-gray-400">
          <BrandLockup dark />
          <span>© 2026 SUNFLOWER RESTAURANT · SHIRPUR, DHULE, MAHARASHTRA</span>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => setView('mobile')} className="hover:text-[#EA580C] cursor-pointer">
              Mobile App
            </button>
            <button type="button" onClick={() => setView('kitchen')} className="hover:text-[#EA580C] cursor-pointer">
              Kitchen Display
            </button>
            <button type="button" onClick={() => setView('manager')} className="hover:text-[#EA580C] cursor-pointer">
              Owner / Manager
            </button>
          </div>
        </div>
      </footer>

      {/* Toast-Style Dish Customization Modal */}
      {detailDish && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-gray-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="aspect-[16/10] w-full bg-gray-100 relative shrink-0">
              <DishImage src={detailDish.imageUrl} alt={detailDish.name} categoryLabel={detailDish.categoryName} />
              <button
                type="button"
                onClick={() => setDetailDish(null)}
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white text-[#111111] flex items-center justify-center shadow-md cursor-pointer"
                aria-label="Close dish details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              <div>
                <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider font-bold">
                  <span className="text-gray-500">{detailDish.categoryName}</span>
                  <span>·</span>
                  <span className={detailDish.isVeg ? 'text-emerald-700' : 'text-[#DC2626]'}>
                    {detailDish.isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
                  </span>
                </div>
                <h3 className="font-display text-2xl font-extrabold text-[#111111] mt-1">{detailDish.name}</h3>
                <p className="text-sm text-gray-600 mt-1.5 leading-relaxed">{detailDish.description}</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#111111] mb-2">Spice Level Preference</label>
                <div className="grid grid-cols-3 gap-2">
                  {['Mild', 'Medium', 'Spicy'].map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setModalSpice(sp)}
                      className={`py-2 rounded-lg text-xs font-bold border cursor-pointer ${
                        modalSpice === sp
                          ? 'bg-[#111111] text-white border-[#111111]'
                          : 'bg-white text-gray-700 border-gray-200 hover:border-[#EA580C]'
                      }`}
                    >
                      {sp}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#111111] mb-1.5">Special Instructions</label>
                <textarea
                  rows={2}
                  value={modalNotes}
                  onChange={(e) => setModalNotes(e.target.value)}
                  placeholder="No onions, extra butter, pack chutney separately..."
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-gray-200 focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              <div className="flex items-center justify-between gap-4 pt-3 border-t border-gray-200">
                <div className="inline-flex items-center gap-2 border border-gray-200 rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                    className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-6 text-center font-mono font-bold text-sm tabular-nums">{modalQty}</span>
                  <button
                    type="button"
                    onClick={() => setModalQty((q) => q + 1)}
                    className="w-8 h-8 rounded-lg bg-[#111111] text-white flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!detailDish.isAvailable}
                  onClick={() => {
                    addToCart(detailDish, modalQty, { spiceLevel: modalSpice, notes: modalNotes.trim() });
                    setDetailDish(null);
                  }}
                  className="flex-1 py-3 px-5 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-sm font-bold cursor-pointer disabled:opacity-50 tabular-nums"
                >
                  {detailDish.isAvailable
                    ? `Add to Order · ₹${
                        (detailDish.discountPercent > 0
                          ? Math.round(detailDish.price * (1 - detailDish.discountPercent / 100))
                          : detailDish.price) * modalQty
                      }`
                    : 'Currently Unavailable'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* QR Table Ordering Modal (All 20 Tables: Table 1 – Table 20) */}
      {qrModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="w-full max-w-4xl bg-white rounded-2xl border border-gray-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 bg-[#111111] text-white">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5 text-[#EA580C]" />
                <h3 className="font-display font-bold text-lg">QR Code Table Ordering (Table 1 – Table 20)</h3>
              </div>
              <button
                type="button"
                onClick={() => setQrModalOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              {tables.map((t) => (
                <div
                  key={t.id}
                  className={`p-3.5 rounded-xl border text-center space-y-2 ${
                    selectedTableId === t.id ? 'border-[#EA580C] bg-orange-50/50' : 'border-gray-200 bg-white'
                  }`}
                >
                  {t.qrCodeDataUrl && (
                    <img
                      src={t.qrCodeDataUrl}
                      alt={`QR ${t.tableNumber}`}
                      className="w-24 h-24 mx-auto border border-gray-100 rounded-lg"
                    />
                  )}
                  <div>
                    <p className="font-display font-bold text-sm text-[#111111]">{t.tableNumber}</p>
                    <p className="text-[11px] text-gray-500">
                      {t.zone} · {t.capacity} seats
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTableId(t.id);
                      setOrderMode('qr_table');
                      setQrModalOpen(false);
                      pushToast('success', `${t.tableNumber} activated!`);
                    }}
                    className="w-full py-2 px-3 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Order at {t.tableNumber}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
