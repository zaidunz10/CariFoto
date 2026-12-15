/**
 * Google AdSense settings. Ads stay off until both values are set in the environment
 * (Vercel -> Settings -> Environment Variables), then redeploy:
 *   NEXT_PUBLIC_ADSENSE_CLIENT            e.g. ca-pub-1234567890123456
 *   NEXT_PUBLIC_ADSENSE_SLOT_SESSION_LIST e.g. 1234567890 (a display ad unit)
 * The client id alone already adds the site-verification tag and /ads.txt, which
 * Google needs to approve the site.
 */

const CLIENT_REGEX = /^ca-pub-\d{10,20}$/;
const SLOT_REGEX = /^\d{6,20}$/;

function read(value: string | undefined, pattern: RegExp): string | null {
  const clean = value?.trim() ?? "";
  return pattern.test(clean) ? clean : null;
}

export const ADSENSE_CLIENT = read(process.env.NEXT_PUBLIC_ADSENSE_CLIENT, CLIENT_REGEX);

export const ADSENSE_SLOT_SESSION_LIST = read(
  process.env.NEXT_PUBLIC_ADSENSE_SLOT_SESSION_LIST,
  SLOT_REGEX,
);

/** Publisher id as ads.txt writes it ("pub-..."), or null. */
export const ADSENSE_PUBLISHER_ID = ADSENSE_CLIENT ? ADSENSE_CLIENT.slice(3) : null;
