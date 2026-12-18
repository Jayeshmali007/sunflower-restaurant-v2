import React, { useEffect, useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, Landmark, Minus, Plus, QrCode, ShieldCheck, ShoppingBag, Smartphone, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { DishImage } from './BrandLogo.tsx';
import type { PaymentMethodType } from '../types.ts';
import { isOnlinePaymentMethodClient, launchRazorpayCheckout } from '../lib/paymentUi.ts';

const CHECKOUT_PAYMENT_OPTIONS: Array<{
  id: PaymentMethodType;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
  online: boolean;
}> = [
  {
    id: 'upi',
    title: 'UPI Payment',
    subtitle: 'Google Pay, PhonePe, Paytm, BHIM',
    icon: Smartphone,
    online: true,
  },
  {
    id: 'credit_card',
    title: 'Credit Card',
    subtitle: 'Visa, Mastercard, RuPay, Amex',
    icon: CreditCard,
    online: true,
  },
  {
    id: 'debit_card',
    title: 'Debit Card',
    subtitle: 'All Major Bank Debit Cards',
    icon: CreditCard,
    online: true,
  },
  {
    id: 'net_banking',
    title: 'Net Banking',
    subtitle: 'SBI, HDFC, ICICI, Axis & All Banks',
    icon: Landmark,
    online: true,
  },
  {
    id: 'cash',
    title: 'Cash Payment',
    subtitle: 'Pay at Counter',
    icon: Banknote,
    online: false,
  },
];

export const CartDrawer: React.FC<{ onOrderComplete?: () => void }> = ({ onOrderComplete }) => {
  const {
    cart,
    cartOpen,
    setCartOpen,
    cartSubtotal,
    updateCartQty,
    removeFromCart,
    clearCart,
    tables,
    offers,
    settings,
    selectedTableId,
    setSelectedTableId,
    qrTableBanner,
    orderMode,
    setOrderMode,
    user,
    apiFetch,
    selectedPaymentMethod: paymentMethod,
    setSelectedPaymentMethod: setPaymentMethod,
    paymentConfig,
    refreshPaymentConfig,
    setActiveTrackedOrder,
    openReceiptByInvoice,
    rememberInvoiceToken,
    refreshUserActivity,
    pushToast,
  } = useApp();

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [appliedDiscount, setAppliedDiscount] = useState<{ code: string; percent: number } | null>(null);
  const [specialNotes, setSpecialNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.name);
      setCustomerPhone((prev) => prev || user.phone || '');
    }
  }, [user]);

  useEffect(() => {
    if (selectedTableId && orderMode !== 'qr_table' && orderMode !== 'dine_in') {
      setOrderMode('qr_table');
    }
  }, [selectedTableId, orderMode, setOrderMode]);

  useEffect(() => {
    if (cartOpen) {
      refreshPaymentConfig();
    }
  }, [cartOpen, refreshPaymentConfig]);

  if (!cartOpen) return null;

  const taxPercent = settings?.taxPercent ?? 5;
  const discountAmount = appliedDiscount ? Number(((cartSubtotal * appliedDiscount.percent) / 100).toFixed(2)) : 0;
  const taxable = Math.max(0, cartSubtotal - discountAmount);
  const taxAmount = Number(((taxable * taxPercent) / 100).toFixed(2));
  const totalAmount = Number((taxable + taxAmount).toFixed(2));

  const applyPromo = () => {
    setError('');
    const code = promoCode.trim().toUpperCase();
    if (!code) return;
    const match = offers.find((o) => o.code.toUpperCase() === code && o.isActive);
    if (!match) {
      setError(`Promo code "${code}" is not active.`);
      setAppliedDiscount(null);
      return;
    }
    if (cartSubtotal < match.minOrderAmount) {
      setError(`Add ₹${Math.ceil(match.minOrderAmount - cartSubtotal)} more to use ${match.code}.`);
      return;
    }
    setAppliedDiscount({ code: match.code, percent: match.discountPercent });
    pushToast('success', `${match.code} applied (${match.discountPercent}% off)!`);
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (cart.length === 0) return;
    if ((orderMode === 'dine_in' || orderMode === 'qr_table') && !selectedTableId) {
      setError('Please select one of our 20 dining tables (Table 1 – Table 20).');
      return;
    }

    const itemPreferences = cart
      .filter((c) => c.spiceLevel || c.notes)
      .map((c) => `${c.item.name}: ${[c.spiceLevel, c.notes].filter(Boolean).join(' - ')}`)
      .join(' || ');
    const combinedNotes = [specialNotes.trim(), itemPreferences].filter(Boolean).join(' || ');

    const isOnline = isOnlinePaymentMethodClient(paymentMethod);
    setSubmitting(true);
    try {
      if (isOnline) {
        let liveConfigured = paymentConfig.razorpayConfigured;
        try {
          const cfgRes = await apiFetch('/api/payments/config', { cache: 'no-store' });
          if (cfgRes.ok) {
            const cfgData = await cfgRes.json();
            liveConfigured = Boolean(cfgData.razorpayConfigured);
          }
        } catch {
          // Defer to authoritative POST /api/orders check if config probe fails transiently
        }
        refreshPaymentConfig();
        if (!liveConfigured) {
          throw new Error(
            'Online payment gateway (Razorpay) is not configured yet. Select Cash Payment (Pay at Counter), or ask the Owner to configure Razorpay keys in Dashboard → Settings → Payment Gateway Settings.',
          );
        }
      }

      const res = await apiFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          orderType: orderMode,
          tableId: orderMode === 'dine_in' || orderMode === 'qr_table' ? selectedTableId : null,
          promoCode: appliedDiscount?.code || '',
          paymentMethod,
          specialNotes: combinedNotes,
          items: cart.map((c) => ({ menuItemId: c.item.id, quantity: c.quantity })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not place order.');
      }

      const createdOrder = data.order;
      const createdInvoice = data.invoice || createdOrder?.invoice;
      const invoiceToken = createdInvoice?.accessToken || '';

      if (isOnline) {
        if (!data.razorpayOrder?.id || !data.razorpayOrder?.keyId || !createdInvoice) {
          throw new Error(
            data.error ||
              'Online payment gateway could not create a Razorpay checkout order. Please try again or choose Cash Payment (Pay at Counter).',
          );
        }
      }

      if (createdOrder?.orderCode && invoiceToken) {
        rememberInvoiceToken(createdOrder.orderCode, invoiceToken);
      }

      clearCart();
      setAppliedDiscount(null);
      setPromoCode('');
      setSpecialNotes('');
      setActiveTrackedOrder(createdOrder);

      if (isOnline && data.razorpayOrder && createdInvoice) {
        setCartOpen(false);
        try {
          await launchRazorpayCheckout({
            keyId: data.razorpayOrder.keyId,
            razorpayOrderId: data.razorpayOrder.id,
            amountPaise: data.razorpayOrder.amount,
            currency: data.razorpayOrder.currency,
            restaurantName: settings?.restaurantName || 'Sunflower Restaurant',
            orderCode: createdOrder.orderCode,
            invoiceNumber: createdInvoice.invoiceNumber,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            customerEmail: user?.email,
            preferredMethod: paymentMethod,
            onSuccess: async (rpResp) => {
              try {
                const verifyRes = await apiFetch('/api/payments/razorpay/verify', {
                  method: 'POST',
                  body: JSON.stringify({
                    orderId: createdOrder.id,
                    invoiceToken,
                    ...rpResp,
                  }),
                });
                const verifyData = await verifyRes.json();
                if (!verifyRes.ok) {
                  throw new Error(verifyData.error || 'Payment verification failed.');
                }
                setActiveTrackedOrder(verifyData.order);
                await refreshUserActivity();
                pushToast('success', `Payment confirmed for Order ${createdOrder.orderCode}!`);
                openReceiptByInvoice(createdInvoice.invoiceNumber, createdOrder.orderCode, invoiceToken);
                onOrderComplete?.();
              } catch (verErr: unknown) {
                pushToast('error', verErr instanceof Error ? verErr.message : 'Payment verification failed.');
                openReceiptByInvoice(createdInvoice.invoiceNumber, createdOrder.orderCode, invoiceToken);
              }
            },
            onFailure: async (reason, meta) => {
              await apiFetch('/api/payments/razorpay/failed', {
                method: 'POST',
                body: JSON.stringify({
                  orderId: createdOrder.id,
                  invoiceToken,
                  reason,
                  razorpay_order_id: meta?.orderId,
                  razorpay_payment_id: meta?.paymentId,
                }),
              }).catch(() => {});
              await refreshUserActivity();
              pushToast('error', `Payment failed: ${reason}. You can retry from your receipt.`);
              openReceiptByInvoice(createdInvoice.invoiceNumber, createdOrder.orderCode, invoiceToken);
            },
            onDismiss: async () => {
              await apiFetch('/api/payments/razorpay/failed', {
                method: 'POST',
                body: JSON.stringify({
                  orderId: createdOrder.id,
                  invoiceToken,
                  cancelled: true,
                  reason: 'Checkout cancelled before completion.',
                }),
              }).catch(() => {});
              await refreshUserActivity();
              pushToast('info', `Order ${createdOrder.orderCode} saved. You can complete payment from your receipt.`);
              openReceiptByInvoice(createdInvoice.invoiceNumber, createdOrder.orderCode, invoiceToken);
            },
          });
        } catch (gwErr: unknown) {
          pushToast('error', gwErr instanceof Error ? gwErr.message : 'Could not open payment window.');
          if (createdInvoice?.invoiceNumber) {
            openReceiptByInvoice(createdInvoice.invoiceNumber, createdOrder.orderCode, invoiceToken);
          }
        }
        return;
      }

      await refreshUserActivity();
      setCartOpen(false);
      pushToast('success', `Order ${createdOrder.orderCode} confirmed! Please pay at the counter.`);
      if (createdInvoice?.invoiceNumber) {
        openReceiptByInvoice(createdInvoice.invoiceNumber, createdOrder.orderCode, invoiceToken);
      }
      onOrderComplete?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs">
      <div className="w-full max-w-lg bg-white h-full flex flex-col border-l border-gray-200 shadow-2xl">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 bg-[#111111] text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShoppingBag className="w-5 h-5 text-[#EA580C] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display font-bold text-lg leading-tight">Order Checkout</h2>
              {qrTableBanner && (
                <p className="text-[11px] text-orange-300 font-semibold truncate">
                  {qrTableBanner.tableNumber} · {qrTableBanner.zone}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCartOpen(false)}
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-gray-300 hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Close checkout"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {cart.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <div className="w-12 h-12 rounded-xl bg-orange-50 border border-orange-200 text-[#EA580C] flex items-center justify-center mx-auto">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <p className="font-display font-bold text-lg text-[#111111]">Your cart is empty</p>
              <p className="text-sm text-gray-500 max-w-xs mx-auto">
                Browse our Tandoori Starters, Curries, and Maharashtrian Thalis to add dishes.
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-gray-200 border border-gray-200 rounded-xl bg-white overflow-hidden">
                {cart.map(({ item, quantity, spiceLevel, notes }) => {
                  const unitPrice =
                    item.discountPercent > 0
                      ? Math.round(item.price * (1 - item.discountPercent / 100))
                      : item.price;
                  return (
                    <div key={item.id} className="p-3.5 flex items-center gap-3">
                      <div className="w-16 h-12 rounded-lg overflow-hidden shrink-0 bg-gray-100">
                        <DishImage src={item.imageUrl} alt={item.name} categoryLabel={item.categoryName} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-[#111111] truncate">{item.name}</p>
                        {(spiceLevel || notes) && (
                          <p className="text-[11px] text-gray-500 truncate">
                            {[spiceLevel, notes].filter(Boolean).join(' · ')}
                          </p>
                        )}
                        <p className="text-xs text-gray-600 tabular-nums mt-0.5">
                          ₹{unitPrice} × {quantity} ={' '}
                          <span className="font-bold text-[#111111]">₹{unitPrice * quantity}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.id, quantity - 1)}
                          className="w-7 h-7 rounded-lg border border-gray-200 flex items-center justify-center text-[#111111] hover:bg-gray-100 cursor-pointer"
                          aria-label={`Decrease ${item.name}`}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-6 text-center text-xs font-mono font-bold tabular-nums text-[#111111]">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.id, quantity + 1)}
                          className="w-7 h-7 rounded-lg bg-[#111111] text-white flex items-center justify-center hover:bg-[#EA580C] cursor-pointer"
                          aria-label={`Increase ${item.name}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFromCart(item.id)}
                          className="w-7 h-7 text-gray-400 hover:text-[#DC2626] flex items-center justify-center cursor-pointer"
                          aria-label={`Remove ${item.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <form id="checkout-form" onSubmit={handleCheckout} className="space-y-4">
                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-[#DC2626]">
                    {error}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1.5">
                    Order Mode
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'takeaway', label: 'Takeaway' },
                      { id: 'delivery', label: 'Shirpur Delivery' },
                      { id: 'dine_in', label: 'Dine-In' },
                      { id: 'qr_table', label: 'QR Table Order' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setOrderMode(opt.id as typeof orderMode)}
                        className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                          orderMode === opt.id
                            ? 'bg-[#111111] text-white border-[#111111]'
                            : 'bg-white text-[#111111] border-gray-200 hover:border-[#EA580C]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {(orderMode === 'dine_in' || orderMode === 'qr_table') && (
                  <div>
                    <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1.5">
                      <span className="inline-flex items-center gap-1.5">
                        <QrCode className="w-3.5 h-3.5 text-[#EA580C]" />
                        Select Table (Table 1 – Table 20)
                      </span>
                    </label>
                    <select
                      value={selectedTableId ?? ''}
                      onChange={(e) => setSelectedTableId(e.target.value ? Number(e.target.value) : null)}
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                    >
                      <option value="">Choose a table...</option>
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.tableNumber} · {t.zone} ({t.capacity} seats) — {t.status}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1">
                      Your Name
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Full name"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1">
                      Phone
                    </label>
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+91..."
                      className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1">
                    Promo Code
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                      placeholder="Try SUNFLOWER15 or FAMILY20"
                      className="flex-1 px-3 py-2 text-sm font-mono uppercase rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                    />
                    <button
                      type="button"
                      onClick={applyPromo}
                      className="px-4 py-2 rounded-xl bg-gray-100 border border-gray-200 hover:bg-gray-200 text-xs font-bold text-[#111111] cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                </div>

                <div className="pt-1">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs uppercase tracking-wider font-extrabold text-[#111111]">
                      Choose Payment Method
                    </h3>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {paymentConfig.razorpayConfigured
                        ? paymentConfig.keyId?.startsWith('rzp_test_')
                          ? 'Razorpay Test Mode'
                          : 'Razorpay Secured'
                        : 'Cash Ready'}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {CHECKOUT_PAYMENT_OPTIONS.map((pm) => {
                      const Icon = pm.icon;
                      const selected = paymentMethod === pm.id;
                      return (
                        <button
                          key={pm.id}
                          type="button"
                          onClick={() => {
                            setError('');
                            setPaymentMethod(pm.id);
                          }}
                          className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                            selected
                              ? 'border-[#EA580C] bg-orange-50/70 ring-1 ring-[#EA580C] shadow-xs'
                              : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                selected ? 'bg-[#EA580C] text-white' : 'bg-gray-100 text-[#111111]'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#111111] truncate">{pm.title}</p>
                              <p className="text-[11px] text-gray-500 truncate">{pm.subtitle}</p>
                            </div>
                          </div>
                          <div
                            className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                              selected ? 'border-[#EA580C] bg-[#EA580C] text-white' : 'border-gray-300 bg-white'
                            }`}
                          >
                            {selected && <CheckCircle2 className="w-3.5 h-3.5" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {!paymentConfig.razorpayConfigured && isOnlinePaymentMethodClient(paymentMethod) && (
                    <div className="mt-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-relaxed space-y-1">
                      <p className="font-bold">Razorpay API Keys Not Configured</p>
                      <p>
                        Owner can configure keys in <strong>Owner Dashboard → Settings → Payment Gateway Settings</strong>,
                        or add <code className="font-mono font-bold">RAZORPAY_KEY_ID</code> and{' '}
                        <code className="font-mono font-bold">RAZORPAY_KEY_SECRET</code> in server Secrets. You can
                        still place orders right now with <strong>Cash Payment (Pay at Counter)</strong>.
                      </p>
                    </div>
                  )}

                  {paymentMethod === 'cash' && (
                    <div className="mt-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-relaxed">
                      <strong>Please Pay at the Counter:</strong> Your order will be placed with payment status{' '}
                      <strong>Pending</strong> until restaurant staff confirms your cash payment.
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1">
                    Kitchen Notes (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={specialNotes}
                    onChange={(e) => setSpecialNotes(e.target.value)}
                    placeholder="Spice preference, allergies, or cutlery notes..."
                    className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </form>
            </>
          )}
        </div>

        {cart.length > 0 && (
          <div className="p-5 border-t border-gray-200 bg-gray-50 space-y-3">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-gray-600">
                <span>Subtotal</span>
                <span className="tabular-nums font-medium">₹{cartSubtotal.toFixed(2)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Promo ({appliedDiscount?.code})</span>
                  <span className="tabular-nums font-semibold">-₹{discountAmount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-gray-600">
                <span>GST ({taxPercent}%)</span>
                <span className="tabular-nums font-medium">₹{taxAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-base font-extrabold text-[#111111] pt-2 border-t border-gray-200">
                <span>Total Payable</span>
                <span className="tabular-nums">₹{totalAmount.toFixed(2)}</span>
              </div>
            </div>

            <button
              type="submit"
              form="checkout-form"
              disabled={submitting}
              className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isOnlinePaymentMethodClient(paymentMethod) ? (
                <CreditCard className="w-4 h-4" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {submitting
                ? 'Processing...'
                : isOnlinePaymentMethodClient(paymentMethod)
                  ? `Pay Now · ₹${totalAmount.toFixed(2)}`
                  : `Confirm Cash Order · ₹${totalAmount.toFixed(2)}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
