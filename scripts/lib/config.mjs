// Site-wide settings. The address comes from the environment, so the same build works on a preview, on *.vercel.app and on your own domain.
export const SITE_NAME = 'Мой глобус';
export const CONTENT_DATE = '2026-12-22';      // bump when the texts change: it goes into lastmod and dateModified
export const EMAIL = process.env.CONTACT_EMAIL || '';

export function siteUrl() {
  const explicit = process.env.SITE_URL;
  if (explicit) return explicit.replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (process.env.VERCEL_URL) return 'https://' + process.env.VERCEL_URL;
  return 'http://localhost:4173';
}
export const verification = {
  google: process.env.GOOGLE_SITE_VERIFICATION || '',
  yandex: process.env.YANDEX_VERIFICATION || '',
  bing: process.env.BING_VERIFICATION || '',
};
export const INDEXNOW_KEY = process.env.INDEXNOW_KEY || '';
