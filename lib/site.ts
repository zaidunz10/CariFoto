// Public address of the website. Set NEXT_PUBLIC_SITE_URL (e.g. https://carifotoku.com)
// in the hosting environment when the domain changes; no code edits needed.
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://cari-foto.vercel.app"
).replace(/\/+$/, "");
