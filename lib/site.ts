// Public address of the website. Set NEXT_PUBLIC_SITE_URL (e.g. https://carifotoku.com)
// in the hosting environment when the domain changes; no code edits needed.
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://carifotoku.com"
).replace(/\/+$/, "");

// Official social profiles. Listed as sameAs in the structured data so search engines
// and AI assistants know they belong to the same business as this website.
export const CONTACT_EMAIL = "zaidun@carifotoku.com";
export const INSTAGRAM_URL = "https://www.instagram.com/carifoto.official/";
export const SOCIAL_PROFILES = [INSTAGRAM_URL];
