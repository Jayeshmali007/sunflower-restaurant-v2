import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { io, type Socket } from 'socket.io-client';
import { API_BASE } from '../lib/apiBase.ts';
import { auth, consumeGoogleRedirectResult, logOutFirebase, signInWithGoogle } from '../lib/firebase.ts';
import { playNotificationSound, unlockNotificationAudio } from '../utils/notificationSound.ts';
import type {
  CartEntry,
  FoodCategory,
  ManagerPermissions,
  MenuItem,
  OfferItem,
  Order,
  PaymentMethodType,
  Reservation,
  RestaurantSettings,
  RestaurantTable,
  ReviewItem,
  UserProfile,
} from '../types.ts';

export type WorkspaceView = 'customer' | 'mobile' | 'manager' | 'kitchen';

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface PopupAlert {
  id: string;
  kind: 'order' | 'reservation';
  title: string;
  message: string;
}

interface AppContextValue {
  view: WorkspaceView;
  setView: (v: WorkspaceView) => void;
  user: UserProfile | null;
  authLoading: boolean;
  hasManagerAccount: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;

  // Storefront data
  loading: boolean;
  bootstrapError: string | null;
  categories: FoodCategory[];
  menuItems: MenuItem[];
  tables: RestaurantTable[];
  offers: OfferItem[];
  reviews: ReviewItem[];
  settings: RestaurantSettings | null;

  // QR Table session & fulfillment mode
  selectedTableId: number | null;
  setSelectedTableId: (id: number | null) => void;
  qrTableBanner: RestaurantTable | null;
  orderMode: 'dine_in' | 'qr_table' | 'takeaway' | 'delivery';
  setOrderMode: (mode: 'dine_in' | 'qr_table' | 'takeaway' | 'delivery') => void;

  // User / Role Live Data
  orders: Order[];
  reservations: Reservation[];
  activeTrackedOrder: Order | null;
  setActiveTrackedOrder: (order: Order | null) => void;

  // Cart
  cart: CartEntry[];
  cartCount: number;
  cartSubtotal: number;
  addToCart: (item: MenuItem, qty?: number, opts?: { spiceLevel?: string; notes?: string }) => void;
  updateCartQty: (menuItemId: number, qty: number) => void;
  removeFromCart: (menuItemId: number) => void;
  clearCart: () => void;

  // Permissions & Actions
  can: (perm: keyof ManagerPermissions) => boolean;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  refreshBootstrap: () => Promise<void>;
  refreshUserActivity: () => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<UserProfile>;
  registerCustomer: (data: { name: string; email: string; phone: string; address: string; password: string }) => Promise<UserProfile>;
  claimInitialManager: (data: { name: string; email: string; phone: string; password: string }) => Promise<UserProfile>;
  logout: () => Promise<void>;
  // Billing & Receipt state
  selectedPaymentMethod: PaymentMethodType;
  setSelectedPaymentMethod: (method: PaymentMethodType) => void;
  paymentConfig: { razorpayConfigured: boolean; keyId: string | null; mode?: 'test' | 'live' | 'unconfigured' };
  refreshPaymentConfig: () => Promise<void>;
  billingVersion: number;
  receiptTarget: { invoiceNumber: string; orderCode?: string; invoiceToken?: string } | null;
  openReceiptForOrder: (order: Order) => void;
  openReceiptByInvoice: (invoiceNumber: string, orderCode?: string, invoiceToken?: string) => void;
  closeReceipt: () => void;
  rememberInvoiceToken: (orderCode: string, token: string) => void;
  getInvoiceToken: (orderCode: string) => string;

  popupAlerts: PopupAlert[];
  dismissPopupAlert: (id: string) => void;
  pushToast: (type: 'success' | 'error' | 'info', text: string) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
}

const TOKEN_STORAGE_KEY = 'tadkatimes_auth_token';
const INVOICE_TOKEN_SESSION_KEY = 'tadkatimes_invoice_tokens';

