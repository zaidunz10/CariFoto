/**
 * Google AdSense settings. Ads stay off until both values are set in the environment
 * (Hostinger -> web app -> Environment variables), then redeploy:
 *   NEXT_PUBLIC_ADSENSE_CLIENT            e.g. ca-pub-1234567890123456
 *   NEXT_PUBLIC_ADSENSE_SLOT_SESSION_LIST e.g. 1234567890 (a display ad unit)
 * Optional: NEXT_PUBLIC_ADSENSE_SLOT_SESSION_PAGE, a separate unit for the session page
 * (to compare earnings per page in AdSense); without it the session list unit is used.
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

/** Banner under the hour folders on a session page. */
export const ADSENSE_SLOT_SESSION_PAGE =
  read(process.env.NEXT_PUBLIC_ADSENSE_SLOT_SESSION_PAGE, SLOT_REGEX) ?? ADSENSE_SLOT_SESSION_LIST;

/** Publisher id as ads.txt writes it ("pub-..."), or null. */
export const ADSENSE_PUBLISHER_ID = ADSENSE_CLIENT ? ADSENSE_CLIENT.slice(3) : null;
