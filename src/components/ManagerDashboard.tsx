import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  Crown,
  Download,
  Edit3,
  Eye,
  FileText,
  Image as ImageIcon,
  Lock,
  Mail,
  Menu as MenuIcon,
  Phone,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
  Upload,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import {
  DEFAULT_MANAGER_PERMISSIONS,
  type AnalyticsResponse,
  type BillingOverviewResponse,
  type FoodCategory,
  type InvoiceRecord,
  type ManagerPermissions,
  type MenuItem,
  type Order,
  type PaymentGatewayDiagnostics,
  type Reservation,
  type RestaurantTable,
  type UserProfile,
  type UserRole,
} from '../types.ts';
import { BrandLockup, DEFAULT_BRAND_LOGO_URL, DishImage } from './BrandLogo.tsx';
import {
  formatPaymentMethodLabel,
  getPaymentStatusMeta,
  printPdfBlobInIframe,
  triggerBlobDownload,
} from '../lib/paymentUi.ts';

type AdminSection =
  | 'overview'
  | 'billing'
  | 'orders'
  | 'reservations'
  | 'menu'
  | 'categories'
  | 'tables'
  | 'customers'
  | 'offers'
  | 'settings';

const PERMISSION_LABELS: Array<{ key: keyof ManagerPermissions; label: string; hint: string }> = [
  { key: 'canEditMenu', label: 'Edit Menu & Prices', hint: 'Add, edit, delete dishes, upload food images, and toggle availability' },
  { key: 'canEditCategories', label: 'Manage Categories', hint: 'Create, rename, and delete menu categories' },
  { key: 'canManageOrders', label: 'Manage Orders', hint: 'View all orders and move order stages' },
  { key: 'canManageReservations', label: 'Manage Reservations', hint: 'Accept or reject table bookings' },
  { key: 'canManageTables', label: 'Manage Tables & QR', hint: 'Update table statuses, capacity, and QR codes' },
  { key: 'canViewReports', label: 'View Reports & Revenue', hint: 'Access sales totals and daily/weekly/monthly charts' },
  { key: 'canManageOffers', label: 'Manage Promo Offers', hint: 'Create or remove discount promo codes' },
  { key: 'canEditSettings', label: 'Edit Branding & Settings', hint: 'Update restaurant info, logo, cover banner, and GST' },
];

