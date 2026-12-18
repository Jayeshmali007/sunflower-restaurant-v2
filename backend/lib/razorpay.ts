import crypto from 'crypto';
import Razorpay from 'razorpay';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { paymentGatewaySettings } from '../db/schema.ts';
import { getJwtSecret } from '../middleware/auth.ts';
import type { PaymentGatewayDiagnostics } from '../types.ts';

export interface RazorpayOrderResult {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}

export interface RazorpayPaymentDetails {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  method: string;
}

export interface RazorpayRefundResult {
  id: string;
  payment_id: string;
  amount: number;
  status: string;
}

interface VaultMemoryCache {
  loaded: boolean;
  dbConfigLoaded: boolean;
  dbError: string | null;
  decryptError: string | null;
  hasDbRow: boolean;
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  lastTestedAt: string | null;
  lastTestStatus: string;
  lastTestMessage: string;
  lastTestedMs: number;
}

const vaultCache: VaultMemoryCache = {
  loaded: false,
  dbConfigLoaded: false,
  dbError: null,
  decryptError: null,
  hasDbRow: false,
  keyId: '',
  keySecret: '',
  webhookSecret: '',
  lastTestedAt: null,
  lastTestStatus: '',
  lastTestMessage: '',
  lastTestedMs: 0,
};

let hydrateInFlight: Promise<void> | null = null;

function deriveVaultKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`${getJwtSecret()}:tadkatimes-razorpay-vault-v1`)
    .digest();
}

export function encryptGatewaySecret(plaintext: string): string {
  const clean = plaintext.trim();
  if (!clean) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveVaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptGatewaySecret(payload: string | null | undefined): { value: string; error: string | null } {
  const raw = String(payload ?? '').trim();
  if (!raw) return { value: '', error: null };
  const parts = raw.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    return { value: '', error: 'Stored secret format is invalid. Re-save Razorpay keys in Owner Settings.' };
  }
  try {
    const iv = Buffer.from(parts[1], 'hex');
    const authTag = Buffer.from(parts[2], 'hex');
    const encrypted = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveVaultKey(), iv);
    decipher.setAuthTag(authTag);
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return { value: plain.toString('utf8'), error: null };
  } catch {
    return {
      value: '',
      error: 'Could not decrypt saved Razorpay secret (encryption key changed). Re-save keys in Owner Settings or set RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET environment variables.',
    };
  }
}

function extractRazorpayErrorMessage(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  const obj = err as {
    error?: { description?: string; reason?: string; code?: string };
    description?: string;
    message?: string;
    statusCode?: number;
  };
  return obj?.error?.description || obj?.description || obj?.message || fallback;
}

function maskKeyId(value: string): string | null {
  const clean = value.trim();
  if (!clean) return null;
  if (clean.length <= 8) return `${clean.slice(0, 2)}••••`;
  const prefix = clean.startsWith('rzp_test_')
    ? 'rzp_test_'
    : clean.startsWith('rzp_live_')
      ? 'rzp_live_'
      : clean.slice(0, 4);
  const suffix = clean.slice(-4);
  return `${prefix}••••${suffix}`;
}

function maskSecret(value: string): string | null {
  const clean = value.trim();
  if (!clean) return null;
  if (clean.length <= 4) return '••••••••';
  return `••••••••••••${clean.slice(-4)}`;
}

export function detectRazorpayMode(keyId: string): 'test' | 'live' | 'unconfigured' {
  const clean = keyId.trim();
  if (!clean) return 'unconfigured';
  if (clean.startsWith('rzp_live_')) return 'live';
  if (clean.startsWith('rzp_test_')) return 'test';
  return 'test';
}

