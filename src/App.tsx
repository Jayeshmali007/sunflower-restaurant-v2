/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { CheckCircle2, Info, X, AlertCircle, ShoppingBag, Calendar } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { CartDrawer } from './components/CartDrawer.tsx';
import { CustomerWebsite } from './components/CustomerWebsite.tsx';
import { MobileAppView } from './components/MobileAppView.tsx';
import { ManagerDashboard } from './components/ManagerDashboard.tsx';
import { KitchenDashboard } from './components/KitchenDashboard.tsx';
import { BrandLockup } from './components/BrandLogo.tsx';
import { ReceiptModal } from './components/ReceiptModal.tsx';

const PopupAlertsOverlay: React.FC = () => {
  const { popupAlerts, dismissPopupAlert } = useApp();
  if (popupAlerts.length === 0) return null;

  return (
    <div className="fixed top-4 right-4 z-[60] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
      {popupAlerts.map((alert) => (
        <div
          key={alert.id}
          className="pointer-events-auto p-4 rounded-xl bg-[#111111] text-white border border-[#EA580C] shadow-2xl flex items-start gap-3"
        >
          <div className="w-9 h-9 rounded-lg bg-[#EA580C] text-white flex items-center justify-center shrink-0">
            {alert.kind === 'order' ? (
              <ShoppingBag className="w-4 h-4" />
            ) : (
              <Calendar className="w-4 h-4" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white leading-snug">{alert.title}</p>
            <p className="text-[11px] text-gray-300 mt-0.5 leading-relaxed">{alert.message}</p>
          </div>
          <button
            type="button"
            onClick={() => dismissPopupAlert(alert.id)}
            className="text-gray-400 hover:text-white cursor-pointer shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};

const ToastOverlay: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-5 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto p-3.5 rounded-xl border shadow-lg flex items-start gap-2.5 text-xs font-medium bg-white ${
            t.type === 'error'
              ? 'border-red-200 text-[#DC2626]'
              : t.type === 'success'
                ? 'border-emerald-200 text-emerald-800'
                : 'border-gray-200 text-[#111111]'
          }`}
        >
          {t.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
          ) : t.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-relaxed">{t.text}</span>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            className="text-gray-400 hover:text-[#111111] cursor-pointer"
            aria-label="Dismiss alert"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};

const AppShell: React.FC = () => {
  const { view, loading, bootstrapError, refreshBootstrap } = useApp();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#111111] text-white flex flex-col items-center justify-center gap-4 p-6 text-center">
        <BrandLockup dark />
        <p className="text-xs text-gray-400">Preparing menu and live kitchen connection...</p>
      </div>
    );
  }

  return (
    <>
      {bootstrapError && (
        <div className="bg-[#DC2626] text-white px-4 py-2.5 text-xs font-medium flex items-center justify-center gap-3 flex-wrap">
          <span>{bootstrapError}</span>
          <button
            type="button"
            onClick={() => refreshBootstrap()}
            className="px-3 py-1 rounded-lg bg-white text-[#111111] font-bold hover:bg-gray-100 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}
      {view === 'customer' && <CustomerWebsite />}
      {view === 'mobile' && <MobileAppView />}
      {view === 'manager' && <ManagerDashboard />}
      {view === 'kitchen' && <KitchenDashboard />}
      <CartDrawer
        onOrderComplete={() => {
          if (view === 'customer') {
            document.getElementById('track')?.scrollIntoView({ behavior: 'smooth' });
          }
        }}
      />
      <AuthModal />
      <ReceiptModal />
      <PopupAlertsOverlay />
      <ToastOverlay />
    </>
  );
};

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
