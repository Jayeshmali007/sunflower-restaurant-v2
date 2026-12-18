import React, { useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export const PWAInstallButton: React.FC<{ variant?: 'header' | 'banner' }> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'banner' ? (
        <button
          type="button"
          onClick={handleClick}
          className="px-4 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <Download className="w-4 h-4" />
          Install Mobile App
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-[#EA580C] border border-white/15 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-[#EA580C]" />
          <span className="hidden sm:inline">Install App</span>
        </button>
      )}

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 text-left">
          <div className="w-full max-w-sm bg-white text-[#111111] rounded-2xl border border-[#E5E7EB] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#111111] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#EA580C]" />
                <h3 className="font-display font-bold text-sm">Install Sunflower Mobile App</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="text-gray-400 hover:text-white cursor-pointer"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-[#4B5563]">
              {isIOS ? (
                <>
                  <p className="font-semibold text-[#111111]">On iPhone / iPad (Safari):</p>
                  <ol className="list-decimal list-inside space-y-1.5">
                    <li>
                      Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                    </li>
                    <li>
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </li>
                    <li>
                      Tap <strong>Add</strong> to install Sunflower Restaurant on your phone.
                    </li>
                  </ol>
                </>
              ) : (
                <>
                  <p className="font-semibold text-[#111111]">On Android (Chrome) or Desktop:</p>
                  <ol className="list-decimal list-inside space-y-1.5">
                    <li>
                      Open this link directly in <strong>Google Chrome</strong> (outside preview frames).
                    </li>
                    <li>
                      Tap the browser menu (<strong>⋮</strong>) and select <strong>Install app</strong> or{' '}
                      <strong>Add to Home screen</strong>.
                    </li>
                  </ol>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full mt-2 py-2.5 rounded-xl bg-[#111111] hover:bg-[#EA580C] text-white font-bold cursor-pointer transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