export async function hydrateRazorpayConfigFromDb(force = false): Promise<void> {
  if (vaultCache.loaded && !force) return;
  if (hydrateInFlight && !force) return hydrateInFlight;

  hydrateInFlight = (async () => {
    try {
      const [row] = await db
        .select()
        .from(paymentGatewaySettings)
        .where(eq(paymentGatewaySettings.provider, 'razorpay'))
        .limit(1);

      vaultCache.dbConfigLoaded = true;
      vaultCache.dbError = null;

      if (row) {
        const secretRes = decryptGatewaySecret(row.encryptedKeySecret);
        const webhookRes = decryptGatewaySecret(row.encryptedWebhookSecret);
        vaultCache.hasDbRow = true;
        vaultCache.keyId = (row.keyId ?? '').trim();
        vaultCache.keySecret = secretRes.value;
        vaultCache.webhookSecret = webhookRes.value;
        vaultCache.decryptError = secretRes.error || webhookRes.error;
        vaultCache.lastTestedAt = row.lastTestedAt ? row.lastTestedAt.toISOString() : null;
        vaultCache.lastTestStatus = row.lastTestStatus ?? '';
        vaultCache.lastTestMessage = row.lastTestMessage ?? '';
        vaultCache.lastTestedMs = row.lastTestedAt ? row.lastTestedAt.getTime() : 0;
      } else {
        vaultCache.hasDbRow = false;
        vaultCache.keyId = '';
        vaultCache.keySecret = '';
        vaultCache.webhookSecret = '';
        vaultCache.decryptError = null;
        vaultCache.lastTestedAt = null;
        vaultCache.lastTestStatus = '';
        vaultCache.lastTestMessage = '';
        vaultCache.lastTestedMs = 0;
      }
      vaultCache.loaded = true;
    } catch (error) {
      console.error('Failed to load Razorpay gateway settings from DB:', error);
      vaultCache.dbConfigLoaded = false;
      vaultCache.dbError = error instanceof Error ? error.message : 'Database configuration query failed.';
      vaultCache.loaded = false;
    } finally {
      hydrateInFlight = null;
    }
  })();

  return hydrateInFlight;
}

function resolveCredentials(): {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  source: 'environment' | 'owner_settings' | 'none';
} {
  const envKeyId = process.env['RAZORPAY_KEY_ID']?.trim() ?? '';
  const envKeySecret = process.env['RAZORPAY_KEY_SECRET']?.trim() ?? '';
  const envWebhookSecret = process.env['RAZORPAY_WEBHOOK_SECRET']?.trim() ?? '';

  // Environment variables always take precedence when both are set
  if (envKeyId && envKeySecret) {
    return {
      keyId: envKeyId,
      keySecret: envKeySecret,
      webhookSecret: envWebhookSecret || vaultCache.webhookSecret,
      source: 'environment',
    };
  }

  // Fallback to Owner-saved encrypted settings in PostgreSQL
  if (vaultCache.keyId && vaultCache.keySecret) {
    return {
      keyId: vaultCache.keyId,
      keySecret: vaultCache.keySecret,
      webhookSecret: envWebhookSecret || vaultCache.webhookSecret,
      source: 'owner_settings',
    };
  }

  return {
    keyId: envKeyId || vaultCache.keyId,
    keySecret: envKeySecret || vaultCache.keySecret,
    webhookSecret: envWebhookSecret || vaultCache.webhookSecret,
    source: 'none',
  };
}

export function getRazorpayConfigStatus() {
  const creds = resolveCredentials();
  const razorpayConfigured = Boolean(creds.keyId && creds.keySecret);
  const webhookConfigured = Boolean(creds.webhookSecret);
  const mode = razorpayConfigured ? detectRazorpayMode(creds.keyId) : 'unconfigured';
  return {
    razorpayConfigured,
    webhookConfigured,
    mode,
    source: creds.source,
    keyId: razorpayConfigured ? creds.keyId : null,
  };
}

function createSdkClient(): Razorpay {
  const creds = resolveCredentials();
  if (!creds.keyId || !creds.keySecret) {
    throw new Error(
      'Online payment gateway (Razorpay) is not configured yet. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET or save keys in Dashboard → Settings → Payment Gateway Settings.',
    );
  }
  return new Razorpay({
    key_id: creds.keyId,
    key_secret: creds.keySecret,
  });
}

