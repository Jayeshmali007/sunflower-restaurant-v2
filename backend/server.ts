import 'dotenv/config';
import fs from 'fs';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import bcrypt from 'bcryptjs';
import { Server as SocketIOServer } from 'socket.io';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';

import { db } from './db/index.ts';
import {
  foodCategories,
  invoices,
  menuItems,
  notifications,
  offers,
  orderItems,
  orders,
  paymentTransactions,
  payments,
  refunds,
  reservations,
  restaurantSettings,
  restaurantTables,
  reviews,
  roles,
  users,
} from './db/schema.ts';
import { ensureDatabaseSeeded, generateTableQrDataUrl, syncTableQrUrlsIfNeeded } from './db/seed.ts';
import {
  clearRazorpayOwnerSettings,
  createRazorpayOrder,
  createRazorpayRefund,
  fetchRazorpayPayment,
  getRazorpayConfigStatus,
  getRazorpayDiagnostics,
  hydrateRazorpayConfigFromDb,
  saveRazorpayOwnerSettings,
  testRazorpayConnection,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from './lib/razorpay.ts';
import { generateBillingReportPdfBuffer, generateInvoicePdfBuffer } from './lib/pdfInvoice.ts';
import {
  allOwnerPermissions,
  optionalAuth,
  parsePermissionsJson,
  requireAuth,
  requirePermission,
  requireRole,
  resolveUserPermissions,
  signAppToken,
  type AuthRequest,
  type AuthenticatedUser,
  type ManagerPermissions,
  type UserRole,
} from './middleware/auth.ts';
import { DEFAULT_MANAGER_PERMISSIONS } from './types.ts';

dotenv.config();

interface RawBodyRequest extends express.Request {
  rawBody?: Buffer;
}

const PORT = Number(process.env['PORT']) || 3000;
const app = express();
const httpServer = http.createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: true,
    credentials: true,
  },
});

app.set('trust proxy', 1);
// CORS for split deployment (frontend on another domain, e.g. Vercel). Set CORS_ORIGINS to a
// comma-separated list, e.g. "https://my-site.vercel.app,https://www.mydomain.com".
const corsOrigins = (process.env['CORS_ORIGINS'] || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && corsOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.use(
  express.json({
    limit: '6mb',
    verify: (req, _res, buf) => {
      (req as RawBodyRequest).rawBody = buf;
    },
  }),
);

// Socket.IO room subscriptions
io.on('connection', (socket) => {
  socket.on('join:role', (role: string) => {
    if (role === 'owner' || role === 'manager' || role === 'kitchen' || role === 'customer') {
      socket.join(`role:${role}`);
    }
  });
  socket.on('join:user', (userId: number | string) => {
    if (userId) {
      socket.join(`user:${userId}`);
    }
  });
  socket.on('join:order', (orderCode: string) => {
    if (typeof orderCode === 'string' && orderCode.trim()) {
      socket.join(`order:${orderCode.trim()}`);
    }
  });
});

function sortTablesNumerically<T extends { tableNumber: string; id: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const na = parseInt(a.tableNumber.replace(/\D+/g, ''), 10);
    const nb = parseInt(b.tableNumber.replace(/\D+/g, ''), 10);
    if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
    return a.id - b.id;
  });
}

function getRequestBaseUrl(req: express.Request): string {
  const rawProtoHeader = String(req.headers['x-forwarded-proto'] ?? req.protocol ?? 'http')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = rawProtoHeader === 'https' ? 'https' : 'http';

  const rawHostHeader = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const safeHost = /^[a-z0-9.-]+(:\d{1,5})?$/.test(rawHostHeader) ? rawHostHeader : '';
  const hostnameOnly = safeHost.split(':')[0];
  const isLocalRequestHost =
    !hostnameOnly || hostnameOnly === 'localhost' || hostnameOnly === '127.0.0.1' || hostnameOnly === '0.0.0.0';
  const isDevPreviewRequestHost = hostnameOnly.startsWith('ais-dev-');

  const rawAppUrl = process.env['APP_URL']?.trim().replace(/\/+$/, '') ?? '';
  let validEnvOrigin = '';
  let envHostname = '';
  if (rawAppUrl && rawAppUrl !== 'MY_APP_URL') {
    try {
      const parsed = new URL(rawAppUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        validEnvOrigin = parsed.origin;
        envHostname = parsed.hostname.toLowerCase();
      }
    } catch {
      // ignore invalid APP_URL
    }
  }

  // If served on a public non-ais-dev domain (e.g. Cloud Run *.run.app or published URL),
  // prefer that live public origin so QR codes never point back to the private ais-dev workspace.
  if (safeHost && !isLocalRequestHost && !isDevPreviewRequestHost) {
    if (!validEnvOrigin || envHostname.startsWith('ais-dev-') || envHostname !== hostnameOnly) {
      return `${proto}://${safeHost}`;
    }
  }

  if (validEnvOrigin) {
    return validEnvOrigin;
  }

  return `${proto}://${safeHost || `localhost:${PORT}`}`;
}