export const ManagerDashboard: React.FC = () => {
  const {
    setView,
    user,
    hasManagerAccount,
    setAuthModalOpen,
    logout,
    can,
    categories,
    menuItems,
    tables,
    offers,
    settings,
    orders,
    reservations,
    billingVersion,
    openReceiptForOrder,
    openReceiptByInvoice,
    apiFetch,
    refreshBootstrap,
    refreshPaymentConfig,
    refreshUserActivity,
    pushToast,
  } = useApp();

  const [section, setSection] = useState<AdminSection>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Analytics
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  // Billing & Payments state
  const [billingData, setBillingData] = useState<BillingOverviewResponse | null>(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingSearch, setBillingSearch] = useState('');
  const [billingMethod, setBillingMethod] = useState('all');
  const [billingStatus, setBillingStatus] = useState('all');
  const [billingDateFrom, setBillingDateFrom] = useState('');
  const [billingDateTo, setBillingDateTo] = useState('');
  const [billingPeriod, setBillingPeriod] = useState<'' | 'daily' | 'weekly' | 'monthly'>('');
  const [billingSubTab, setBillingSubTab] = useState<'invoices' | 'transactions' | 'refunds'>('invoices');
  const [confirmingCashId, setConfirmingCashId] = useState<number | null>(null);
  const [refundTarget, setRefundTarget] = useState<InvoiceRecord | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);

  // Orders filter
  const [orderFilter, setOrderFilter] = useState('all');

  // Reservations filter, note & detail modal
  const [resFilter, setResFilter] = useState('all');
  const [resNoteInput, setResNoteInput] = useState<Record<number, string>>({});
  const [selectedReservationId, setSelectedReservationId] = useState<number | null>(null);

  // Menu search + edit modal
  const [menuSearch, setMenuSearch] = useState('');
  const [menuCatFilter, setMenuCatFilter] = useState<number | 'all'>('all');
  const [editingDish, setEditingDish] = useState<Partial<MenuItem> | null>(null);
  const [dishSaving, setDishSaving] = useState(false);
  const [dishUploading, setDishUploading] = useState(false);

  // Category Form & Edit Modal
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [editingCategory, setEditingCategory] = useState<Partial<FoodCategory> | null>(null);
  const [catSaving, setCatSaving] = useState(false);

  // Tables Form & Filter
  const [tableStatusFilter, setTableStatusFilter] = useState<'all' | 'available' | 'reserved' | 'occupied'>('all');
  const [tableNumber, setTableNumber] = useState('');
  const [tableCap, setTableCap] = useState(4);
  const [tableZone, setTableZone] = useState('Main Dining Hall');
  const [editingTable, setEditingTable] = useState<RestaurantTable | null>(null);

  // Users / Staff / Owner Permission Controls
  const [staffUsers, setStaffUsers] = useState<UserProfile[]>([]);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<UserRole>('kitchen');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newStaffPerms, setNewStaffPerms] = useState<ManagerPermissions>(DEFAULT_MANAGER_PERMISSIONS);
  const [permDrafts, setPermDrafts] = useState<Record<number, ManagerPermissions>>({});
  const [expandedUserId, setExpandedUserId] = useState<number | null>(null);

  // Offers
  const [offerCode, setOfferCode] = useState('');
  const [offerTitle, setOfferTitle] = useState('');
  const [offerDesc, setOfferDesc] = useState('');
  const [offerPercent, setOfferPercent] = useState(15);
  const [offerMin, setOfferMin] = useState(500);

  // Restaurant Settings & Branding Form
  const [setRestName, setSetRestName] = useState(settings?.restaurantName ?? 'Sunflower Restaurant');
  const [setTagline, setSetTagline] = useState(settings?.tagline ?? '');
  const [setAboutText, setSetAboutText] = useState(settings?.aboutText ?? '');
  const [setLogoUrl, setSetLogoUrl] = useState(settings?.logoUrl ?? '');
  const [setHeroBannerUrl, setSetHeroBannerUrl] = useState(settings?.heroBannerUrl ?? '');
  const [setAddress, setSetAddress] = useState(settings?.address ?? '');
  const [setPhone, setSetPhone] = useState(settings?.phone ?? '');
  const [setEmail, setSetEmail] = useState(settings?.email ?? '');
  const [setHours, setSetHours] = useState(settings?.openingHours ?? '');
  const [setTax, setSetTax] = useState(settings?.taxPercent ?? 5);
  const [setAccepting, setSetAccepting] = useState(settings?.acceptingOrders ?? true);
  const [defaultPermsDraft, setDefaultPermsDraft] = useState<ManagerPermissions>(DEFAULT_MANAGER_PERMISSIONS);
  const [logoUploading, setLogoUploading] = useState(false);
  const [bannerUploading, setBannerUploading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);

  // Payment Gateway Settings (Owner)
  const [gatewayDiag, setGatewayDiag] = useState<PaymentGatewayDiagnostics | null>(null);
  const [gatewayLoading, setGatewayLoading] = useState(false);
  const [gatewayKeyIdInput, setGatewayKeyIdInput] = useState('');
  const [gatewayKeySecretInput, setGatewayKeySecretInput] = useState('');
  const [gatewayWebhookSecretInput, setGatewayWebhookSecretInput] = useState('');
  const [gatewaySaving, setGatewaySaving] = useState(false);
  const [gatewayTesting, setGatewayTesting] = useState(false);
  const [gatewayTestResult, setGatewayTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [gatewaySaveError, setGatewaySaveError] = useState('');
  const [exportingZip, setExportingZip] = useState(false);

  const isOwner = user?.role === 'owner';
  const isAuthorized = Boolean(user && (user.role === 'owner' || user.role === 'manager'));

  useEffect(() => {
    if (settings) {
      setSetRestName(settings.restaurantName);
      setSetTagline(settings.tagline);
      setSetAboutText(settings.aboutText ?? '');
      setSetLogoUrl(settings.logoUrl ?? '');
      setSetHeroBannerUrl(settings.heroBannerUrl ?? '');
      setSetAddress(settings.address);
      setSetPhone(settings.phone);
      setSetEmail(settings.email);
      setSetHours(settings.openingHours);
      setSetTax(settings.taxPercent);
      setSetAccepting(settings.acceptingOrders);
      if (settings.defaultManagerPermissions) {
        try {
          const parsed = JSON.parse(settings.defaultManagerPermissions) as Partial<ManagerPermissions>;
          setDefaultPermsDraft({ ...DEFAULT_MANAGER_PERMISSIONS, ...parsed });
        } catch {
          setDefaultPermsDraft(DEFAULT_MANAGER_PERMISSIONS);
        }
      }
    }
  }, [settings]);

  const loadAnalytics = useCallback(async () => {
    if (!isAuthorized || !can('canViewReports')) return;
    setLoadingAnalytics(true);
    try {
      const res = await apiFetch(`/api/admin/analytics?period=${period}`);
      if (res.ok) {
        setAnalytics(await res.json());
      }
    } catch (err) {
      console.error('Analytics load error:', err);
    } finally {
      setLoadingAnalytics(false);
    }
  }, [apiFetch, can, isAuthorized, period]);

  const loadUsers = useCallback(async () => {
    if (!isAuthorized) return;
    const res = await apiFetch('/api/admin/users');
    if (res.ok) {
      const d = await res.json();
      const loaded: UserProfile[] = d.users ?? [];
      setStaffUsers(loaded);
      const drafts: Record<number, ManagerPermissions> = {};
      for (const u of loaded) {
        if (u.role === 'manager') {
          drafts[u.id] = u.permissions ?? DEFAULT_MANAGER_PERMISSIONS;
        }
      }
      setPermDrafts(drafts);
    }
  }, [apiFetch, isAuthorized]);

  const buildBillingQueryString = useCallback(() => {
    const params = new URLSearchParams();
    if (billingSearch.trim()) params.set('search', billingSearch.trim());
    if (billingMethod !== 'all') params.set('method', billingMethod);
    if (billingStatus !== 'all') params.set('status', billingStatus);
    if (billingDateFrom) params.set('dateFrom', billingDateFrom);
    if (billingDateTo) params.set('dateTo', billingDateTo);
    if (billingPeriod) params.set('period', billingPeriod);
    return params.toString();
  }, [billingSearch, billingMethod, billingStatus, billingDateFrom, billingDateTo, billingPeriod]);

  const loadBilling = useCallback(async () => {
    if (!isAuthorized || (!can('canViewReports') && !can('canManageOrders'))) return;
    setBillingLoading(true);
    try {
      const qs = buildBillingQueryString();
      const res = await apiFetch(`/api/admin/billing${qs ? `?${qs}` : ''}`, { cache: 'no-store' });
      if (res.ok) {
        setBillingData(await res.json());
      }
    } catch (err) {
      console.error('Billing overview load error:', err);
    } finally {
      setBillingLoading(false);
    }
  }, [apiFetch, buildBillingQueryString, can, isAuthorized]);

  const loadPaymentGatewayDiagnostics = useCallback(async () => {
    if (!isOwner) return;
    setGatewayLoading(true);
    setGatewaySaveError('');
    try {
      const res = await apiFetch('/api/admin/payment-gateway', { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setGatewayDiag(d.diagnostics ?? null);
      } else {
        setGatewaySaveError(d.error || 'Could not load payment gateway diagnostics.');
      }
    } catch (err) {
      console.error('Payment gateway diagnostics error:', err);
      setGatewaySaveError(err instanceof Error ? err.message : 'Failed to load payment gateway status.');
    } finally {
      setGatewayLoading(false);
    }
  }, [apiFetch, isOwner]);

  useEffect(() => {
    if (isAuthorized) {
      loadAnalytics();
      loadUsers();
    }
  }, [isAuthorized, loadAnalytics, loadUsers, orders.length, reservations.length]);

  useEffect(() => {
    if (isAuthorized && (section === 'billing' || billingVersion > 0)) {
      loadBilling();
    }
  }, [isAuthorized, section, billingVersion, loadBilling]);

  useEffect(() => {
    if (isOwner && (section === 'settings' || section === 'billing')) {
      loadPaymentGatewayDiagnostics();
    }
  }, [isOwner, section, loadPaymentGatewayDiagnostics]);

  const navItems = useMemo(() => {
    const all: Array<{
      id: AdminSection;
      label: string;
      icon: React.FC<{ className?: string }>;
      badge?: number;
      visible: boolean;
    }> = [
      { id: 'overview', label: 'Overview & Reports', icon: BarChart3, visible: can('canViewReports') },
      {
        id: 'billing',
        label: 'Billing & Payments',
        icon: CreditCard,
        visible: can('canViewReports') || can('canManageOrders'),
      },
      {
        id: 'orders',
        label: 'Order Management',
        icon: ShoppingBag,
        badge: analytics?.summary.activeOrders,
        visible: can('canManageOrders'),
      },
      {
        id: 'reservations',
        label: 'Reservations',
        icon: Calendar,
        badge: reservations.filter((r) => r.status === 'pending').length,
        visible: can('canManageReservations'),
      },
      { id: 'menu', label: 'Menu Items', icon: UtensilsCrossed, visible: can('canEditMenu') },
      { id: 'categories', label: 'Food Categories', icon: Tag, visible: can('canEditCategories') },
      { id: 'tables', label: 'Tables & QR (1–20)', icon: QrCode, visible: can('canManageTables') },
      {
        id: 'customers',
        label: isOwner ? 'Staff, Permissions & Guests' : 'Customers & Staff',
        icon: Users,
        visible: isAuthorized,
      },
      { id: 'offers', label: 'Special Offers', icon: Tag, visible: can('canManageOffers') },
      {
        id: 'settings',
        label: 'Branding & Settings',
        icon: SettingsIcon,
        visible: isOwner || can('canEditSettings'),
      },
    ];
    return all.filter((i) => i.visible);
  }, [analytics?.summary.activeOrders, can, isAuthorized, isOwner, reservations]);

  useEffect(() => {
    if (navItems.length > 0 && !navItems.some((n) => n.id === section)) {
      setSection(navItems[0].id);
    }
  }, [navItems, section]);

  const filteredMenuItems = useMemo(() => {
    return menuItems.filter((item) => {
      if (menuCatFilter !== 'all' && item.categoryId !== menuCatFilter) return false;
      if (menuSearch.trim()) {
        const q = menuSearch.toLowerCase();
        return item.name.toLowerCase().includes(q) || item.description.toLowerCase().includes(q);
      }
      return true;
    });
  }, [menuCatFilter, menuItems, menuSearch]);

  const filteredTables = useMemo(() => {
    if (tableStatusFilter === 'all') return tables;
    return tables.filter((t) => t.status === tableStatusFilter);
  }, [tableStatusFilter, tables]);

  const selectedReservation = useMemo(
    () => reservations.find((r) => r.id === selectedReservationId) ?? null,
    [reservations, selectedReservationId],
  );

  const normalizePhoneLast10 = (phone: string | null | undefined) => {
    const digits = String(phone ?? '').replace(/\D/g, '');
    return digits.length >= 7 ? digits.slice(-10) : '';
  };

  const doesOrderMatchReservation = useCallback((order: Order, resv: Reservation) => {
    if (order.userId && resv.userId && order.userId === resv.userId) return true;
    const oPhone = normalizePhoneLast10(order.customerPhone);
    const rPhone = normalizePhoneLast10(resv.customerPhone);
    if (oPhone && rPhone) return oPhone === rPhone;
    const oName = String(order.customerName ?? '').trim().toLowerCase();
    const rName = String(resv.customerName ?? '').trim().toLowerCase();
    return Boolean(oName && rName && oName === rName);
  }, []);

  const getOrdersForReservation = useCallback(
    (resv: Reservation): Order[] => {
      const merged = new Map<number, Order>();
      for (const o of resv.customerOrders ?? []) {
        merged.set(o.id, o);
      }
      for (const o of orders) {
        if (doesOrderMatchReservation(o, resv)) {
          merged.set(o.id, o);
        }
      }
      return Array.from(merged.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    },
    [doesOrderMatchReservation, orders],
  );

  const summarizeOrderedDishes = useCallback((matchedOrders: Order[]) => {
    const tally = new Map<string, { itemName: string; quantity: number; lineTotal: number }>();
    const activeOrders = matchedOrders.filter((o) => o.status !== 'cancelled');
    const source = activeOrders.length > 0 ? activeOrders : matchedOrders;
    for (const order of source) {
      for (const item of order.items ?? []) {
        const existing = tally.get(item.itemName);
        if (existing) {
          existing.quantity += item.quantity;
          existing.lineTotal += item.lineTotal;
        } else {
          tally.set(item.itemName, {
            itemName: item.itemName,
            quantity: item.quantity,
            lineTotal: item.lineTotal,
          });
        }
      }
    }
    return Array.from(tally.values());
  }, []);

  if (!isAuthorized || !user) {
    return (
      <div className="min-h-screen bg-[#F7F7F8] text-[#111111] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-[#E5E7EB] rounded-2xl p-8 text-center space-y-5 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF7ED] border border-[#EA580C]/30 text-[#EA580C] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display font-bold text-2xl">Owner &amp; Manager Dashboard</h1>
            <p className="text-sm text-[#6B7280]">
              {user
                ? `Signed in as ${user.name} (${user.role}). Owner or Manager access is required.`
                : hasManagerAccount
                  ? 'Sign in with an Owner or Manager account (or Google Owner account) to manage Sunflower Restaurant.'
                  : 'No Owner account has been claimed yet. Open Sign In to set up the initial Owner account.'}
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full min-h-[44px] rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-sm font-bold cursor-pointer transition-colors"
            >
              {user ? 'Switch Account' : 'Sign In / Owner Setup'}
            </button>
            <button
              type="button"
              onClick={() => setView('customer')}
              className="w-full min-h-[44px] rounded-xl bg-white border border-[#E5E7EB] hover:border-[#111111] text-[#111111] text-sm font-semibold cursor-pointer"
            >
              Back to Customer Website
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Image Upload Helper (Cloudinary / Server fallback)
  const uploadImageToServer = async (file: File, folder: string): Promise<string | null> => {
    if (!file.type.startsWith('image/')) {
      pushToast('error', 'Please select a valid image file (PNG, JPG, WebP, SVG).');
      return null;
    }
    if (file.size > 3 * 1024 * 1024) {
      pushToast('error', 'Image must be smaller than 3 MB.');
      return null;
    }

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.readAsDataURL(file);
    });

    if (!dataUrl) return null;

    const res = await apiFetch('/api/admin/upload-image', {
      method: 'POST',
      body: JSON.stringify({ dataUrl, folder }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Image upload failed.');
    }
    return data.url as string;
  };

  // Action Handlers
  const handleReservationDecision = async (id: number, status: 'accepted' | 'rejected') => {
    const res = await apiFetch(`/api/reservations/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, managerNote: resNoteInput[id] || '' }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast('error', data.error || 'Failed to update reservation.');
      return;
    }
    await Promise.all([refreshUserActivity(), refreshBootstrap(), loadAnalytics()]);
    pushToast('success', `Reservation ${data.reservation.reservationCode} marked ${status}.`);
  };

  const handleOrderStatus = async (id: number, status: string) => {
    const res = await apiFetch(`/api/orders/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      pushToast('error', data.error || 'Failed to update order status.');
      return;
    }
    await Promise.all([refreshUserActivity(), loadAnalytics()]);
    pushToast('success', `Order moved to ${status}.`);
  };

  const handleConfirmCashPayment = async (paymentId: number, invoiceNumber: string) => {
    setConfirmingCashId(paymentId);
    try {
      const res = await apiFetch(`/api/admin/payments/${paymentId}/confirm-cash`, {
        method: 'PATCH',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not confirm payment.');
      await Promise.all([loadBilling(), refreshUserActivity(), loadAnalytics()]);
      pushToast('success', `Payment confirmed for ${invoiceNumber} (${data.transactionRef}).`);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Cash confirmation failed.');
    } finally {
      setConfirmingCashId(null);
    }
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget?.paymentId) return;
    setRefundBusy(true);
    try {
      const res = await apiFetch('/api/admin/billing/refund', {
        method: 'POST',
        body: JSON.stringify({
          paymentId: refundTarget.paymentId,
          amount: Number(refundAmount || refundTarget.totalAmount),
          reason: refundReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Refund failed.');
      pushToast('success', `Refund ${data.refund.refundCode} processed for ${refundTarget.invoiceNumber}.`);
      setRefundTarget(null);
      setRefundAmount('');
      setRefundReason('');
      await Promise.all([loadBilling(), refreshUserActivity(), loadAnalytics()]);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Refund processing failed.');
    } finally {
      setRefundBusy(false);
    }
  };

  const handleAdminPdfAction = async (invoiceNumber: string, mode: 'download' | 'print') => {
    try {
      const res = await apiFetch(
        `/api/invoices/${encodeURIComponent(invoiceNumber)}/pdf${mode === 'download' ? '?download=1' : ''}`,
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Could not generate invoice PDF.');
      }
      const blob = await res.blob();
      if (mode === 'download') {
        triggerBlobDownload(blob, `${invoiceNumber}.pdf`);
        pushToast('success', `Downloaded ${invoiceNumber}.pdf`);
      } else {
        printPdfBlobInIframe(blob);
      }
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'PDF action failed.');
    }
  };

  const handleExportBillingReport = async (format: 'csv' | 'pdf') => {
    try {
      const qs = buildBillingQueryString();
      const res = await apiFetch(`/api/admin/billing/export/${format}${qs ? `?${qs}` : ''}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || `Failed to export ${format.toUpperCase()} report.`);
      }
      const blob = await res.blob();
      const ext = format === 'csv' ? 'csv' : 'pdf';
      const label = billingPeriod ? `-${billingPeriod}` : '';
      triggerBlobDownload(blob, `sunflower-billing-report${label}.${ext}`);
      pushToast('success', `Billing ${format.toUpperCase()} report downloaded.`);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Report export failed.');
    }
  };

  const handleDishImageFileUpload = async (file: File) => {
    setDishUploading(true);
    try {
      const url = await uploadImageToServer(file, 'menu');
      if (url) {
        setEditingDish((prev) => ({ ...(prev ?? {}), imageUrl: url }));
        pushToast('success', 'Dish cover image uploaded.');
      }
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Dish image upload failed.');
    } finally {
      setDishUploading(false);
    }
  };

  const handleSaveDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDish) return;
    setDishSaving(true);
    try {
      const isEdit = Boolean(editingDish.id);
      const res = await apiFetch(isEdit ? `/api/admin/menu/${editingDish.id}` : '/api/admin/menu', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          categoryId: editingDish.categoryId || categories[0]?.id,
          name: editingDish.name || '',
          description: editingDish.description || '',
          price: Number(editingDish.price || 0),
          imageUrl: editingDish.imageUrl || '',
          isVeg: editingDish.isVeg ?? true,
          spiceLevel: editingDish.spiceLevel || 'Medium',
          isAvailable: editingDish.isAvailable ?? true,
          isFeatured: editingDish.isFeatured ?? false,
          isSpecialOffer: editingDish.isSpecialOffer ?? false,
          offerLabel: editingDish.offerLabel || '',
          discountPercent: Number(editingDish.discountPercent || 0),
          prepTimeMinutes: Number(editingDish.prepTimeMinutes || 18),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save dish.');
      setEditingDish(null);
      await refreshBootstrap();
      pushToast('success', isEdit ? 'Menu item updated.' : 'New dish added to menu!');
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setDishSaving(false);
    }
  };

  const handleToggleAvailability = async (item: MenuItem) => {
    const res = await apiFetch(`/api/admin/menu/${item.id}/availability`, {
      method: 'PATCH',
      body: JSON.stringify({ isAvailable: !item.isAvailable }),
    });
    if (res.ok) {
      await refreshBootstrap();
      pushToast('info', `${item.name} marked ${!item.isAvailable ? 'Available' : 'Unavailable'}.`);
    } else {
      const data = await res.json().catch(() => ({}));
      pushToast('error', data.error || 'Could not update availability.');
    }
  };

  const handleDeleteDish = async (id: number) => {
    const res = await apiFetch(`/api/admin/menu/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await refreshBootstrap();
      pushToast('info', 'Menu item deleted.');
    } else {
      const data = await res.json().catch(() => ({}));
      pushToast('error', data.error || 'Delete failed.');
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify({ name: catName.trim(), description: catDesc.trim(), sortOrder: categories.length + 1 }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast('error', data.error || 'Could not create category.');
      return;
    }
    setCatName('');
    setCatDesc('');
    await refreshBootstrap();
    pushToast('success', 'Category added.');
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory?.id) return;
    setCatSaving(true);
    try {
      const res = await apiFetch(`/api/admin/categories/${editingCategory.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editingCategory.name?.trim() || '',
          description: editingCategory.description?.trim() || '',
          sortOrder: Number(editingCategory.sortOrder ?? 0),
          isActive: editingCategory.isActive !== false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update category.');
      setEditingCategory(null);
      await refreshBootstrap();
      pushToast('success', `Category "${data.category.name}" updated.`);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setCatSaving(false);
    }
  };

  const handleDeleteCategory = async (id: number) => {
    const res = await apiFetch(`/api/admin/categories/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await refreshBootstrap();
      pushToast('info', 'Category deleted.');
    } else {
      const data = await res.json().catch(() => ({}));
      pushToast('error', data.error || 'Failed to delete category.');
    }
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/admin/tables', {
      method: 'POST',
      body: JSON.stringify({ tableNumber, capacity: tableCap, zone: tableZone }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast('error', data.error || 'Could not add table.');
      return;
    }
    setTableNumber('');
    await refreshBootstrap();
    pushToast('success', `${data.table.tableNumber} created with QR code!`);
  };

  const handleUpdateTable = async (table: RestaurantTable, status: string, capacity = table.capacity, zone = table.zone) => {
    const res = await apiFetch(`/api/admin/tables/${table.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status, capacity, zone }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast('error', data.error || 'Could not update table.');
      return;
    }
    await refreshBootstrap();
    setEditingTable(null);
    pushToast('success', `${data.table.tableNumber} updated (${status}).`);
  };

  const handleDeleteTable = async (table: RestaurantTable) => {
    const res = await apiFetch(`/api/admin/tables/${table.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      pushToast('error', data.error || 'Could not delete table.');
      return;
    }
    await refreshBootstrap();
    pushToast('info', `${table.tableNumber} removed.`);
  };

  const handleRegenerateQr = async (id: number) => {
    const res = await apiFetch(`/api/admin/tables/${id}/regenerate-qr`, { method: 'POST' });
    if (res.ok) {
      await refreshBootstrap();
      pushToast('success', 'QR code refreshed.');
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/admin/users/staff', {
      method: 'POST',
      body: JSON.stringify({
        name: newStaffName,
        email: newStaffEmail,
        phone: newStaffPhone,
        role: newStaffRole,
        password: newStaffPassword,
        permissions: newStaffRole === 'manager' ? newStaffPerms : undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast('error', data.error || 'Failed to create staff account.');
      return;
    }
    setNewStaffName('');
    setNewStaffEmail('');
    setNewStaffPhone('');
    setNewStaffPassword('');
    await loadUsers();
    pushToast('success', `${data.user.name} added as ${data.user.role}.`);
  };

  const handleRoleChange = async (userId: number, role: UserRole) => {
    const res = await apiFetch(`/api/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast('error', data.error || 'Could not change role.');
      return;
    }
    await loadUsers();
    pushToast('success', `Updated role to ${role}.`);
  };

  const handleSaveUserPermissions = async (userId: number) => {
    const permissions = permDrafts[userId];
    if (!permissions) return;
    const res = await apiFetch(`/api/admin/users/${userId}/permissions`, {
      method: 'PATCH',
      body: JSON.stringify({ permissions }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast('error', data.error || 'Could not update manager permissions.');
      return;
    }
    await loadUsers();
    pushToast('success', `Permissions updated for ${data.user.name}.`);
  };

  const handleDeleteUser = async (target: UserProfile) => {
    const res = await apiFetch(`/api/admin/users/${target.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      pushToast('error', data.error || 'Could not delete user.');
      return;
    }
    await loadUsers();
    pushToast('info', `${target.name} removed.`);
  };

  const handleAddOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/admin/offers', {
      method: 'POST',
      body: JSON.stringify({
        code: offerCode,
        title: offerTitle,
        description: offerDesc,
        discountPercent: offerPercent,
        minOrderAmount: offerMin,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast('error', data.error || 'Could not add offer.');
      return;
    }
    setOfferCode('');
    setOfferTitle('');
    setOfferDesc('');
    await refreshBootstrap();
    pushToast('success', `Offer ${data.offer.code} activated!`);
  };

  const handleBrandingUpload = async (file: File, kind: 'logo' | 'banner') => {
    if (kind === 'logo') setLogoUploading(true);
    else setBannerUploading(true);
    try {
      const url = await uploadImageToServer(file, 'branding');
      if (url) {
        if (kind === 'logo') {
          setSetLogoUrl(url);
          pushToast('success', 'Brand logo uploaded. Click Save Settings to publish.');
        } else {
          setSetHeroBannerUrl(url);
          pushToast('success', 'Hero banner uploaded. Click Save Settings to publish.');
        }
      }
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Branding upload failed.');
    } finally {
      if (kind === 'logo') setLogoUploading(false);
      else setBannerUploading(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsSaving(true);
    try {
      const res = await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          restaurantName: setRestName,
          tagline: setTagline,
          aboutText: setAboutText,
          logoUrl: setLogoUrl,
          heroBannerUrl: setHeroBannerUrl,
          address: setAddress,
          phone: setPhone,
          email: setEmail,
          openingHours: setHours,
          taxPercent: setTax,
          acceptingOrders: setAccepting,
          defaultManagerPermissions: isOwner ? defaultPermsDraft : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save settings.');
      await refreshBootstrap();
      pushToast('success', 'Website branding & restaurant settings updated.');
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Settings save failed.');
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleSavePaymentGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setGatewaySaving(true);
    setGatewaySaveError('');
    setGatewayTestResult(null);
    try {
      const res = await apiFetch('/api/admin/payment-gateway', {
        method: 'PUT',
        body: JSON.stringify({
          keyId: gatewayKeyIdInput.trim() || undefined,
          keySecret: gatewayKeySecretInput.trim() || undefined,
          webhookSecret: gatewayWebhookSecretInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save Razorpay configuration.');
      setGatewayDiag(data.diagnostics ?? null);
      if (data.connectionTest) {
        setGatewayTestResult(data.connectionTest);
      }
      setGatewayKeyIdInput('');
      setGatewayKeySecretInput('');
      setGatewayWebhookSecretInput('');
      await Promise.all([refreshPaymentConfig(), loadBilling()]);
      pushToast(
        data.connectionTest?.ok === false ? 'info' : 'success',
        data.message || 'Razorpay configuration saved securely.',
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save payment gateway settings.';
      setGatewaySaveError(msg);
      pushToast('error', msg);
    } finally {
      setGatewaySaving(false);
    }
  };

  const handleTestPaymentGateway = async () => {
    setGatewayTesting(true);
    setGatewaySaveError('');
    setGatewayTestResult(null);
    try {
      const res = await apiFetch('/api/admin/payment-gateway/test', {
        method: 'POST',
      });
      const data = await res.json();
      if (data.diagnostics) setGatewayDiag(data.diagnostics);
      setGatewayTestResult({
        ok: Boolean(data.ok),
        message: data.message || data.error || 'Connection test finished.',
      });
      if (data.ok) {
        pushToast('success', data.message || 'Razorpay connection verified!');
      } else {
        pushToast('error', data.message || data.error || 'Razorpay connection check failed.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Connection test failed.';
      setGatewayTestResult({ ok: false, message: msg });
      pushToast('error', msg);
    } finally {
      setGatewayTesting(false);
    }
  };

  const handleResetPaymentGateway = async () => {
    setGatewaySaving(true);
    setGatewaySaveError('');
    setGatewayTestResult(null);
    try {
      const res = await apiFetch('/api/admin/payment-gateway', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not reset saved settings.');
      setGatewayDiag(data.diagnostics ?? null);
      await Promise.all([refreshPaymentConfig(), loadBilling()]);
      pushToast('info', 'Saved dashboard gateway override cleared.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Reset failed.';
      setGatewaySaveError(msg);
      pushToast('error', msg);
    } finally {
      setGatewaySaving(false);
    }
  };

  const handleDownloadProjectZip = async () => {
    setExportingZip(true);
    try {
      const res = await apiFetch('/api/admin/export-project');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Could not download project archive.');
      }
      const blob = await res.blob();
      triggerBlobDownload(blob, 'Sunflower_Complete_Project.zip');
      pushToast('success', 'Downloaded Sunflower_Complete_Project.zip');
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'ZIP download failed.');
    } finally {
      setExportingZip(false);
    }
  };

  const maxTimelineRevenue = Math.max(1, ...(analytics?.timeline.map((t) => t.revenue) ?? [1]));

  return (
    <div className="min-h-screen bg-[#F7F7F8] text-[#111111] flex">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Black Sidebar with Orange Active Selection */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-[264px] bg-[#111111] text-white flex flex-col border-r border-white/10 transition-transform lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-[76px] px-5 flex items-center justify-between border-b border-white/10">
          <BrandLockup dark />
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-[#9CA3AF] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-4 pb-2 flex items-center justify-between">
          <span className="text-[10px] tracking-[1.5px] text-[#9CA3AF] uppercase font-bold">
            {isOwner ? 'Owner Control' : 'Manager Portal'}
          </span>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
              isOwner ? 'bg-[#EA580C] text-white' : 'bg-white/10 text-white'
            }`}
          >
            {user.role}
          </span>
        </div>

        <nav className="flex-1 px-3.5 space-y-1 overflow-y-auto pb-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full min-h-[42px] px-3.5 py-2.5 rounded-xl text-[13px] flex items-center justify-between transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#EA580C] text-white font-semibold'
                    : 'text-[#D1D5DB] hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 text-left">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-[#EA580C]'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-md font-bold ${
                      active ? 'bg-black/25 text-white' : 'bg-[#DC2626] text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2 text-xs">
          <div className="px-1">
            <p className="font-semibold text-white truncate">{user.name}</p>
            <p className="text-[11px] text-[#9CA3AF] truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => setView('kitchen')}
            className="w-full py-2.5 px-3 rounded-lg bg-[#EA580C] hover:bg-[#DC2626] text-white font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <ChefHat className="w-4 h-4" />
            Kitchen Display
          </button>
          <button
            type="button"
            onClick={() => setView('customer')}
            className="w-full py-2.5 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Customer Website
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-[76px] bg-white border-b border-[#E5E7EB] px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-[#E5E7EB] bg-white cursor-pointer"
              aria-label="Open menu"
            >
              <MenuIcon className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5">
              {isOwner ? (
                <Crown className="w-4 h-4 text-[#EA580C] hidden sm:inline" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#EA580C] hidden sm:inline" />
              )}
              <span className="text-[11px] uppercase tracking-[1.6px] text-[#6B7280] font-bold hidden sm:inline">
                {isOwner ? 'Owner Workspace' : 'Manager Workspace'}
              </span>
              <span className="text-sm font-bold text-[#111111]">
                {navItems.find((n) => n.id === section)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => {
                refreshBootstrap();
                refreshUserActivity();
                loadAnalytics();
                loadUsers();
                loadBilling();
              }}
              className="px-3.5 py-2 rounded-lg bg-white border border-[#E5E7EB] hover:border-[#111111] font-semibold cursor-pointer hidden sm:inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={logout}
              className="px-3.5 py-2 rounded-lg bg-[#111111] hover:bg-[#DC2626] text-white font-semibold cursor-pointer whitespace-nowrap transition-colors"
            >
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* OVERVIEW & ANALYTICS */}
          {section === 'overview' && can('canViewReports') && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="font-display text-[30px] sm:text-[34px] leading-[1.1] font-bold text-[#111111]">
                    Sunflower Restaurant Command Center
                  </h1>
                  <p className="text-[13px] text-[#6B7280] mt-1.5">
                    Real-time revenue, orders, reservations &amp; 20-table dining floor overview in Shirpur.
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 p-1 bg-white border border-[#E5E7EB] rounded-xl">
                  {(['daily', 'weekly', 'monthly'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPeriod(p)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer transition-colors ${
                        period === p ? 'bg-[#111111] text-white' : 'text-[#6B7280] hover:text-[#111111]'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.4px] text-[#6B7280] font-bold">Total Revenue ({period})</p>
                  <p className="font-display font-bold text-3xl text-[#111111] mt-2 tabular-nums">
                    ₹{(analytics?.summary.periodRevenue ?? 0).toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-[#6B7280] mt-1.5 tabular-nums">
                    Lifetime: ₹{(analytics?.summary.totalRevenue ?? 0).toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.4px] text-[#6B7280] font-bold">Total Orders</p>
                  <p className="font-display font-bold text-3xl text-[#111111] mt-2 tabular-nums">
                    {analytics?.summary.totalOrders ?? orders.length}
                  </p>
                  <p className="text-xs text-[#EA580C] font-bold mt-1.5 tabular-nums">
                    {analytics?.summary.activeOrders ?? 0} active in kitchen
                  </p>
                </div>
                <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.4px] text-[#6B7280] font-bold">Reservations</p>
                  <p className="font-display font-bold text-3xl text-[#111111] mt-2 tabular-nums">
                    {analytics?.summary.totalReservations ?? reservations.length}
                  </p>
                  <p className="text-xs text-[#6B7280] mt-1.5 tabular-nums">
                    {analytics?.summary.pendingReservations ?? 0} pending · {analytics?.summary.acceptedReservations ?? 0}{' '}
                    accepted · {analytics?.summary.rejectedReservations ?? 0} rejected
                  </p>
                </div>
                <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.4px] text-[#6B7280] font-bold">Avg Order Value</p>
                  <p className="font-display font-bold text-3xl text-[#111111] mt-2 tabular-nums">
                    ₹{(analytics?.summary.avgOrderValue ?? 0).toFixed(0)}
                  </p>
                  <p className="text-xs text-[#6B7280] mt-1.5 tabular-nums">
                    {analytics?.summary.totalCustomers ?? 0} registered customers · {tables.length} tables
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 p-6 rounded-2xl bg-white border border-[#E5E7EB] space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display font-bold text-xl text-[#111111]">Revenue Timeline ({period})</h2>
                    {loadingAnalytics && <span className="text-xs text-[#6B7280]">Refreshing...</span>}
                  </div>
                  {!analytics || analytics.timeline.length === 0 ? (
                    <p className="text-sm text-[#6B7280] py-8 text-center">No order revenue recorded in this window yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {analytics.timeline.map((bucket) => (
                        <div key={bucket.label} className="space-y-1.5">
                          <div className="flex justify-between text-xs">
                            <span className="font-mono text-[#4B5563]">{bucket.label}</span>
                            <span className="font-bold text-[#111111] tabular-nums">
                              ₹{bucket.revenue.toFixed(0)} ({bucket.orders} orders)
                            </span>
                          </div>
                          <div className="h-2.5 bg-[#F3F4F6] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#EA580C] rounded-full"
                              style={{ width: `${Math.max(6, (bucket.revenue / maxTimelineRevenue) * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 p-6 rounded-2xl bg-white border border-[#E5E7EB] space-y-4">
                  <h2 className="font-display font-bold text-xl text-[#111111]">Top Selling Dishes</h2>
                  <div className="divide-y divide-[#F3F4F6]">
                    {(analytics?.topDishes ?? []).map((dish) => (
                      <div key={dish.name} className="py-3 flex items-center justify-between text-sm">
                        <div>
                          <p className="font-semibold text-[#111111]">{dish.name}</p>
                          <p className="text-xs text-[#6B7280] tabular-nums">{dish.quantity} plates sold</p>
                        </div>
                        <span className="font-mono font-bold text-[#111111] tabular-nums">
                          ₹{dish.revenue.toFixed(0)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="p-6 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display font-bold text-xl text-[#111111]">Recent Orders</h2>
                    {can('canManageOrders') && (
                      <button
                        type="button"
                        onClick={() => setSection('orders')}
                        className="text-xs font-bold text-[#EA580C] hover:text-[#DC2626] cursor-pointer"
                      >
                        Manage all →
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[#F3F4F6]">
                    {orders.slice(0, 5).map((o) => (
                      <div key={o.id} className="py-3 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-mono font-bold text-[#111111]">{o.orderCode}</span>
                          <span className="text-[#6B7280] ml-2">{o.customerName}</span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold capitalize ${
                              o.status === 'completed'
                                ? 'bg-emerald-50 text-emerald-700'
                                : o.status === 'preparing' || o.status === 'ready'
                                  ? 'bg-[#FFF7ED] text-[#EA580C]'
                                  : o.status === 'cancelled'
                                    ? 'bg-[#FEF2F2] text-[#DC2626]'
                                    : 'bg-[#F3F4F6] text-[#111111]'
                            }`}
                          >
                            {o.status}
                          </span>
                          <span className="font-mono font-bold text-[#111111] tabular-nums">
                            ₹{o.totalAmount.toFixed(0)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-6 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display font-bold text-xl text-[#111111]">Recent Reservations</h2>
                    {can('canManageReservations') && (
                      <button
                        type="button"
                        onClick={() => setSection('reservations')}
                        className="text-xs font-bold text-[#EA580C] hover:text-[#DC2626] cursor-pointer"
                      >
                        Review queue →
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[#F3F4F6]">
                    {reservations.slice(0, 5).map((r) => {
                      const matchedOrders = getOrdersForReservation(r);
                      const dishCount = matchedOrders.reduce(
                        (sum, o) => sum + (o.items?.reduce((s, i) => s + i.quantity, 0) ?? 0),
                        0,
                      );
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            setSection('reservations');
                            setSelectedReservationId(r.id);
                          }}
                          className="w-full py-3 flex items-center justify-between text-xs text-left hover:bg-[#F9FAFB] rounded-lg px-2 -mx-2 transition-colors cursor-pointer"
                        >
                          <div>
                            <span className="font-mono font-bold text-[#111111]">{r.reservationCode}</span>
                            <span className="text-[#6B7280] ml-2">
                              {r.customerName} · {r.tableNumber} ({r.guestsCount}p)
                            </span>
                            {dishCount > 0 && (
                              <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded bg-[#FFF7ED] text-[#EA580C] font-semibold text-[10px]">
                                {dishCount} {dishCount === 1 ? 'dish' : 'dishes'} ordered
                              </span>
                            )}
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold capitalize ${
                              r.status === 'accepted'
                                ? 'bg-emerald-50 text-emerald-700'
                                : r.status === 'rejected'
                                  ? 'bg-[#FEF2F2] text-[#DC2626]'
                                  : 'bg-[#FFF7ED] text-[#EA580C]'
                            }`}
                          >
                            {r.status}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* BILLING & PAYMENTS */}
          {section === 'billing' && (can('canViewReports') || can('canManageOrders')) && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="font-display text-[30px] sm:text-[34px] leading-[1.1] font-bold text-[#111111]">
                    Billing &amp; Payments
                  </h1>
                  <p className="text-[13px] text-[#6B7280] mt-1.5">
                    Verified online transactions, GST tax invoices, cash settlements, refunds, and downloadable reports.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1 p-1 bg-white border border-[#E5E7EB] rounded-xl">
                    {[
                      { id: '', label: 'All Time' },
                      { id: 'daily', label: 'Daily' },
                      { id: 'weekly', label: 'Weekly' },
                      { id: 'monthly', label: 'Monthly' },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => setBillingPeriod(p.id as '' | 'daily' | 'weekly' | 'monthly')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                          billingPeriod === p.id ? 'bg-[#111111] text-white' : 'text-[#6B7280] hover:text-[#111111]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  {can('canViewReports') && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleExportBillingReport('csv')}
                        className="px-3.5 py-2 rounded-xl bg-white border border-[#E5E7EB] hover:border-[#111111] text-xs font-bold text-[#111111] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[#EA580C]" />
                        Export CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportBillingReport('pdf')}
                        className="px-3.5 py-2 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Export PDF Report
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Razorpay Configuration Status Notice */}
              {billingData && (
                <div
                  className={`p-4 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-3 ${
                    billingData.gatewayStatus.razorpayConfigured
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {billingData.gatewayStatus.razorpayConfigured ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-bold">
                        {billingData.gatewayStatus.razorpayConfigured
                          ? 'Razorpay Online Payment Gateway Active'
                          : 'Razorpay Online Gateway Secrets Required for Live Online Payments'}
                      </p>
                      <p className="mt-0.5 opacity-90">
                        {billingData.gatewayStatus.razorpayConfigured
                          ? `Server-side HMAC signature verification is enabled.${
                              billingData.gatewayStatus.webhookConfigured
                                ? ' Webhook secret is active.'
                                : ' Add RAZORPAY_WEBHOOK_SECRET in server Secrets to enable async webhook reconciliation.'
                            }`
                          : 'Configure RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET in AI Studio Secrets. Cash and Pay-at-Table billing remain fully active.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => setSection('settings')}
                        className="px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <SettingsIcon className="w-3.5 h-3.5" />
                        Payment Gateway Settings
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={loadBilling}
                      className="px-3 py-1.5 rounded-lg bg-white border border-black/10 text-[#111111] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${billingLoading ? 'animate-spin' : ''}`} />
                      Refresh Ledger
                    </button>
                  </div>
                </div>
              )}

              {/* 8 Billing KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.2px] text-[#6B7280] font-bold">Total Sales</p>
                  <p className="font-display font-bold text-2xl text-[#111111] mt-1.5 tabular-nums">
                    ₹{(billingData?.summary.totalSales ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.2px] text-[#6B7280] font-bold">Today&apos;s Revenue</p>
                  <p className="font-display font-bold text-2xl text-[#EA580C] mt-1.5 tabular-nums">
                    ₹{(billingData?.summary.todayRevenue ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.2px] text-[#6B7280] font-bold">Online Payments</p>
                  <p className="font-display font-bold text-2xl text-emerald-700 mt-1.5 tabular-nums">
                    ₹{(billingData?.summary.onlinePayments ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.2px] text-[#6B7280] font-bold">Cash Payments</p>
                  <p className="font-display font-bold text-2xl text-[#111111] mt-1.5 tabular-nums">
                    ₹{(billingData?.summary.cashPayments ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.2px] text-[#6B7280] font-bold">Pending Payments</p>
                  <p className="font-display font-bold text-2xl text-amber-700 mt-1.5 tabular-nums">
                    ₹{(billingData?.summary.pendingPayments ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.2px] text-[#6B7280] font-bold">Failed Transactions</p>
                  <p className="font-display font-bold text-2xl text-[#DC2626] mt-1.5 tabular-nums">
                    {billingData?.summary.failedTransactions ?? 0}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.2px] text-[#6B7280] font-bold">Total Generated Bills</p>
                  <p className="font-display font-bold text-2xl text-[#111111] mt-1.5 tabular-nums">
                    {billingData?.summary.totalGeneratedBills ?? 0}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                  <p className="text-[11px] uppercase tracking-[1.2px] text-[#6B7280] font-bold">Refund Records</p>
                  <p className="font-display font-bold text-2xl text-[#111111] mt-1.5 tabular-nums">
                    {billingData?.summary.refundCount ?? 0}
                  </p>
                  <p className="text-[11px] text-[#6B7280] mt-0.5 tabular-nums">
                    Total: ₹{(billingData?.summary.refundAmount ?? 0).toFixed(2)}
                  </p>
                </div>
              </div>

              {/* Search & Filters */}
              <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                <div className="lg:col-span-2">
                  <label className="block text-[10px] uppercase tracking-wider font-bold text-[#6B7280] mb-1">
                    Search Invoice / Order / Customer
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={billingSearch}
                      onChange={(e) => setBillingSearch(e.target.value)}
                      placeholder="INV-..., SR-1041, customer..."
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#D1D5DB] focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider font-bold text-[#6B7280] mb-1">
                    From Date
                  </label>
                  <input
                    type="date"
                    value={billingDateFrom}
                    onChange={(e) => setBillingDateFrom(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#D1D5DB] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider font-bold text-[#6B7280] mb-1">
                    To Date
                  </label>
                  <input
                    type="date"
                    value={billingDateTo}
                    onChange={(e) => setBillingDateTo(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#D1D5DB] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider font-bold text-[#6B7280] mb-1">
                    Payment Method
                  </label>
                  <select
                    value={billingMethod}
                    onChange={(e) => setBillingMethod(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#D1D5DB] bg-white focus:outline-none focus:border-[#EA580C]"
                  >
                    <option value="all">All Methods</option>
                    <option value="upi">UPI Payment</option>
                    <option value="credit_card">Credit Card</option>
                    <option value="debit_card">Debit Card</option>
                    <option value="net_banking">Net Banking</option>
                    <option value="gateway_other">Other Online</option>
                    <option value="cash">Cash</option>
                    <option value="pay_at_table">Pay at Table</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider font-bold text-[#6B7280] mb-1">
                    Payment Status
                  </label>
                  <select
                    value={billingStatus}
                    onChange={(e) => setBillingStatus(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#D1D5DB] bg-white focus:outline-none focus:border-[#EA580C]"
                  >
                    <option value="all">All Statuses</option>
                    <option value="paid">Paid</option>
                    <option value="pending">Pending</option>
                    <option value="failed">Failed</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="refunded">Refunded</option>
                  </select>
                </div>
              </div>

              {/* Billing Sub-Tabs */}
              <div className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden">
                <div className="px-5 py-3 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3 bg-[#F9FAFB]">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'invoices', label: `Billing History (${billingData?.invoices.length ?? 0})` },
                      { id: 'transactions', label: `Payment Transactions (${billingData?.transactions.length ?? 0})` },
                      { id: 'refunds', label: `Refund Records (${billingData?.refunds.length ?? 0})` },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setBillingSubTab(t.id as typeof billingSubTab)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                          billingSubTab === t.id
                            ? 'bg-[#111111] text-white'
                            : 'bg-white border border-[#E5E7EB] text-[#4B5563] hover:text-[#111111]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  {(billingSearch || billingMethod !== 'all' || billingStatus !== 'all' || billingDateFrom || billingDateTo || billingPeriod) && (
                    <button
                      type="button"
                      onClick={() => {
                        setBillingSearch('');
                        setBillingMethod('all');
                        setBillingStatus('all');
                        setBillingDateFrom('');
                        setBillingDateTo('');
                        setBillingPeriod('');
                      }}
                      className="text-xs font-bold text-[#EA580C] hover:underline cursor-pointer"
                    >
                      Clear Filters
                    </button>
                  )}
                </div>

                {billingSubTab === 'invoices' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] uppercase tracking-[1px] text-[10px]">
                        <tr>
                          <th className="py-3 px-4">Invoice No.</th>
                          <th className="py-3 px-3">Order ID</th>
                          <th className="py-3 px-3">Table</th>
                          <th className="py-3 px-3">Customer</th>
                          <th className="py-3 px-3">Date &amp; Time</th>
                          <th className="py-3 px-3 text-right">Total</th>
                          <th className="py-3 px-3">Method</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-4 text-right">PDF &amp; Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3F4F6]">
                        {!billingData || billingData.invoices.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="py-10 text-center text-[#6B7280]">
                              No matching billing records found.
                            </td>
                          </tr>
                        ) : (
                          billingData.invoices.map((inv) => {
                            const statusMeta = getPaymentStatusMeta(inv.paymentStatus);
                            return (
                              <tr key={inv.id} className="hover:bg-[#F9FAFB]">
                                <td className="py-3 px-4 font-mono font-bold text-[#111111] whitespace-nowrap">
                                  {inv.invoiceNumber}
                                </td>
                                <td className="py-3 px-3 font-mono font-semibold text-[#111111] whitespace-nowrap">
                                  {inv.orderCode}
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap text-[#4B5563]">
                                  {inv.tableNumber || (inv.orderType ? inv.orderType.replace(/_/g, ' ') : '—')}
                                </td>
                                <td className="py-3 px-3">
                                  <p className="font-semibold text-[#111111]">{inv.customerName}</p>
                                  {inv.customerPhone && (
                                    <p className="text-[11px] text-[#6B7280]">{inv.customerPhone}</p>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-[#6B7280] whitespace-nowrap">
                                  {new Date(inv.issuedAt).toLocaleString('en-IN')}
                                </td>
                                <td className="py-3 px-3 text-right font-mono font-bold text-[#111111] tabular-nums whitespace-nowrap">
                                  ₹{Number(inv.totalAmount).toFixed(2)}
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap text-[#4B5563]">
                                  {formatPaymentMethodLabel(inv.paymentMethod)}
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap">
                                  <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${statusMeta.badgeClass}`}>
                                    {statusMeta.label}
                                  </span>
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openReceiptByInvoice(inv.invoiceNumber, inv.orderCode, inv.accessToken)}
                                      className="px-2 py-1 rounded bg-[#111111] hover:bg-[#EA580C] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                      title="View Receipt & PDF"
                                    >
                                      <Eye className="w-3 h-3" />
                                      View
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleAdminPdfAction(inv.invoiceNumber, 'download')}
                                      className="px-2 py-1 rounded border border-[#D1D5DB] hover:border-[#111111] text-[#111111] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                      title="Download PDF"
                                    >
                                      <Download className="w-3 h-3 text-[#EA580C]" />
                                      PDF
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleAdminPdfAction(inv.invoiceNumber, 'print')}
                                      className="px-2 py-1 rounded border border-[#D1D5DB] hover:border-[#111111] text-[#111111] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                      title="Print Bill"
                                    >
                                      <Printer className="w-3 h-3" />
                                      Print
                                    </button>
                                    {inv.paymentId && inv.paymentStatus === 'pending' && can('canManageOrders') && (
                                      <button
                                        type="button"
                                        disabled={confirmingCashId === inv.paymentId}
                                        onClick={() => handleConfirmCashPayment(inv.paymentId!, inv.invoiceNumber)}
                                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                      >
                                        {confirmingCashId === inv.paymentId ? 'Saving...' : 'Mark Paid'}
                                      </button>
                                    )}
                                    {inv.paymentId && inv.paymentStatus === 'paid' && can('canManageOrders') && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setRefundTarget(inv);
                                          setRefundAmount(String(inv.totalAmount));
                                          setRefundReason('');
                                        }}
                                        className="px-2 py-1 rounded border border-[#FCA5A5] text-[#DC2626] hover:bg-red-50 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        Refund
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {billingSubTab === 'transactions' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] uppercase tracking-[1px] text-[10px]">
                        <tr>
                          <th className="py-3 px-4">Order</th>
                          <th className="py-3 px-3">Gateway</th>
                          <th className="py-3 px-3">Gateway Order / Payment ID</th>
                          <th className="py-3 px-3">Method</th>
                          <th className="py-3 px-3 text-right">Amount</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-3">Details</th>
                          <th className="py-3 px-4">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3F4F6]">
                        {!billingData || billingData.transactions.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="py-10 text-center text-[#6B7280]">
                              No gateway transaction events recorded yet.
                            </td>
                          </tr>
                        ) : (
                          billingData.transactions.map((tx) => {
                            const statusMeta = getPaymentStatusMeta(tx.status === 'succeeded' ? 'paid' : tx.status);
                            return (
                              <tr key={tx.id} className="hover:bg-[#F9FAFB]">
                                <td className="py-3 px-4 font-mono font-bold text-[#111111]">{tx.orderCode}</td>
                                <td className="py-3 px-3 uppercase font-semibold text-[#4B5563]">{tx.gateway}</td>
                                <td className="py-3 px-3 font-mono text-[11px] text-[#4B5563]">
                                  {tx.gatewayPaymentId || tx.gatewayOrderId || '—'}
                                </td>
                                <td className="py-3 px-3">{formatPaymentMethodLabel(tx.method)}</td>
                                <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                                  ₹{Number(tx.amount).toFixed(2)}
                                </td>
                                <td className="py-3 px-3">
                                  <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${statusMeta.badgeClass}`}>
                                    {tx.status}
                                  </span>
                                </td>
                                <td className="py-3 px-3 text-[#6B7280] max-w-xs truncate">
                                  {tx.failureReason || '—'}
                                </td>
                                <td className="py-3 px-4 text-[#6B7280] whitespace-nowrap">
                                  {new Date(tx.createdAt).toLocaleString('en-IN')}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {billingSubTab === 'refunds' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] uppercase tracking-[1px] text-[10px]">
                        <tr>
                          <th className="py-3 px-4">Refund Code</th>
                          <th className="py-3 px-3">Invoice No.</th>
                          <th className="py-3 px-3">Order ID</th>
                          <th className="py-3 px-3 text-right">Amount</th>
                          <th className="py-3 px-3">Reason</th>
                          <th className="py-3 px-3">Gateway Ref</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-4">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3F4F6]">
                        {!billingData || billingData.refunds.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="py-10 text-center text-[#6B7280]">
                              No refunds issued.
                            </td>
                          </tr>
                        ) : (
                          billingData.refunds.map((rf) => (
                            <tr key={rf.id} className="hover:bg-[#F9FAFB]">
                              <td className="py-3 px-4 font-mono font-bold text-[#111111]">{rf.refundCode}</td>
                              <td className="py-3 px-3 font-mono text-[#4B5563]">{rf.invoiceNumber || '—'}</td>
                              <td className="py-3 px-3 font-mono font-semibold">{rf.orderCode}</td>
                              <td className="py-3 px-3 text-right font-mono font-bold text-[#DC2626] tabular-nums">
                                ₹{Number(rf.amount).toFixed(2)}
                              </td>
                              <td className="py-3 px-3 text-[#4B5563]">{rf.reason}</td>
                              <td className="py-3 px-3 font-mono text-[11px] text-[#6B7280]">
                                {rf.gatewayRefundId || 'Cash / Counter'}
                              </td>
                              <td className="py-3 px-3">
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300 text-[10px] font-bold uppercase">
                                  {rf.status}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-[#6B7280] whitespace-nowrap">
                                {new Date(rf.createdAt).toLocaleString('en-IN')}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ORDERS MANAGEMENT */}
          {section === 'orders' && can('canManageOrders') && (
            <div className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden">
              <div className="p-6 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-2xl text-[#111111]">All Restaurant Orders</h2>
                  <p className="text-xs text-[#6B7280] mt-0.5">Live order ledger synced with Kitchen Display &amp; Guest Tracker.</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['all', 'pending', 'preparing', 'ready', 'completed', 'cancelled'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setOrderFilter(st)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer transition-colors ${
                        orderFilter === st
                          ? 'bg-[#111111] text-white'
                          : 'bg-[#F3F4F6] text-[#4B5563] hover:text-[#111111]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] uppercase tracking-[1px] text-[10px]">
                    <tr>
                      <th className="py-3.5 px-5">Order</th>
                      <th className="py-3.5 px-4">Customer / Table</th>
                      <th className="py-3.5 px-4">Items</th>
                      <th className="py-3.5 px-4 text-right">Total &amp; Pay</th>
                      <th className="py-3.5 px-4">Kitchen Stage</th>
                      <th className="py-3.5 px-5 text-right">Update &amp; Bill</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {orders
                      .filter((o) => orderFilter === 'all' || o.status === orderFilter)
                      .map((o) => {
                        const payMeta = getPaymentStatusMeta(o.invoice?.paymentStatus ?? o.payment?.status);
                        return (
                          <tr key={o.id} className="hover:bg-[#F9FAFB] transition-colors">
                            <td className="py-3.5 px-5 font-mono font-bold text-[#111111]">
                              <div>{o.orderCode}</div>
                              {o.invoice?.invoiceNumber && (
                                <div className="text-[10px] font-normal text-[#6B7280]">{o.invoice.invoiceNumber}</div>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <p className="font-semibold text-[#111111]">{o.customerName}</p>
                              <p className="text-[#6B7280]">
                                {o.tableNumber ? o.tableNumber : o.orderType.replace('_', ' ')} ·{' '}
                                {formatPaymentMethodLabel(o.payment?.method)}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 text-[#4B5563]">
                              {o.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-bold text-[#111111] tabular-nums">
                              <div>₹{o.totalAmount.toFixed(2)}</div>
                              <span className={`inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-bold ${payMeta.badgeClass}`}>
                                {payMeta.label}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-block px-2.5 py-0.5 rounded-md text-[11px] font-bold capitalize ${
                                  o.status === 'completed'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : o.status === 'preparing' || o.status === 'ready'
                                      ? 'bg-[#FFF7ED] text-[#EA580C]'
                                      : o.status === 'cancelled'
                                        ? 'bg-[#FEF2F2] text-[#DC2626]'
                                        : 'bg-[#F3F4F6] text-[#111111]'
                                }`}
                              >
                                {o.status}
                              </span>
                            </td>
                            <td className="py-3.5 px-5 text-right">
                              <div className="inline-flex items-center gap-2">
                                {o.invoice?.invoiceNumber && (
                                  <button
                                    type="button"
                                    onClick={() => openReceiptForOrder(o)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Receipt className="w-3 h-3" />
                                    Bill
                                  </button>
                                )}
                                <select
                                  value={o.status}
                                  onChange={(e) => handleOrderStatus(o.id, e.target.value)}
                                  className="px-2.5 py-1.5 border border-[#D1D5DB] rounded-lg bg-white text-xs text-[#111111] focus:outline-none focus:border-[#EA580C]"
                                >
                                  <option value="pending">Pending</option>
                                  <option value="preparing">Preparing</option>
                                  <option value="ready">Ready</option>
                                  <option value="completed">Completed</option>
                                  <option value="cancelled">Cancelled</option>
                                </select>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* RESERVATIONS MANAGEMENT */}
          {section === 'reservations' && can('canManageReservations') && (
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-2xl text-[#111111]">Table Reservation Requests</h2>
                  <p className="text-xs text-[#6B7280] mt-0.5">Review guest bookings across Table 1–20 and send real-time confirmation updates.</p>
                </div>
                <div className="flex gap-1.5">
                  {['all', 'pending', 'accepted', 'rejected'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setResFilter(st)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer transition-colors ${
                        resFilter === st
                          ? 'bg-[#111111] text-white'
                          : 'bg-[#F3F4F6] text-[#4B5563] hover:text-[#111111]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                {reservations
                  .filter((r) => resFilter === 'all' || r.status === resFilter)
                  .map((r) => {
                    const matchedOrders = getOrdersForReservation(r);
                    const dishSummary = summarizeOrderedDishes(matchedOrders);
                    const totalDishQty = dishSummary.reduce((sum, d) => sum + d.quantity, 0);

                    return (
                      <div
                        key={r.id}
                        className="p-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] hover:border-[#EA580C]/40 transition-colors flex flex-col gap-3"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div
                            onClick={() => setSelectedReservationId(r.id)}
                            className="space-y-1 cursor-pointer flex-1"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-sm text-[#111111]">{r.reservationCode}</span>
                              <span
                                className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold capitalize ${
                                  r.status === 'accepted'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : r.status === 'rejected'
                                      ? 'bg-[#FEF2F2] text-[#DC2626]'
                                      : 'bg-[#FFF7ED] text-[#EA580C]'
                                }`}
                              >
                                {r.status}
                              </span>
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-white border border-[#E5E7EB] text-[#111111] tabular-nums">
                                {matchedOrders.length > 0
                                  ? `${matchedOrders.length} ${matchedOrders.length === 1 ? 'order' : 'orders'} · ${totalDishQty} ${totalDishQty === 1 ? 'dish' : 'dishes'}`
                                  : 'No food orders yet'}
                              </span>
                            </div>
                            <p className="text-sm font-bold text-[#111111]">
                              {r.customerName} · {r.customerPhone}
                            </p>
                            <p className="text-xs text-[#6B7280]">
                              {r.tableNumber} ({r.tableZone}) · {r.reservationDate} at {r.reservationTime} ·{' '}
                              {r.guestsCount} guests
                            </p>
                            {r.specialRequests && (
                              <p className="text-xs text-[#4B5563]">Request: {r.specialRequests}</p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedReservationId(r.id)}
                              className="px-3.5 py-2 rounded-lg bg-white border border-[#D1D5DB] hover:border-[#111111] text-[#111111] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#EA580C]" />
                              Open Details
                            </button>
                            <input
                              type="text"
                              value={resNoteInput[r.id] ?? r.managerNote ?? ''}
                              onChange={(e) => setResNoteInput((p) => ({ ...p, [r.id]: e.target.value }))}
                              placeholder="Optional note to guest..."
                              className="px-3 py-2 text-xs border border-[#D1D5DB] bg-white rounded-lg w-44 focus:outline-none focus:border-[#EA580C]"
                            />
                            <button
                              type="button"
                              onClick={() => handleReservationDecision(r.id, 'accepted')}
                              className="px-3.5 py-2 rounded-lg bg-[#111111] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReservationDecision(r.id, 'rejected')}
                              className="px-3.5 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </div>
                        </div>

                        {/* Inline Customer Ordered Dishes Summary */}
                        <div
                          onClick={() => setSelectedReservationId(r.id)}
                          className="pt-3 border-t border-[#E5E7EB] cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-bold uppercase tracking-[1px] text-[#6B7280] flex items-center gap-1.5">
                              <UtensilsCrossed className="w-3.5 h-3.5 text-[#EA580C]" />
                              Ordered Food Items ({totalDishQty})
                            </span>
                            {matchedOrders.length > 0 && (
                              <span className="text-[11px] font-semibold text-[#EA580C] hover:text-[#DC2626]">
                                View full breakdown →
                              </span>
                            )}
                          </div>
                          {dishSummary.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {dishSummary.map((dish) => (
                                <span
                                  key={dish.itemName}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#E5E7EB] text-xs text-[#111111]"
                                >
                                  <span className="font-mono font-bold text-[#EA580C] tabular-nums">
                                    {dish.quantity}×
                                  </span>
                                  <span className="font-medium">{dish.itemName}</span>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-[#6B7280]">No food orders found for this customer yet.</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* MENU MANAGEMENT */}
          {section === 'menu' && can('canEditMenu') && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-2xl text-[#111111]">Menu Items ({menuItems.length})</h2>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Edit food names, prices, descriptions, cover images &amp; availability—updates go live immediately.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEditingDish({
                      categoryId: categories[0]?.id,
                      name: '',
                      description: '',
                      price: 250,
                      imageUrl: '',
                      isVeg: true,
                      spiceLevel: 'Medium',
                      isAvailable: true,
                      isFeatured: false,
                      isSpecialOffer: false,
                      offerLabel: '',
                      discountPercent: 0,
                      prepTimeMinutes: 18,
                    })
                  }
                  className="px-4 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Add Menu Item
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder="Filter menu items by name or ingredients..."
                    className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-white border border-[#E5E7EB] text-sm focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <select
                  value={menuCatFilter}
                  onChange={(e) => setMenuCatFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                  className="min-h-[42px] px-3.5 rounded-xl bg-white border border-[#E5E7EB] text-sm font-medium focus:outline-none focus:border-[#EA580C]"
                >
                  <option value="all">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredMenuItems.map((item) => (
                  <div
                    key={item.id}
                    className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden flex flex-col hover:border-[#111111]/40 transition-colors"
                  >
                    <div className="aspect-[16/10] bg-[#F3F4F6] relative">
                      <DishImage src={item.imageUrl} alt={item.name} categoryLabel={item.categoryName} />
                      {!item.isAvailable && (
                        <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-[#DC2626] text-white text-[11px] font-bold">
                          Unavailable
                        </div>
                      )}
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <p className="text-[11px] uppercase tracking-[1.2px] text-[#6B7280] font-semibold">
                          {item.categoryName} · {item.isVeg ? 'Veg' : 'Non-Veg'} ·{' '}
                          <span className="text-[#111111] font-bold tabular-nums">₹{item.price}</span>
                        </p>
                        <h3 className="font-display font-bold text-lg text-[#111111] mt-1">{item.name}</h3>
                        <p className="text-xs text-[#6B7280] mt-1 line-clamp-2">{item.description}</p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#F3F4F6]">
                        <button
                          type="button"
                          onClick={() => handleToggleAvailability(item)}
                          className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                            item.isAvailable
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]'
                          }`}
                        >
                          {item.isAvailable ? 'Available' : 'Unavailable'}
                        </button>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingDish(item)}
                            className="px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-semibold cursor-pointer transition-colors"
                          >
                            Edit Dish
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDish(item.id)}
                            className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                            aria-label={`Delete ${item.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* FOOD CATEGORIES */}
          {section === 'categories' && can('canEditCategories') && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleAddCategory}
                className="lg:col-span-4 bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-4 h-fit"
              >
                <h2 className="font-display font-bold text-xl text-[#111111]">Add Food Category</h2>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Category Name</label>
                  <input
                    type="text"
                    required
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="e.g. Sizzlers & Grills"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Description</label>
                  <textarea
                    rows={3}
                    value={catDesc}
                    onChange={(e) => setCatDesc(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  Create Category
                </button>
              </form>

              <div className="lg:col-span-8 bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-3">
                <h2 className="font-display font-bold text-xl text-[#111111]">Active Menu Categories ({categories.length})</h2>
                <div className="divide-y divide-[#F3F4F6]">
                  {categories.map((c) => (
                    <div key={c.id} className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-bold text-sm text-[#111111]">{c.name}</p>
                        <p className="text-xs text-[#6B7280]">{c.description || 'No description'}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingCategory(c)}
                          className="px-3 py-1.5 rounded-lg bg-[#F3F4F6] hover:bg-[#111111] hover:text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(c.id)}
                          className="p-2 rounded-lg text-[#6B7280] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                          aria-label={`Delete ${c.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TABLES & QR CODES (20 TABLES: Table 1 - Table 20) */}
          {section === 'tables' && can('canManageTables') && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-2xl text-[#111111]">
                    Dining Floor &amp; QR Codes ({tables.length} Tables)
                  </h2>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Live availability, table status control, capacity settings, and downloadable table QR codes.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['all', 'available', 'reserved', 'occupied'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTableStatusFilter(st)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                        tableStatusFilter === st
                          ? 'bg-[#111111] text-white'
                          : 'bg-white border border-[#E5E7EB] text-[#4B5563]'
                      }`}
                    >
                      {st} ({st === 'all' ? tables.length : tables.filter((t) => t.status === st).length})
                    </button>
                  ))}
                </div>
              </div>

              <form
                onSubmit={handleAddTable}
                className="bg-white border border-[#E5E7EB] rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Table Name / Number</label>
                  <input
                    type="text"
                    required
                    value={tableNumber}
                    onChange={(e) => setTableNumber(e.target.value)}
                    placeholder="e.g. Table 21"
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Seats</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={tableCap}
                    onChange={(e) => setTableCap(Number(e.target.value))}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Dining Zone</label>
                  <input
                    type="text"
                    value={tableZone}
                    onChange={(e) => setTableZone(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  Add Table + Generate QR
                </button>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {filteredTables.map((t) => (
                  <div
                    key={t.id}
                    className="bg-white border border-[#E5E7EB] rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono font-bold text-base text-[#111111]">{t.tableNumber}</p>
                        <p className="text-xs text-[#6B7280]">
                          {t.zone} · {t.capacity} seats
                        </p>
                      </div>
                      <select
                        value={t.status}
                        onChange={(e) => handleUpdateTable(t, e.target.value)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold capitalize border cursor-pointer ${
                          t.status === 'available'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : t.status === 'occupied'
                              ? 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]'
                              : 'bg-[#FFF7ED] text-[#EA580C] border-[#FED7AA]'
                        }`}
                      >
                        <option value="available">Available</option>
                        <option value="reserved">Reserved</option>
                        <option value="occupied">Occupied</option>
                      </select>
                    </div>

                    {t.qrCodeDataUrl && (
                      <div className="p-2.5 bg-[#F9FAFB] rounded-xl border border-[#E5E7EB] text-center">
                        <img src={t.qrCodeDataUrl} alt={`QR ${t.tableNumber}`} className="w-28 h-28 mx-auto" />
                        <p className="text-[10px] font-mono text-[#6B7280] mt-1 truncate">{t.qrPath}</p>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      {t.qrCodeDataUrl && (
                        <a
                          href={t.qrCodeDataUrl}
                          download={`Sunflower-Restaurant-${t.tableNumber.replace(/\s+/g, '-')}-QR.png`}
                          className="flex-1 py-2 px-2.5 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          QR PNG
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingTable(t)}
                        className="py-2 px-2.5 rounded-lg border border-[#E5E7EB] hover:border-[#111111] text-[11px] font-semibold cursor-pointer"
                        title="Edit seats & zone"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRegenerateQr(t.id)}
                        className="py-2 px-2.5 rounded-lg border border-[#E5E7EB] hover:border-[#111111] text-[11px] font-semibold cursor-pointer"
                        title="Regenerate QR"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => handleDeleteTable(t)}
                          className="py-2 px-2.5 rounded-lg border border-[#FECACA] text-[#DC2626] hover:bg-[#FEF2F2] text-[11px] font-semibold cursor-pointer"
                          title="Delete table (Owner)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* CUSTOMERS, STAFF & OWNER PERMISSION CONTROLS */}
          {section === 'customers' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {isOwner ? (
                <form
                  onSubmit={handleCreateStaff}
                  className="lg:col-span-4 bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-3.5 h-fit"
                >
                  <div className="flex items-center gap-2">
                    <Crown className="w-4 h-4 text-[#EA580C]" />
                    <h2 className="font-display font-bold text-xl text-[#111111]">Add Staff / Manager</h2>
                  </div>
                  <input
                    type="text"
                    required
                    value={newStaffName}
                    onChange={(e) => setNewStaffName(e.target.value)}
                    placeholder="Staff Full Name"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                  <input
                    type="email"
                    required
                    value={newStaffEmail}
                    onChange={(e) => setNewStaffEmail(e.target.value)}
                    placeholder="Staff Email"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                  <input
                    type="tel"
                    value={newStaffPhone}
                    onChange={(e) => setNewStaffPhone(e.target.value)}
                    placeholder="Phone Number"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                  <select
                    value={newStaffRole}
                    onChange={(e) => setNewStaffRole(e.target.value as UserRole)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  >
                    <option value="kitchen">Kitchen Staff</option>
                    <option value="manager">Manager</option>
                    <option value="customer">Customer</option>
                  </select>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newStaffPassword}
                    onChange={(e) => setNewStaffPassword(e.target.value)}
                    placeholder="Initial Password (min 6 chars)"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />

                  {newStaffRole === 'manager' && (
                    <div className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
                        Initial Manager Permissions
                      </p>
                      <div className="grid grid-cols-1 gap-1.5 text-xs">
                        {PERMISSION_LABELS.map((perm) => (
                          <label key={perm.key} className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newStaffPerms[perm.key]}
                              onChange={(e) =>
                                setNewStaffPerms((prev) => ({ ...prev, [perm.key]: e.target.checked }))
                              }
                              className="accent-[#EA580C]"
                            />
                            <span>{perm.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    Create Staff Account
                  </button>
                </form>
              ) : (
                <div className="lg:col-span-4 bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-2 h-fit">
                  <div className="flex items-center gap-2 text-[#EA580C]">
                    <ShieldCheck className="w-5 h-5" />
                    <h2 className="font-display font-bold text-lg text-[#111111]">Staff Permissions</h2>
                  </div>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    Only the Restaurant Owner can create staff accounts, promote roles, or modify Manager permissions.
                  </p>
                </div>
              )}

              <div className="lg:col-span-8 bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden">
                <div className="p-6 border-b border-[#E5E7EB]">
                  <h2 className="font-display font-bold text-xl text-[#111111]">
                    Registered Users &amp; Staff ({staffUsers.length})
                  </h2>
                </div>
                <div className="divide-y divide-[#F3F4F6]">
                  {staffUsers.map((u) => {
                    const draft = permDrafts[u.id] ?? u.permissions ?? DEFAULT_MANAGER_PERMISSIONS;
                    const isExpanded = expandedUserId === u.id;
                    return (
                      <div key={u.id} className="p-4 sm:px-6 space-y-3 hover:bg-[#F9FAFB]/60 transition-colors">
                        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-[#111111]">{u.name}</span>
                              {u.role === 'owner' && (
                                <span className="px-2 py-0.5 rounded bg-[#EA580C] text-white text-[10px] font-bold uppercase">
                                  Owner
                                </span>
                              )}
                            </div>
                            <p className="text-[#6B7280] mt-0.5">
                              {u.email} {u.phone ? `· ${u.phone}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            <span className="text-[#6B7280] tabular-nums">
                              {u.orderCount ?? 0} orders · <strong className="text-[#111111]">₹{(u.totalSpent ?? 0).toFixed(0)}</strong>
                            </span>

                            {isOwner && u.role !== 'owner' ? (
                              <div className="flex items-center gap-2">
                                <select
                                  value={u.role}
                                  onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                                  className="px-2.5 py-1.5 border border-[#D1D5DB] rounded-lg bg-white text-xs font-semibold text-[#111111]"
                                >
                                  <option value="customer">Customer</option>
                                  <option value="kitchen">Kitchen</option>
                                  <option value="manager">Manager</option>
                                </select>

                                {u.role === 'manager' && (
                                  <button
                                    type="button"
                                    onClick={() => setExpandedUserId(isExpanded ? null : u.id)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#FFF7ED] border border-[#EA580C]/40 text-[#EA580C] font-bold cursor-pointer"
                                  >
                                    {isExpanded ? 'Hide Perms' : 'Permissions'}
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(u)}
                                  className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                                  aria-label={`Remove ${u.name}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <span className="px-2.5 py-1 rounded-lg bg-[#F3F4F6] font-bold uppercase text-[11px] text-[#111111]">
                                {u.role}
                              </span>
                            )}
                          </div>
                        </div>

                        {isOwner && u.role === 'manager' && isExpanded && (
                          <div className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] space-y-3">
                            <p className="text-xs font-bold text-[#111111]">
                              Granular Access Controls for {u.name}
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                              {PERMISSION_LABELS.map((perm) => (
                                <label
                                  key={perm.key}
                                  className="flex items-start gap-2.5 p-2 rounded-lg bg-white border border-[#E5E7EB] cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={Boolean(draft[perm.key])}
                                    onChange={(e) =>
                                      setPermDrafts((prev) => ({
                                        ...prev,
                                        [u.id]: { ...draft, [perm.key]: e.target.checked },
                                      }))
                                    }
                                    className="mt-0.5 accent-[#EA580C]"
                                  />
                                  <span>
                                    <span className="font-semibold block text-[#111111]">{perm.label}</span>
                                    <span className="text-[11px] text-[#6B7280]">{perm.hint}</span>
                                  </span>
                                </label>
                              ))}
                            </div>
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => handleSaveUserPermissions(u.id)}
                                className="px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer transition-colors"
                              >
                                Save Manager Permissions
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* OFFERS */}
          {section === 'offers' && can('canManageOffers') && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleAddOffer}
                className="lg:col-span-4 bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-3.5 h-fit"
              >
                <h2 className="font-display font-bold text-xl text-[#111111]">Create Promo Code</h2>
                <input
                  type="text"
                  required
                  value={offerCode}
                  onChange={(e) => setOfferCode(e.target.value.toUpperCase())}
                  placeholder="Code (e.g. SHIRPUR25)"
                  className="w-full px-3.5 py-2.5 text-sm font-mono uppercase border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                />
                <input
                  type="text"
                  required
                  value={offerTitle}
                  onChange={(e) => setOfferTitle(e.target.value)}
                  placeholder="Offer Title"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                />
                <input
                  type="text"
                  required
                  value={offerDesc}
                  onChange={(e) => setOfferDesc(e.target.value)}
                  placeholder="Description"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#4B5563] mb-1">Discount %</label>
                    <input
                      type="number"
                      min={1}
                      max={80}
                      value={offerPercent}
                      onChange={(e) => setOfferPercent(Number(e.target.value))}
                      className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#4B5563] mb-1">Min Order (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={offerMin}
                      onChange={(e) => setOfferMin(Number(e.target.value))}
                      className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  Activate Offer
                </button>
              </form>

              <div className="lg:col-span-8 bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-3">
                <h2 className="font-display font-bold text-xl text-[#111111]">Active Promo Offers</h2>
                <div className="space-y-3">
                  {offers.map((o) => (
                    <div key={o.id} className="p-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] flex items-center justify-between">
                      <div>
                        <p className="font-mono font-bold text-sm text-[#EA580C]">
                          {o.code} · {o.discountPercent}% OFF
                        </p>
                        <p className="text-sm font-bold text-[#111111]">{o.title}</p>
                        <p className="text-xs text-[#6B7280]">{o.description}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/offers/${o.id}`, { method: 'DELETE' });
                          await refreshBootstrap();
                        }}
                        className="p-2 text-[#6B7280] hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* BRANDING, WEBSITE CONTENT & SETTINGS */}
          {section === 'settings' && (isOwner || can('canEditSettings')) && (
            <form
              onSubmit={handleSaveSettings}
              className="bg-white border border-[#E5E7EB] rounded-2xl p-6 max-w-3xl space-y-6"
            >
              <div>
                <h2 className="font-display font-bold text-2xl text-[#111111]">Website Branding, Content &amp; Settings</h2>
                <p className="text-xs text-[#6B7280] mt-1">
                  Upload your custom Sunflower Restaurant logo, hero banner, story text, and contact details—updates appear live across the site.
                </p>
              </div>

              {/* Logo & Hero Cover Upload */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB]">
                <div className="space-y-2.5">
                  <label className="block text-xs font-bold text-[#111111]">Brand Logo</label>
                  <div className="flex items-center gap-3">
                    <div className="w-14 h-14 rounded-full bg-[#FFFDF5] flex items-center justify-center overflow-hidden border border-[#EA580C]/40 shrink-0">
                      <img
                        src={setLogoUrl || DEFAULT_BRAND_LOGO_URL}
                        alt="Brand logo preview"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <label className="px-3 py-2 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                        <Upload className="w-3.5 h-3.5" />
                        {logoUploading ? 'Uploading...' : 'Upload Logo'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleBrandingUpload(f, 'logo');
                          }}
                        />
                      </label>
                      {setLogoUrl && (
                        <button
                          type="button"
                          onClick={() => setSetLogoUrl('')}
                          className="px-2.5 py-2 rounded-lg border border-[#E5E7EB] text-xs font-semibold text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                        >
                          Use Sunflower Logo
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <label className="block text-xs font-bold text-[#111111]">Hero Banner Cover</label>
                  <div className="flex items-center gap-3">
                    <div className="w-20 h-14 rounded-xl bg-[#111111] overflow-hidden border border-[#E5E7EB] shrink-0 flex items-center justify-center">
                      {setHeroBannerUrl ? (
                        <img src={setHeroBannerUrl} alt="Banner preview" className="w-full h-full object-cover" />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-[#9CA3AF]" />
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <label className="px-3 py-2 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                        <Upload className="w-3.5 h-3.5" />
                        {bannerUploading ? 'Uploading...' : 'Upload Banner'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleBrandingUpload(f, 'banner');
                          }}
                        />
                      </label>
                      {setHeroBannerUrl && (
                        <button
                          type="button"
                          onClick={() => setSetHeroBannerUrl('')}
                          className="px-2.5 py-2 rounded-lg border border-[#E5E7EB] text-xs font-semibold text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                        >
                          Default
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Restaurant Name</label>
                  <input
                    type="text"
                    value={setRestName}
                    onChange={(e) => setSetRestName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Opening Hours</label>
                  <input
                    type="text"
                    value={setHours}
                    onChange={(e) => setSetHours(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Tagline</label>
                  <input
                    type="text"
                    value={setTagline}
                    onChange={(e) => setSetTagline(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">About Us Copy</label>
                  <textarea
                    rows={3}
                    value={setAboutText}
                    onChange={(e) => setSetAboutText(e.target.value)}
                    placeholder="Describe Sunflower Restaurant heritage, kitchen style, and Shirpur dining hospitality..."
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Location Address</label>
                  <input
                    type="text"
                    value={setAddress}
                    onChange={(e) => setSetAddress(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Contact Phone</label>
                  <input
                    type="text"
                    value={setPhone}
                    onChange={(e) => setSetPhone(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Email</label>
                  <input
                    type="email"
                    value={setEmail}
                    onChange={(e) => setSetEmail(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">GST Tax %</label>
                  <input
                    type="number"
                    step="0.5"
                    value={setTax}
                    onChange={(e) => setSetTax(Number(e.target.value))}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div className="flex items-center gap-2.5 pt-5">
                  <input
                    id="accepting-orders"
                    type="checkbox"
                    checked={setAccepting}
                    onChange={(e) => setSetAccepting(e.target.checked)}
                    className="w-4 h-4 accent-[#EA580C]"
                  />
                  <label htmlFor="accepting-orders" className="text-sm font-semibold text-[#111111]">
                    Accepting Online &amp; QR Orders
                  </label>
                </div>
              </div>

              {isOwner && (
                <div className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center gap-2">
                    <Crown className="w-4 h-4 text-[#EA580C]" />
                    <h3 className="text-sm font-bold text-[#111111]">Default Manager Permissions</h3>
                  </div>
                  <p className="text-xs text-[#6B7280]">
                    Baseline permissions applied to newly appointed Managers unless customized per Manager in Staff settings.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {PERMISSION_LABELS.map((perm) => (
                      <label key={perm.key} className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={defaultPermsDraft[perm.key]}
                          onChange={(e) =>
                            setDefaultPermsDraft((prev) => ({ ...prev, [perm.key]: e.target.checked }))
                          }
                          className="accent-[#EA580C]"
                        />
                        <span className="font-medium text-[#111111]">{perm.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={settingsSaving}
                className="px-6 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                {settingsSaving ? 'Saving...' : 'Save Website & Restaurant Settings'}
              </button>
            </form>
          )}

          {/* PAYMENT GATEWAY SETTINGS (OWNER) */}
          {section === 'settings' && (isOwner || can('canEditSettings')) && (
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 max-w-3xl space-y-6 mt-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-5 h-5 text-[#EA580C]" />
                    <h2 className="font-display font-bold text-2xl text-[#111111]">Payment Gateway Settings</h2>
                  </div>
                  <p className="text-xs text-[#6B7280] mt-1">
                    Configure and test Razorpay credentials for UPI, Credit Card, Debit Card, and Net Banking checkout.
                  </p>
                </div>

                {isOwner && (
                  <button
                    type="button"
                    onClick={loadPaymentGatewayDiagnostics}
                    disabled={gatewayLoading}
                    className="px-3 py-1.5 rounded-lg border border-[#E5E7EB] hover:border-[#111111] text-xs font-bold text-[#111111] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${gatewayLoading ? 'animate-spin' : ''}`} />
                    Check Status
                  </button>
                )}
              </div>

              {!isOwner ? (
                <div className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] text-xs text-[#4B5563] flex items-center gap-2.5">
                  <Lock className="w-4 h-4 text-[#EA580C] shrink-0" />
                  Only the Restaurant Owner can view or update Razorpay payment gateway credentials.
                </div>
              ) : (
                <>
                  {/* Status Overview Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB]">
                      <p className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280]">
                        Razorpay Configuration Status
                      </p>
                      <div className="mt-1.5 flex items-center gap-2">
                        {gatewayDiag?.razorpayConfigured ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Configured &amp; Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Not Configured
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#6B7280] mt-1.5">
                        SDK: {gatewayDiag?.sdkInstalled ? 'Installed' : 'Missing'} · Initialized:{' '}
                        {gatewayDiag?.sdkInitialized ? 'Yes' : 'No'}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB]">
                      <p className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280]">
                        Gateway Mode &amp; Source
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold border ${
                            gatewayDiag?.mode === 'live'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : gatewayDiag?.mode === 'test'
                                ? 'bg-[#FFF7ED] text-[#EA580C] border-[#EA580C]/30'
                                : 'bg-gray-100 text-gray-700 border-gray-200'
                          }`}
                        >
                          {gatewayDiag?.mode === 'live'
                            ? 'Live Mode'
                            : gatewayDiag?.mode === 'test'
                              ? 'Test Mode'
                              : 'Unconfigured'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6B7280] mt-1.5">
                        Source: <strong className="text-[#111111]">{gatewayDiag?.credentialSource ?? 'Missing'}</strong>
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB]">
                      <p className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280]">
                        Saved Masked Credentials
                      </p>
                      <p className="text-xs font-mono font-bold text-[#111111] mt-1.5 truncate">
                        {gatewayDiag?.keyIdConfigured
                          ? gatewayDiag.maskedKeyId || 'Key ID Configured'
                          : 'Key ID Missing'}
                      </p>
                      <p className="text-[11px] text-[#6B7280] mt-1 font-mono truncate">
                        Secret:{' '}
                        {gatewayDiag?.keySecretConfigured
                          ? gatewayDiag.maskedKeySecret || '••••••••'
                          : 'Missing'}
                      </p>
                    </div>
                  </div>

                  {/* Detailed Diagnostic Checklist */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] text-xs">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280] block">
                        Key ID Configured
                      </span>
                      <span className={`font-bold ${gatewayDiag?.keyIdConfigured ? 'text-emerald-700' : 'text-[#DC2626]'}`}>
                        {gatewayDiag?.keyIdConfigured ? 'Yes' : 'No'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280] block">
                        Key Secret Configured
                      </span>
                      <span className={`font-bold ${gatewayDiag?.keySecretConfigured ? 'text-emerald-700' : 'text-[#DC2626]'}`}>
                        {gatewayDiag?.keySecretConfigured ? 'Yes' : 'No'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280] block">
                        Credential Source
                      </span>
                      <span className="font-bold text-[#111111]">{gatewayDiag?.credentialSource ?? 'Missing'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280] block">
                        SDK Initialized
                      </span>
                      <span className={`font-bold ${gatewayDiag?.sdkInitialized ? 'text-emerald-700' : 'text-[#DC2626]'}`}>
                        {gatewayDiag?.sdkInitialized ? 'Yes' : 'No'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280] block">
                        Database Config Loaded
                      </span>
                      <span className={`font-bold ${gatewayDiag?.databaseConfigLoaded ? 'text-emerald-700' : 'text-[#DC2626]'}`}>
                        {gatewayDiag?.databaseConfigLoaded ? 'Yes' : 'No'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280] block">
                        Razorpay API Connection
                      </span>
                      <span
                        className={`font-bold ${
                          gatewayDiag?.razorpayApiConnection === 'Success'
                            ? 'text-emerald-700'
                            : gatewayDiag?.razorpayApiConnection === 'Failed'
                              ? 'text-[#DC2626]'
                              : 'text-amber-700'
                        }`}
                      >
                        {gatewayDiag?.razorpayApiConnection ?? 'Untested'}
                      </span>
                    </div>
                  </div>

                  {(gatewaySaveError || gatewayDiag?.configError) && (
                    <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-red-200 text-xs text-[#DC2626] flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Configuration Diagnostic</p>
                        <p className="mt-0.5">{gatewaySaveError || gatewayDiag?.configError}</p>
                      </div>
                    </div>
                  )}

                  {gatewayDiag?.source === 'environment' && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                      <p className="font-bold">Server environment variables are active</p>
                      <p className="mt-0.5 opacity-90">
                        <span className="font-mono font-semibold">RAZORPAY_KEY_ID</span> and{' '}
                        <span className="font-mono font-semibold">RAZORPAY_KEY_SECRET</span> from your hosting
                        environment take precedence over dashboard settings.
                      </p>
                    </div>
                  )}

                  {gatewayTestResult && (
                    <div
                      className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                        gatewayTestResult.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-[#FEF2F2] border-red-200 text-[#DC2626]'
                      }`}
                    >
                      {gatewayTestResult.ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className="font-bold">{gatewayTestResult.ok ? 'Connection Verified' : 'Connection Check Failed'}</p>
                        <p className="mt-0.5">{gatewayTestResult.message}</p>
                      </div>
                    </div>
                  )}

                  {!gatewayTestResult && gatewayDiag?.lastTestedAt && (
                    <p className="text-[11px] text-[#6B7280]">
                      Last connection check ({new Date(gatewayDiag.lastTestedAt).toLocaleString('en-IN')}):{' '}
                      <span
                        className={
                          gatewayDiag.lastTestStatus === 'ok'
                            ? 'font-bold text-emerald-700'
                            : 'font-bold text-[#DC2626]'
                        }
                      >
                        {gatewayDiag.lastTestMessage}
                      </span>
                    </p>
                  )}

                  {/* Configuration Form */}
                  <form onSubmit={handleSavePaymentGateway} className="space-y-4 pt-1 border-t border-[#E5E7EB]">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#4B5563] mb-1">
                          Razorpay Key ID (Test or Live)
                        </label>
                        <input
                          type="text"
                          required={!gatewayDiag?.keyIdConfigured}
                          value={gatewayKeyIdInput}
                          onChange={(e) => setGatewayKeyIdInput(e.target.value)}
                          placeholder={
                            gatewayDiag?.keyIdConfigured
                              ? `${gatewayDiag.maskedKeyId} (leave blank to keep)`
                              : 'rzp_test_... or rzp_live_...'
                          }
                          autoComplete="off"
                          className="w-full px-3.5 py-2 text-sm font-mono border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                        />
                        <p className="text-[11px] text-[#6B7280] mt-1">
                          Starts with <span className="font-mono">rzp_test_</span> (Test Mode) or{' '}
                          <span className="font-mono">rzp_live_</span> (Live Mode).
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#4B5563] mb-1">
                          Razorpay Key Secret
                        </label>
                        <input
                          type="password"
                          required={!gatewayDiag?.keySecretConfigured}
                          value={gatewayKeySecretInput}
                          onChange={(e) => setGatewayKeySecretInput(e.target.value)}
                          placeholder={
                            gatewayDiag?.keySecretConfigured
                              ? 'Saved securely (leave blank to keep existing)'
                              : 'Enter Razorpay Key Secret'
                          }
                          autoComplete="new-password"
                          className="w-full px-3.5 py-2 text-sm font-mono border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                        />
                        <p className="text-[11px] text-[#6B7280] mt-1">
                          Encrypted at rest on the server and never exposed to browsers.
                        </p>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-[#4B5563] mb-1">
                          Webhook Secret (Optional)
                        </label>
                        <input
                          type="password"
                          value={gatewayWebhookSecretInput}
                          onChange={(e) => setGatewayWebhookSecretInput(e.target.value)}
                          placeholder={
                            gatewayDiag?.webhookSecretConfigured
                              ? 'Webhook secret saved securely (leave blank to keep existing)'
                              : 'Optional Razorpay Webhook Secret for async event sync'
                          }
                          autoComplete="new-password"
                          className="w-full px-3.5 py-2 text-sm font-mono border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="submit"
                        disabled={gatewaySaving}
                        className="px-5 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                      >
                        {gatewaySaving ? 'Saving...' : 'Save Configuration'}
                      </button>

                      <button
                        type="button"
                        onClick={handleTestPaymentGateway}
                        disabled={gatewayTesting || !gatewayDiag?.razorpayConfigured}
                        className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        {gatewayTesting ? 'Testing Connection...' : 'Test Connection'}
                      </button>

                      {gatewayDiag?.source === 'owner_settings' && (
                        <button
                          type="button"
                          onClick={handleResetPaymentGateway}
                          disabled={gatewaySaving}
                          className="px-4 py-2.5 rounded-xl border border-[#D1D5DB] hover:border-[#DC2626] hover:text-[#DC2626] text-xs font-semibold text-[#4B5563] cursor-pointer"
                        >
                          Clear Saved Keys
                        </button>
                      )}
                    </div>
                  </form>

                  {/* Hosting Provider Environment Variable Instructions */}
                  <div className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] space-y-2 text-xs text-[#4B5563]">
                    <p className="font-bold text-[#111111]">
                      Hosting Environment Variables Setup (Recommended for Production)
                    </p>
                    <p>
                      You can also configure Razorpay directly in your hosting provider&apos;s secrets/environment
                      panel (Google AI Studio <strong>Settings → Secrets</strong> or Google Cloud Run{' '}
                      <strong>Variables &amp; Secrets</strong>) using these exact names:
                    </p>
                    <ul className="space-y-1 font-mono text-[11px] bg-white p-3 rounded-lg border border-[#E5E7EB] text-[#111111]">
                      <li>RAZORPAY_KEY_ID=rzp_test_... (or rzp_live_...)</li>
                      <li>RAZORPAY_KEY_SECRET=...</li>
                      <li>RAZORPAY_WEBHOOK_SECRET=... (optional, webhook URL: /api/payments/razorpay/webhook)</li>
                    </ul>
                  </div>
                </>
              )}
            </div>
          )}

          {/* OWNER COMPLETE SOURCE ZIP EXPORT */}
          {section === 'settings' && isOwner && (
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 max-w-3xl space-y-4 mt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-xl text-[#111111]">
                    Complete Project Archive Export
                  </h2>
                  <p className="text-xs text-[#6B7280] mt-1">
                    Download the complete Sunflower Restaurant source code, database schemas, assets, and Windows 11
                    setup guide (<span className="font-mono">README.md</span>) without any secret keys.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadProjectZip}
                  disabled={exportingZip}
                  className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  {exportingZip ? 'Preparing ZIP...' : 'Download Sunflower_Complete_Project.zip'}
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Add / Edit Dish Modal */}
      {editingDish && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-xl bg-white rounded-2xl border border-[#E5E7EB] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 bg-[#111111] text-white">
              <h3 className="font-display font-bold text-xl">
                {editingDish.id ? 'Edit Menu Item' : 'Add New Menu Item'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingDish(null)}
                className="w-9 h-9 rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveDish} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Dish Name</label>
                  <input
                    type="text"
                    required
                    value={editingDish.name ?? ''}
                    onChange={(e) => setEditingDish({ ...editingDish, name: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Category</label>
                  <select
                    value={editingDish.categoryId ?? categories[0]?.id ?? ''}
                    onChange={(e) => setEditingDish({ ...editingDish, categoryId: Number(e.target.value) })}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#4B5563] mb-1">Description</label>
                <textarea
                  rows={2}
                  required
                  value={editingDish.description ?? ''}
                  onChange={(e) => setEditingDish({ ...editingDish, description: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Price (₹)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={editingDish.price ?? 250}
                    onChange={(e) => setEditingDish({ ...editingDish, price: Number(e.target.value) })}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Spice Level</label>
                  <select
                    value={editingDish.spiceLevel ?? 'Medium'}
                    onChange={(e) => setEditingDish({ ...editingDish, spiceLevel: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  >
                    <option value="Mild">Mild</option>
                    <option value="Medium">Medium</option>
                    <option value="Spicy">Spicy</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4B5563] mb-1">Discount %</label>
                  <input
                    type="number"
                    min={0}
                    max={80}
                    value={editingDish.discountPercent ?? 0}
                    onChange={(e) => setEditingDish({ ...editingDish, discountPercent: Number(e.target.value) })}
                    className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#4B5563]">Food Cover Image (Upload or URL)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editingDish.imageUrl ?? ''}
                    onChange={(e) => setEditingDish({ ...editingDish, imageUrl: e.target.value })}
                    placeholder="https://... or upload an image file"
                    className="flex-1 px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                  <label className="px-3.5 py-2 rounded-xl bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    {dishUploading ? 'Uploading...' : 'Upload'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleDishImageFileUpload(file);
                      }}
                    />
                  </label>
                </div>
                {editingDish.imageUrl && (
                  <div className="flex items-center justify-between p-2 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB]">
                    <div className="w-16 h-12 rounded-lg overflow-hidden bg-[#F3F4F6]">
                      <DishImage src={editingDish.imageUrl} alt={editingDish.name || 'Dish preview'} />
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingDish({ ...editingDish, imageUrl: '' })}
                      className="text-xs font-semibold text-[#DC2626] hover:underline px-2 cursor-pointer"
                    >
                      Remove Image
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs font-semibold text-[#111111]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingDish.isVeg ?? true}
                    onChange={(e) => setEditingDish({ ...editingDish, isVeg: e.target.checked })}
                    className="accent-emerald-600"
                  />
                  Vegetarian
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingDish.isAvailable ?? true}
                    onChange={(e) => setEditingDish({ ...editingDish, isAvailable: e.target.checked })}
                    className="accent-[#EA580C]"
                  />
                  Available Now
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingDish.isFeatured ?? false}
                    onChange={(e) => setEditingDish({ ...editingDish, isFeatured: e.target.checked })}
                    className="accent-[#EA580C]"
                  />
                  Featured / Popular
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setEditingDish(null)}
                  className="px-4 py-2 rounded-xl border border-[#D1D5DB] text-xs font-semibold text-[#111111] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={dishSaving || dishUploading}
                  className="px-5 py-2 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  {dishSaving ? 'Saving...' : 'Save Dish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Category Modal */}
      {editingCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E7EB] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-[#111111] text-white">
              <h3 className="font-display font-bold text-lg">Edit Category</h3>
              <button
                type="button"
                onClick={() => setEditingCategory(null)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#4B5563] mb-1">Category Name</label>
                <input
                  type="text"
                  required
                  value={editingCategory.name ?? ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, name: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#4B5563] mb-1">Description</label>
                <textarea
                  rows={3}
                  value={editingCategory.description ?? ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, description: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCategory(null)}
                  className="px-4 py-2 rounded-xl border border-[#D1D5DB] text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={catSaving}
                  className="px-5 py-2 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer"
                >
                  {catSaving ? 'Saving...' : 'Save Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Table Details Modal */}
      {editingTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E5E7EB] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-[#111111] text-white">
              <h3 className="font-display font-bold text-lg">Update {editingTable.tableNumber}</h3>
              <button
                type="button"
                onClick={() => setEditingTable(null)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleUpdateTable(editingTable, editingTable.status, editingTable.capacity, editingTable.zone);
              }}
              className="p-6 space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-[#4B5563] mb-1">Seats</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={editingTable.capacity}
                  onChange={(e) => setEditingTable({ ...editingTable, capacity: Number(e.target.value) })}
                  className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#4B5563] mb-1">Zone</label>
                <input
                  type="text"
                  value={editingTable.zone}
                  onChange={(e) => setEditingTable({ ...editingTable, zone: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-xl focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTable(null)}
                  className="px-4 py-2 rounded-xl border border-[#D1D5DB] text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer"
                >
                  Save Table
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reservation Details & Customer Ordered Dishes Modal */}
      {selectedReservation && (() => {
        const matchedOrders = getOrdersForReservation(selectedReservation);
        const dishSummary = summarizeOrderedDishes(matchedOrders);
        const totalDishQty = dishSummary.reduce((sum, d) => sum + d.quantity, 0);
        const combinedSpend = matchedOrders
          .filter((o) => o.status !== 'cancelled')
          .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="w-full max-w-3xl bg-white rounded-2xl border border-[#E5E7EB] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
              <div className="flex items-center justify-between px-6 py-4 bg-[#111111] text-white shrink-0">
                <div className="flex items-center gap-3">
                  <Calendar className="w-5 h-5 text-[#EA580C]" />
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="font-display font-bold text-lg">
                        Reservation {selectedReservation.reservationCode}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold capitalize ${
                          selectedReservation.status === 'accepted'
                            ? 'bg-emerald-600 text-white'
                            : selectedReservation.status === 'rejected'
                              ? 'bg-[#DC2626] text-white'
                              : 'bg-[#EA580C] text-white'
                        }`}
                      >
                        {selectedReservation.status}
                      </span>
                    </div>
                    <p className="text-xs text-[#9CA3AF]">
                      {selectedReservation.customerName} · {selectedReservation.tableNumber} ({selectedReservation.tableZone})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedReservationId(null)}
                  className="text-[#9CA3AF] hover:text-white cursor-pointer"
                  aria-label="Close reservation details"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-6">
                {/* Reservation Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB]">
                    <p className="text-[10px] uppercase tracking-[1px] font-bold text-[#6B7280] mb-1">Guest</p>
                    <p className="text-sm font-bold text-[#111111]">{selectedReservation.customerName}</p>
                    <p className="text-xs text-[#4B5563] flex items-center gap-1.5 mt-1">
                      <Phone className="w-3.5 h-3.5 text-[#EA580C]" />
                      {selectedReservation.customerPhone}
                    </p>
                    {selectedReservation.customerEmail && (
                      <p className="text-xs text-[#4B5563] flex items-center gap-1.5 mt-0.5 truncate">
                        <Mail className="w-3.5 h-3.5 text-[#EA580C]" />
                        {selectedReservation.customerEmail}
                      </p>
                    )}
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB]">
                    <p className="text-[10px] uppercase tracking-[1px] font-bold text-[#6B7280] mb-1">Booking Slot</p>
                    <p className="text-sm font-bold text-[#111111]">
                      {selectedReservation.reservationDate} · {selectedReservation.reservationTime}
                    </p>
                    <p className="text-xs text-[#4B5563] flex items-center gap-1.5 mt-1">
                      <Clock className="w-3.5 h-3.5 text-[#EA580C]" />
                      {selectedReservation.guestsCount} Guests · {selectedReservation.tableNumber}
                    </p>
                    <p className="text-xs text-[#6B7280] mt-0.5">{selectedReservation.tableZone}</p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#FFF7ED] border border-[#EA580C]/25">
                    <p className="text-[10px] uppercase tracking-[1px] font-bold text-[#EA580C] mb-1">Order Summary</p>
                    <p className="text-sm font-bold text-[#111111] tabular-nums">
                      {matchedOrders.length} {matchedOrders.length === 1 ? 'Order' : 'Orders'} · {totalDishQty}{' '}
                      {totalDishQty === 1 ? 'Dish' : 'Dishes'}
                    </p>
                    <p className="text-xs font-mono font-bold text-[#111111] mt-1 tabular-nums">
                      Total Value: ₹{combinedSpend.toFixed(2)}
                    </p>
                    {selectedReservation.specialRequests && (
                      <p className="text-[11px] text-[#4B5563] mt-1">
                        Request: {selectedReservation.specialRequests}
                      </p>
                    )}
                  </div>
                </div>

                {/* Combined Food Items Ordered */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display font-bold text-lg text-[#111111] flex items-center gap-2">
                      <UtensilsCrossed className="w-4 h-4 text-[#EA580C]" />
                      Complete List of Ordered Food Items
                    </h4>
                    <span className="text-xs font-semibold text-[#6B7280] tabular-nums">
                      {totalDishQty} total {totalDishQty === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  {dishSummary.length === 0 ? (
                    <div className="p-6 rounded-xl bg-[#F9FAFB] border border-dashed border-[#D1D5DB] text-center space-y-1">
                      <ShoppingBag className="w-6 h-6 text-[#9CA3AF] mx-auto" />
                      <p className="text-sm font-semibold text-[#111111]">No food orders found for this customer</p>
                      <p className="text-xs text-[#6B7280]">
                        When {selectedReservation.customerName} places an order online or via table QR, every dish and quantity will appear here automatically.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Aggregated Dish Tally */}
                      <div className="rounded-xl border border-[#E5E7EB] overflow-hidden">
                        <div className="px-4 py-2.5 bg-[#F9FAFB] border-b border-[#E5E7EB] flex items-center justify-between text-[11px] uppercase tracking-[1px] font-bold text-[#6B7280]">
                          <span>Dish Name</span>
                          <div className="flex items-center gap-6">
                            <span>Qty</span>
                            <span className="w-20 text-right">Amount</span>
                          </div>
                        </div>
                        <div className="divide-y divide-[#F3F4F6] bg-white">
                          {dishSummary.map((dish) => (
                            <div
                              key={dish.itemName}
                              className="px-4 py-2.5 flex items-center justify-between text-xs"
                            >
                              <span className="font-semibold text-[#111111]">{dish.itemName}</span>
                              <div className="flex items-center gap-6">
                                <span className="px-2 py-0.5 rounded bg-[#FFF7ED] text-[#EA580C] font-mono font-bold tabular-nums">
                                  {dish.quantity}×
                                </span>
                                <span className="w-20 text-right font-mono font-bold text-[#111111] tabular-nums">
                                  ₹{dish.lineTotal.toFixed(2)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Order-by-Order Breakdown */}
                      <div className="space-y-3 pt-2">
                        <p className="text-[11px] uppercase tracking-[1px] font-bold text-[#6B7280]">
                          Order-by-Order Breakdown ({matchedOrders.length})
                        </p>
                        {matchedOrders.map((order) => (
                          <div
                            key={order.id}
                            className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] overflow-hidden"
                          >
                            <div className="px-4 py-3 bg-white border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Receipt className="w-4 h-4 text-[#EA580C]" />
                                <span className="font-mono font-bold text-xs text-[#111111]">{order.orderCode}</span>
                                <span className="px-2 py-0.5 rounded bg-[#F3F4F6] text-[10px] font-semibold uppercase text-[#4B5563]">
                                  {order.tableNumber ? order.tableNumber : order.orderType.replace('_', ' ')}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold capitalize ${
                                    order.status === 'completed'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : order.status === 'preparing' || order.status === 'ready'
                                        ? 'bg-[#FFF7ED] text-[#EA580C]'
                                        : order.status === 'cancelled'
                                          ? 'bg-[#FEF2F2] text-[#DC2626]'
                                          : 'bg-[#F3F4F6] text-[#111111]'
                                  }`}
                                >
                                  {order.status}
                                </span>
                              </div>
                              <div className="text-xs font-mono font-bold text-[#111111] tabular-nums">
                                ₹{Number(order.totalAmount || 0).toFixed(2)}
                              </div>
                            </div>
                            <div className="p-3.5 space-y-1.5">
                              {order.items.map((item) => (
                                <div
                                  key={item.id}
                                  className="flex items-center justify-between text-xs text-[#111111]"
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-bold text-[#EA580C] tabular-nums">
                                      {item.quantity}×
                                    </span>
                                    <span className="font-medium">{item.itemName}</span>
                                    <span className="text-[#6B7280] text-[11px] tabular-nums">
                                      (₹{Number(item.unitPrice).toFixed(0)} each)
                                    </span>
                                  </div>
                                  <span className="font-mono font-semibold text-[#111111] tabular-nums">
                                    ₹{Number(item.lineTotal).toFixed(2)}
                                  </span>
                                </div>
                              ))}
                              {order.specialNotes && (
                                <p className="text-[11px] text-[#4B5563] pt-1.5 border-t border-[#E5E7EB]">
                                  Kitchen Note: {order.specialNotes}
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Manager Decision Controls inside Modal */}
                <div className="pt-4 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
                  <input
                    type="text"
                    value={resNoteInput[selectedReservation.id] ?? selectedReservation.managerNote ?? ''}
                    onChange={(e) =>
                      setResNoteInput((p) => ({ ...p, [selectedReservation.id]: e.target.value }))
                    }
                    placeholder="Optional note to guest..."
                    className="flex-1 min-w-[200px] px-3.5 py-2 text-xs border border-[#D1D5DB] bg-white rounded-xl focus:outline-none focus:border-[#EA580C]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleReservationDecision(selectedReservation.id, 'accepted')}
                      className="px-4 py-2 rounded-xl bg-[#111111] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReservationDecision(selectedReservation.id, 'rejected')}
                      className="px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedReservationId(null)}
                      className="px-4 py-2 rounded-xl border border-[#D1D5DB] text-xs font-semibold cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Refund Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E7EB] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-[#111111] text-white">
              <div className="flex items-center gap-2.5">
                <RotateCcw className="w-4 h-4 text-[#EA580C]" />
                <h3 className="font-display font-bold text-lg">Issue Payment Refund</h3>
              </div>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitRefund} className="p-6 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] space-y-1">
                <p className="font-mono font-bold text-[#111111]">
                  {refundTarget.invoiceNumber} · {refundTarget.orderCode}
                </p>
                <p className="text-[#6B7280]">
                  Customer: {refundTarget.customerName} · Paid ₹{Number(refundTarget.totalAmount).toFixed(2)} via{' '}
                  {formatPaymentMethodLabel(refundTarget.paymentMethod)}
                </p>
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider font-bold text-[#6B7280] mb-1">
                  Refund Amount (INR)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  max={refundTarget.totalAmount}
                  required
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#D1D5DB] text-sm font-mono focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider font-bold text-[#6B7280] mb-1">
                  Refund Reason
                </label>
                <textarea
                  rows={2}
                  required
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Order cancelled, duplicate charge, or customer request..."
                  className="w-full px-3 py-2.5 rounded-xl border border-[#D1D5DB] text-xs focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRefundTarget(null)}
                  className="px-4 py-2 rounded-xl border border-[#D1D5DB] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={refundBusy}
                  className="px-5 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {refundBusy ? 'Processing...' : 'Confirm Refund'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