export function getRazorpayDiagnostics(): PaymentGatewayDiagnostics {
  const sdkInstalled = typeof Razorpay === 'function';
  const creds = resolveCredentials();
  const keyIdConfigured = Boolean(creds.keyId);
  const keySecretConfigured = Boolean(creds.keySecret);
  const webhookSecretConfigured = Boolean(creds.webhookSecret);
  const razorpayConfigured = keyIdConfigured && keySecretConfigured;
  const mode = razorpayConfigured ? detectRazorpayMode(creds.keyId) : 'unconfigured';

  let sdkInitialized = false;
  let sdkInitError: string | null = null;
  if (sdkInstalled && razorpayConfigured) {
    try {
      createSdkClient();
      sdkInitialized = true;
    } catch (err) {
      sdkInitialized = false;
      sdkInitError = extractRazorpayErrorMessage(err, 'Razorpay SDK failed to initialize.');
    }
  }

  const credentialSource: 'Environment' | 'Owner Settings' | 'Missing' =
    creds.source === 'environment'
      ? 'Environment'
      : creds.source === 'owner_settings'
        ? 'Owner Settings'
        : 'Missing';

  const razorpayApiConnection: 'Success' | 'Failed' | 'Untested' =
    !razorpayConfigured
      ? 'Failed'
      : vaultCache.lastTestStatus === 'ok'
        ? 'Success'
        : vaultCache.lastTestStatus === 'failed'
          ? 'Failed'
          : 'Untested';

  let configError: string | null = null;
  if (vaultCache.dbError) {
    configError = `Database config error: ${vaultCache.dbError}`;
  } else if (vaultCache.decryptError && creds.source !== 'environment') {
    configError = vaultCache.decryptError;
  } else if (!keyIdConfigured && !keySecretConfigured) {
    configError =
      'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are missing from server environment variables and no Owner Settings keys are saved.';
  } else if (keyIdConfigured && !keySecretConfigured) {
    configError = 'Razorpay Key ID is configured, but RAZORPAY_KEY_SECRET is missing.';
  } else if (!keyIdConfigured && keySecretConfigured) {
    configError = 'Razorpay Key Secret is configured, but RAZORPAY_KEY_ID is missing.';
  } else if (sdkInitError) {
    configError = sdkInitError;
  } else if (vaultCache.lastTestStatus === 'failed' && vaultCache.lastTestMessage) {
    configError = vaultCache.lastTestMessage;
  }

  return {
    sdkInstalled,
    sdkPackage: 'razorpay',
    keyIdConfigured,
    keySecretConfigured,
    webhookSecretConfigured,
    razorpayConfigured,
    mode,
    source: creds.source,
    credentialSource,
    gatewayInitialized: sdkInitialized,
    sdkInitialized,
    databaseConfigLoaded: vaultCache.dbConfigLoaded,
    razorpayApiConnection,
    configError,
    maskedKeyId: maskKeyId(creds.keyId),
    maskedKeySecret: maskSecret(creds.keySecret),
    lastTestedAt: vaultCache.lastTestedAt,
    lastTestStatus: vaultCache.lastTestStatus,
    lastTestMessage: vaultCache.lastTestMessage,
    envVars: {
      keyIdVar: 'RAZORPAY_KEY_ID',
      keySecretVar: 'RAZORPAY_KEY_SECRET',
      webhookSecretVar: 'RAZORPAY_WEBHOOK_SECRET',
    },
  };
}