function isValidImageInput(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/assets/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.length <= 4_500_000;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function createAndBroadcastNotification(params: {
  targetRole: 'customer' | 'manager' | 'owner' | 'kitchen' | 'all';
  userId?: number | null;
  title: string;
  message: string;
  type: 'order' | 'reservation' | 'menu' | 'system';
  referenceId?: number | null;
}) {
  const [notif] = await db
    .insert(notifications)
    .values({
      targetRole: params.targetRole,
      userId: params.userId ?? null,
      title: params.title,
      message: params.message,
      type: params.type,
      referenceId: params.referenceId ?? null,
    })
    .returning();

  if (params.userId) {
    io.to(`user:${params.userId}`).emit('notification:new', notif);
  }
  if (params.targetRole === 'all') {
    io.emit('notification:new', notif);
  } else {
    io.to(`role:${params.targetRole}`).emit('notification:new', notif);
    if (params.targetRole === 'manager') {
      io.to('role:owner').emit('notification:new', notif);
    }
  }
  return notif;
}

async function enrichOrders(orderRows: (typeof orders.$inferSelect)[], includeInvoiceToken = true) {
  if (orderRows.length === 0) return [];
  const orderIds = orderRows.map((o) => o.id);
  const [allItems, allPayments, allInvoices, allTables] = await Promise.all([
    db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
    db.select().from(payments).where(inArray(payments.orderId, orderIds)),
    db.select().from(invoices).where(inArray(invoices.orderId, orderIds)),
    db.select().from(restaurantTables),
  ]);
  const tableMap = new Map(allTables.map((t) => [t.id, t]));

  return orderRows.map((o) => {
    const inv = allInvoices.find((i) => i.orderId === o.id) ?? null;
    const safeInvoice = inv
      ? includeInvoiceToken
        ? inv
        : { ...inv, accessToken: undefined }
      : null;
    return {
      ...o,
      tableNumber: o.tableId ? tableMap.get(o.tableId)?.tableNumber ?? null : null,
      tableZone: o.tableId ? tableMap.get(o.tableId)?.zone ?? null : null,
      items: allItems.filter((i) => i.orderId === o.id),
      payment: allPayments.find((p) => p.orderId === o.id) ?? null,
      invoice: safeInvoice,
    };
  });
}

const VALID_PAYMENT_METHODS = [
  'upi',
  'credit_card',
  'debit_card',
  'net_banking',
  'cash',
  'pay_at_table',
  'gateway_other',
] as const;

function isOnlinePaymentMethod(method: string): boolean {
  return ['upi', 'credit_card', 'debit_card', 'net_banking', 'gateway_other'].includes(method);
}

function timingSafeCompareToken(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function canAccessInvoice(
  inv: typeof invoices.$inferSelect,
  authUser: AuthenticatedUser | undefined,
  tokenParam: string,
): boolean {
  if (authUser && (authUser.role === 'owner' || authUser.role === 'manager')) {
    return true;
  }
  if (authUser && inv.userId && inv.userId === authUser.id) {
    return true;
  }
  if (tokenParam && timingSafeCompareToken(inv.accessToken, tokenParam)) {
    return true;
  }
  return false;
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function normalizePhoneLast10(phone: string | null | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 7 ? digits.slice(-10) : '';
}

function doesOrderBelongToReservation(
  order: { userId: number | null; customerName: string | null | undefined; customerPhone: string | null | undefined },
  reservation: { userId: number | null; customerName: string | null | undefined; customerPhone: string | null | undefined },
): boolean {
  if (order.userId && reservation.userId && order.userId === reservation.userId) {
    return true;
  }
  const orderPhone = normalizePhoneLast10(order.customerPhone);
  const resPhone = normalizePhoneLast10(reservation.customerPhone);
  if (orderPhone && resPhone) {
    return orderPhone === resPhone;
  }
  const orderName = String(order.customerName ?? '').trim().toLowerCase();
  const resName = String(reservation.customerName ?? '').trim().toLowerCase();
  return Boolean(orderName && resName && orderName === resName);
}

// Health checks for Cloud Run & uptime monitoring
app.get('/healthz', (_req, res) => {
  res.status(200).json({ ok: true, status: 'up' });
});

app.get('/api/health', async (_req, res) => {
  try {
    await db.execute(sql`SELECT 1`);
    res.status(200).json({ ok: true, database: 'connected' });
  } catch (error) {
    console.error('Database health check failed:', error);
    res.status(503).json({ ok: false, database: 'unavailable' });
  }
});

// Lazy seed on API traffic (zero startup probes)
app.use('/api', async (req, res, next) => {
  try {
    const requestBaseUrl = getRequestBaseUrl(req);
    await ensureDatabaseSeeded(requestBaseUrl);
    await syncTableQrUrlsIfNeeded(requestBaseUrl);
    next();
  } catch (error) {
    console.error('Lazy initialization error:', error);
    res.status(503).json({ error: 'Database is initializing. Please retry in a moment.' });
  }
});

// ========================
// AUTHENTICATION ROUTES
// ========================
app.get('/api/auth/setup-status', async (_req, res) => {
  try {
    const existingOwners = await db.select({ id: users.id }).from(users).where(eq(users.role, 'owner')).limit(1);
    const existingManagers = await db.select({ id: users.id }).from(users).where(eq(users.role, 'manager')).limit(1);
    res.json({
      hasOwner: existingOwners.length > 0,
      hasManager: existingOwners.length > 0 || existingManagers.length > 0,
    });
  } catch (error) {
    console.error('Setup status error:', error);
    res.status(500).json({ error: 'Failed to check setup status.' });
  }
});

app.post('/api/auth/claim-manager', async (req, res) => {
  try {
    const existingAdmins = await db
      .select({ id: users.id })
      .from(users)
      .where(or(eq(users.role, 'owner'), eq(users.role, 'manager')))
      .limit(1);
    if (existingAdmins.length > 0) {
      res.status(409).json({ error: 'An Owner/Manager account already exists. Please sign in with your account.' });
      return;
    }

    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const phone = String(req.body?.phone ?? '').trim();
    const password = String(req.body?.password ?? '');

    if (!name || !email || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Provide a valid name, email address, and password (minimum 6 characters).' });
      return;
    }

    const [roleRow] = await db.select().from(roles).where(eq(roles.name, 'owner')).limit(1);
    const passwordHash = await bcrypt.hash(password, 10);
    const uid = `local_${crypto.randomUUID()}`;

    const [created] = await db
      .insert(users)
      .values({
        uid,
        name,
        email,
        phone,
        passwordHash,
        role: 'owner',
        roleId: roleRow?.id ?? null,
      })
      .returning();

    const authUser: AuthenticatedUser = {
      id: created.id,
      uid: created.uid,
      name: created.name,
      email: created.email,
      phone: created.phone ?? '',
      address: created.address ?? '',
      role: 'owner',
      permissions: allOwnerPermissions(),
    };
    const token = signAppToken(authUser);
    res.status(201).json({ token, user: authUser });
  } catch (error) {
    console.error('Claim owner error:', error);
    res.status(500).json({ error: 'Failed to claim owner account.' });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const phone = String(req.body?.phone ?? '').trim();
    const address = String(req.body?.address ?? '').trim();
    const password = String(req.body?.password ?? '');

    if (!name || !email || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Please enter a valid name, email, and password (at least 6 characters).' });
      return;
    }

    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing[0]) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const [roleRow] = await db.select().from(roles).where(eq(roles.name, 'customer')).limit(1);
    const passwordHash = await bcrypt.hash(password, 10);
    const uid = `local_${crypto.randomUUID()}`;

    const [created] = await db
      .insert(users)
      .values({
        uid,
        name,
        email,
        phone,
        address,
        passwordHash,
        role: 'customer',
        roleId: roleRow?.id ?? null,
      })
      .returning();

    const authUser: AuthenticatedUser = {
      id: created.id,
      uid: created.uid,
      name: created.name,
      email: created.email,
      phone: created.phone ?? '',
      address: created.address ?? '',
      role: 'customer',
      permissions: await resolveUserPermissions('customer'),
    };
    const token = signAppToken(authUser);
    res.status(201).json({ token, user: authUser });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const password = String(req.body?.password ?? '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const [userRow] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!userRow || !userRow.passwordHash) {
      res.status(401).json({ error: 'Invalid email or password. (Google accounts should use Google Sign-In.)' });
      return;
    }

    const valid = await bcrypt.compare(password, userRow.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const role = (userRow.role as UserRole) || 'customer';
    const permissions = await resolveUserPermissions(role, userRow.permissions);
    const authUser: AuthenticatedUser = {
      id: userRow.id,
      uid: userRow.uid,
      name: userRow.name,
      email: userRow.email,
      phone: userRow.phone ?? '',
      address: userRow.address ?? '',
      role,
      permissions,
    };
    const token = signAppToken(authUser);
    res.json({ token, user: authUser });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const phone = String(req.body?.phone ?? '').trim();
    if (!email || !phone) {
      res.status(400).json({ error: 'Enter both your registered email and phone number to verify your identity.' });
      return;
    }

    const [userRow] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const cleanStoredPhone = (userRow?.phone ?? '').replace(/\D/g, '').slice(-10);
    const cleanInputPhone = phone.replace(/\D/g, '').slice(-10);

    if (!userRow || !cleanStoredPhone || cleanStoredPhone !== cleanInputPhone) {
      res.status(400).json({ error: 'No matching account found for that email and phone number.' });
      return;
    }

    const resetCode = String(crypto.randomInt(100000, 999999));
    const resetExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await db
      .update(users)
      .set({ resetCode, resetExpiresAt })
      .where(eq(users.id, userRow.id));

    res.json({
      verified: true,
      resetCode,
      message: 'Identity verified. Use the temporary 6-digit verification code to set a new password.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Password recovery failed.' });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const resetCode = String(req.body?.resetCode ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');

    if (!email || !resetCode || newPassword.length < 6) {
      res.status(400).json({ error: 'Provide email, verification code, and a new password (min 6 chars).' });
      return;
    }

    const [userRow] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (
      !userRow ||
      !userRow.resetCode ||
      userRow.resetCode !== resetCode ||
      !userRow.resetExpiresAt ||
      userRow.resetExpiresAt.getTime() < Date.now()
    ) {
      res.status(400).json({ error: 'Invalid or expired reset verification code.' });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await db
      .update(users)
      .set({ passwordHash, resetCode: null, resetExpiresAt: null })
      .where(eq(users.id, userRow.id));

    res.json({ message: 'Password updated successfully. You can now sign in.' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

app.post('/api/auth/sync', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

app.get('/api/profile', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

app.put('/api/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const name = String(req.body?.name ?? req.authUser!.name).trim();
    const phone = String(req.body?.phone ?? '').trim();
    const address = String(req.body?.address ?? '').trim();

    if (!name) {
      res.status(400).json({ error: 'Name cannot be empty.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ name, phone, address })
      .where(eq(users.id, req.authUser!.id))
      .returning();

    const role = (updated.role as UserRole) || 'customer';
    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        name: updated.name,
        email: updated.email,
        phone: updated.phone ?? '',
        address: updated.address ?? '',
        role,
        permissions: await resolveUserPermissions(role, updated.permissions),
      },
    });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// ========================
// PUBLIC STOREFRONT DATA
// ========================
app.get('/api/bootstrap', optionalAuth, async (_req: AuthRequest, res) => {
  try {
    const [cats, items, rawTables, activeOffers, allReviews, settingsRows] = await Promise.all([
      db.select().from(foodCategories).orderBy(foodCategories.sortOrder, foodCategories.id),
      db.select().from(menuItems).orderBy(desc(menuItems.isFeatured), menuItems.id),
      db.select().from(restaurantTables).orderBy(restaurantTables.id),
      db.select().from(offers).where(eq(offers.isActive, true)).orderBy(offers.id),
      db.select().from(reviews).orderBy(desc(reviews.createdAt)).limit(20),
      db.select().from(restaurantSettings).limit(1),
    ]);

    const tables = sortTablesNumerically(rawTables);
    const catMap = new Map(cats.map((c) => [c.id, c.name]));
    const enrichedItems = items.map((item) => ({
      ...item,
      categoryName: catMap.get(item.categoryId) ?? 'Specials',
    }));

    res.json({
      categories: cats,
      menuItems: enrichedItems,
      tables,
      offers: activeOffers,
      reviews: allReviews,
      settings: settingsRows[0] ?? null,
    });
  } catch (error) {
    console.error('Bootstrap error:', error);
    res.status(500).json({ error: 'Failed to load restaurant catalog.' });
  }
});

app.get('/api/menu', async (req, res) => {
  try {
    const search = String(req.query.search ?? '').trim();
    const categoryId = Number(req.query.categoryId);
    const vegOnly = req.query.vegOnly === 'true';

    const conditions = [];
    if (Number.isInteger(categoryId) && categoryId > 0) {
      conditions.push(eq(menuItems.categoryId, categoryId));
    }
    if (vegOnly) {
      conditions.push(eq(menuItems.isVeg, true));
    }
    if (search) {
      conditions.push(or(ilike(menuItems.name, `%${search}%`), ilike(menuItems.description, `%${search}%`)));
    }

    const cats = await db.select().from(foodCategories);
    const catMap = new Map(cats.map((c) => [c.id, c.name]));
    const rows = conditions.length
      ? await db.select().from(menuItems).where(and(...conditions)).orderBy(desc(menuItems.isFeatured), menuItems.id)
      : await db.select().from(menuItems).orderBy(desc(menuItems.isFeatured), menuItems.id);

    res.json({
      items: rows.map((r) => ({ ...r, categoryName: catMap.get(r.categoryId) ?? 'Specials' })),
    });
  } catch (error) {
    console.error('Menu fetch error:', error);
    res.status(500).json({ error: 'Failed to load menu items.' });
  }
});

app.get('/api/tables/availability', async (req, res) => {
  try {
    const date = String(req.query.date ?? '').trim();
    const time = String(req.query.time ?? '').trim();
    const guests = Math.max(1, Number(req.query.guests ?? 2));

    const allTables = sortTablesNumerically(await db.select().from(restaurantTables).orderBy(restaurantTables.id));
    if (!date || !time) {
      res.json({
        tables: allTables.map((t) => ({
          ...t,
          isAvailableForSlot: t.capacity >= guests,
          conflictReason: t.capacity < guests ? `Seats up to ${t.capacity}` : null,
        })),
      });
      return;
    }

    const existing = await db
      .select()
      .from(reservations)
      .where(
        and(
          eq(reservations.reservationDate, date),
          inArray(reservations.status, ['pending', 'accepted']),
        ),
      );

    const toMinutes = (hhmm: string) => {
      const [h, m] = hhmm.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };
    const requestedMin = toMinutes(time);

    const tablesWithAvailability = allTables.map((t) => {
      if (t.capacity < guests) {
        return { ...t, isAvailableForSlot: false, conflictReason: `Max capacity ${t.capacity} guests` };
      }
      const conflict = existing.find((r) => {
        if (r.tableId !== t.id) return false;
        return Math.abs(toMinutes(r.reservationTime) - requestedMin) < 90;
      });
      if (conflict) {
        return {
          ...t,
          isAvailableForSlot: false,
          conflictReason: `Booked at ${conflict.reservationTime}`,
        };
      }
      return { ...t, isAvailableForSlot: true, conflictReason: null };
    });

    res.json({ tables: tablesWithAvailability });
  } catch (error) {
    console.error('Table availability error:', error);
    res.status(500).json({ error: 'Failed to check table availability.' });
  }
});

app.post('/api/reviews', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const customerName = String(req.body?.customerName ?? req.authUser?.name ?? '').trim();
    const rating = Math.round(Number(req.body?.rating));
    const comment = String(req.body?.comment ?? '').trim();
    const menuItemId = req.body?.menuItemId ? Number(req.body.menuItemId) : null;

    if (!customerName || !comment || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Please provide your name, a 1-5 rating, and a review comment.' });
      return;
    }

    const [created] = await db
      .insert(reviews)
      .values({
        userId: req.authUser?.id ?? null,
        menuItemId,
        customerName,
        rating,
        comment,
        isFeatured: true,
      })
      .returning();

    io.emit('review:created', created);
    res.status(201).json({ review: created });
  } catch (error) {
    console.error('Review error:', error);
    res.status(500).json({ error: 'Failed to submit review.' });
  }
});

// ========================
// ORDERS, PAYMENTS & INVOICES
// ========================
app.get('/api/payments/config', async (_req, res) => {
  await hydrateRazorpayConfigFromDb(true);
  const status = getRazorpayConfigStatus();
  res.json({
    razorpayConfigured: status.razorpayConfigured,
    keyId: status.keyId,
    mode: status.mode,
    supportedMethods: [
      { id: 'upi', label: 'UPI Payment', online: true },
      { id: 'credit_card', label: 'Credit Card', online: true },
      { id: 'debit_card', label: 'Debit Card', online: true },
      { id: 'net_banking', label: 'Net Banking', online: true },
      { id: 'gateway_other', label: 'Other Gateway Methods', online: true },
      { id: 'cash', label: 'Cash', online: false },
      { id: 'pay_at_table', label: 'Pay at Table (Cash/Counter)', online: false },
    ],
  });
});

// Secure payment gateway health-check diagnostic endpoint (never exposes secrets or full keys)
app.get('/api/payments/health', async (_req, res) => {
  await hydrateRazorpayConfigFromDb(true);
  const initialDiag = getRazorpayDiagnostics();
  if (initialDiag.razorpayConfigured && initialDiag.sdkInitialized) {
    await testRazorpayConnection({ useCacheIfRecent: true });
  }
  const diag = getRazorpayDiagnostics();
  res.json({
    ok: diag.sdkInstalled && diag.sdkInitialized && diag.razorpayApiConnection === 'Success',
    sdkInstalled: diag.sdkInstalled,
    sdkPackage: diag.sdkPackage,
    keyIdConfigured: diag.keyIdConfigured,
    keySecretConfigured: diag.keySecretConfigured,
    webhookSecretConfigured: diag.webhookSecretConfigured,
    mode: diag.mode,
    source: diag.source,
    credentialSource: diag.credentialSource,
    gatewayInitialized: diag.gatewayInitialized,
    sdkInitialized: diag.sdkInitialized,
    databaseConfigLoaded: diag.databaseConfigLoaded,
    razorpayApiConnection: diag.razorpayApiConnection,
    configError: diag.configError,
    requiredEnvVars: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET'],
    optionalEnvVars: ['RAZORPAY_WEBHOOK_SECRET'],
  });
});

app.post('/api/orders', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];
    const customerName = String(req.body?.customerName ?? req.authUser?.name ?? '').trim();
    const customerPhone = String(req.body?.customerPhone ?? req.authUser?.phone ?? '').trim();
    const orderType = String(req.body?.orderType ?? 'dine_in');
    const tableId = req.body?.tableId ? Number(req.body.tableId) : null;
    const promoCode = String(req.body?.promoCode ?? '').trim().toUpperCase();
    const specialNotes = String(req.body?.specialNotes ?? '').trim();
    const rawMethod = String(req.body?.paymentMethod ?? 'cash').trim().toLowerCase();
    const paymentMethod = (VALID_PAYMENT_METHODS as readonly string[]).includes(rawMethod) ? rawMethod : 'cash';

    if (!customerName) {
      res.status(400).json({ error: 'Customer name is required to place an order.' });
      return;
    }
    if (itemsInput.length === 0) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }
    if (!['dine_in', 'qr_table', 'takeaway', 'delivery'].includes(orderType)) {
      res.status(400).json({ error: 'Invalid order type.' });
      return;
    }
    if ((orderType === 'dine_in' || orderType === 'qr_table') && !tableId) {
      res.status(400).json({ error: 'Please select a restaurant table for dine-in or QR table ordering.' });
      return;
    }

    const menuIds = itemsInput.map((i: { menuItemId: number }) => Number(i.menuItemId)).filter((id: number) => id > 0);
    if (menuIds.length === 0) {
      res.status(400).json({ error: 'Invalid menu items in cart.' });
      return;
    }

    const dbMenuRows = await db.select().from(menuItems).where(inArray(menuItems.id, menuIds));
    const menuMap = new Map(dbMenuRows.map((m) => [m.id, m]));

    let subtotal = 0;
    const preparedItems: Array<{ menuItemId: number; itemName: string; unitPrice: number; quantity: number; lineTotal: number }> = [];

    for (const entry of itemsInput) {
      const mId = Number(entry.menuItemId);
      const qty = Math.floor(Number(entry.quantity));
      const item = menuMap.get(mId);
      if (!item || !item.isAvailable) {
        res.status(400).json({ error: `${item?.name ?? 'Selected item'} is currently unavailable.` });
        return;
      }
      if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
        res.status(400).json({ error: `Invalid quantity for ${item.name}.` });
        return;
      }
      const discountedUnit = item.discountPercent > 0 ? Math.round(item.price * (1 - item.discountPercent / 100)) : item.price;
      const lineTotal = Number((discountedUnit * qty).toFixed(2));
      subtotal += lineTotal;
      preparedItems.push({
        menuItemId: item.id,
        itemName: item.name,
        unitPrice: discountedUnit,
        quantity: qty,
        lineTotal,
      });
    }

    let discountAmount = 0;
    if (promoCode) {
      const [offer] = await db.select().from(offers).where(and(eq(offers.code, promoCode), eq(offers.isActive, true))).limit(1);
      if (!offer) {
        res.status(400).json({ error: `Promo code "${promoCode}" is invalid or expired.` });
        return;
      }
      if (subtotal < offer.minOrderAmount) {
        res.status(400).json({ error: `Promo code "${promoCode}" requires a minimum order of ₹${offer.minOrderAmount}.` });
        return;
      }
      discountAmount = Number(((subtotal * offer.discountPercent) / 100).toFixed(2));
    }

    const [settingsRow] = await db.select().from(restaurantSettings).limit(1);
    if (settingsRow && !settingsRow.acceptingOrders) {
      res.status(400).json({ error: 'The kitchen is temporarily paused and not accepting new orders.' });
      return;
    }
    const taxPercent = settingsRow?.taxPercent ?? 5;
    const taxRate = taxPercent / 100;
    const taxable = Math.max(0, subtotal - discountAmount);
    const taxAmount = Number((taxable * taxRate).toFixed(2));
    const totalAmount = Number((taxable + taxAmount).toFixed(2));

    let tableRow: typeof restaurantTables.$inferSelect | undefined;
    if (tableId) {
      [tableRow] = await db.select().from(restaurantTables).where(eq(restaurantTables.id, tableId)).limit(1);
      if (!tableRow) {
        res.status(400).json({ error: 'Selected table does not exist.' });
        return;
      }
    }

    await hydrateRazorpayConfigFromDb(true);
    const orderCode = `SR-${Math.floor(1000 + crypto.randomInt(0, 8999))}`;
    const isOnline = isOnlinePaymentMethod(paymentMethod);
    const gatewayConfig = getRazorpayConfigStatus();

    if (isOnline && (!gatewayConfig.razorpayConfigured || !gatewayConfig.keyId)) {
      const diag = getRazorpayDiagnostics();
      res.status(503).json({
        error:
          diag.configError ||
          'Online payment gateway (Razorpay) is not configured yet. Select Cash Payment (Pay at Counter), or ask the Owner to configure Razorpay keys in Dashboard → Settings → Payment Gateway Settings.',
        gatewaySetupRequired: true,
      });
      return;
    }

    const { createdOrder, createdPayment, createdInvoice } = await db.transaction(async (tx) => {
      const [ord] = await tx
        .insert(orders)
        .values({
          orderCode,
          userId: req.authUser?.id ?? null,
          tableId,
          customerName,
          customerPhone,
          orderType,
          status: 'pending',
          subtotal,
          discountAmount,
          taxAmount,
          totalAmount,
          promoCode,
          specialNotes,
        })
        .returning();

      await tx.insert(orderItems).values(
        preparedItems.map((pi) => ({
          orderId: ord.id,
          ...pi,
        })),
      );

      const gatewayName = isOnline ? 'razorpay' : paymentMethod === 'pay_at_table' ? 'pay_at_table' : 'cash';
      const initialRef = isOnline
        ? `PENDING-${orderCode}-${crypto.randomInt(100, 999)}`
        : `${paymentMethod.toUpperCase()}-${orderCode}-${crypto.randomInt(100, 999)}`;

      // Payment status always starts as 'pending' — online payments become 'paid' ONLY after verified signature/webhook
      const [pay] = await tx
        .insert(payments)
        .values({
          orderId: ord.id,
          userId: req.authUser?.id ?? null,
          amount: totalAmount,
          currency: 'INR',
          method: paymentMethod,
          gateway: gatewayName,
          status: 'pending',
          transactionRef: initialRef,
        })
        .returning();

      const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const invoiceNumber = `INV-${dateStamp}-${String(ord.id).padStart(4, '0')}`;
      const [inv] = await tx
        .insert(invoices)
        .values({
          invoiceNumber,
          orderId: ord.id,
          paymentId: pay.id,
          userId: req.authUser?.id ?? null,
          accessToken: crypto.randomBytes(24).toString('hex'),
          customerName,
          customerPhone,
          tableNumber: tableRow?.tableNumber ?? '',
          subtotal,
          discountAmount,
          taxPercent,
          taxAmount,
          totalAmount,
          paymentMethod,
          paymentStatus: 'pending',
          transactionRef: initialRef,
        })
        .returning();

      await tx.insert(paymentTransactions).values({
        paymentId: pay.id,
        orderId: ord.id,
        gateway: gatewayName,
        method: paymentMethod,
        amount: totalAmount,
        currency: 'INR',
        status: isOnline ? 'created' : 'pending',
        idempotencyKey: `init-${ord.id}-${pay.id}`,
      });

      return { createdOrder: ord, createdPayment: pay, createdInvoice: inv };
    });

    let razorpayOrderPayload: { id: string; amount: number; currency: string; keyId: string } | null = null;

    if (isOnline) {
      try {
        const rpOrder = await createRazorpayOrder({
          amountInr: totalAmount,
          receipt: createdInvoice.invoiceNumber,
          notes: {
            orderId: String(createdOrder.id),
            orderCode: createdOrder.orderCode,
            invoiceNumber: createdInvoice.invoiceNumber,
          },
        });
        await db
          .update(payments)
          .set({ gatewayOrderId: rpOrder.id, updatedAt: new Date() })
          .where(eq(payments.id, createdPayment.id));
        await db.insert(paymentTransactions).values({
          paymentId: createdPayment.id,
          orderId: createdOrder.id,
          gateway: 'razorpay',
          gatewayOrderId: rpOrder.id,
          method: paymentMethod,
          amount: totalAmount,
          currency: 'INR',
          status: 'created',
          idempotencyKey: `rp-order-${rpOrder.id}`,
        });
        razorpayOrderPayload = {
          id: rpOrder.id,
          amount: rpOrder.amount,
          currency: rpOrder.currency,
          keyId: gatewayConfig.keyId!,
        };
      } catch (rpErr) {
        console.error('Razorpay order creation failed:', rpErr);
        const reason = rpErr instanceof Error ? rpErr.message : 'Payment gateway order creation failed.';
        await db
          .update(orders)
          .set({ status: 'cancelled', updatedAt: new Date() })
          .where(eq(orders.id, createdOrder.id));
        await db
          .update(payments)
          .set({ status: 'failed', updatedAt: new Date() })
          .where(eq(payments.id, createdPayment.id));
        await db
          .update(invoices)
          .set({ paymentStatus: 'failed', updatedAt: new Date() })
          .where(eq(invoices.id, createdInvoice.id));
        await db.insert(paymentTransactions).values({
          paymentId: createdPayment.id,
          orderId: createdOrder.id,
          gateway: 'razorpay',
          method: paymentMethod,
          amount: totalAmount,
          currency: 'INR',
          status: 'failed',
          failureReason: reason,
          idempotencyKey: `rp-err-${createdOrder.id}-${Date.now()}`,
        });
        res.status(502).json({
          error: `Razorpay payment initialization failed: ${reason}`,
          gatewayError: true,
        });
        return;
      }
    }

    if (tableId) {
      await db.update(restaurantTables).set({ status: 'occupied' }).where(eq(restaurantTables.id, tableId));
      io.emit('table:updated', { tableId, status: 'occupied' });
    }

    const [enriched] = await enrichOrders([createdOrder], true);
    io.to('role:kitchen').emit('order:created', enriched);
    io.to('role:manager').emit('order:created', enriched);
    io.to('role:owner').emit('order:created', enriched);
    io.to('role:manager').emit('billing:updated', { orderId: createdOrder.id });
    io.to('role:owner').emit('billing:updated', { orderId: createdOrder.id });
    if (req.authUser) {
      io.to(`user:${req.authUser.id}`).emit('order:created', enriched);
    }

    const tableTag = enriched.tableNumber ? ` (${enriched.tableNumber})` : ` (${orderType.replace('_', ' ')})`;
    await createAndBroadcastNotification({
      targetRole: 'kitchen',
      title: `New Order ${orderCode}${tableTag}`,
      message: `${customerName} ordered ${preparedItems.reduce((s, i) => s + i.quantity, 0)} items (₹${totalAmount}).`,
      type: 'order',
      referenceId: createdOrder.id,
    });
    await createAndBroadcastNotification({
      targetRole: 'manager',
      title: `Order Placed ${orderCode} (${createdInvoice.invoiceNumber})`,
      message: `₹${totalAmount} via ${paymentMethod.replace(/_/g, ' ').toUpperCase()} (${enriched.payment?.status ?? 'pending'}) from ${customerName}.`,
      type: 'order',
      referenceId: createdOrder.id,
    });

    res.status(201).json({
      order: enriched,
      invoice: enriched.invoice,
      razorpayOrder: razorpayOrderPayload,
      gatewaySetupRequired: false,
    });
  } catch (error) {
    console.error('Create order error:', error);
    res.status(500).json({ error: 'Failed to place order. Please try again.' });
  }
});

app.post('/api/payments/razorpay/create-order', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const orderId = Number(req.body?.orderId);
    const invoiceToken = String(req.body?.invoiceToken ?? '').trim();
    const requestedMethod = String(req.body?.paymentMethod ?? 'upi').trim().toLowerCase();

    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Valid orderId is required.' });
      return;
    }

    await hydrateRazorpayConfigFromDb(true);
    const gatewayConfig = getRazorpayConfigStatus();
    if (!gatewayConfig.razorpayConfigured || !gatewayConfig.keyId) {
      const diag = getRazorpayDiagnostics();
      res.status(503).json({
        error:
          diag.configError ||
          'Online payment gateway (Razorpay) is not configured yet. Please pay via Cash or ask staff to configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
        gatewaySetupRequired: true,
      });
      return;
    }

    const [inv] = await db.select().from(invoices).where(eq(invoices.orderId, orderId)).limit(1);
    const [ord] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    const [pay] = await db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1);

    if (!ord || !pay || !inv) {
      res.status(404).json({ error: 'Order billing record not found.' });
      return;
    }
    if (!canAccessInvoice(inv, req.authUser, invoiceToken)) {
      res.status(403).json({ error: 'Not authorized to initiate payment for this order.' });
      return;
    }
    if (pay.status === 'paid' || pay.status === 'refunded') {
      res.status(409).json({ error: `Order ${ord.orderCode} is already ${pay.status}. Duplicate payment blocked.` });
      return;
    }

    const method = isOnlinePaymentMethod(requestedMethod) ? requestedMethod : 'upi';
    const rpOrder = await createRazorpayOrder({
      amountInr: ord.totalAmount,
      receipt: inv.invoiceNumber,
      notes: {
        orderId: String(ord.id),
        orderCode: ord.orderCode,
        invoiceNumber: inv.invoiceNumber,
      },
    });

    await db
      .update(payments)
      .set({
        gateway: 'razorpay',
        method,
        gatewayOrderId: rpOrder.id,
        status: 'pending',
        updatedAt: new Date(),
      })
      .where(eq(payments.id, pay.id));

    await db
      .update(invoices)
      .set({ paymentMethod: method, paymentStatus: 'pending', updatedAt: new Date() })
      .where(eq(invoices.id, inv.id));

    await db.insert(paymentTransactions).values({
      paymentId: pay.id,
      orderId: ord.id,
      gateway: 'razorpay',
      gatewayOrderId: rpOrder.id,
      method,
      amount: ord.totalAmount,
      currency: 'INR',
      status: 'created',
      idempotencyKey: `rp-order-${rpOrder.id}`,
    });

    res.json({
      razorpayOrder: {
        id: rpOrder.id,
        amount: rpOrder.amount,
        currency: rpOrder.currency,
        keyId: gatewayConfig.keyId,
      },
    });
  } catch (error) {
    console.error('Create Razorpay order error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to initialize online payment.' });
  }
});

app.post('/api/payments/razorpay/verify', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const orderId = Number(req.body?.orderId);
    const razorpayOrderId = String(req.body?.razorpay_order_id ?? '').trim();
    const razorpayPaymentId = String(req.body?.razorpay_payment_id ?? '').trim();
    const razorpaySignature = String(req.body?.razorpay_signature ?? '').trim();
    const invoiceToken = String(req.body?.invoiceToken ?? '').trim();

    if (!orderId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      res.status(400).json({ error: 'Missing required payment verification fields.' });
      return;
    }

    const [ord] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    const [pay] = await db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1);
    const [inv] = await db.select().from(invoices).where(eq(invoices.orderId, orderId)).limit(1);

    if (!ord || !pay || !inv) {
      res.status(404).json({ error: 'Order or payment record not found.' });
      return;
    }
    if (!canAccessInvoice(inv, req.authUser, invoiceToken)) {
      res.status(403).json({ error: 'Unauthorized payment verification attempt.' });
      return;
    }

    // Prevent duplicate payment processing
    if (pay.status === 'paid' && pay.gatewayPaymentId === razorpayPaymentId) {
      const [enriched] = await enrichOrders([ord], true);
      res.json({ verified: true, alreadyProcessed: true, order: enriched, invoice: enriched.invoice });
      return;
    }
    if (pay.status === 'paid') {
      res.status(409).json({ error: 'This order has already been paid.' });
      return;
    }
    if (pay.gatewayOrderId && pay.gatewayOrderId !== razorpayOrderId) {
      res.status(400).json({ error: 'Gateway order ID mismatch.' });
      return;
    }

    await hydrateRazorpayConfigFromDb(true);
    const signatureOk = verifyRazorpayPaymentSignature({
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    });
    if (!signatureOk) {
      await db.insert(paymentTransactions).values({
        paymentId: pay.id,
        orderId: ord.id,
        gateway: 'razorpay',
        gatewayOrderId: razorpayOrderId,
        gatewayPaymentId: razorpayPaymentId,
        method: pay.method,
        amount: ord.totalAmount,
        currency: 'INR',
        status: 'failed',
        failureReason: 'Invalid Razorpay signature',
        idempotencyKey: `rp-sig-fail-${razorpayPaymentId}-${Date.now()}`,
      });
      res.status(400).json({ error: 'Payment signature verification failed.' });
      return;
    }

    // Double-check amount & status directly with Razorpay API
    const rpDetails = await fetchRazorpayPayment(razorpayPaymentId);
    const expectedPaise = Math.round(ord.totalAmount * 100);
    if (rpDetails.order_id !== razorpayOrderId || Math.abs(rpDetails.amount - expectedPaise) > 1) {
      res.status(400).json({ error: 'Payment amount or order mismatch with gateway.' });
      return;
    }
    if (!['captured', 'authorized'].includes(rpDetails.status)) {
      res.status(400).json({ error: `Payment status is ${rpDetails.status}, not captured.` });
      return;
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(payments)
        .set({
          status: 'paid',
          gateway: 'razorpay',
          gatewayOrderId: razorpayOrderId,
          gatewayPaymentId: razorpayPaymentId,
          transactionRef: razorpayPaymentId,
          paidAt: now,
          updatedAt: now,
        })
        .where(eq(payments.id, pay.id));

      await tx
        .update(invoices)
        .set({
          paymentStatus: 'paid',
          transactionRef: razorpayPaymentId,
          updatedAt: now,
        })
        .where(eq(invoices.id, inv.id));

      await tx
        .insert(paymentTransactions)
        .values({
          paymentId: pay.id,
          orderId: ord.id,
          gateway: 'razorpay',
          gatewayOrderId: razorpayOrderId,
          gatewayPaymentId: razorpayPaymentId,
          gatewaySignature: razorpaySignature,
          method: pay.method,
          amount: ord.totalAmount,
          currency: 'INR',
          status: 'succeeded',
          idempotencyKey: `rp-verify-${razorpayPaymentId}`,
        })
        .onConflictDoNothing({ target: paymentTransactions.idempotencyKey });
    });

    const [enriched] = await enrichOrders([ord], true);
    io.to('role:kitchen').emit('order:updated', enriched);
    io.to('role:manager').emit('order:updated', enriched);
    io.to('role:owner').emit('order:updated', enriched);
    io.to('role:manager').emit('billing:updated', { orderId: ord.id });
    io.to('role:owner').emit('billing:updated', { orderId: ord.id });
    io.to(`order:${ord.orderCode}`).emit('order:updated', enriched);

    await createAndBroadcastNotification({
      targetRole: 'manager',
      title: `Payment Confirmed • ${ord.orderCode}`,
      message: `₹${ord.totalAmount.toFixed(2)} received via ${pay.method.toUpperCase()} (${razorpayPaymentId}).`,
      type: 'order',
      referenceId: ord.id,
    });

    res.json({ verified: true, order: enriched, invoice: enriched.invoice });
  } catch (error) {
    console.error('Verify Razorpay payment error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Payment verification failed.' });
  }
});

