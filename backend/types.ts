export type UserRole = 'customer' | 'manager' | 'kitchen' | 'owner';

export interface ManagerPermissions {
  canEditMenu: boolean;
  canEditCategories: boolean;
  canManageOrders: boolean;
  canManageReservations: boolean;
  canManageTables: boolean;
  canViewReports: boolean;
  canManageOffers: boolean;
  canEditSettings: boolean;
}

export const DEFAULT_MANAGER_PERMISSIONS: ManagerPermissions = {
  canEditMenu: true,
  canEditCategories: true,
  canManageOrders: true,
  canManageReservations: true,
  canManageTables: true,
  canViewReports: true,
  canManageOffers: true,
  canEditSettings: false,
};

export interface UserProfile {
  id: number;
  uid: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  role: UserRole;
  permissions?: ManagerPermissions;
  orderCount?: number;
  totalSpent?: number;
  createdAt?: string;
}

export interface FoodCategory {
  id: number;
  name: string;
  slug: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
}

export interface MenuItem {
  id: number;
  categoryId: number;
  categoryName?: string;
  name: string;
  description: string;
  price: number;
  imageUrl: string;
  isVeg: boolean;
  spiceLevel: string;
  isAvailable: boolean;
  isFeatured: boolean;
  isSpecialOffer: boolean;
  offerLabel: string;
  discountPercent: number;
  prepTimeMinutes: number;
}

export interface RestaurantTable {
  id: number;
  tableNumber: string;
  capacity: number;
  zone: string;
  status: 'available' | 'occupied' | 'reserved' | string;
  qrCodeDataUrl: string;
  qrPath: string;
  isAvailableForSlot?: boolean;
  conflictReason?: string | null;
}

export interface OrderItem {
  id: number;
  orderId: number;
  menuItemId: number | null;
  itemName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export type PaymentMethodType =
  | 'upi'
  | 'credit_card'
  | 'debit_card'
  | 'net_banking'
  | 'cash'
  | 'pay_at_table'
  | 'gateway_other';

export interface PaymentRecord {
  id: number;
  orderId: number;
  amount: number;
  currency?: string;
  method: string;
  gateway?: string;
  status: string;
  transactionRef: string;
  gatewayOrderId?: string | null;
  gatewayPaymentId?: string | null;
  paidAt?: string | null;
  createdAt: string;
}

export interface InvoiceRecord {
  id: number;
  invoiceNumber: string;
  orderId: number;
  orderCode?: string;
  paymentId: number | null;
  userId: number | null;
  accessToken?: string;
  customerName: string;
  customerPhone: string;
  tableNumber: string;
  subtotal: number;
  discountAmount: number;
  taxPercent: number;
  taxAmount: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  transactionRef: string;
  issuedAt: string;
  updatedAt?: string;
  items?: OrderItem[];
  orderType?: string;
  specialNotes?: string;
}

export interface PaymentTransactionRecord {
  id: number;
  paymentId: number;
  orderId: number;
  orderCode?: string;
  gateway: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  method: string;
  amount: number;
  currency: string;
  status: string;
  failureReason: string;
  createdAt: string;
}

export interface RefundRecord {
  id: number;
  refundCode: string;
  paymentId: number;
  orderId: number;
  orderCode?: string;
  invoiceId: number | null;
  invoiceNumber?: string;
  gatewayRefundId: string | null;
  amount: number;
  reason: string;
  status: string;
  createdAt: string;
}

export interface PaymentGatewayDiagnostics {
  sdkInstalled: boolean;
  sdkPackage: string;
  keyIdConfigured: boolean;
  keySecretConfigured: boolean;
  webhookSecretConfigured: boolean;
  razorpayConfigured: boolean;
  mode: 'test' | 'live' | 'unconfigured';
  source: 'environment' | 'owner_settings' | 'none';
  credentialSource: 'Environment' | 'Owner Settings' | 'Missing';
  gatewayInitialized: boolean;
  sdkInitialized: boolean;
  databaseConfigLoaded: boolean;
  razorpayApiConnection: 'Success' | 'Failed' | 'Untested';
  configError: string | null;
  maskedKeyId: string | null;
  maskedKeySecret: string | null;
  lastTestedAt: string | null;
  lastTestStatus: string;
  lastTestMessage: string;
  envVars: {
    keyIdVar: string;
    keySecretVar: string;
    webhookSecretVar: string;
  };
}

export interface BillingOverviewResponse {
  summary: {
    totalSales: number;
    todayRevenue: number;
    onlinePayments: number;
    cashPayments: number;
    pendingPayments: number;
    failedTransactions: number;
    totalGeneratedBills: number;
    refundCount: number;
    refundAmount: number;
  };
  gatewayStatus: {
    razorpayConfigured: boolean;
    webhookConfigured: boolean;
    mode?: 'test' | 'live' | 'unconfigured';
    source?: 'environment' | 'owner_settings' | 'none';
  };
  invoices: InvoiceRecord[];
  transactions: PaymentTransactionRecord[];
  refunds: RefundRecord[];
}

export interface Order {
  id: number;
  orderCode: string;
  userId: number | null;
  tableId: number | null;
  tableNumber: string | null;
  tableZone: string | null;
  customerName: string;
  customerPhone: string;
  orderType: 'dine_in' | 'qr_table' | 'takeaway' | 'delivery' | string;
  status: 'pending' | 'preparing' | 'ready' | 'completed' | 'cancelled' | string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  promoCode: string;
  specialNotes: string;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  payment: PaymentRecord | null;
  invoice?: InvoiceRecord | null;
}

export interface Reservation {
  id: number;
  reservationCode: string;
  userId: number | null;
  tableId: number;
  tableNumber?: string;
  tableZone?: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  reservationDate: string;
  reservationTime: string;
  guestsCount: number;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled' | string;
  specialRequests: string;
  managerNote: string;
  createdAt: string;
  customerOrders?: Order[];
}

export interface NotificationItem {
  id: number;
  targetRole: string;
  userId: number | null;
  title: string;
  message: string;
  type: 'order' | 'reservation' | 'menu' | 'system' | string;
  referenceId: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface ReviewItem {
  id: number;
  customerName: string;
  rating: number;
  comment: string;
  menuItemId: number | null;
  createdAt: string;
}

export interface OfferItem {
  id: number;
  code: string;
  title: string;
  description: string;
  discountPercent: number;
  minOrderAmount: number;
  isActive: boolean;
  validUntil: string;
}

export interface RestaurantSettings {
  id: number;
  restaurantName: string;
  tagline: string;
  aboutText?: string;
  logoUrl?: string;
  heroBannerUrl?: string;
  address: string;
  phone: string;
  email: string;
  openingHours: string;
  taxPercent: number;
  acceptingOrders: boolean;
  defaultManagerPermissions?: string;
}

export interface AnalyticsResponse {
  summary: {
    totalOrders: number;
    activeOrders: number;
    completedOrders: number;
    totalRevenue: number;
    periodRevenue: number;
    periodOrderCount: number;
    avgOrderValue: number;
    totalReservations: number;
    pendingReservations: number;
    acceptedReservations: number;
    rejectedReservations: number;
    totalCustomers: number;
  };
  topDishes: Array<{ name: string; quantity: number; revenue: number }>;
  categorySales: Array<{ category: string; revenue: number }>;
  timeline: Array<{ label: string; orders: number; revenue: number }>;
}

export interface CartEntry {
  item: MenuItem;
  quantity: number;
  spiceLevel?: string;
  notes?: string;
}