export async function saveRazorpayOwnerSettings(params: {
  keyId?: string;
  keySecret?: string;
  webhookSecret?: string;
  updatedByUserId?: number | null;
}): Promise<PaymentGatewayDiagnostics> {
  await hydrateRazorpayConfigFromDb(true);

  const incomingKeyId = (params.keyId ?? '').trim();
  const cleanKeyId = incomingKeyId || vaultCache.keyId;
  if (!cleanKeyId) {
    throw new Error('Razorpay Key ID is required.');
  }
  if (!/^rzp_(test|live)_[A-Za-z0-9_-]{6,}$/.test(cleanKeyId)) {
    throw new Error('Invalid Razorpay Key ID format. Expected rzp_test_... or rzp_live_...');
  }

  const incomingSecret = (params.keySecret ?? '').trim();
  const effectiveSecret = incomingSecret || vaultCache.keySecret;
  if (!effectiveSecret) {
    throw new Error('Razorpay Key Secret is required when configuring the gateway.');
  }

  const incomingWebhook = params.webhookSecret !== undefined ? params.webhookSecret.trim() : vaultCache.webhookSecret;
  const mode = detectRazorpayMode(cleanKeyId);
  const now = new Date();

  const encryptedKeySecret = encryptGatewaySecret(effectiveSecret);
  const encryptedWebhookSecret = incomingWebhook ? encryptGatewaySecret(incomingWebhook) : '';

  const [existing] = await db
    .select()
    .from(paymentGatewaySettings)
    .where(eq(paymentGatewaySettings.provider, 'razorpay'))
    .limit(1);

  if (existing) {
    await db
      .update(paymentGatewaySettings)
      .set({
        keyId: cleanKeyId,
        encryptedKeySecret,
        encryptedWebhookSecret,
        mode,
        lastTestStatus: '',
        lastTestMessage: '',
        updatedByUserId: params.updatedByUserId ?? null,
        updatedAt: now,
      })
      .where(eq(paymentGatewaySettings.id, existing.id));
  } else {
    await db.insert(paymentGatewaySettings).values({
      provider: 'razorpay',
      keyId: cleanKeyId,
      encryptedKeySecret,
      encryptedWebhookSecret,
      mode,
      updatedByUserId: params.updatedByUserId ?? null,
      updatedAt: now,
    });
  }

  await hydrateRazorpayConfigFromDb(true);
  return getRazorpayDiagnostics();
}

export async function clearRazorpayOwnerSettings(): Promise<PaymentGatewayDiagnostics> {
  await db.delete(paymentGatewaySettings).where(eq(paymentGatewaySettings.provider, 'razorpay'));
  vaultCache.lastTestedMs = 0;
  await hydrateRazorpayConfigFromDb(true);
  return getRazorpayDiagnostics();
}

export async function testRazorpayConnection(options?: { useCacheIfRecent?: boolean }): Promise<{
  ok: boolean;
  message: string;
  diagnostics: PaymentGatewayDiagnostics;
}> {
  await hydrateRazorpayConfigFromDb();
  const creds = resolveCredentials();
  if (!creds.keyId || !creds.keySecret) {
    return {
      ok: false,
      message: 'Razorpay Key ID and Key Secret are not configured yet.',
      diagnostics: getRazorpayDiagnostics(),
    };
  }

  // Optional 60s cache for automated /api/payments/health probes
  if (
    options?.useCacheIfRecent &&
    vaultCache.lastTestStatus &&
    Date.now() - vaultCache.lastTestedMs < 60_000
  ) {
    return {
      ok: vaultCache.lastTestStatus === 'ok',
      message: vaultCache.lastTestMessage,
      diagnostics: getRazorpayDiagnostics(),
    };
  }

  let ok = false;
  let message = '';
  try {
    const client = createSdkClient();
    await client.orders.all({ count: 1 });
    ok = true;
    const modeLabel = detectRazorpayMode(creds.keyId) === 'live' ? 'Live Mode' : 'Test Mode';
    message = `Connected to Razorpay API successfully (${modeLabel}). Ready to create orders.`;
  } catch (err: unknown) {
    const desc = extractRazorpayErrorMessage(err, 'Razorpay API authentication failed.');
    ok = false;
    message = `Razorpay API authentication failed: ${desc}`;
  }

  const now = new Date();
  vaultCache.lastTestedAt = now.toISOString();
  vaultCache.lastTestStatus = ok ? 'ok' : 'failed';
  vaultCache.lastTestMessage = message.slice(0, 300);
  vaultCache.lastTestedMs = now.getTime();

  const [existing] = await db
    .select()
    .from(paymentGatewaySettings)
    .where(eq(paymentGatewaySettings.provider, 'razorpay'))
    .limit(1);

  if (existing) {
    await db
      .update(paymentGatewaySettings)
      .set({
        lastTestedAt: now,
        lastTestStatus: vaultCache.lastTestStatus,
        lastTestMessage: vaultCache.lastTestMessage,
        updatedAt: now,
      })
      .where(eq(paymentGatewaySettings.id, existing.id));
  }

  return {
    ok,
    message,
    diagnostics: getRazorpayDiagnostics(),
  };
}

