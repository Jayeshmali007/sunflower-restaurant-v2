import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  FileText,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import type { InvoiceRecord, RestaurantSettings } from '../types.ts';
import { BrandLogoMark } from './BrandLogo.tsx';
import {
  formatPaymentMethodLabel,
  getPaymentStatusMeta,
  launchRazorpayCheckout,
  printPdfBlobInIframe,
  triggerBlobDownload,
} from '../lib/paymentUi.ts';

export const ReceiptModal: React.FC = () => {
  const {
    receiptTarget,
    closeReceipt,
    apiFetch,
    settings,
    user,
    paymentConfig,
    refreshPaymentConfig,
    getInvoiceToken,
    rememberInvoiceToken,
    setActiveTrackedOrder,
    refreshUserActivity,
    pushToast,
  } = useApp();

  const [invoice, setInvoice] = useState<InvoiceRecord | null>(null);
  const [restaurant, setRestaurant] = useState<RestaurantSettings | null>(settings);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [payingBusy, setPayingBusy] = useState(false);

  const invoiceNumber = receiptTarget?.invoiceNumber ?? '';
  const resolvedToken = receiptTarget?.invoiceToken || (receiptTarget?.orderCode ? getInvoiceToken(receiptTarget.orderCode) : '');

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) {
        URL.revokeObjectURL(pdfPreviewUrl);
      }
    };
  }, [pdfPreviewUrl]);

  const loadInvoice = useCallback(async () => {
    if (!receiptTarget || !invoiceNumber) return;
    setLoading(true);
    setError('');
    try {
      const tokenQuery = resolvedToken ? `?token=${encodeURIComponent(resolvedToken)}` : '';
      const res = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceNumber)}${tokenQuery}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not load receipt.');
      }
      setInvoice(data.invoice);
      if (data.restaurant) setRestaurant(data.restaurant);
      if (data.invoice?.accessToken && data.invoice?.orderCode) {
        rememberInvoiceToken(data.invoice.orderCode, data.invoice.accessToken);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load receipt.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, invoiceNumber, receiptTarget, rememberInvoiceToken, resolvedToken]);

  useEffect(() => {
    if (receiptTarget) {
      setPdfPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      refreshPaymentConfig();
      loadInvoice();
    } else {
      setInvoice(null);
      setError('');
    }
  }, [receiptTarget, loadInvoice, refreshPaymentConfig]);

  const fetchPdfBlob = useCallback(
    async (download = false): Promise<Blob> => {
      if (!invoiceNumber) throw new Error('Missing invoice number.');
      const params = new URLSearchParams();
      if (resolvedToken) params.set('token', resolvedToken);
      if (download) params.set('download', '1');
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceNumber)}/pdf${qs}`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Could not generate PDF invoice.');
      }
      return await res.blob();
    },
    [apiFetch, invoiceNumber, resolvedToken],
  );

  const handleTogglePdfPreview = async () => {
    if (pdfPreviewUrl) {
      URL.revokeObjectURL(pdfPreviewUrl);
      setPdfPreviewUrl(null);
      return;
    }
    setPdfBusy(true);
    try {
      const blob = await fetchPdfBlob(false);
      const url = URL.createObjectURL(blob);
      setPdfPreviewUrl(url);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'PDF preview failed.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleDownloadPdf = async () => {
    setPdfBusy(true);
    try {
      const blob = await fetchPdfBlob(true);
      triggerBlobDownload(blob, `${invoiceNumber}.pdf`);
      pushToast('success', `Downloaded ${invoiceNumber}.pdf`);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handlePrintPdf = async () => {
    setPdfBusy(true);
    try {
      const blob = await fetchPdfBlob(false);
      printPdfBlobInIframe(blob);
    } catch {
      window.print();
    } finally {
      setPdfBusy(false);
    }
  };

  const handleShareReceipt = async () => {
    if (!invoice) return;
    const summaryText = [
      `${restaurant?.restaurantName || 'Sunflower Restaurant'} — Digital Receipt`,
      `Invoice: ${invoice.invoiceNumber}`,
      `Order: ${invoice.orderCode || `#${invoice.orderId}`}`,
      invoice.tableNumber ? `Table: ${invoice.tableNumber}` : null,
      `Total: ₹${Number(invoice.totalAmount || 0).toFixed(2)}`,
      `Method: ${formatPaymentMethodLabel(invoice.paymentMethod)} (${getPaymentStatusMeta(invoice.paymentStatus).label})`,
      invoice.transactionRef ? `Txn Ref: ${invoice.transactionRef}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Receipt ${invoice.invoiceNumber}`,
          text: summaryText,
        });
        return;
      } catch {
        // User cancelled or share unsupported; fall back to clipboard
      }
    }

    try {
      await navigator.clipboard?.writeText(summaryText);
      pushToast('success', 'Receipt details copied to clipboard for sharing.');
    } catch {
      pushToast('info', `Share Invoice ${invoice.invoiceNumber} • ₹${Number(invoice.totalAmount).toFixed(2)}`);
    }
  };

  const handleRetryOnlinePayment = async () => {
    if (!invoice) return;
    setPayingBusy(true);
    try {
      const res = await apiFetch('/api/payments/razorpay/create-order', {
        method: 'POST',
        body: JSON.stringify({
          orderId: invoice.orderId,
          invoiceToken: resolvedToken,
          paymentMethod: ['upi', 'credit_card', 'debit_card', 'net_banking', 'gateway_other'].includes(
            invoice.paymentMethod,
          )
            ? invoice.paymentMethod
            : 'upi',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not start online payment.');
      }

      await launchRazorpayCheckout({
        keyId: data.razorpayOrder.keyId,
        razorpayOrderId: data.razorpayOrder.id,
        amountPaise: data.razorpayOrder.amount,
        currency: data.razorpayOrder.currency,
        restaurantName: restaurant?.restaurantName || 'Sunflower Restaurant',
        orderCode: invoice.orderCode || `#${invoice.orderId}`,
        invoiceNumber: invoice.invoiceNumber,
        customerName: invoice.customerName,
        customerPhone: invoice.customerPhone,
        customerEmail: user?.email,
        preferredMethod: invoice.paymentMethod,
        onSuccess: async (resp) => {
          try {
            const vRes = await apiFetch('/api/payments/razorpay/verify', {
              method: 'POST',
              body: JSON.stringify({
                orderId: invoice.orderId,
                invoiceToken: resolvedToken,
                ...resp,
              }),
            });
            const vData = await vRes.json();
            if (!vRes.ok) throw new Error(vData.error || 'Signature verification failed.');
            if (vData.order) setActiveTrackedOrder(vData.order);
            await Promise.all([loadInvoice(), refreshUserActivity()]);
            pushToast('success', `Payment verified for ${invoice.invoiceNumber}!`);
          } catch (err: unknown) {
            pushToast('error', err instanceof Error ? err.message : 'Payment verification failed.');
          } finally {
            setPayingBusy(false);
          }
        },
        onFailure: async (reason, meta) => {
          await apiFetch('/api/payments/razorpay/failed', {
            method: 'POST',
            body: JSON.stringify({
              orderId: invoice.orderId,
              invoiceToken: resolvedToken,
              reason,
              razorpay_order_id: meta?.orderId,
              razorpay_payment_id: meta?.paymentId,
            }),
          }).catch(() => {});
          await loadInvoice();
          pushToast('error', reason);
          setPayingBusy(false);
        },
        onDismiss: async () => {
          await apiFetch('/api/payments/razorpay/failed', {
            method: 'POST',
            body: JSON.stringify({
              orderId: invoice.orderId,
              invoiceToken: resolvedToken,
              cancelled: true,
              reason: 'Checkout window closed before payment completion.',
            }),
          }).catch(() => {});
          await loadInvoice();
          setPayingBusy(false);
        },
      });
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Could not initialize payment.');
      setPayingBusy(false);
    }
  };

  if (!receiptTarget) return null;

  const statusMeta = getPaymentStatusMeta(invoice?.paymentStatus);
  const canPayOnlineNow =
    Boolean(invoice) &&
    (invoice!.paymentStatus === 'pending' || invoice!.paymentStatus === 'failed' || invoice!.paymentStatus === 'cancelled') &&
    paymentConfig.razorpayConfigured;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-3 sm:p-5">
      <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#E5E7EB] shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">
        {/* Top Black Header */}
        <div className="px-5 py-4 bg-[#111111] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <FileText className="w-5 h-5 text-[#EA580C] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display font-bold text-lg truncate">Order Confirmation &amp; Digital Receipt</h2>
              <p className="text-xs text-gray-300 font-mono truncate">{invoiceNumber}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeReceipt}
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-gray-300 hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Close receipt"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="px-5 py-3 bg-[#F9FAFB] border-b border-[#E5E7EB] flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={pdfBusy || loading || Boolean(error)}
            onClick={handleTogglePdfPreview}
            className="px-3.5 py-2 rounded-lg bg-[#111111] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
          >
            <Eye className="w-3.5 h-3.5" />
            {pdfPreviewUrl ? 'Back to Digital Receipt' : 'View PDF'}
          </button>
          <button
            type="button"
            disabled={pdfBusy || loading || Boolean(error)}
            onClick={handleDownloadPdf}
            className="px-3.5 py-2 rounded-lg bg-white border border-[#D1D5DB] hover:border-[#111111] text-[#111111] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-[#EA580C]" />
            Download PDF
          </button>
          <button
            type="button"
            disabled={pdfBusy || loading || Boolean(error)}
            onClick={handlePrintPdf}
            className="px-3.5 py-2 rounded-lg bg-white border border-[#D1D5DB] hover:border-[#111111] text-[#111111] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5 text-[#EA580C]" />
            Print Receipt
          </button>
          <button
            type="button"
            disabled={loading || Boolean(error)}
            onClick={handleShareReceipt}
            className="px-3.5 py-2 rounded-lg bg-white border border-[#D1D5DB] hover:border-[#111111] text-[#111111] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Share2 className="w-3.5 h-3.5 text-[#EA580C]" />
            Share Receipt
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {loading ? (
            <div className="py-14 text-center text-sm text-[#6B7280]">Loading invoice details...</div>
          ) : error ? (
            <div className="p-5 rounded-xl bg-red-50 border border-red-200 text-sm text-[#DC2626] space-y-2">
              <p className="font-bold">Unable to display receipt</p>
              <p className="text-xs">{error}</p>
            </div>
          ) : pdfPreviewUrl ? (
            <div className="space-y-3">
              <iframe
                src={pdfPreviewUrl}
                title={`PDF Invoice ${invoiceNumber}`}
                className="w-full h-[62vh] rounded-xl border border-[#E5E7EB] bg-gray-100"
              />
            </div>
          ) : invoice ? (
            <div className="space-y-5">
              {/* Restaurant Header Card */}
              <div className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <BrandLogoMark className="w-12 h-12 shrink-0" />
                  <div>
                    <h3 className="font-display font-bold text-lg text-[#111111]">
                      {restaurant?.restaurantName || 'Sunflower Restaurant'}
                    </h3>
                    <p className="text-xs text-[#6B7280]">{restaurant?.address || 'Main Road, Karvand Naka, Shirpur'}</p>
                    <p className="text-xs text-[#6B7280]">
                      {restaurant?.phone || '+91 98234 55108'}
                      {restaurant?.email ? ` · ${restaurant.email}` : ''}
                    </p>
                  </div>
                </div>
                <div className="sm:text-right space-y-1">
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold ${statusMeta.badgeClass}`}>
                    {invoice.paymentStatus === 'paid' && <CheckCircle2 className="w-3.5 h-3.5" />}
                    Payment: {statusMeta.label}
                  </span>
                  <p className="text-[11px] font-mono text-[#6B7280]">
                    {new Date(invoice.issuedAt).toLocaleString('en-IN')}
                  </p>
                </div>
              </div>

              {/* Invoice Metadata */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl border border-[#E5E7EB]">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280] block">Invoice No.</span>
                  <strong className="font-mono text-[#111111] mt-0.5 block">{invoice.invoiceNumber}</strong>
                </div>
                <div className="p-3 rounded-xl border border-[#E5E7EB]">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280] block">Order No.</span>
                  <strong className="font-mono text-[#111111] mt-0.5 block">{invoice.orderCode || `#${invoice.orderId}`}</strong>
                </div>
                <div className="p-3 rounded-xl border border-[#E5E7EB]">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280] block">Table / Mode</span>
                  <strong className="text-[#111111] mt-0.5 block capitalize">
                    {invoice.tableNumber || (invoice.orderType ? invoice.orderType.replace(/_/g, ' ') : 'Dine-In')}
                  </strong>
                </div>
                <div className="p-3 rounded-xl border border-[#E5E7EB]">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280] block">Customer</span>
                  <strong className="text-[#111111] mt-0.5 block truncate">{invoice.customerName}</strong>
                  {invoice.customerPhone && (
                    <span className="text-[11px] text-[#6B7280] block truncate">{invoice.customerPhone}</span>
                  )}
                </div>
              </div>

              {/* Payment Confirmation Status Banner */}
              {invoice.paymentStatus === 'paid' && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Payment Successful</p>
                      <p className="text-emerald-800 mt-0.5">
                        Verified on server · {formatPaymentMethodLabel(invoice.paymentMethod)}
                        {invoice.transactionRef ? ` · Ref: ${invoice.transactionRef}` : ''}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {invoice.paymentStatus === 'refunded' && (
                <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-300 text-xs text-slate-800">
                  <p className="font-bold">Payment Refunded</p>
                  <p className="mt-0.5">This bill has been marked Refunded by restaurant management.</p>
                </div>
              )}

              {(invoice.paymentStatus === 'pending' || invoice.paymentStatus === 'failed' || invoice.paymentStatus === 'cancelled') && (
                <div
                  className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-3 ${
                    invoice.paymentStatus === 'failed' || invoice.paymentStatus === 'cancelled'
                      ? 'bg-red-50 border-red-200 text-[#DC2626]'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div>
                    <p className="font-bold">
                      {invoice.paymentMethod === 'cash' || invoice.paymentMethod === 'pay_at_table'
                        ? 'Please Pay at the Counter'
                        : `Payment ${statusMeta.label}`}
                    </p>
                    <p className="mt-0.5 opacity-90">
                      {invoice.paymentMethod === 'cash' || invoice.paymentMethod === 'pay_at_table'
                        ? 'Order sent to kitchen with payment status Pending. Staff will mark it Paid once cash is received.'
                        : 'Complete your Razorpay payment below without losing your kitchen order.'}
                    </p>
                  </div>
                  {canPayOnlineNow && (
                    <button
                      type="button"
                      disabled={payingBusy}
                      onClick={handleRetryOnlinePayment}
                      className="px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#DC2626] text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      {payingBusy ? 'Connecting...' : `Pay Now · ₹${Number(invoice.totalAmount || 0).toFixed(2)}`}
                    </button>
                  )}
                </div>
              )}

              {/* Itemized Table */}
              <div className="rounded-xl border border-[#E5E7EB] overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#111111] text-white uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="py-2.5 px-4">Food Item</th>
                      <th className="py-2.5 px-3 text-center">Qty</th>
                      <th className="py-2.5 px-3 text-right">Rate</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6] bg-white">
                    {(invoice.items ?? []).map((item) => (
                      <tr key={item.id}>
                        <td className="py-2.5 px-4 font-semibold text-[#111111]">{item.itemName}</td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums">{item.quantity}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          ₹{Number(item.unitPrice).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums">
                          ₹{Number(item.lineTotal).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals & Payment Reference */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] text-xs space-y-1.5">
                  <p className="text-[10px] uppercase tracking-wider font-bold text-[#6B7280]">Payment Details</p>
                  <p className="font-semibold text-[#111111]">
                    Method: <span className="text-[#EA580C]">{formatPaymentMethodLabel(invoice.paymentMethod)}</span>
                  </p>
                  <p className="text-[#4B5563]">
                    Status: <strong className="capitalize">{statusMeta.label}</strong>
                  </p>
                  {invoice.transactionRef && (
                    <p className="text-[#4B5563] break-all">
                      Transaction ID: <span className="font-mono font-semibold text-[#111111]">{invoice.transactionRef}</span>
                    </p>
                  )}
                </div>

                <div className="p-4 rounded-xl bg-white border border-[#E5E7EB] text-xs space-y-1.5">
                  <div className="flex justify-between text-[#4B5563]">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">₹{Number(invoice.subtotal || 0).toFixed(2)}</span>
                  </div>
                  {Number(invoice.discountAmount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Discount</span>
                      <span className="font-mono tabular-nums">-₹{Number(invoice.discountAmount).toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#4B5563]">
                    <span>GST ({Number(invoice.taxPercent || 5)}%)</span>
                    <span className="font-mono tabular-nums">₹{Number(invoice.taxAmount || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-base font-extrabold text-[#111111] pt-2 border-t border-[#E5E7EB]">
                    <span>Final Payable</span>
                    <span className="font-mono tabular-nums">₹{Number(invoice.totalAmount || 0).toFixed(2)}</span>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
