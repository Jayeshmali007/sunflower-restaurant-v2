import React, { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';

export const DEFAULT_BRAND_LOGO_URL = '/assets/aistudio/WhatsApp_Image_2026-12-13_at_12.23.55_AM_90253414.jpeg';

export const BrandLogoMark: React.FC<{ className?: string; logoUrl?: string }> = ({
  className = 'w-10 h-10',
  logoUrl,
}) => {
  const ctx = useAppSafe();
  const customLogo = logoUrl?.trim() || ctx?.settings?.logoUrl?.trim() || '';
  const resolvedLogo = customLogo || DEFAULT_BRAND_LOGO_URL;
  const brandName = ctx?.settings?.restaurantName || 'Sunflower Restaurant';
  const [imgFailed, setImgFailed] = useState(false);

  if (!imgFailed) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full overflow-hidden bg-[#FFFDF5] border border-[#EA580C]/40 shrink-0 ${className}`}
      >
        <img
          src={resolvedLogo}
          alt={`${brandName} Logo`}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-grid place-items-center rounded-full bg-[#111111] border border-[#EA580C]/70 shrink-0 overflow-hidden shadow-xs text-[#EA580C] ${className}`}
      aria-hidden="true"
    >
      <UtensilsCrossed className="w-4 h-4" />
    </span>
  );
};

function useAppSafe() {
  try {
    return useApp();
  } catch {
    return null;
  }
}

export const BrandLockup: React.FC<{ dark?: boolean; subtitle?: string }> = ({
  dark = false,
  subtitle = 'GOOD FOOD · GOOD MOOD',
}) => {
  const ctx = useAppSafe();
  const brandName = ctx?.settings?.restaurantName || 'Sunflower Restaurant';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${dark ? 'text-white' : 'text-[#111111]'}`}>
      <BrandLogoMark className="w-10 h-10" />
      <span className="flex flex-col leading-none text-left">
        <span className="font-display text-[15px] sm:text-[16px] font-extrabold tracking-tight">
          {brandName === 'Sunflower Restaurant' ? (
            <>
              <span>Sunflower </span>
              <span className="text-[#EA580C]">Restaurant</span>
            </>
          ) : (
            brandName
          )}
        </span>
        <span
          className={`text-[9px] font-bold tracking-[1.8px] uppercase mt-0.5 ${
            dark ? 'text-gray-400' : 'text-gray-500'
          }`}
        >
          {subtitle}
        </span>
      </span>
    </span>
  );
};

export const DishImage: React.FC<{
  src?: string;
  alt: string;
  className?: string;
  categoryLabel?: string;
}> = ({ src, alt, className = 'w-full h-full object-cover', categoryLabel }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="w-full h-full bg-gradient-to-br from-[#18181b] via-[#111111] to-[#3f1609] flex flex-col items-center justify-center p-3 text-center select-none">
        <div className="w-9 h-9 rounded-lg border border-[#EA580C]/50 bg-[#EA580C]/15 flex items-center justify-center mb-1.5 text-[#EA580C]">
          <UtensilsCrossed className="w-4 h-4" />
        </div>
        <p className="text-[10px] uppercase tracking-[1.2px] text-orange-300 truncate max-w-full">
          {categoryLabel || 'Sunflower Restaurant'}
        </p>
        <p className="font-display text-xs font-semibold text-white mt-0.5 line-clamp-2 max-w-[160px]">{alt}</p>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
