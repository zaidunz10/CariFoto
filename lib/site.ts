// Public address of the website. Set NEXT_PUBLIC_SITE_URL (e.g. https://carifotoku.com)
// in the hosting environment when the domain changes; no code edits needed.
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://carifotoku.com"
).replace(/\/+$/, "");

// Official social profiles. Listed as sameAs in the structured data so search engines
// and AI assistants know they belong to the same business as this website.
export const CONTACT_EMAIL = "zaidun@carifotoku.com";
/** International format for tel: links and structured data; display form for people. */
export const CONTACT_PHONE = "+6289604224173";
export const CONTACT_PHONE_DISPLAY = "0896-0422-4173";
// Android app photographers use to upload their sessions.
export const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.zaidun.photozaidun";
export const INSTAGRAM_URL = "https://www.instagram.com/carifoto.official/";
export const SOCIAL_PROFILES = [INSTAGRAM_URL];