app.post('/api/payments/razorpay/failed', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const orderId = Number(req.body?.orderId);
    const reason = String(req.body?.reason ?? 'Payment cancelled or failed by user').slice(0, 300);
    const statusInput = req.body?.cancelled ? 'cancelled' : 'failed';
    const gatewayOrderId = req.body?.razorpay_order_id ? String(req.body.razorpay_order_id) : null;
    const gatewayPaymentId = req.body?.razorpay_payment_id ? String(req.body.razorpay_payment_id) : null;
    const invoiceToken = String(req.body?.invoiceToken ?? '').trim();

    if (!orderId) {
      res.status(400).json({ error: 'orderId is required.' });
      return;
    }

    const [ord] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    const [pay] = await db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1);
    const [inv] = await db.select().from(invoices).where(eq(invoices.orderId, orderId)).limit(1);
    if (!ord || !pay || !inv) {
      res.status(404).json({ error: 'Order billing record not found.' });
      return;
    }
    if (!canAccessInvoice(inv, req.authUser, invoiceToken)) {
      res.status(403).json({ error: 'Unauthorized.' });
      return;
    }
    if (pay.status === 'paid' || pay.status === 'refunded') {
      res.json({ ok: true, status: pay.status });
      return;
    }

    await db
      .update(payments)
      .set({ status: statusInput, updatedAt: new Date() })
      .where(eq(payments.id, pay.id));
    await db
      .update(invoices)
      .set({ paymentStatus: statusInput, updatedAt: new Date() })
      .where(eq(invoices.id, inv.id));
    await db.insert(paymentTransactions).values({
      paymentId: pay.id,
      orderId: ord.id,
      gateway: pay.gateway || 'razorpay',
      gatewayOrderId: gatewayOrderId ?? pay.gatewayOrderId,
      gatewayPaymentId,
      method: pay.method,
      amount: ord.totalAmount,
      currency: 'INR',
      status: statusInput,
      failureReason: reason,
      idempotencyKey: `rp-fail-${ord.id}-${Date.now()}`,
    });

    const [enriched] = await enrichOrders([ord], true);
    io.to('role:kitchen').emit('order:updated', enriched);
    io.to('role:manager').emit('order:updated', enriched);
    io.to('role:owner').emit('order:updated', enriched);
    io.to('role:manager').emit('billing:updated', { orderId: ord.id });
    io.to('role:owner').emit('billing:updated', { orderId: ord.id });

    res.json({ ok: true, order: enriched });
  } catch (error) {
    console.error('Record failed payment error:', error);
    res.status(500).json({ error: 'Could not update failed payment status.' });
  }
});

