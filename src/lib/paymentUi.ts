export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  upi: 'UPI Payment (GPay / PhonePe / Paytm / BHIM)',
  credit_card: 'Credit Card',
  debit_card: 'Debit Card',
  net_banking: 'Net Banking',
  gateway_other: 'Other Online (Wallets)',
  cash: 'Cash Payment (Pay at Counter)',
  pay_at_table: 'Pay at Table',
  card: 'Card',
};

export function formatPaymentMethodLabel(method?: string | null): string {
  const key = String(method ?? 'cash').toLowerCase();
  return PAYMENT_METHOD_LABELS[key] || key.replace(/_/g, ' ').toUpperCase();
}

export function isOnlinePaymentMethodClient(method?: string | null): boolean {
  const key = String(method ?? '').toLowerCase();
  return ['upi', 'credit_card', 'debit_card', 'net_banking', 'gateway_other', 'card'].includes(key);
}

export function getPaymentStatusMeta(status?: string | null): {
  label: string;
  badgeClass: string;
} {
  const key = String(status ?? 'pending').toLowerCase();
  if (key === 'paid' || key === 'succeeded') {
    return {
      label: 'Paid',
      badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    };
  }
  if (key === 'failed') {
    return {
      label: 'Failed',
      badgeClass: 'bg-red-50 text-[#DC2626] border border-red-200',
    };
  }
  if (key === 'cancelled') {
    return {
      label: 'Cancelled',
      badgeClass: 'bg-red-50 text-[#DC2626] border border-red-200',
    };
  }
  if (key === 'refunded') {
    return {
      label: 'Refunded',
      badgeClass: 'bg-slate-100 text-slate-700 border border-slate-300',
    };
  }
  return {
    label: 'Pending',
    badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200',
  };
}

let razorpayScriptPromise: Promise<boolean> | null = null;

export function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as unknown as { Razorpay?: unknown }).Razorpay) {
    return Promise.resolve(true);
  }
  if (razorpayScriptPromise) return razorpayScriptPromise;

  razorpayScriptPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      razorpayScriptPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });
  return razorpayScriptPromise;
}

export interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface RazorpayCheckoutOptions {
  keyId: string;
  razorpayOrderId: string;
  amountPaise: number;
  currency: string;
  restaurantName: string;
  orderCode: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  preferredMethod: string;
  onSuccess: (resp: RazorpaySuccessResponse) => void;
  onFailure: (reason: string, meta?: { orderId?: string; paymentId?: string }) => void;
  onDismiss: () => void;
}

export async function launchRazorpayCheckout(opts: RazorpayCheckoutOptions): Promise<void> {
  const loaded = await loadRazorpayScript();
  const RazorpayCtor = (window as unknown as {
    Razorpay?: new (config: Record<string, unknown>) => {
      on: (event: string, cb: (payload: unknown) => void) => void;
      open: () => void;
    };
  }).Razorpay;

  if (!loaded || !RazorpayCtor) {
    throw new Error('Could not load Razorpay Checkout. Check your internet connection and try again.');
  }

  const rzpMethodHint =
    opts.preferredMethod === 'upi'
      ? 'upi'
      : opts.preferredMethod === 'credit_card' || opts.preferredMethod === 'debit_card' || opts.preferredMethod === 'card'
        ? 'card'
        : opts.preferredMethod === 'net_banking'
          ? 'netbanking'
          : undefined;

  let handledTerminal = false;
  const rzp = new RazorpayCtor({
    key: opts.keyId,
    amount: opts.amountPaise,
    currency: opts.currency || 'INR',
    name: opts.restaurantName,
    description: `Order ${opts.orderCode} • Invoice ${opts.invoiceNumber}`,
    order_id: opts.razorpayOrderId,
    prefill: {
      name: opts.customerName,
      contact: opts.customerPhone,
      email: opts.customerEmail || undefined,
      method: rzpMethodHint,
    },
    notes: {
      orderCode: opts.orderCode,
      invoiceNumber: opts.invoiceNumber,
      preferredMethod: opts.preferredMethod,
    },
    theme: {
      color: '#EA580C',
    },
    modal: {
      ondismiss: () => {
        if (!handledTerminal) {
          handledTerminal = true;
          opts.onDismiss();
        }
      },
    },
    handler: (response: RazorpaySuccessResponse) => {
      handledTerminal = true;
      opts.onSuccess(response);
    },
  });

  rzp.on('payment.failed', (raw: unknown) => {
    if (handledTerminal) return;
    handledTerminal = true;
    const errObj = (raw as { error?: { description?: string; reason?: string; metadata?: { order_id?: string; payment_id?: string } } })?.error;
    const reason = errObj?.description || errObj?.reason || 'Payment failed in gateway';
    opts.onFailure(reason, {
      orderId: errObj?.metadata?.order_id,
      paymentId: errObj?.metadata?.payment_id,
    });
  });

  rzp.open();
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1500);
}

export function printPdfBlobInIframe(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.src = url;
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      window.print();
    }
    setTimeout(() => {
      if (iframe.parentNode) document.body.removeChild(iframe);
      URL.revokeObjectURL(url);
    }, 60000);
  };
  document.body.appendChild(iframe);
}
