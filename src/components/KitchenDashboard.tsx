import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  LayoutDashboard,
  Lock,
  Utensils,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import type { Order } from '../types.ts';
import { BrandLockup } from './BrandLogo.tsx';
import { formatPaymentMethodLabel, getPaymentStatusMeta } from '../lib/paymentUi.ts';

export const KitchenDashboard: React.FC = () => {
  const {
    setView,
    user,
    setAuthModalOpen,
    logout,
    orders,
    apiFetch,
    refreshUserActivity,
    pushToast,
  } = useApp();

  const [busyOrderId, setBusyOrderId] = useState<number | null>(null);
  const [mobileStage, setMobileStage] = useState<'pending' | 'preparing' | 'ready' | 'completed'>('pending');

  const isAuthorized =
    user && (user.role === 'kitchen' || user.role === 'manager' || user.role === 'owner');

  const grouped = useMemo(() => {
    return {
      pending: orders.filter((o) => o.status === 'pending'),
      preparing: orders.filter((o) => o.status === 'preparing'),
      ready: orders.filter((o) => o.status === 'ready'),
      completed: orders.filter((o) => o.status === 'completed').slice(0, 15),
    };
  }, [orders]);

  const updateOrderStatus = async (orderId: number, status: 'preparing' | 'ready' | 'completed') => {
    setBusyOrderId(orderId);
    try {
      const res = await apiFetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update status.');
      await refreshUserActivity();
      pushToast('success', `Order ${data.order.orderCode} moved to ${status.toUpperCase()}.`);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusyOrderId(null);
    }
  };

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-[#F7F7F8] text-[#111111] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-[#E5E7EB] rounded-2xl p-8 text-center space-y-5 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF7ED] border border-[#EA580C]/30 text-[#EA580C] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display font-bold text-2xl">Kitchen Display Access</h1>
            <p className="text-sm text-[#6B7280]">
              {user
                ? `Signed in as ${user.name} (${user.role}). Kitchen Staff, Manager, or Owner role is required to view live kitchen tickets.`
                : 'Sign in with a Kitchen Staff, Manager, or Owner account to view and prepare live orders.'}
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full min-h-[44px] rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-sm font-bold cursor-pointer transition-colors"
            >
              {user ? 'Switch Account' : 'Sign In for Kitchen Display'}
            </button>
            <button
              type="button"
              onClick={() => setView('customer')}
              className="w-full min-h-[44px] rounded-xl bg-white border border-[#E5E7EB] hover:border-[#111111] text-[#111111] text-sm font-semibold cursor-pointer"
            >
              Return to Customer Website
            </button>
          </div>
        </div>
      </div>
    );
  }

  const stageColumns: Array<{
    key: 'pending' | 'preparing' | 'ready' | 'completed';
    title: string;
    subtitle: string;
    badgeClass: string;
    nextStatus?: 'preparing' | 'ready' | 'completed';
    nextLabel?: string;
    items: Order[];
  }> = [
    {
      key: 'pending',
      title: 'Pending Orders',
      subtitle: 'Awaiting kitchen acceptance',
      badgeClass: 'bg-[#FFF7ED] text-[#EA580C] border border-[#EA580C]/30',
      nextStatus: 'preparing',
      nextLabel: 'Start Preparing',
      items: grouped.pending,
    },
    {
      key: 'preparing',
      title: 'Preparing Orders',
      subtitle: 'Currently on the flame',
      badgeClass: 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/30',
      nextStatus: 'ready',
      nextLabel: 'Mark Ready',
      items: grouped.preparing,
    },
    {
      key: 'ready',
      title: 'Ready Orders',
      subtitle: 'Ready to serve or pickup',
      badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
      nextStatus: 'completed',
      nextLabel: 'Mark Completed',
      items: grouped.ready,
    },
    {
      key: 'completed',
      title: 'Completed Orders',
      subtitle: 'Served & closed',
      badgeClass: 'bg-[#F3F4F6] text-[#111111] border border-[#E5E7EB]',
      items: grouped.completed,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F7F7F8] text-[#111111] flex flex-col">
      <header className="h-[72px] border-b border-white/10 bg-[#111111] text-white px-4 sm:px-7 flex items-center justify-between gap-4 sticky top-0 z-30">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setView('customer')}
            className="px-3 py-2 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Website
          </button>
          <BrandLockup dark />
          <span className="hidden md:inline text-[11px] uppercase tracking-[1.5px] text-[#EA580C] font-bold pl-3 border-l border-white/15">
            Kitchen Display
          </span>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          {(user.role === 'manager' || user.role === 'owner') && (
            <button
              type="button"
              onClick={() => setView('manager')}
              className="px-3 py-2 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <LayoutDashboard className="w-3.5 h-3.5 text-[#EA580C]" />
              {user.role === 'owner' ? 'Owner Panel' : 'Manager'}
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="px-3.5 py-2 rounded-lg bg-[#EA580C] hover:bg-[#DC2626] text-white font-semibold cursor-pointer whitespace-nowrap transition-colors"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Mobile Stage Switcher */}
      <div className="lg:hidden grid grid-cols-4 gap-1.5 p-2.5 bg-white border-b border-[#E5E7EB]">
        {stageColumns.map((col) => (
          <button
            key={col.key}
            type="button"
            onClick={() => setMobileStage(col.key)}
            className={`py-2 px-1 rounded-lg text-xs font-semibold text-center cursor-pointer ${
              mobileStage === col.key ? 'bg-[#111111] text-white' : 'text-[#4B5563] bg-[#F3F4F6]'
            }`}
          >
            {col.key.charAt(0).toUpperCase() + col.key.slice(1)} ({col.items.length})
          </button>
        ))}
      </div>

      {/* 4-Stage Kitchen Board */}
      <main className="flex-1 p-4 sm:p-7 max-w-[1600px] w-full mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
          {stageColumns.map((col) => (
            <section
              key={col.key}
              className={`rounded-2xl bg-white border border-[#E5E7EB] shadow-xs flex flex-col min-h-[480px] ${
                mobileStage !== col.key ? 'hidden lg:flex' : 'flex'
              }`}
            >
              <div className="p-4 border-b border-[#E5E7EB] flex items-center justify-between">
                <div>
                  <h2 className="font-display font-bold text-lg text-[#111111]">{col.title}</h2>
                  <p className="text-xs text-[#6B7280]">{col.subtitle}</p>
                </div>
                <span className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold tabular-nums ${col.badgeClass}`}>
                  {col.items.length}
                </span>
              </div>

              <div className="p-3.5 space-y-3 flex-1 overflow-y-auto">
                {col.items.length === 0 ? (
                  <div className="py-16 text-center text-xs text-[#6B7280] space-y-2">
                    <ChefHat className="w-6 h-6 mx-auto text-[#EA580C]/60" />
                    <p>No orders in {col.title.toLowerCase()}</p>
                  </div>
                ) : (
                  col.items.map((order) => {
                    const elapsedMin = Math.max(
                      1,
                      Math.floor((Date.now() - new Date(order.createdAt).getTime()) / 60000),
                    );
                    return (
                      <div
                        key={order.id}
                        className="p-4 rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-base text-[#111111]">{order.orderCode}</span>
                              <span className="text-xs font-bold text-[#EA580C]">
                                {order.tableNumber ? order.tableNumber : order.orderType.replace('_', ' ').toUpperCase()}
                              </span>
                            </div>
                            <p className="text-xs text-[#4B5563] mt-0.5 font-medium">{order.customerName}</p>
                          </div>
                          <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-[#6B7280] tabular-nums">
                            <Clock className="w-3.5 h-3.5" />
                            {elapsedMin}m
                          </span>
                        </div>

                        <div className="space-y-1.5 py-2 border-y border-[#E5E7EB]">
                          {order.items.map((it) => (
                            <div key={it.id} className="flex items-center justify-between text-sm">
                              <span className="text-[#111111] font-medium">
                                <span className="font-mono font-bold text-[#EA580C] mr-2 tabular-nums">
                                  {it.quantity}×
                                </span>
                                {it.itemName}
                              </span>
                            </div>
                          ))}
                        </div>

                        {(() => {
                          const payMeta = getPaymentStatusMeta(order.invoice?.paymentStatus ?? order.payment?.status);
                          return (
                            <div className="flex items-center justify-between gap-2 text-xs py-1.5 px-2.5 rounded-lg bg-white border border-[#E5E7EB]">
                              <div className="min-w-0">
                                <span className="font-mono font-bold text-[#111111] tabular-nums">
                                  ₹{Number(order.totalAmount || 0).toFixed(2)}
                                </span>
                                <span className="text-[#6B7280] ml-1.5 truncate">
                                  · {formatPaymentMethodLabel(order.payment?.method)}
                                </span>
                              </div>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${payMeta.badgeClass}`}>
                                {payMeta.label}
                              </span>
                            </div>
                          );
                        })()}

                        {order.specialNotes && (
                          <div className="p-2.5 rounded-lg bg-[#FFF7ED] border border-[#EA580C]/30 text-xs text-[#9A3412]">
                            Note: {order.specialNotes}
                          </div>
                        )}

                        {col.nextStatus && col.nextLabel && (
                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => updateOrderStatus(order.id, col.nextStatus!)}
                            className={`w-full min-h-[42px] py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
                              col.key === 'pending'
                                ? 'bg-[#EA580C] hover:bg-[#DC2626] text-white'
                                : col.key === 'preparing'
                                  ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                                  : 'bg-[#111111] hover:bg-[#EA580C] text-white'
                            }`}
                          >
                            {col.key === 'pending' && <Flame className="w-4 h-4" />}
                            {col.key === 'preparing' && <Utensils className="w-4 h-4" />}
                            {col.key === 'ready' && <CheckCircle2 className="w-4 h-4" />}
                            <span>{busyOrderId === order.id ? 'Updating...' : col.nextLabel}</span>
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
};