app.post('/api/payments/razorpay/webhook', async (req: RawBodyRequest, res) => {
  try {
    await hydrateRazorpayConfigFromDb(true);
    const signature = String(req.headers['x-razorpay-signature'] ?? '');
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));

    if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
      res.status(400).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const event = String(req.body?.event ?? '');
    const paymentEntity = req.body?.payload?.payment?.entity;
    const refundEntity = req.body?.payload?.refund?.entity;

    if (event === 'payment.captured' && paymentEntity?.order_id && paymentEntity?.id) {
      const rpOrderId = String(paymentEntity.order_id);
      const rpPayId = String(paymentEntity.id);
      const [pay] = await db.select().from(payments).where(eq(payments.gatewayOrderId, rpOrderId)).limit(1);
      if (pay && pay.status !== 'paid') {
        const now = new Date();
        await db
          .update(payments)
          .set({ status: 'paid', gatewayPaymentId: rpPayId, transactionRef: rpPayId, paidAt: now, updatedAt: now })
          .where(eq(payments.id, pay.id));
        await db
          .update(invoices)
          .set({ paymentStatus: 'paid', transactionRef: rpPayId, updatedAt: now })
          .where(eq(invoices.orderId, pay.orderId));
        await db
          .insert(paymentTransactions)
          .values({
            paymentId: pay.id,
            orderId: pay.orderId,
            gateway: 'razorpay',
            gatewayOrderId: rpOrderId,
            gatewayPaymentId: rpPayId,
            method: pay.method,
            amount: pay.amount,
            currency: 'INR',
            status: 'succeeded',
            idempotencyKey: `rp-wh-${rpPayId}`,
          })
          .onConflictDoNothing({ target: paymentTransactions.idempotencyKey });
        io.to('role:manager').emit('billing:updated', { orderId: pay.orderId });
        io.to('role:owner').emit('billing:updated', { orderId: pay.orderId });
      }
    } else if (event === 'payment.failed' && paymentEntity?.order_id) {
      const rpOrderId = String(paymentEntity.order_id);
      const [pay] = await db.select().from(payments).where(eq(payments.gatewayOrderId, rpOrderId)).limit(1);
      if (pay && pay.status !== 'paid' && pay.status !== 'refunded') {
        await db.update(payments).set({ status: 'failed', updatedAt: new Date() }).where(eq(payments.id, pay.id));
        await db.update(invoices).set({ paymentStatus: 'failed', updatedAt: new Date() }).where(eq(invoices.orderId, pay.orderId));
        await db.insert(paymentTransactions).values({
          paymentId: pay.id,
          orderId: pay.orderId,
          gateway: 'razorpay',
          gatewayOrderId: rpOrderId,
          gatewayPaymentId: paymentEntity.id ? String(paymentEntity.id) : null,
          method: pay.method,
          amount: pay.amount,
          currency: 'INR',
          status: 'failed',
          failureReason: String(paymentEntity.error_description ?? 'Webhook reported failure'),
          idempotencyKey: `rp-wh-fail-${paymentEntity.id ?? rpOrderId}`,
        }).onConflictDoNothing({ target: paymentTransactions.idempotencyKey });
        io.to('role:manager').emit('billing:updated', { orderId: pay.orderId });
        io.to('role:owner').emit('billing:updated', { orderId: pay.orderId });
      }
    } else if (event === 'refund.processed' && refundEntity?.payment_id) {
      const rpPayId = String(refundEntity.payment_id);
      const [pay] = await db.select().from(payments).where(eq(payments.gatewayPaymentId, rpPayId)).limit(1);
      if (pay) {
        await db.update(payments).set({ status: 'refunded', updatedAt: new Date() }).where(eq(payments.id, pay.id));
        await db.update(invoices).set({ paymentStatus: 'refunded', updatedAt: new Date() }).where(eq(invoices.orderId, pay.orderId));
        io.to('role:manager').emit('billing:updated', { orderId: pay.orderId });
        io.to('role:owner').emit('billing:updated', { orderId: pay.orderId });
      }
    }

    res.json({ received: true });
  } catch (error) {
    console.error('Razorpay webhook error:', error);
    res.status(500).json({ error: 'Webhook processing error.' });
  }
});

app.get('/api/invoices/:invoiceNumber', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const invoiceNumber = String(req.params.invoiceNumber ?? '').trim().toUpperCase();
    const token = String(req.query.token ?? req.headers['x-invoice-token'] ?? '').trim();

    const [inv] = await db.select().from(invoices).where(eq(invoices.invoiceNumber, invoiceNumber)).limit(1);
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    if (!canAccessInvoice(inv, req.authUser, token)) {
      res.status(403).json({ error: 'Access denied. You can only view your own receipts.' });
      return;
    }

    const [ord] = await db.select().from(orders).where(eq(orders.id, inv.orderId)).limit(1);
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, inv.orderId));
    const [settingsRow] = await db.select().from(restaurantSettings).limit(1);

    res.json({
      invoice: {
        ...inv,
        orderCode: ord?.orderCode ?? `#${inv.orderId}`,
        orderType: ord?.orderType ?? 'dine_in',
        specialNotes: ord?.specialNotes ?? '',
        items,
      },
      restaurant: settingsRow ?? null,
    });
  } catch (error) {
    console.error('Get invoice error:', error);
    res.status(500).json({ error: 'Failed to load invoice.' });
  }
});

app.get('/api/invoices/:invoiceNumber/pdf', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const invoiceNumber = String(req.params.invoiceNumber ?? '').trim().toUpperCase();
    const token = String(req.query.token ?? req.headers['x-invoice-token'] ?? '').trim();
    const download = req.query.download === '1' || req.query.download === 'true';

    const [inv] = await db.select().from(invoices).where(eq(invoices.invoiceNumber, invoiceNumber)).limit(1);
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    if (!canAccessInvoice(inv, req.authUser, token)) {
      res.status(403).json({ error: 'Access denied. You can only download your own PDF receipts.' });
      return;
    }

    const [ord] = await db.select().from(orders).where(eq(orders.id, inv.orderId)).limit(1);
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, inv.orderId));
    const [settingsRow] = await db.select().from(restaurantSettings).limit(1);

    const pdfBuffer = await generateInvoicePdfBuffer({
      invoice: {
        ...inv,
        issuedAt: inv.issuedAt ? inv.issuedAt.toISOString() : new Date().toISOString(),
        updatedAt: inv.updatedAt ? inv.updatedAt.toISOString() : undefined,
        customerPhone: inv.customerPhone ?? '',
        tableNumber: inv.tableNumber ?? '',
        transactionRef: inv.transactionRef ?? '',
      },
      items,
      settings: settingsRow ?? null,
      orderCode: ord?.orderCode ?? `#${inv.orderId}`,
      orderType: ord?.orderType ?? 'dine_in',
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${download ? 'attachment' : 'inline'}; filename="${inv.invoiceNumber}.pdf"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdfBuffer);
  } catch (error) {
    console.error('Generate invoice PDF error:', error);
    res.status(500).json({ error: 'Failed to generate PDF invoice.' });
  }
});

app.get('/api/orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.authUser!.role;
    const rows =
      role === 'owner' || role === 'manager' || role === 'kitchen'
        ? await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(100)
        : await db.select().from(orders).where(eq(orders.userId, req.authUser!.id)).orderBy(desc(orders.createdAt)).limit(50);

    const enriched = await enrichOrders(rows, true);
    res.json({ orders: enriched });
  } catch (error) {
    console.error('List orders error:', error);
    res.status(500).json({ error: 'Failed to load orders.' });
  }
});

app.get('/api/orders/track/:orderCode', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const code = String(req.params.orderCode ?? '').trim().toUpperCase();
    const [row] = await db.select().from(orders).where(eq(orders.orderCode, code)).limit(1);
    if (!row) {
      res.status(404).json({ error: `Order ${code} was not found.` });
      return;
    }
    const isOwnerOrStaff =
      Boolean(req.authUser && (req.authUser.role === 'owner' || req.authUser.role === 'manager' || req.authUser.id === row.userId));
    const [enriched] = await enrichOrders([row], isOwnerOrStaff);
    res.json({ order: enriched });
  } catch (error) {
    console.error('Track order error:', error);
    res.status(500).json({ error: 'Failed to look up order.' });
  }
});

app.patch('/api/orders/:id/status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const allowed =
      user.role === 'owner' ||
      user.role === 'kitchen' ||
      (user.role === 'manager' && user.permissions?.canManageOrders);
    if (!allowed) {
      res.status(403).json({ error: 'Permission denied to update order status.' });
      return;
    }
    const id = Number(req.params.id);
    const status = String(req.body?.status ?? '');
    if (!['pending', 'preparing', 'ready', 'completed', 'cancelled'].includes(status)) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }

    const [updated] = await db
      .update(orders)
      .set({ status, updatedAt: new Date() })
      .where(eq(orders.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    // Keep table availability in sync, while NEVER marking payment as paid from kitchen prep status!
    if ((status === 'completed' || status === 'cancelled') && updated.tableId) {
      const remainingActive = await db
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.tableId, updated.tableId),
            inArray(orders.status, ['pending', 'preparing', 'ready']),
          ),
        );
      if (remainingActive.length === 0) {
        await db.update(restaurantTables).set({ status: 'available' }).where(eq(restaurantTables.id, updated.tableId));
        io.emit('table:updated', { tableId: updated.tableId, status: 'available' });
      }
    }

    const [enriched] = await enrichOrders([updated], true);
    io.to('role:kitchen').emit('order:updated', enriched);
    io.to('role:manager').emit('order:updated', enriched);
    io.to('role:owner').emit('order:updated', enriched);
    io.to(`order:${updated.orderCode}`).emit('order:updated', enriched);
    if (updated.userId) {
      io.to(`user:${updated.userId}`).emit('order:updated', enriched);
    }

    const statusLabels: Record<string, string> = {
      preparing: 'is now being prepared by our kitchen',
      ready: 'is ready to serve / pickup',
      completed: 'has been completed. Thank you for dining with Sunflower Restaurant',
      cancelled: 'was cancelled',
      pending: 'is pending',
    };

    await createAndBroadcastNotification({
      targetRole: 'customer',
      userId: updated.userId,
      title: `Order ${updated.orderCode} — ${status.charAt(0).toUpperCase() + status.slice(1)}`,
      message: `Your order ${updated.orderCode} ${statusLabels[status] || status}.`,
      type: 'order',
      referenceId: updated.id,
    });
    await createAndBroadcastNotification({
      targetRole: 'manager',
      title: `Order ${updated.orderCode} updated to ${status}`,
      message: `${updated.customerName}'s order moved to ${status}.`,
      type: 'order',
      referenceId: updated.id,
    });

    res.json({ order: enriched });
  } catch (error) {
    console.error('Update order status error:', error);
    res.status(500).json({ error: 'Failed to update order status.' });
  }
});