export async function createRazorpayOrder(params: {
  amountInr: number;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<RazorpayOrderResult> {
  await hydrateRazorpayConfigFromDb();
  const amountPaise = Math.round(params.amountInr * 100);
  if (!Number.isFinite(amountPaise) || amountPaise < 100) {
    throw new Error('Order total must be at least ₹1.00 for online payment.');
  }

  const client = createSdkClient();
  try {
    const order = await client.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: params.receipt.slice(0, 40),
      notes: params.notes ?? {},
    });

    if (!order?.id) {
      throw new Error('Razorpay API did not return an order ID.');
    }

    return {
      id: String(order.id),
      amount: Number(order.amount),
      currency: String(order.currency || 'INR'),
      receipt: String(order.receipt || params.receipt),
      status: String(order.status || 'created'),
    };
  } catch (err: unknown) {
    throw new Error(extractRazorpayErrorMessage(err, 'Failed to create Razorpay payment order.'));
  }
}

export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPaymentDetails> {
  await hydrateRazorpayConfigFromDb();
  const cleanId = paymentId.trim();
  if (!/^pay_[A-Za-z0-9]+$/.test(cleanId)) {
    throw new Error('Invalid Razorpay payment ID format.');
  }

  const client = createSdkClient();
  try {
    const payment = await client.payments.fetch(cleanId);
    return {
      id: String(payment.id),
      order_id: String(payment.order_id ?? ''),
      amount: Number(payment.amount),
      currency: String(payment.currency || 'INR'),
      status: String(payment.status),
      method: String(payment.method ?? ''),
    };
  } catch (err: unknown) {
    throw new Error(extractRazorpayErrorMessage(err, 'Failed to verify payment details with Razorpay.'));
  }
}

export async function createRazorpayRefund(params: {
  paymentId: string;
  amountInr: number;
  notes?: Record<string, string>;
}): Promise<RazorpayRefundResult> {
  await hydrateRazorpayConfigFromDb();
  const cleanId = params.paymentId.trim();
  if (!/^pay_[A-Za-z0-9]+$/.test(cleanId)) {
    throw new Error('Invalid Razorpay payment ID for refund.');
  }
  const amountPaise = Math.round(params.amountInr * 100);
  const client = createSdkClient();
  try {
    const refund = await client.payments.refund(cleanId, {
      amount: amountPaise,
      speed: 'normal',
      notes: params.notes ?? {},
    });

    return {
      id: String(refund.id),
      payment_id: String(refund.payment_id ?? cleanId),
      amount: Number(refund.amount ?? amountPaise),
      status: String(refund.status ?? 'processed'),
    };
  } catch (err: unknown) {
    throw new Error(extractRazorpayErrorMessage(err, 'Razorpay refund request failed.'));
  }
}

export function verifyRazorpayPaymentSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): boolean {
  const creds = resolveCredentials();
  if (!creds.keySecret) return false;
  const payload = `${params.razorpayOrderId}|${params.razorpayPaymentId}`;
  const expected = crypto.createHmac('sha256', creds.keySecret).update(payload).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(params.razorpaySignature.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyRazorpayWebhookSignature(rawBody: Buffer | string, signatureHeader: string): boolean {
  const creds = resolveCredentials();
  if (!creds.webhookSecret || !signatureHeader) return false;
  const expected = crypto.createHmac('sha256', creds.webhookSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureHeader.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
