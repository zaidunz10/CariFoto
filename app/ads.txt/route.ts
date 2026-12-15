import { ADSENSE_PUBLISHER_ID } from "@/lib/adsense";

// Authorized ad sellers file (https://iabtechlab.com/ads-txt/). AdSense checks it before
// serving ads; the publisher id comes from NEXT_PUBLIC_ADSENSE_CLIENT.
export function GET() {
  const body = ADSENSE_PUBLISHER_ID
    ? `google.com, ${ADSENSE_PUBLISHER_ID}, DIRECT, f08c47fec0942fa0\n`
    : "# No ad sellers configured.\n";
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