// ========================
// OWNER / MANAGER BILLING & PAYMENTS
// ========================
async function queryFilteredBillingData(query: express.Request['query']) {
  const search = String(query.search ?? '').trim().toLowerCase();
  const method = String(query.method ?? 'all').trim().toLowerCase();
  const status = String(query.status ?? 'all').trim().toLowerCase();
  const dateFrom = String(query.dateFrom ?? '').trim();
  const dateTo = String(query.dateTo ?? '').trim();
  const period = String(query.period ?? '').trim().toLowerCase();

  const [allInvoices, allOrders, allPayments, allTransactions, allRefunds] = await Promise.all([
    db.select().from(invoices).orderBy(desc(invoices.issuedAt)),
    db.select().from(orders),
    db.select().from(payments).orderBy(desc(payments.createdAt)),
    db.select().from(paymentTransactions).orderBy(desc(paymentTransactions.createdAt)).limit(200),
    db.select().from(refunds).orderBy(desc(refunds.createdAt)),
  ]);

  const orderMap = new Map(allOrders.map((o) => [o.id, o]));
  const invoiceMap = new Map(allInvoices.map((i) => [i.id, i]));

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let periodFromMs = 0;
  if (period === 'daily') periodFromMs = startOfToday;
  else if (period === 'weekly') periodFromMs = now.getTime() - 7 * 86400000;
  else if (period === 'monthly') periodFromMs = now.getTime() - 30 * 86400000;

  const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : periodFromMs;
  const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;

  const enrichedInvoices = allInvoices.map((inv) => {
    const ord = orderMap.get(inv.orderId);
    return {
      ...inv,
      orderCode: ord?.orderCode ?? `#${inv.orderId}`,
      orderType: ord?.orderType ?? 'dine_in',
      customerPhone: inv.customerPhone ?? '',
      tableNumber: inv.tableNumber ?? '',
      transactionRef: inv.transactionRef ?? '',
      issuedAt: inv.issuedAt ? inv.issuedAt.toISOString() : new Date().toISOString(),
      updatedAt: inv.updatedAt ? inv.updatedAt.toISOString() : undefined,
    };
  });

  const filteredInvoices = enrichedInvoices.filter((inv) => {
    const issuedMs = new Date(inv.issuedAt).getTime();
    if (fromMs && issuedMs < fromMs) return false;
    if (toMs < Number.MAX_SAFE_INTEGER && issuedMs > toMs) return false;
    if (method && method !== 'all' && inv.paymentMethod !== method) return false;
    if (status && status !== 'all' && inv.paymentStatus !== status) return false;
    if (search) {
      const hay = `${inv.invoiceNumber} ${inv.orderCode} ${inv.customerName} ${inv.tableNumber} ${inv.transactionRef}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const paidInvoices = allInvoices.filter((i) => i.paymentStatus === 'paid');
  const totalSales = paidInvoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const todayRevenue = paidInvoices
    .filter((i) => (i.issuedAt ? i.issuedAt.getTime() >= startOfToday : false))
    .reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const onlinePayments = paidInvoices
    .filter((i) => isOnlinePaymentMethod(i.paymentMethod) || i.paymentMethod === 'card')
    .reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const cashPayments = paidInvoices
    .filter((i) => i.paymentMethod === 'cash' || i.paymentMethod === 'pay_at_table')
    .reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const pendingPayments = allInvoices
    .filter((i) => i.paymentStatus === 'pending')
    .reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const failedTransactions = allTransactions.filter((t) => t.status === 'failed' || t.status === 'cancelled').length;
  const refundAmount = allRefunds
    .filter((r) => r.status === 'processed')
    .reduce((s, r) => s + Number(r.amount || 0), 0);

  await hydrateRazorpayConfigFromDb();
  const gw = getRazorpayConfigStatus();

  return {
    summary: {
      totalSales: Number(totalSales.toFixed(2)),
      todayRevenue: Number(todayRevenue.toFixed(2)),
      onlinePayments: Number(onlinePayments.toFixed(2)),
      cashPayments: Number(cashPayments.toFixed(2)),
      pendingPayments: Number(pendingPayments.toFixed(2)),
      failedTransactions,
      totalGeneratedBills: allInvoices.length,
      refundCount: allRefunds.length,
      refundAmount: Number(refundAmount.toFixed(2)),
    },
    gatewayStatus: {
      razorpayConfigured: gw.razorpayConfigured,
      webhookConfigured: gw.webhookConfigured,
      mode: gw.mode,
      source: gw.source,
    },
    invoices: filteredInvoices,
    transactions: allTransactions.map((t) => ({
      ...t,
      orderCode: orderMap.get(t.orderId)?.orderCode ?? `#${t.orderId}`,
      failureReason: t.failureReason ?? '',
      createdAt: t.createdAt ? t.createdAt.toISOString() : new Date().toISOString(),
    })),
    refunds: allRefunds.map((r) => ({
      ...r,
      orderCode: orderMap.get(r.orderId)?.orderCode ?? `#${r.orderId}`,
      invoiceNumber: r.invoiceId ? invoiceMap.get(r.invoiceId)?.invoiceNumber ?? '' : '',
      createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
    })),
    allPaymentsCount: allPayments.length,
  };
}

app.get('/api/admin/billing', requireAuth, requireRole('owner', 'manager'), async (req: AuthRequest, res) => {
  try {
    if (req.authUser!.role === 'manager' && !req.authUser!.permissions?.canViewReports && !req.authUser!.permissions?.canManageOrders) {
      res.status(403).json({ error: 'Permission denied for Billing & Payments.' });
      return;
    }
    const data = await queryFilteredBillingData(req.query);
    res.json(data);
  } catch (error) {
    console.error('Billing overview error:', error);
    res.status(500).json({ error: 'Failed to load billing records.' });
  }
});

app.patch('/api/admin/payments/:paymentId/confirm-cash', requireAuth, requireRole('owner', 'manager'), async (req: AuthRequest, res) => {
  try {
    if (req.authUser!.role === 'manager' && !req.authUser!.permissions?.canManageOrders) {
      res.status(403).json({ error: 'Permission denied to confirm cash payment.' });
      return;
    }
    const paymentId = Number(req.params.paymentId);
    const [pay] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
    if (!pay) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    if (pay.status === 'paid') {
      res.status(409).json({ error: 'Payment is already marked paid.' });
      return;
    }
    if (pay.status === 'refunded') {
      res.status(409).json({ error: 'Refunded payments cannot be confirmed as paid.' });
      return;
    }

    const [ord] = await db.select().from(orders).where(eq(orders.id, pay.orderId)).limit(1);
    const now = new Date();
    const cashRef = pay.transactionRef && !pay.transactionRef.startsWith('PENDING-')
      ? pay.transactionRef
      : `CASH-${ord?.orderCode ?? pay.orderId}-${crypto.randomInt(100, 999)}`;

    await db.transaction(async (tx) => {
      await tx
        .update(payments)
        .set({ status: 'paid', transactionRef: cashRef, paidAt: now, updatedAt: now })
        .where(eq(payments.id, pay.id));
      await tx
        .update(invoices)
        .set({ paymentStatus: 'paid', transactionRef: cashRef, updatedAt: now })
        .where(eq(invoices.orderId, pay.orderId));
      await tx.insert(paymentTransactions).values({
        paymentId: pay.id,
        orderId: pay.orderId,
        gateway: pay.gateway || 'cash',
        method: pay.method,
        amount: pay.amount,
        currency: 'INR',
        status: 'succeeded',
        idempotencyKey: `cash-confirm-${pay.id}-${Date.now()}`,
      });
    });

    if (ord) {
      const [enriched] = await enrichOrders([ord], true);
      io.to('role:kitchen').emit('order:updated', enriched);
      io.to('role:manager').emit('order:updated', enriched);
      io.to('role:owner').emit('order:updated', enriched);
      io.to(`order:${ord.orderCode}`).emit('order:updated', enriched);
    }
    io.to('role:manager').emit('billing:updated', { paymentId });
    io.to('role:owner').emit('billing:updated', { paymentId });

    res.json({ ok: true, transactionRef: cashRef });
  } catch (error) {
    console.error('Confirm cash payment error:', error);
    res.status(500).json({ error: 'Failed to confirm payment.' });
  }
});

app.post('/api/admin/billing/refund', requireAuth, requireRole('owner', 'manager'), async (req: AuthRequest, res) => {
  try {
    if (req.authUser!.role === 'manager' && !req.authUser!.permissions?.canManageOrders) {
      res.status(403).json({ error: 'Permission denied to issue refunds.' });
      return;
    }
    const paymentId = Number(req.body?.paymentId);
    const reason = String(req.body?.reason ?? '').trim();
    if (!paymentId || !reason) {
      res.status(400).json({ error: 'Payment ID and refund reason are required.' });
      return;
    }

    const [pay] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
    const [inv] = pay ? await db.select().from(invoices).where(eq(invoices.orderId, pay.orderId)).limit(1) : [];
    const [ord] = pay ? await db.select().from(orders).where(eq(orders.id, pay.orderId)).limit(1) : [];

    if (!pay || !ord) {
      res.status(404).json({ error: 'Payment or order not found.' });
      return;
    }
    if (pay.status !== 'paid') {
      res.status(400).json({ error: `Only paid transactions can be refunded (current status: ${pay.status}).` });
      return;
    }

    const requestedAmount = req.body?.amount ? Number(req.body.amount) : pay.amount;
    if (!(requestedAmount > 0) || requestedAmount > pay.amount) {
      res.status(400).json({ error: `Refund amount must be between ₹1 and ₹${pay.amount}.` });
      return;
    }

    let gatewayRefundId: string | null = null;
    if (pay.gateway === 'razorpay' && pay.gatewayPaymentId) {
      const rpRefund = await createRazorpayRefund({
        paymentId: pay.gatewayPaymentId,
        amountInr: requestedAmount,
        notes: { orderCode: ord.orderCode, reason },
      });
      gatewayRefundId = rpRefund.id;
    }

    const refundCode = `REF-${Math.floor(10000 + crypto.randomInt(0, 89999))}`;
    const [createdRefund] = await db.transaction(async (tx) => {
      const [refRow] = await tx
        .insert(refunds)
        .values({
          refundCode,
          paymentId: pay.id,
          orderId: ord.id,
          invoiceId: inv?.id ?? null,
          processedByUserId: req.authUser!.id,
          gatewayRefundId,
          amount: requestedAmount,
          reason,
          status: 'processed',
        })
        .returning();

      await tx.update(payments).set({ status: 'refunded', updatedAt: new Date() }).where(eq(payments.id, pay.id));
      if (inv) {
        await tx.update(invoices).set({ paymentStatus: 'refunded', updatedAt: new Date() }).where(eq(invoices.id, inv.id));
      }
      await tx.insert(paymentTransactions).values({
        paymentId: pay.id,
        orderId: ord.id,
        gateway: pay.gateway,
        gatewayOrderId: pay.gatewayOrderId,
        gatewayPaymentId: gatewayRefundId ?? pay.gatewayPaymentId,
        method: pay.method,
        amount: requestedAmount,
        currency: 'INR',
        status: 'refunded',
        failureReason: reason,
        idempotencyKey: `refund-${refundCode}`,
      });
      return [refRow];
    });

    const [enriched] = await enrichOrders([ord], true);
    io.to('role:kitchen').emit('order:updated', enriched);
    io.to('role:manager').emit('order:updated', enriched);
    io.to('role:owner').emit('order:updated', enriched);
    io.to('role:manager').emit('billing:updated', { orderId: ord.id });
    io.to('role:owner').emit('billing:updated', { orderId: ord.id });

    res.status(201).json({ refund: createdRefund });
  } catch (error) {
    console.error('Refund error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Refund processing failed.' });
  }
});

