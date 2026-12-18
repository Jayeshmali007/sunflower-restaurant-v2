import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // 'customer' | 'manager' | 'kitchen' | 'owner'
  description: text('description').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID or internal UUID for email/password accounts
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  phone: text('phone').default(''),
  address: text('address').default(''),
  passwordHash: text('password_hash'),
  roleId: integer('role_id').references(() => roles.id),
  role: text('role').notNull().default('customer'), // 'customer' | 'manager' | 'kitchen' | 'owner'
  permissions: text('permissions').default(''), // JSON string of ManagerPermissions overrides
  resetCode: text('reset_code'),
  resetExpiresAt: timestamp('reset_expires_at'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const foodCategories = pgTable('food_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  slug: text('slug').notNull().unique(),
  description: text('description').default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
});

export const menuItems = pgTable('menu_items', {
  id: serial('id').primaryKey(),
  categoryId: integer('category_id')
    .references(() => foodCategories.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  price: doublePrecision('price').notNull(),
  imageUrl: text('image_url').default(''),
  isVeg: boolean('is_veg').notNull().default(true),
  spiceLevel: text('spice_level').notNull().default('Medium'), // 'Mild' | 'Medium' | 'Spicy'
  isAvailable: boolean('is_available').notNull().default(true),
  isFeatured: boolean('is_featured').notNull().default(false),
  isSpecialOffer: boolean('is_special_offer').notNull().default(false),
  offerLabel: text('offer_label').default(''),
  discountPercent: integer('discount_percent').notNull().default(0),
  prepTimeMinutes: integer('prep_time_minutes').notNull().default(18),
  createdAt: timestamp('created_at').defaultNow(),
});

export const restaurantTables = pgTable('restaurant_tables', {
  id: serial('id').primaryKey(),
  tableNumber: text('table_number').notNull().unique(),
  capacity: integer('capacity').notNull().default(4),
  zone: text('zone').notNull().default('Main Dining Hall'),
  status: text('status').notNull().default('available'), // 'available' | 'occupied' | 'reserved'
  qrCodeDataUrl: text('qr_code_data_url').default(''),
  qrPath: text('qr_path').default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

export const orders = pgTable('orders', {
  id: serial('id').primaryKey(),
  orderCode: text('order_code').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  tableId: integer('table_id').references(() => restaurantTables.id, { onDelete: 'set null' }),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone').default(''),
  orderType: text('order_type').notNull().default('dine_in'), // 'dine_in' | 'qr_table' | 'takeaway' | 'delivery'
  status: text('status').notNull().default('pending'), // 'pending' | 'preparing' | 'ready' | 'completed' | 'cancelled'
  subtotal: doublePrecision('subtotal').notNull().default(0),
  discountAmount: doublePrecision('discount_amount').notNull().default(0),
  taxAmount: doublePrecision('tax_amount').notNull().default(0),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  promoCode: text('promo_code').default(''),
  specialNotes: text('special_notes').default(''),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  menuItemId: integer('menu_item_id').references(() => menuItems.id, { onDelete: 'set null' }),
  itemName: text('item_name').notNull(),
  unitPrice: doublePrecision('unit_price').notNull(),
  quantity: integer('quantity').notNull(),
  lineTotal: doublePrecision('line_total').notNull(),
});

export const reservations = pgTable('reservations', {
  id: serial('id').primaryKey(),
  reservationCode: text('reservation_code').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  tableId: integer('table_id')
    .references(() => restaurantTables.id, { onDelete: 'cascade' })
    .notNull(),
  customerName: text('customer_name').notNull(),
  customerEmail: text('customer_email').default(''),
  customerPhone: text('customer_phone').notNull(),
  reservationDate: text('reservation_date').notNull(), // YYYY-MM-DD
  reservationTime: text('reservation_time').notNull(), // HH:mm
  guestsCount: integer('guests_count').notNull(),
  status: text('status').notNull().default('pending'), // 'pending' | 'accepted' | 'rejected' | 'cancelled'
  specialRequests: text('special_requests').default(''),
  managerNote: text('manager_note').default(''),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  targetRole: text('target_role').notNull().default('all'), // 'customer' | 'manager' | 'kitchen' | 'all'
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  message: text('message').notNull(),
  type: text('type').notNull().default('order'), // 'order' | 'reservation' | 'menu' | 'system'
  referenceId: integer('reference_id'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  amount: doublePrecision('amount').notNull(),
  currency: text('currency').notNull().default('INR'),
  method: text('method').notNull().default('cash'), // 'upi' | 'credit_card' | 'debit_card' | 'net_banking' | 'cash' | 'pay_at_table' | 'gateway_other'
  gateway: text('gateway').notNull().default('internal'), // 'razorpay' | 'cash' | 'pay_at_table'
  status: text('status').notNull().default('pending'), // 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded'
  transactionRef: text('transaction_ref').notNull(),
  gatewayOrderId: text('gateway_order_id'),
  gatewayPaymentId: text('gateway_payment_id'),
  paidAt: timestamp('paid_at'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  invoiceNumber: text('invoice_number').notNull().unique(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  paymentId: integer('payment_id').references(() => payments.id, { onDelete: 'set null' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  accessToken: text('access_token').notNull(),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone').default(''),
  tableNumber: text('table_number').default(''),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  discountAmount: doublePrecision('discount_amount').notNull().default(0),
  taxPercent: doublePrecision('tax_percent').notNull().default(5),
  taxAmount: doublePrecision('tax_amount').notNull().default(0),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  paymentMethod: text('payment_method').notNull().default('cash'),
  paymentStatus: text('payment_status').notNull().default('pending'),
  transactionRef: text('transaction_ref').default(''),
  issuedAt: timestamp('issued_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const paymentTransactions = pgTable('payment_transactions', {
  id: serial('id').primaryKey(),
  paymentId: integer('payment_id')
    .references(() => payments.id, { onDelete: 'cascade' })
    .notNull(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  gateway: text('gateway').notNull().default('internal'),
  gatewayOrderId: text('gateway_order_id'),
  gatewayPaymentId: text('gateway_payment_id'),
  gatewaySignature: text('gateway_signature'),
  method: text('method').notNull(),
  amount: doublePrecision('amount').notNull(),
  currency: text('currency').notNull().default('INR'),
  status: text('status').notNull(), // 'created' | 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'refunded'
  failureReason: text('failure_reason').default(''),
  idempotencyKey: text('idempotency_key').unique(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const refunds = pgTable('refunds', {
  id: serial('id').primaryKey(),
  refundCode: text('refund_code').notNull().unique(),
  paymentId: integer('payment_id')
    .references(() => payments.id, { onDelete: 'cascade' })
    .notNull(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  invoiceId: integer('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
  processedByUserId: integer('processed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  gatewayRefundId: text('gateway_refund_id'),
  amount: doublePrecision('amount').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('processed'), // 'pending' | 'processed' | 'failed'
  createdAt: timestamp('created_at').defaultNow(),
});

export const reviews = pgTable('reviews', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  menuItemId: integer('menu_item_id').references(() => menuItems.id, { onDelete: 'set null' }),
  customerName: text('customer_name').notNull(),
  rating: integer('rating').notNull(),
  comment: text('comment').notNull(),
  isFeatured: boolean('is_featured').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
});

export const offers = pgTable('offers', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  discountPercent: integer('discount_percent').notNull(),
  minOrderAmount: doublePrecision('min_order_amount').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  validUntil: text('valid_until').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const restaurantSettings = pgTable('restaurant_settings', {
  id: serial('id').primaryKey(),
  restaurantName: text('restaurant_name').notNull().default('Sunflower Restaurant'),
  tagline: text('tagline').notNull().default('Good Food · Good Mood — Wood-Fired Tandoor & Authentic Maharashtrian Kitchen'),
  aboutText: text('about_text').notNull().default('Hand-ground Khandeshi spices, live charcoal tandoor, and slow-simmered family recipes served fresh in Shirpur, Dhule.'),
  logoUrl: text('logo_url').notNull().default(''),
  heroBannerUrl: text('hero_banner_url').notNull().default(''),
  address: text('address').notNull().default('Main Road, Karvand Naka, Shirpur, Dhule, Maharashtra 425405'),
  phone: text('phone').notNull().default('+91 98234 56789'),
  email: text('email').notNull().default('hello@sunflowerrestaurant.in'),
  openingHours: text('opening_hours').notNull().default('11:00 AM - 11:30 PM Daily'),
  taxPercent: doublePrecision('tax_percent').notNull().default(5),
  acceptingOrders: boolean('accepting_orders').notNull().default(true),
  defaultManagerPermissions: text('default_manager_permissions').notNull().default('{"canEditMenu":true,"canEditCategories":true,"canManageOrders":true,"canManageReservations":true,"canManageTables":true,"canViewReports":true,"canManageOffers":true,"canEditSettings":false}'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const paymentGatewaySettings = pgTable('payment_gateway_settings', {
  id: serial('id').primaryKey(),
  provider: text('provider').notNull().unique().default('razorpay'),
  keyId: text('key_id').notNull().default(''),
  encryptedKeySecret: text('encrypted_key_secret').notNull().default(''),
  encryptedWebhookSecret: text('encrypted_webhook_secret').notNull().default(''),
  mode: text('mode').notNull().default('unconfigured'), // 'test' | 'live' | 'unconfigured'
  lastTestedAt: timestamp('last_tested_at'),
  lastTestStatus: text('last_test_status').notNull().default(''),
  lastTestMessage: text('last_test_message').notNull().default(''),
  updatedByUserId: integer('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// Relations
export const foodCategoriesRelations = relations(foodCategories, ({ many }) => ({
  items: many(menuItems),
}));

export const menuItemsRelations = relations(menuItems, ({ one }) => ({
  category: one(foodCategories, {
    fields: [menuItems.categoryId],
    references: [foodCategories.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, {
    fields: [orders.userId],
    references: [users.id],
  }),
  table: one(restaurantTables, {
    fields: [orders.tableId],
    references: [restaurantTables.id],
  }),
  items: many(orderItems),
  payments: many(payments),
  invoice: one(invoices),
  transactions: many(paymentTransactions),
  refunds: many(refunds),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  menuItem: one(menuItems, {
    fields: [orderItems.menuItemId],
    references: [menuItems.id],
  }),
}));

export const reservationsRelations = relations(reservations, ({ one }) => ({
  user: one(users, {
    fields: [reservations.userId],
    references: [users.id],
  }),
  table: one(restaurantTables, {
    fields: [reservations.tableId],
    references: [restaurantTables.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one, many }) => ({
  order: one(orders, {
    fields: [payments.orderId],
    references: [orders.id],
  }),
  transactions: many(paymentTransactions),
  refunds: many(refunds),
}));

export const invoicesRelations = relations(invoices, ({ one }) => ({
  order: one(orders, {
    fields: [invoices.orderId],
    references: [orders.id],
  }),
  payment: one(payments, {
    fields: [invoices.paymentId],
    references: [payments.id],
  }),
}));

export const paymentTransactionsRelations = relations(paymentTransactions, ({ one }) => ({
  payment: one(payments, {
    fields: [paymentTransactions.paymentId],
    references: [payments.id],
  }),
  order: one(orders, {
    fields: [paymentTransactions.orderId],
    references: [orders.id],
  }),
}));

export const refundsRelations = relations(refunds, ({ one }) => ({
  payment: one(payments, {
    fields: [refunds.paymentId],
    references: [payments.id],
  }),
  order: one(orders, {
    fields: [refunds.orderId],
    references: [orders.id],
  }),
  invoice: one(invoices, {
    fields: [refunds.invoiceId],
    references: [invoices.id],
  }),
}));
