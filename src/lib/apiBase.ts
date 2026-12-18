// Optional split deployment: frontend on Vercel/Netlify, backend on Render/Railway.
// Set VITE_API_URL (e.g. https://sunflower-restaurant.onrender.com) at BUILD time.
// When unset, everything stays same-origin (single Render service) exactly as before.
const raw = (import.meta.env['VITE_API_URL'] as string | undefined)?.trim() ?? '';
export const API_BASE = raw.replace(/\/+$/, '');

export function installApiBase(): void {
  if (!API_BASE || typeof window === 'undefined') return;
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      return originalFetch(`${API_BASE}${input}`, init);
    }
    return originalFetch(input, init);
  };
}