app.get('/api/admin/billing/export/csv', requireAuth, requireRole('owner', 'manager'), async (req: AuthRequest, res) => {
  try {
    if (req.authUser!.role === 'manager' && !req.authUser!.permissions?.canViewReports) {
      res.status(403).json({ error: 'Permission denied to export billing reports.' });
      return;
    }
    const data = await queryFilteredBillingData(req.query);
    const header = [
      'Invoice Number',
      'Order Code',
      'Table',
      'Customer Name',
      'Phone',
      'Issued At',
      'Subtotal',
      'Discount',
      'GST Amount',
      'Total Payable',
      'Payment Method',
      'Payment Status',
      'Transaction Ref',
    ].join(',');

    const rows = data.invoices.map((inv) =>
      [
        inv.invoiceNumber,
        inv.orderCode,
        inv.tableNumber || inv.orderType,
        inv.customerName,
        inv.customerPhone,
        inv.issuedAt,
        inv.subtotal.toFixed(2),
        inv.discountAmount.toFixed(2),
        inv.taxAmount.toFixed(2),
        inv.totalAmount.toFixed(2),
        inv.paymentMethod,
        inv.paymentStatus,
        inv.transactionRef,
      ]
        .map(escapeCsvCell)
        .join(','),
    );

    const csv = [header, ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="sunflower-billing-report.csv"');
    res.send(csv);
  } catch (error) {
    console.error('Export CSV error:', error);
    res.status(500).json({ error: 'Failed to export CSV report.' });
  }
});

app.get('/api/admin/billing/export/pdf', requireAuth, requireRole('owner', 'manager'), async (req: AuthRequest, res) => {
  try {
    if (req.authUser!.role === 'manager' && !req.authUser!.permissions?.canViewReports) {
      res.status(403).json({ error: 'Permission denied to export PDF billing reports.' });
      return;
    }
    const data = await queryFilteredBillingData(req.query);
    const [settingsRow] = await db.select().from(restaurantSettings).limit(1);
    const period = String(req.query.period ?? '').trim();
    const dateFrom = String(req.query.dateFrom ?? '').trim();
    const dateTo = String(req.query.dateTo ?? '').trim();
    const periodLabel = period
      ? `${period.toUpperCase()} REPORT`
      : dateFrom || dateTo
        ? `${dateFrom || 'Start'} to ${dateTo || 'Today'}`
        : 'All Records';

    const pdf = await generateBillingReportPdfBuffer({
      restaurantName: settingsRow?.restaurantName || 'Sunflower Restaurant',
      periodLabel,
      summary: data.summary,
      invoices: data.invoices,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="sunflower-billing-report.pdf"');
    res.send(pdf);
  } catch (error) {
    console.error('Export PDF report error:', error);
    res.status(500).json({ error: 'Failed to export PDF billing report.' });
  }
});

// ========================
// RESERVATIONS
// ========================
app.post('/api/reservations', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const tableId = Number(req.body?.tableId);
    const customerName = String(req.body?.customerName ?? req.authUser?.name ?? '').trim();
    const customerEmail = String(req.body?.customerEmail ?? req.authUser?.email ?? '').trim();
    const customerPhone = String(req.body?.customerPhone ?? req.authUser?.phone ?? '').trim();
    const reservationDate = String(req.body?.reservationDate ?? '').trim();
    const reservationTime = String(req.body?.reservationTime ?? '').trim();
    const guestsCount = Math.floor(Number(req.body?.guestsCount));
    const specialRequests = String(req.body?.specialRequests ?? '').trim();

    if (!tableId || !customerName || !customerPhone || !reservationDate || !reservationTime || !guestsCount) {
      res.status(400).json({ error: 'All reservation fields (table, name, phone, date, time, guests) are required.' });
      return;
    }

    const [tableRow] = await db.select().from(restaurantTables).where(eq(restaurantTables.id, tableId)).limit(1);
    if (!tableRow) {
      res.status(404).json({ error: 'Selected table does not exist.' });
      return;
    }
    if (guestsCount > tableRow.capacity) {
      res.status(400).json({ error: `Table ${tableRow.tableNumber} accommodates up to ${tableRow.capacity} guests.` });
      return;
    }

    // Conflict prevention check within ±90 minutes on the same table and date
    const sameDayBookings = await db
      .select()
      .from(reservations)
      .where(
        and(
          eq(reservations.tableId, tableId),
          eq(reservations.reservationDate, reservationDate),
          inArray(reservations.status, ['pending', 'accepted']),
        ),
      );

    const toMinutes = (hhmm: string) => {
      const [h, m] = hhmm.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };
    const requestedMin = toMinutes(reservationTime);
    const conflict = sameDayBookings.find((b) => Math.abs(toMinutes(b.reservationTime) - requestedMin) < 90);
    if (conflict) {
      res.status(409).json({
        error: `Table ${tableRow.tableNumber} is already reserved around ${conflict.reservationTime} on ${reservationDate}. Please pick another time or table.`,
      });
      return;
    }

    const reservationCode = `RES-${Math.floor(500 + crypto.randomInt(0, 499))}`;
    const [created] = await db
      .insert(reservations)
      .values({
        reservationCode,
        userId: req.authUser?.id ?? null,
        tableId,
        customerName,
        customerEmail,
        customerPhone,
        reservationDate,
        reservationTime,
        guestsCount,
        status: 'pending',
        specialRequests,
      })
      .returning();

    const payload = { ...created, tableNumber: tableRow.tableNumber, tableZone: tableRow.zone };
    io.to('role:manager').emit('reservation:created', payload);
    io.to('role:owner').emit('reservation:created', payload);
    if (req.authUser) {
      io.to(`user:${req.authUser.id}`).emit('reservation:created', payload);
    }

    await createAndBroadcastNotification({
      targetRole: 'manager',
      title: `New Reservation ${reservationCode}`,
      message: `${customerName} requested ${tableRow.tableNumber} (${guestsCount} guests) for ${reservationDate} at ${reservationTime}.`,
      type: 'reservation',
      referenceId: created.id,
    });

    res.status(201).json({ reservation: payload });
  } catch (error) {
    console.error('Create reservation error:', error);
    res.status(500).json({ error: 'Failed to submit reservation.' });
  }
});

app.get('/api/reservations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.authUser!.role;
    const rows =
      role === 'owner' || role === 'manager'
        ? await db.select().from(reservations).orderBy(desc(reservations.createdAt)).limit(100)
        : await db
            .select()
            .from(reservations)
            .where(or(eq(reservations.userId, req.authUser!.id), eq(reservations.customerEmail, req.authUser!.email)))
            .orderBy(desc(reservations.createdAt))
            .limit(50);

    const allTables = await db.select().from(restaurantTables);
    const tableMap = new Map(allTables.map((t) => [t.id, t]));
    const isStaffViewer = role === 'owner' || role === 'manager';
    const enrichedOrders = isStaffViewer
      ? await enrichOrders(await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(200))
      : [];

    res.json({
      reservations: rows.map((r) => ({
        ...r,
        tableNumber: tableMap.get(r.tableId)?.tableNumber ?? 'Table',
        tableZone: tableMap.get(r.tableId)?.zone ?? '',
        ...(isStaffViewer
          ? { customerOrders: enrichedOrders.filter((o) => doesOrderBelongToReservation(o, r)) }
          : {}),
      })),
    });
  } catch (error) {
    console.error('List reservations error:', error);
    res.status(500).json({ error: 'Failed to load reservations.' });
  }
});

app.get('/api/reservations/lookup', async (req, res) => {
  try {
    const code = String(req.query.code ?? '').trim().toUpperCase();
    if (!code) {
      res.status(400).json({ error: 'Reservation code is required.' });
      return;
    }
    const [row] = await db.select().from(reservations).where(eq(reservations.reservationCode, code)).limit(1);
    if (!row) {
      res.status(404).json({ error: `Reservation ${code} not found.` });
      return;
    }
    const [tableRow] = await db.select().from(restaurantTables).where(eq(restaurantTables.id, row.tableId)).limit(1);
    res.json({
      reservation: {
        ...row,
        tableNumber: tableRow?.tableNumber ?? 'Table',
        tableZone: tableRow?.zone ?? '',
      },
    });
  } catch (error) {
    console.error('Lookup reservation error:', error);
    res.status(500).json({ error: 'Failed to look up reservation.' });
  }
});

app.patch('/api/reservations/:id/status', requireAuth, requirePermission('canManageReservations'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body?.status ?? '');
    const managerNote = String(req.body?.managerNote ?? '').trim();

    if (!['accepted', 'rejected', 'cancelled', 'pending'].includes(status)) {
      res.status(400).json({ error: 'Invalid reservation status.' });
      return;
    }

    const [updated] = await db
      .update(reservations)
      .set({ status, managerNote, updatedAt: new Date() })
      .where(eq(reservations.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Reservation not found.' });
      return;
    }

    const [tableRow] = await db.select().from(restaurantTables).where(eq(restaurantTables.id, updated.tableId)).limit(1);
    if (status === 'accepted' && tableRow && tableRow.status === 'available') {
      await db.update(restaurantTables).set({ status: 'reserved' }).where(eq(restaurantTables.id, tableRow.id));
      io.emit('table:updated', { tableId: tableRow.id, status: 'reserved' });
    } else if ((status === 'rejected' || status === 'cancelled') && tableRow && tableRow.status === 'reserved') {
      await db.update(restaurantTables).set({ status: 'available' }).where(eq(restaurantTables.id, tableRow.id));
      io.emit('table:updated', { tableId: tableRow.id, status: 'available' });
    }

    const enrichedOrders = await enrichOrders(
      await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(200),
    );
    const payload = {
      ...updated,
      tableNumber: tableRow?.tableNumber ?? 'Table',
      tableZone: tableRow?.zone ?? '',
      customerOrders: enrichedOrders.filter((o) => doesOrderBelongToReservation(o, updated)),
    };

    io.to('role:manager').emit('reservation:updated', payload);
    io.to('role:owner').emit('reservation:updated', payload);
    if (updated.userId) {
      io.to(`user:${updated.userId}`).emit('reservation:updated', payload);
    }

    await createAndBroadcastNotification({
      targetRole: 'customer',
      userId: updated.userId,
      title: `Reservation ${updated.reservationCode} ${status.toUpperCase()}`,
      message:
        status === 'accepted'
          ? `Confirmed! ${payload.tableNumber} is reserved for ${updated.reservationDate} at ${updated.reservationTime}.`
          : `Your reservation ${updated.reservationCode} was ${status}.${managerNote ? ` Note: ${managerNote}` : ''}`,
      type: 'reservation',
      referenceId: updated.id,
    });

    res.json({ reservation: payload });
  } catch (error) {
    console.error('Update reservation error:', error);
    res.status(500).json({ error: 'Failed to update reservation status.' });
  }
});

// ========================
// NOTIFICATIONS
// ========================
app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.authUser!.role;
    const roleFilter =
      role === 'owner'
        ? inArray(notifications.targetRole, ['owner', 'manager', 'all'])
        : or(eq(notifications.targetRole, role), eq(notifications.targetRole, 'all'));
    const rows = await db
      .select()
      .from(notifications)
      .where(or(roleFilter, eq(notifications.userId, req.authUser!.id)))
      .orderBy(desc(notifications.createdAt))
      .limit(40);
    res.json({ notifications: rows });
  } catch (error) {
    console.error('Notifications fetch error:', error);
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ error: 'Failed to update notification.' });
  }
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.authUser!.role;
    const roleCond =
      role === 'owner'
        ? inArray(notifications.targetRole, ['owner', 'manager'])
        : eq(notifications.targetRole, role);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(or(roleCond, eq(notifications.userId, req.authUser!.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Read all notifications error:', error);
    res.status(500).json({ error: 'Failed to mark notifications read.' });
  }
});

// ========================
// IMAGE UPLOAD (CLOUDINARY + SAFE FALLBACK)
// ========================
app.post('/api/admin/upload-image', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const canUpload =
      user.role === 'owner' ||
      (user.role === 'manager' && (user.permissions?.canEditMenu || user.permissions?.canEditSettings));
    if (!canUpload) {
      res.status(403).json({ error: 'Permission denied for image upload.' });
      return;
    }

    const dataUrl = String(req.body?.dataUrl ?? '').trim();
    const folder = String(req.body?.folder ?? 'menu').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'menu';
    if (!dataUrl || !/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(dataUrl)) {
      res.status(400).json({ error: 'Please upload a valid PNG, JPG, WebP, or SVG image.' });
      return;
    }
    if (dataUrl.length > 4_500_000) {
      res.status(400).json({ error: 'Image must be smaller than 3MB.' });
      return;
    }

    const cloudName = process.env['CLOUDINARY_CLOUD_NAME']?.trim();
    const apiKey = process.env['CLOUDINARY_API_KEY']?.trim();
    const apiSecret = process.env['CLOUDINARY_API_SECRET']?.trim();

    if (cloudName && apiKey && apiSecret) {
      const timestamp = Math.floor(Date.now() / 1000);
      const folderPath = `sunflower-restaurant/${folder}`;
      const sigPayload = `folder=${folderPath}&timestamp=${timestamp}${apiSecret}`;
      const signature = crypto.createHash('sha1').update(sigPayload).digest('hex');

      const form = new URLSearchParams();
      form.set('file', dataUrl);
      form.set('api_key', apiKey);
      form.set('timestamp', String(timestamp));
      form.set('folder', folderPath);
      form.set('signature', signature);

      const uploadRes = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
        method: 'POST',
        body: form,
      });
      const cloudJson = (await uploadRes.json()) as { secure_url?: string; error?: { message?: string } };
      if (!uploadRes.ok || !cloudJson.secure_url) {
        res.status(502).json({ error: cloudJson.error?.message || 'Cloudinary upload failed.' });
        return;
      }
      res.json({ url: cloudJson.secure_url, provider: 'cloudinary' });
      return;
    }

    res.json({ url: dataUrl, provider: 'inline' });
  } catch (error) {
    console.error('Image upload error:', error);
    res.status(500).json({ error: 'Failed to process uploaded image.' });
  }
});