function safeStorageGet(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  } catch {
    // ignore storage errors in restricted/private browser contexts
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [view, setView] = useState<WorkspaceView>('customer');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [appToken, setAppToken] = useState<string | null>(() => safeStorageGet(TOKEN_STORAGE_KEY));
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [hasManagerAccount, setHasManagerAccount] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [categories, setCategories] = useState<FoodCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [settings, setSettings] = useState<RestaurantSettings | null>(null);

  const [selectedTableId, setSelectedTableId] = useState<number | null>(null);
  const [orderMode, setOrderMode] = useState<'dine_in' | 'qr_table' | 'takeaway' | 'delivery'>('takeaway');
  const [pendingQrTableNumber, setPendingQrTableNumber] = useState<string | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [activeTrackedOrder, setActiveTrackedOrder] = useState<Order | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethodType>('upi');
  const [paymentConfig, setPaymentConfig] = useState<{
    razorpayConfigured: boolean;
    keyId: string | null;
    mode?: 'test' | 'live' | 'unconfigured';
  }>({
    razorpayConfigured: false,
    keyId: null,
    mode: 'unconfigured',
  });
  const [billingVersion, setBillingVersion] = useState(0);
  const [receiptTarget, setReceiptTarget] = useState<{
    invoiceNumber: string;
    orderCode?: string;
    invoiceToken?: string;
  } | null>(null);
  const invoiceTokensRef = useRef<Record<string, string>>((() => {
    try {
      const raw = typeof window !== 'undefined' ? window.sessionStorage.getItem(INVOICE_TOKEN_SESSION_KEY) : null;
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  })());

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [popupAlerts, setPopupAlerts] = useState<PopupAlert[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const socketRef = useRef<Socket | null>(null);
  const userRoleRef = useRef<string | null>(null);
  const seenAlertKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    userRoleRef.current = user?.role ?? null;
  }, [user]);

  useEffect(() => {
    const handleUnlock = () => unlockNotificationAudio();
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  const dismissPopupAlert = useCallback((id: string) => {
    setPopupAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const pushPopupAlert = useCallback((kind: 'order' | 'reservation', title: string, message: string) => {
    const id = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setPopupAlerts((prev) => [...prev.slice(-2), { id, kind, title, message }]);
    setTimeout(() => {
      setPopupAlerts((prev) => prev.filter((a) => a.id !== id));
    }, 8000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const getBearerToken = useCallback(async (): Promise<string | null> => {
    if (firebaseUser) {
      try {
        return await firebaseUser.getIdToken();
      } catch {
        return appToken;
      }
    }
    return appToken;
  }, [firebaseUser, appToken]);

  const apiFetch = useCallback(
    async (url: string, init: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(init.headers);
      const token = await getBearerToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (typeof init.body === 'string' && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      return fetch(url, { ...init, headers });
    },
    [getBearerToken],
  );

  const rememberInvoiceToken = useCallback((orderCode: string, token: string) => {
    if (!orderCode || !token) return;
    invoiceTokensRef.current[orderCode] = token;
    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(INVOICE_TOKEN_SESSION_KEY, JSON.stringify(invoiceTokensRef.current));
      }
    } catch {
      // ignore sessionStorage write errors
    }
  }, []);

  const getInvoiceToken = useCallback((orderCode: string): string => {
    return invoiceTokensRef.current[orderCode] ?? '';
  }, []);

  const openReceiptByInvoice = useCallback((invoiceNumber: string, orderCode?: string, invoiceToken?: string) => {
    if (!invoiceNumber) return;
    if (orderCode && invoiceToken) {
      rememberInvoiceToken(orderCode, invoiceToken);
    }
    setReceiptTarget({
      invoiceNumber,
      orderCode,
      invoiceToken: invoiceToken || (orderCode ? invoiceTokensRef.current[orderCode] : undefined),
    });
  }, [rememberInvoiceToken]);

  const openReceiptForOrder = useCallback(
    (order: Order) => {
      const invNum = order.invoice?.invoiceNumber;
      if (!invNum) {
        pushToast('info', `Invoice is not generated yet for ${order.orderCode}.`);
        return;
      }
      const tok = order.invoice?.accessToken || invoiceTokensRef.current[order.orderCode];
      if (tok) {
        rememberInvoiceToken(order.orderCode, tok);
      }
      setReceiptTarget({
        invoiceNumber: invNum,
        orderCode: order.orderCode,
        invoiceToken: tok,
      });
    },
    [pushToast, rememberInvoiceToken],
  );

  const closeReceipt = useCallback(() => {
    setReceiptTarget(null);
  }, []);

  const refreshPaymentConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/payments/config', { cache: 'no-store' });
      if (res.ok) {
        const pData = await res.json();
        setPaymentConfig({
          razorpayConfigured: Boolean(pData.razorpayConfigured),
          keyId: pData.keyId ?? null,
          mode: pData.mode ?? (pData.razorpayConfigured ? 'test' : 'unconfigured'),
        });
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshBootstrap = useCallback(async () => {
    setBootstrapError(null);
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);
      try {
        const [bootRes, setupRes, payCfgRes] = await Promise.all([
          fetch('/api/bootstrap', { cache: 'no-store', signal: controller.signal }),
          fetch('/api/auth/setup-status', { cache: 'no-store', signal: controller.signal }),
          fetch('/api/payments/config', { cache: 'no-store', signal: controller.signal }).catch(() => null),
        ]);
        if (bootRes.ok) {
          const data = await bootRes.json();
          setCategories(data.categories ?? []);
          setMenuItems(data.menuItems ?? []);
          setTables(data.tables ?? []);
          setOffers(data.offers ?? []);
          setReviews(data.reviews ?? []);
          setSettings(data.settings ?? null);

          if (setupRes.ok) {
            const sData = await setupRes.json();
            setHasManagerAccount(Boolean(sData.hasManager));
          }
          if (payCfgRes && payCfgRes.ok) {
            const pData = await payCfgRes.json();
            setPaymentConfig({
              razorpayConfigured: Boolean(pData.razorpayConfigured),
              keyId: pData.keyId ?? null,
              mode: pData.mode ?? (pData.razorpayConfigured ? 'test' : 'unconfigured'),
            });
          }
          clearTimeout(timeoutId);
          setLoading(false);
          return;
        }
        clearTimeout(timeoutId);
        if (attempt < maxAttempts && (bootRes.status === 502 || bootRes.status === 503 || bootRes.status === 504)) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        setBootstrapError('Unable to reach the restaurant server right now.');
        setLoading(false);
        return;
      } catch (error) {
        clearTimeout(timeoutId);
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        console.error('Failed to load bootstrap data:', error);
        setBootstrapError('Connection timed out or server is starting. Please tap Retry.');
        setLoading(false);
        return;
      }
    }
  }, []);

  const refreshUserActivity = useCallback(async () => {
    const token = await getBearerToken();
    if (!token) {
      setOrders([]);
      setReservations([]);
      return;
    }
    try {
      const [ordRes, resRes] = await Promise.all([
        apiFetch('/api/orders'),
        apiFetch('/api/reservations'),
      ]);
      if (ordRes.ok) {
        const d = await ordRes.json();
        setOrders(d.orders ?? []);
      }
      if (resRes.ok) {
        const d = await resRes.json();
        setReservations(d.reservations ?? []);
      }
    } catch (error) {
      console.error('Failed to refresh user activity:', error);
    }
  }, [apiFetch, getBearerToken]);

  // Initial URL check for QR Code Table Ordering (?table=T-01) and ?view=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tableParam = params.get('table');
    const viewParam = params.get('view');
    if (tableParam) {
      setPendingQrTableNumber(tableParam.toUpperCase());
    }
    if (viewParam === 'mobile' || viewParam === 'manager' || viewParam === 'kitchen') {
      setView(viewParam);
    }
    refreshBootstrap();
  }, [refreshBootstrap]);

  // Bind QR table param once tables load
  useEffect(() => {
    if (pendingQrTableNumber && tables.length > 0) {
      const normalizedParam = pendingQrTableNumber.replace(/\s+/g, '').toUpperCase();
      const paramNum = pendingQrTableNumber.replace(/\D+/g, '');
      const matched = tables.find((t) => {
        const tn = t.tableNumber.replace(/\s+/g, '').toUpperCase();
        const tNum = t.tableNumber.replace(/\D+/g, '');
        return tn === normalizedParam || (paramNum && tNum && Number(paramNum) === Number(tNum));
      });
      if (matched) {
        setSelectedTableId(matched.id);
        setOrderMode('qr_table');
        pushToast('info', `${matched.tableNumber} (${matched.zone}) selected via QR menu.`);
      }
      setPendingQrTableNumber(null);
    }
  }, [pendingQrTableNumber, tables, pushToast]);

  // Restore persisted email/password session token safely
  useEffect(() => {
    if (!appToken || firebaseUser) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/profile', {
          headers: { Authorization: `Bearer ${appToken}` },
          cache: 'no-store',
        });
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
        } else if (res.status === 401) {
          safeStorageRemove(TOKEN_STORAGE_KEY);
          setAppToken(null);
          setUser(null);
        }
      } catch {
        // ignore transient network errors during session restore
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [appToken, firebaseUser]);

  // Firebase Auth state & mobile redirect completion sync
  useEffect(() => {
    consumeGoogleRedirectResult().catch(() => {});
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        try {
          const token = await fbUser.getIdToken();
          const res = await fetch('/api/auth/sync', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const data = await res.json();
            setUser(data.user);
            setHasManagerAccount(true);
          }
        } catch (err) {
          console.error('Firebase sync failed:', err);
        }
      } else if (!appToken) {
        setUser(null);
      }
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, [appToken]);

  useEffect(() => {
    if (user) {
      refreshUserActivity();
    } else {
      setOrders([]);
      setReservations([]);
      setPopupAlerts([]);
    }
  }, [user, refreshUserActivity]);

  // Socket.IO Real-Time Integration (polling -> websocket upgrade for cross-carrier compatibility)
  useEffect(() => {
    const socket = io(API_BASE || undefined, { transports: ['polling', 'websocket'], upgrade: true, reconnectionAttempts: 10 });
    socketRef.current = socket;

    socket.on('menu:updated', () => {
      refreshBootstrap();
    });

    socket.on('table:updated', () => {
      refreshBootstrap();
    });

    socket.on('settings:updated', (newSettings: RestaurantSettings) => {
      setSettings(newSettings);
    });

    socket.on('review:created', (rev: ReviewItem) => {
      setReviews((prev) => (prev.some((r) => r.id === rev.id) ? prev : [rev, ...prev]));
    });

    socket.on('order:created', (order: Order) => {
      setOrders((prev) => (prev.some((o) => o.id === order.id) ? prev : [order, ...prev]));
      setActiveTrackedOrder((prev) => (prev && prev.orderCode === order.orderCode ? order : prev));

      const role = userRoleRef.current;
      const key = `order:${order.id}`;
      if (
        (role === 'owner' || role === 'manager' || role === 'kitchen') &&
        !seenAlertKeysRef.current.has(key)
      ) {
        seenAlertKeysRef.current.add(key);
        const itemCount = (order.items ?? []).reduce((sum, i) => sum + i.quantity, 0);
        const place = order.tableNumber || order.orderType.replace('_', ' ');
        playNotificationSound('order');
        pushPopupAlert(
          'order',
          `New Order Received • ${order.orderCode}`,
          `${order.customerName} (${place}) • ${itemCount} ${itemCount === 1 ? 'item' : 'items'} • ₹${Number(order.totalAmount || 0).toFixed(0)}`,
        );
      }
    });

    socket.on('order:updated', (order: Order) => {
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === order.id);
        return exists ? prev.map((o) => (o.id === order.id ? order : o)) : [order, ...prev];
      });
      setActiveTrackedOrder((prev) => (prev && prev.orderCode === order.orderCode ? order : prev));
    });

    socket.on('reservation:created', (resv: Reservation) => {
      setReservations((prev) => (prev.some((r) => r.id === resv.id) ? prev : [resv, ...prev]));

      const role = userRoleRef.current;
      const key = `reservation:${resv.id}`;
      if ((role === 'owner' || role === 'manager') && !seenAlertKeysRef.current.has(key)) {
        seenAlertKeysRef.current.add(key);
        playNotificationSound('reservation');
        pushPopupAlert(
          'reservation',
          `New Reservation Received • ${resv.reservationCode}`,
          `${resv.customerName} • ${resv.tableNumber || 'Table'} (${resv.guestsCount} guests) • ${resv.reservationDate} at ${resv.reservationTime}`,
        );
      }
    });

    socket.on('reservation:updated', (resv: Reservation) => {
      setReservations((prev) => {
        const exists = prev.some((r) => r.id === resv.id);
        return exists ? prev.map((r) => (r.id === resv.id ? resv : r)) : [resv, ...prev];
      });
    });

    socket.on('billing:updated', () => {
      setBillingVersion((v) => v + 1);
    });

    socket.on('paymentGateway:updated', () => {
      refreshPaymentConfig();
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [refreshBootstrap, refreshPaymentConfig, pushPopupAlert]);

  // Join Socket.IO rooms whenever user or tracked order changes
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket) return;
    if (user) {
      socket.emit('join:role', user.role);
      socket.emit('join:user', user.id);
    }
    if (activeTrackedOrder) {
      socket.emit('join:order', activeTrackedOrder.orderCode);
    }
  }, [user, activeTrackedOrder]);

  const loginWithGoogle = useCallback(async () => {
    try {
      const cred = await signInWithGoogle();
      if (!cred) {
        return;
      }
      const token = await cred.user.getIdToken();
      const res = await fetch('/api/auth/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Google sign-in sync failed.');
      }
      const data = await res.json();
      setUser(data.user);
      setAuthModalOpen(false);
      pushToast('success', `Welcome, ${data.user.name}!`);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/unauthorized-domain') {
        throw new Error('Google Sign-In is not enabled for this domain yet. Please sign in with Email & Password below.');
      }
      throw err;
    }
  }, [pushToast]);

  const loginWithEmail = useCallback(
    async (email: string, password: string): Promise<UserProfile> => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sign in failed.');
      safeStorageSet(TOKEN_STORAGE_KEY, data.token);
      setAppToken(data.token);
      setUser(data.user);
      setAuthModalOpen(false);
      pushToast('success', `Signed in as ${data.user.name}`);
      return data.user;
    },
    [pushToast],
  );

  const registerCustomer = useCallback(
    async (payload: { name: string; email: string; phone: string; address: string; password: string }): Promise<UserProfile> => {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed.');
      safeStorageSet(TOKEN_STORAGE_KEY, data.token);
      setAppToken(data.token);
      setUser(data.user);
      setAuthModalOpen(false);
      pushToast('success', `Account created! Welcome to Sunflower Restaurant, ${data.user.name}.`);
      return data.user;
    },
    [pushToast],
  );

  const claimInitialManager = useCallback(
    async (payload: { name: string; email: string; phone: string; password: string }): Promise<UserProfile> => {
      const res = await fetch('/api/auth/claim-manager', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to claim manager account.');
      safeStorageSet(TOKEN_STORAGE_KEY, data.token);
      setAppToken(data.token);
      setUser(data.user);
      setHasManagerAccount(true);
      setAuthModalOpen(false);
      pushToast('success', `Manager workspace claimed by ${data.user.name}.`);
      return data.user;
    },
    [pushToast],
  );

  const logout = useCallback(async () => {
    try {
      if (firebaseUser) {
        await logOutFirebase();
      }
    } catch {
      // ignore firebase signout error
    }
    safeStorageRemove(TOKEN_STORAGE_KEY);
    setAppToken(null);
    setUser(null);
    setOrders([]);
    setReservations([]);
    setPopupAlerts([]);
    if (view === 'manager' || view === 'kitchen') {
      setView('customer');
    }
    pushToast('info', 'Signed out.');
  }, [firebaseUser, view, pushToast]);

  const can = useCallback(
    (perm: keyof ManagerPermissions): boolean => {
      if (!user) return false;
      if (user.role === 'owner') return true;
      if (user.role === 'manager') return Boolean(user.permissions?.[perm]);
      return false;
    },
    [user],
  );

  // Cart helpers
  const addToCart = useCallback(
    (item: MenuItem, qty = 1, opts?: { spiceLevel?: string; notes?: string }) => {
      if (!item.isAvailable) {
        pushToast('error', `${item.name} is currently unavailable.`);
        return;
      }
      setCart((prev) => {
        const existing = prev.find((c) => c.item.id === item.id);
        if (existing) {
          return prev.map((c) =>
            c.item.id === item.id
              ? {
                  ...c,
                  quantity: c.quantity + qty,
                  spiceLevel: opts?.spiceLevel ?? c.spiceLevel,
                  notes: opts?.notes ?? c.notes,
                }
              : c,
          );
        }
        return [...prev, { item, quantity: qty, spiceLevel: opts?.spiceLevel, notes: opts?.notes }];
      });
      pushToast('success', `Added ${item.name} to order.`);
    },
    [pushToast],
  );

  const updateCartQty = useCallback((menuItemId: number, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((c) => c.item.id !== menuItemId));
      return;
    }
    setCart((prev) => prev.map((c) => (c.item.id === menuItemId ? { ...c, quantity: qty } : c)));
  }, []);

  const removeFromCart = useCallback((menuItemId: number) => {
    setCart((prev) => prev.filter((c) => c.item.id !== menuItemId));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
  }, []);

  const cartCount = useMemo(() => cart.reduce((sum, c) => sum + c.quantity, 0), [cart]);
  const cartSubtotal = useMemo(
    () =>
      cart.reduce((sum, c) => {
        const unit =
          c.item.discountPercent > 0
            ? Math.round(c.item.price * (1 - c.item.discountPercent / 100))
            : c.item.price;
        return sum + unit * c.quantity;
      }, 0),
    [cart],
  );

  const qrTableBanner = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? null,
    [tables, selectedTableId],
  );

  return (
    <AppContext.Provider
      value={{
        view,
        setView,
        user,
        authLoading,
        hasManagerAccount,
        authModalOpen,
        setAuthModalOpen,
        cartOpen,
        setCartOpen,
        loading,
        bootstrapError,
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
        cart,
        cartCount,
        cartSubtotal,
        addToCart,
        updateCartQty,
        removeFromCart,
        clearCart,
        can,
        apiFetch,
        refreshBootstrap,
        refreshUserActivity,
        loginWithGoogle,
        loginWithEmail,
        registerCustomer,
        claimInitialManager,
        logout,
        selectedPaymentMethod,
        setSelectedPaymentMethod,
        paymentConfig,
        refreshPaymentConfig,
        billingVersion,
        receiptTarget,
        openReceiptForOrder,
        openReceiptByInvoice,
        closeReceipt,
        rememberInvoiceToken,
        getInvoiceToken,
        popupAlerts,
        dismissPopupAlert,
        pushToast,
        toasts,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
