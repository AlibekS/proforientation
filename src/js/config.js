const rawBase = import.meta.env.BASE_URL || './';
const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

const supabaseUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const supabaseAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
const functionsUrl =
  String(import.meta.env.VITE_FUNCTIONS_URL || '').trim().replace(/\/+$/, '') ||
  (supabaseUrl ? `${supabaseUrl}/functions/v1` : '');

export const CONFIG = {
  SITE_BASE: normalizedBase,
  SITE_URL: String(import.meta.env.VITE_SITE_URL || '').trim().replace(/\/+$/, ''),
  SUPABASE_URL: supabaseUrl,
  SUPABASE_ANON_KEY: supabaseAnonKey,
  FUNCTIONS_URL: functionsUrl,
  TURNSTILE_SITE_KEY: String(import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim(),
  IS_DEMO_MODE: !supabaseUrl || !supabaseAnonKey,
};

/**
 * Разрешает относительный путь ресурса относительно текущей страницы (/ или /admin/).
 * Полные URL (https://, data:, blob:, mailto:, tel:) возвращаются без изменений.
 */
export function resolveAssetUrl(path) {
  if (!path) return '';
  const str = String(path).trim();
  if (/^(https?:\/\/|data:|blob:|mailto:|tel:)/i.test(str)) {
    return str;
  }
  const cleanPath = str.replace(/^\.?\//, '');
  const inAdmin =
    typeof window !== 'undefined' && /\/admin(\/|$|\.html)/.test(window.location.pathname);
  return `${inAdmin ? '../' : './'}${cleanPath}`;
}