// ========================
// MANAGER & OWNER ADMIN ROUTES
// ========================
app.get('/api/admin/analytics', requireAuth, requirePermission('canViewReports'), async (req, res) => {
  try {
    const period = String(req.query.period ?? 'weekly');
    const [allOrders, allOrderItems, allReservations, allUsers, allCategories, allMenu] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(orderItems),
      db.select().from(reservations),
      db.select({ id: users.id, role: users.role }).from(users),
      db.select().from(foodCategories),
      db.select().from(menuItems),
    ]);

    const nonCancelledOrders = allOrders.filter((o) => o.status !== 'cancelled');
    const totalRevenue = nonCancelledOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
    const avgOrderValue = nonCancelledOrders.length ? totalRevenue / nonCancelledOrders.length : 0;

    const now = Date.now();
    const msWindow = period === 'daily' ? 1 * 86400000 : period === 'monthly' ? 30 * 86400000 : 7 * 86400000;
    const periodOrders = nonCancelledOrders.filter((o) => (o.createdAt ? now - o.createdAt.getTime() <= msWindow : true));
    const periodRevenue = periodOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);

    // Top dishes
    const dishRevenueMap = new Map<string, { name: string; quantity: number; revenue: number }>();
    for (const item of allOrderItems) {
      const existing = dishRevenueMap.get(item.itemName) ?? { name: item.itemName, quantity: 0, revenue: 0 };
      existing.quantity += item.quantity;
      existing.revenue += item.lineTotal;
      dishRevenueMap.set(item.itemName, existing);
    }
    const topDishes = Array.from(dishRevenueMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    // Category breakdown
    const menuCatMap = new Map(allMenu.map((m) => [m.id, m.categoryId]));
    const catNameMap = new Map(allCategories.map((c) => [c.id, c.name]));
    const categorySales = new Map<string, number>();
    for (const item of allOrderItems) {
      const catId = item.menuItemId ? menuCatMap.get(item.menuItemId) : null;
      const catName = catId ? catNameMap.get(catId) ?? 'Specials' : 'Specials';
      categorySales.set(catName, (categorySales.get(catName) ?? 0) + item.lineTotal);
    }

    // Time-series buckets from actual DB orders
    const bucketMap = new Map<string, { label: string; orders: number; revenue: number }>();
    for (const o of periodOrders) {
      const dateStr = o.createdAt ? o.createdAt.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
      const b = bucketMap.get(dateStr) ?? { label: dateStr, orders: 0, revenue: 0 };
      b.orders += 1;
      b.revenue += Number(o.totalAmount || 0);
      bucketMap.set(dateStr, b);
    }

    res.json({
      summary: {
        totalOrders: allOrders.length,
        activeOrders: allOrders.filter((o) => ['pending', 'preparing', 'ready'].includes(o.status)).length,
        completedOrders: allOrders.filter((o) => o.status === 'completed').length,
        totalRevenue: Number(totalRevenue.toFixed(2)),
        periodRevenue: Number(periodRevenue.toFixed(2)),
        periodOrderCount: periodOrders.length,
        avgOrderValue: Number(avgOrderValue.toFixed(2)),
        totalReservations: allReservations.length,
        pendingReservations: allReservations.filter((r) => r.status === 'pending').length,
        acceptedReservations: allReservations.filter((r) => r.status === 'accepted').length,
        rejectedReservations: allReservations.filter((r) => r.status === 'rejected').length,
        totalCustomers: allUsers.filter((u) => u.role === 'customer').length,
      },
      topDishes,
      categorySales: Array.from(categorySales.entries()).map(([category, revenue]) => ({ category, revenue })),
      timeline: Array.from(bucketMap.values()).sort((a, b) => a.label.localeCompare(b.label)),
    });
  } catch (error) {
    console.error('Analytics error:', error);
    res.status(500).json({ error: 'Failed to generate analytics report.' });
  }
});

// Categories CRUD
app.post('/api/admin/categories', requireAuth, requirePermission('canEditCategories'), async (req, res) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const sortOrder = Number(req.body?.sortOrder ?? 0);
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const [created] = await db.insert(foodCategories).values({ name, slug, description, sortOrder }).returning();
    io.emit('menu:updated', { type: 'category' });
    res.status(201).json({ category: created });
  } catch (error) {
    console.error('Create category error:', error);
    res.status(500).json({ error: 'Failed to create category (ensure name is unique).' });
  }
});

app.put('/api/admin/categories/:id', requireAuth, requirePermission('canEditCategories'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const sortOrder = Number(req.body?.sortOrder ?? 0);
    const isActive = req.body?.isActive !== false;
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const [updated] = await db
      .update(foodCategories)
      .set({ name, slug, description, sortOrder, isActive })
      .where(eq(foodCategories.id, id))
      .returning();
    io.emit('menu:updated', { type: 'category' });
    res.json({ category: updated });
  } catch (error) {
    console.error('Update category error:', error);
    res.status(500).json({ error: 'Failed to update category.' });
  }
});

app.delete('/api/admin/categories/:id', requireAuth, requirePermission('canEditCategories'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(foodCategories).where(eq(foodCategories.id, id));
    io.emit('menu:updated', { type: 'category' });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete category error:', error);
    res.status(500).json({ error: 'Failed to delete category.' });
  }
});

// Menu CRUD
app.post('/api/admin/menu', requireAuth, requirePermission('canEditMenu'), async (req, res) => {
  try {
    const categoryId = Number(req.body?.categoryId);
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const price = Number(req.body?.price);
    const imageUrl = String(req.body?.imageUrl ?? '').trim();
    const isVeg = Boolean(req.body?.isVeg ?? true);
    const spiceLevel = String(req.body?.spiceLevel ?? 'Medium');
    const isAvailable = Boolean(req.body?.isAvailable ?? true);
    const isFeatured = Boolean(req.body?.isFeatured ?? false);
    const isSpecialOffer = Boolean(req.body?.isSpecialOffer ?? false);
    const offerLabel = String(req.body?.offerLabel ?? '').trim();
    const discountPercent = Math.max(0, Math.min(80, Number(req.body?.discountPercent ?? 0)));
    const prepTimeMinutes = Math.max(5, Number(req.body?.prepTimeMinutes ?? 15));

    if (!categoryId || !name || !description || !(price > 0)) {
      res.status(400).json({ error: 'Category, dish name, description, and valid price are required.' });
      return;
    }
    if (!isValidImageInput(imageUrl)) {
      res.status(400).json({ error: 'Invalid food image format or URL.' });
      return;
    }

    const [created] = await db
      .insert(menuItems)
      .values({
        categoryId,
        name,
        description,
        price,
        imageUrl,
        isVeg,
        spiceLevel,
        isAvailable,
        isFeatured,
        isSpecialOffer,
        offerLabel,
        discountPercent,
        prepTimeMinutes,
      })
      .returning();

    io.emit('menu:updated', { type: 'created', item: created });
    res.status(201).json({ item: created });
  } catch (error) {
    console.error('Create menu item error:', error);
    res.status(500).json({ error: 'Failed to create menu item.' });
  }
});

app.put('/api/admin/menu/:id', requireAuth, requirePermission('canEditMenu'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const categoryId = Number(req.body?.categoryId);
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const price = Number(req.body?.price);
    const imageUrl = String(req.body?.imageUrl ?? '').trim();

    if (!categoryId || !name || !description || !(price > 0)) {
      res.status(400).json({ error: 'Category, dish name, description, and valid price are required.' });
      return;
    }
    if (!isValidImageInput(imageUrl)) {
      res.status(400).json({ error: 'Invalid food image format or URL.' });
      return;
    }

    const [updated] = await db
      .update(menuItems)
      .set({
        categoryId,
        name,
        description,
        price,
        imageUrl,
        isVeg: Boolean(req.body?.isVeg ?? true),
        spiceLevel: String(req.body?.spiceLevel ?? 'Medium'),
        isAvailable: Boolean(req.body?.isAvailable ?? true),
        isFeatured: Boolean(req.body?.isFeatured ?? false),
        isSpecialOffer: Boolean(req.body?.isSpecialOffer ?? false),
        offerLabel: String(req.body?.offerLabel ?? '').trim(),
        discountPercent: Math.max(0, Math.min(80, Number(req.body?.discountPercent ?? 0))),
        prepTimeMinutes: Math.max(5, Number(req.body?.prepTimeMinutes ?? 15)),
      })
      .where(eq(menuItems.id, id))
      .returning();

    io.emit('menu:updated', { type: 'updated', item: updated });
    res.json({ item: updated });
  } catch (error) {
    console.error('Update menu item error:', error);
    res.status(500).json({ error: 'Failed to update menu item.' });
  }
});

app.patch('/api/admin/menu/:id/availability', requireAuth, requirePermission('canEditMenu'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const isAvailable = Boolean(req.body?.isAvailable);
    const [updated] = await db
      .update(menuItems)
      .set({ isAvailable })
      .where(eq(menuItems.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Menu item not found.' });
      return;
    }
    io.emit('menu:updated', { type: 'availability', item: updated });
    await createAndBroadcastNotification({
      targetRole: 'all',
      title: `Menu Update: ${updated.name}`,
      message: isAvailable ? `${updated.name} is back in stock!` : `${updated.name} is temporarily sold out.`,
      type: 'menu',
      referenceId: updated.id,
    });
    res.json({ item: updated });
  } catch (error) {
    console.error('Availability update error:', error);
    res.status(500).json({ error: 'Failed to update item availability.' });
  }
});

app.delete('/api/admin/menu/:id', requireAuth, requirePermission('canEditMenu'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(menuItems).where(eq(menuItems.id, id));
    io.emit('menu:updated', { type: 'deleted', id });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete menu item error:', error);
    res.status(500).json({ error: 'Failed to delete menu item.' });
  }
});

// Tables & QR Management
app.post('/api/admin/tables', requireAuth, requirePermission('canManageTables'), async (req, res) => {
  try {
    const tableNumber = String(req.body?.tableNumber ?? '').trim();
    const capacity = Math.max(1, Number(req.body?.capacity ?? 4));
    const zone = String(req.body?.zone ?? 'Main Dining Hall').trim();
    if (!tableNumber) {
      res.status(400).json({ error: 'Table number is required.' });
      return;
    }

    const { qrCodeDataUrl, qrPath } = await generateTableQrDataUrl(tableNumber, getRequestBaseUrl(req));
    const [created] = await db
      .insert(restaurantTables)
      .values({ tableNumber, capacity, zone, status: 'available', qrCodeDataUrl, qrPath })
      .returning();

    io.emit('table:updated', created);
    res.status(201).json({ table: created });
  } catch (error) {
    console.error('Create table error:', error);
    res.status(500).json({ error: 'Failed to add table (check if table number already exists).' });
  }
});

app.put('/api/admin/tables/:id', requireAuth, requirePermission('canManageTables'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body?.status ?? 'available');
    const capacity = Math.max(1, Number(req.body?.capacity ?? 4));
    const zone = String(req.body?.zone ?? 'Main Dining Hall').trim();
    if (!['available', 'occupied', 'reserved'].includes(status)) {
      res.status(400).json({ error: 'Invalid table status.' });
      return;
    }
    const [updated] = await db
      .update(restaurantTables)
      .set({ status, capacity, zone })
      .where(eq(restaurantTables.id, id))
      .returning();
    io.emit('table:updated', updated);
    res.json({ table: updated });
  } catch (error) {
    console.error('Update table error:', error);
    res.status(500).json({ error: 'Failed to update table.' });
  }
});

app.post('/api/admin/tables/regenerate-all-qr', requireAuth, requirePermission('canManageTables'), async (req, res) => {
  try {
    const baseUrl = getRequestBaseUrl(req);
    const allTables = await db.select().from(restaurantTables).orderBy(restaurantTables.id);
    const updatedTables = [];
    for (const tableRow of allTables) {
      const { qrCodeDataUrl, qrPath } = await generateTableQrDataUrl(tableRow.tableNumber, baseUrl);
      const [updated] = await db
        .update(restaurantTables)
        .set({ qrCodeDataUrl, qrPath })
        .where(eq(restaurantTables.id, tableRow.id))
        .returning();
      if (updated) {
        updatedTables.push(updated);
      }
    }
    io.emit('table:updated', { bulkRegenerated: true });
    res.json({ baseUrl, count: updatedTables.length, tables: sortTablesNumerically(updatedTables) });
  } catch (error) {
    console.error('Regenerate all QR error:', error);
    res.status(500).json({ error: 'Failed to regenerate all table QR codes.' });
  }
});

app.post('/api/admin/tables/:id/regenerate-qr', requireAuth, requirePermission('canManageTables'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [tableRow] = await db.select().from(restaurantTables).where(eq(restaurantTables.id, id)).limit(1);
    if (!tableRow) {
      res.status(404).json({ error: 'Table not found.' });
      return;
    }
    const { qrCodeDataUrl, qrPath } = await generateTableQrDataUrl(tableRow.tableNumber, getRequestBaseUrl(req));
    const [updated] = await db
      .update(restaurantTables)
      .set({ qrCodeDataUrl, qrPath })
      .where(eq(restaurantTables.id, id))
      .returning();
    io.emit('table:updated', updated);
    res.json({ table: updated });
  } catch (error) {
    console.error('Regenerate QR error:', error);
    res.status(500).json({ error: 'Failed to regenerate QR code.' });
  }
});

app.delete('/api/admin/tables/:id', requireAuth, requireRole('owner'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(restaurantTables).where(eq(restaurantTables.id, id));
    io.emit('table:updated', { deletedId: id });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete table error:', error);
    res.status(500).json({ error: 'Failed to delete table.' });
  }
});

// Offers CRUD
app.post('/api/admin/offers', requireAuth, requirePermission('canManageOffers'), async (req, res) => {
  try {
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const title = String(req.body?.title ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const discountPercent = Math.max(1, Math.min(80, Number(req.body?.discountPercent ?? 10)));
    const minOrderAmount = Math.max(0, Number(req.body?.minOrderAmount ?? 0));
    const validUntil = String(req.body?.validUntil ?? '2026-12-31').trim();
    if (!code || !title) {
      res.status(400).json({ error: 'Offer code and title are required.' });
      return;
    }
    const [created] = await db
      .insert(offers)
      .values({ code, title, description, discountPercent, minOrderAmount, validUntil, isActive: true })
      .returning();
    io.emit('menu:updated', { type: 'offer' });
    res.status(201).json({ offer: created });
  } catch (error) {
    console.error('Create offer error:', error);
    res.status(500).json({ error: 'Failed to create offer.' });
  }
});

app.delete('/api/admin/offers/:id', requireAuth, requirePermission('canManageOffers'), async (req, res) => {
  try {
    await db.delete(offers).where(eq(offers.id, Number(req.params.id)));
    io.emit('menu:updated', { type: 'offer' });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete offer error:', error);
    res.status(500).json({ error: 'Failed to delete offer.' });
  }
});

// Users, Customers & Staff Management
app.get('/api/admin/users', requireAuth, requireRole('owner', 'manager'), async (_req, res) => {
  try {
    const [allUsers, settingsRow] = await Promise.all([
      db
        .select({
          id: users.id,
          uid: users.uid,
          name: users.name,
          email: users.email,
          phone: users.phone,
          address: users.address,
          role: users.role,
          permissions: users.permissions,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt)),
      db.select({ defaultManagerPermissions: restaurantSettings.defaultManagerPermissions }).from(restaurantSettings).limit(1),
    ]);

    const globalDefaults = parsePermissionsJson(settingsRow[0]?.defaultManagerPermissions, DEFAULT_MANAGER_PERMISSIONS);

    const orderStats = await db
      .select({
        userId: orders.userId,
        orderCount: sql<number>`count(*)::int`,
        totalSpent: sql<number>`coalesce(sum(${orders.totalAmount}), 0)::float`,
      })
      .from(orders)
      .groupBy(orders.userId);

    const statsMap = new Map(orderStats.filter((s) => s.userId !== null).map((s) => [s.userId!, s]));
    res.json({
      users: allUsers.map((u) => {
        const r = (u.role as UserRole) || 'customer';
        return {
          ...u,
          permissions:
            r === 'owner'
              ? allOwnerPermissions()
              : r === 'manager'
                ? parsePermissionsJson(u.permissions, globalDefaults)
                : undefined,
          orderCount: statsMap.get(u.id)?.orderCount ?? 0,
          totalSpent: Number((statsMap.get(u.id)?.totalSpent ?? 0).toFixed(2)),
        };
      }),
    });
  } catch (error) {
    console.error('Admin users error:', error);
    res.status(500).json({ error: 'Failed to load users.' });
  }
});

app.post('/api/admin/users/staff', requireAuth, requireRole('owner'), async (req, res) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const phone = String(req.body?.phone ?? '').trim();
    const role = String(req.body?.role ?? 'kitchen') as UserRole;
    const password = String(req.body?.password ?? '');
    const customPerms = req.body?.permissions as Partial<ManagerPermissions> | undefined;

    if (!name || !email || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Provide name, valid email, and password (minimum 6 characters).' });
      return;
    }
    if (!['customer', 'kitchen', 'manager'].includes(role)) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }

    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing[0]) {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }

    const [roleRow] = await db.select().from(roles).where(eq(roles.name, role)).limit(1);
    const passwordHash = await bcrypt.hash(password, 10);
    const permissionsJson =
      role === 'manager' && customPerms ? JSON.stringify(parsePermissionsJson(JSON.stringify(customPerms), DEFAULT_MANAGER_PERMISSIONS)) : '';

    const [created] = await db
      .insert(users)
      .values({
        uid: `local_${crypto.randomUUID()}`,
        name,
        email,
        phone,
        passwordHash,
        role,
        roleId: roleRow?.id ?? null,
        permissions: permissionsJson,
      })
      .returning({
        id: users.id,
        uid: users.uid,
        name: users.name,
        email: users.email,
        phone: users.phone,
        role: users.role,
        permissions: users.permissions,
        createdAt: users.createdAt,
      });

    res.status(201).json({
      user: {
        ...created,
        permissions: await resolveUserPermissions(role, created.permissions),
      },
    });
  } catch (error) {
    console.error('Create staff user error:', error);
    res.status(500).json({ error: 'Failed to create staff account.' });
  }
});

app.patch('/api/admin/users/:id/role', requireAuth, requireRole('owner'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const role = String(req.body?.role ?? '') as UserRole;
    if (!['customer', 'kitchen', 'manager'].includes(role)) {
      res.status(400).json({ error: 'Only Customer, Kitchen, or Manager roles can be assigned here.' });
      return;
    }
    if (id === req.authUser!.id) {
      res.status(400).json({ error: 'Owner role cannot be downgraded here.' });
      return;
    }
    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.role === 'owner') {
      res.status(403).json({ error: 'Owner account role cannot be modified.' });
      return;
    }
    const [roleRow] = await db.select().from(roles).where(eq(roles.name, role)).limit(1);
    const [updated] = await db
      .update(users)
      .set({ role, roleId: roleRow?.id ?? null })
      .where(eq(users.id, id))
      .returning();

    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        name: updated.name,
        email: updated.email,
        phone: updated.phone,
        role: updated.role,
        permissions: await resolveUserPermissions(role, updated.permissions),
      },
    });
  } catch (error) {
    console.error('Update user role error:', error);
    res.status(500).json({ error: 'Failed to update user role.' });
  }
});

app.patch('/api/admin/users/:id/permissions', requireAuth, requireRole('owner'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.role !== 'manager') {
      res.status(400).json({ error: 'Granular permissions apply to Manager accounts.' });
      return;
    }
    const nextPerms = parsePermissionsJson(JSON.stringify(req.body?.permissions ?? {}), DEFAULT_MANAGER_PERMISSIONS);
    const [updated] = await db
      .update(users)
      .set({ permissions: JSON.stringify(nextPerms) })
      .where(eq(users.id, id))
      .returning();

    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        name: updated.name,
        email: updated.email,
        phone: updated.phone,
        role: updated.role,
        permissions: nextPerms,
      },
    });
  } catch (error) {
    console.error('Update user permissions error:', error);
    res.status(500).json({ error: 'Failed to update manager permissions.' });
  }
});

app.delete('/api/admin/users/:id', requireAuth, requireRole('owner'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (id === req.authUser!.id) {
      res.status(400).json({ error: 'Cannot delete your active Owner account.' });
      return;
    }
    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.role === 'owner') {
      res.status(403).json({ error: 'Owner account cannot be deleted.' });
      return;
    }
    await db.delete(users).where(eq(users.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete staff user error:', error);
    res.status(500).json({ error: 'Failed to delete user.' });
  }
});

// Settings
app.put('/api/admin/settings', requireAuth, requirePermission('canEditSettings'), async (req: AuthRequest, res) => {
  try {
    const [existing] = await db.select().from(restaurantSettings).limit(1);
    const logoUrl = String(req.body?.logoUrl ?? existing?.logoUrl ?? '').trim();
    const heroBannerUrl = String(req.body?.heroBannerUrl ?? existing?.heroBannerUrl ?? '').trim();
    if (!isValidImageInput(logoUrl) || !isValidImageInput(heroBannerUrl)) {
      res.status(400).json({ error: 'Invalid logo or banner image URL.' });
      return;
    }

    let defaultManagerPermissions = existing?.defaultManagerPermissions ?? JSON.stringify(DEFAULT_MANAGER_PERMISSIONS);
    if (req.authUser!.role === 'owner' && req.body?.defaultManagerPermissions) {
      const normalized = parsePermissionsJson(
        typeof req.body.defaultManagerPermissions === 'string'
          ? req.body.defaultManagerPermissions
          : JSON.stringify(req.body.defaultManagerPermissions),
        DEFAULT_MANAGER_PERMISSIONS,
      );
      defaultManagerPermissions = JSON.stringify(normalized);
    }

    const payload = {
      restaurantName: String(req.body?.restaurantName ?? existing?.restaurantName ?? 'Sunflower Restaurant').trim(),
      tagline: String(req.body?.tagline ?? existing?.tagline ?? '').trim(),
      aboutText: String(req.body?.aboutText ?? existing?.aboutText ?? '').trim(),
      logoUrl,
      heroBannerUrl,
      address: String(req.body?.address ?? existing?.address ?? '').trim(),
      phone: String(req.body?.phone ?? existing?.phone ?? '').trim(),
      email: String(req.body?.email ?? existing?.email ?? '').trim(),
      openingHours: String(req.body?.openingHours ?? existing?.openingHours ?? '').trim(),
      taxPercent: Math.max(0, Math.min(28, Number(req.body?.taxPercent ?? existing?.taxPercent ?? 5))),
      acceptingOrders: Boolean(req.body?.acceptingOrders ?? existing?.acceptingOrders ?? true),
      defaultManagerPermissions,
      updatedAt: new Date(),
    };
    const updated = existing
      ? (await db.update(restaurantSettings).set(payload).where(eq(restaurantSettings.id, existing.id)).returning())[0]
      : (await db.insert(restaurantSettings).values(payload).returning())[0];
    io.emit('settings:updated', updated);
    res.json({ settings: updated });
  } catch (error) {
    console.error('Update settings error:', error);
    res.status(500).json({ error: 'Failed to save restaurant settings.' });
  }
});

// ========================
// OWNER PAYMENT GATEWAY SETTINGS
// ========================
app.get('/api/admin/payment-gateway', requireAuth, requireRole('owner'), async (_req, res) => {
  try {
    await hydrateRazorpayConfigFromDb(true);
    res.json({ diagnostics: getRazorpayDiagnostics() });
  } catch (error) {
    console.error('Load payment gateway diagnostics error:', error);
    res.status(500).json({ error: 'Failed to load payment gateway configuration.' });
  }
});

app.put('/api/admin/payment-gateway', requireAuth, requireRole('owner'), async (req: AuthRequest, res) => {
  try {
    const keyId = typeof req.body?.keyId === 'string' ? req.body.keyId.trim() : undefined;
    const keySecret = typeof req.body?.keySecret === 'string' ? req.body.keySecret.trim() : undefined;
    const webhookSecret = typeof req.body?.webhookSecret === 'string' ? req.body.webhookSecret.trim() : undefined;

    await saveRazorpayOwnerSettings({
      keyId,
      keySecret,
      webhookSecret,
      updatedByUserId: req.authUser!.id,
    });

    const connectionTest = await testRazorpayConnection();
    const publicStatus = getRazorpayConfigStatus();
    io.emit('paymentGateway:updated', {
      razorpayConfigured: publicStatus.razorpayConfigured,
      mode: publicStatus.mode,
    });

    res.json({
      ok: true,
      message: connectionTest.ok
        ? `Razorpay saved & verified in ${connectionTest.diagnostics.mode === 'live' ? 'Live' : 'Test'} Mode.`
        : `Razorpay keys saved (${connectionTest.diagnostics.mode === 'live' ? 'Live' : 'Test'} Mode), but connection check reported: ${connectionTest.message}`,
      diagnostics: connectionTest.diagnostics,
      connectionTest: {
        ok: connectionTest.ok,
        message: connectionTest.message,
      },
    });
  } catch (error) {
    console.error('Save payment gateway settings error:', error);
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to save Razorpay configuration.' });
  }
});

app.post('/api/admin/payment-gateway/test', requireAuth, requireRole('owner'), async (_req, res) => {
  try {
    const result = await testRazorpayConnection();
    res.status(result.ok ? 200 : 400).json(result);
  } catch (error) {
    console.error('Test Razorpay connection error:', error);
    res.status(500).json({ ok: false, error: 'Connection test failed unexpectedly.' });
  }
});

app.delete('/api/admin/payment-gateway', requireAuth, requireRole('owner'), async (_req, res) => {
  try {
    const diagnostics = await clearRazorpayOwnerSettings();
    const publicStatus = getRazorpayConfigStatus();
    io.emit('paymentGateway:updated', {
      razorpayConfigured: publicStatus.razorpayConfigured,
      mode: publicStatus.mode,
    });
    res.json({ ok: true, diagnostics });
  } catch (error) {
    console.error('Clear payment gateway settings error:', error);
    res.status(500).json({ error: 'Failed to reset saved gateway settings.' });
  }
});

app.get('/api/admin/export-project', requireAuth, requireRole('owner'), (_req, res) => {
  const rootDir = path.resolve(import.meta.dirname);
  const zipPath = path.resolve(rootDir, 'Sunflower_Complete_Project.zip');
  if (!zipPath.startsWith(rootDir + path.sep) || !fs.existsSync(zipPath)) {
    res.status(404).json({ error: 'Project archive Sunflower_Complete_Project.zip has not been generated yet.' });
    return;
  }
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="Sunflower_Complete_Project.zip"');
  res.sendFile(zipPath);
});

// ========================
// VITE / STATIC FRONTEND
// ========================
async function startServer() {
  // Explicit 404 JSON for unknown API routes (never return SPA HTML for /api/*)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Optional: if the built frontend (../dist or ./dist) exists, serve it from this server too
  // (single-service deployment). Otherwise this server is API-only (frontend hosted elsewhere).
  const distCandidates = [
    path.resolve(import.meta.dirname, '..', 'dist'),
    path.resolve(import.meta.dirname, 'dist'),
  ];
  const distDir = distCandidates.find((d) => fs.existsSync(path.join(d, 'index.html'))) ?? null;

  if (!distDir) {
    app.get('/', (_req, res) => {
      res.json({ ok: true, service: 'Sunflower Restaurant API', health: '/api/health' });
    });
  } else {
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('/assets/*', (_req, res) => {
      res.status(404).type('text/plain').send('Asset not found');
    });
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Sunflower Restaurant server running on http://0.0.0.0:${PORT}`);
    void hydrateRazorpayConfigFromDb(true).catch((err) => {
      console.error('Background Razorpay config hydration error:', err);
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
