import type { NextConfig } from "next";

// Domain move: once NEXT_PUBLIC_SITE_URL points at the new domain, requests that
// still arrive at the old host are sent to the new one. Redirects run in the CDN
// routing layer, before any function, so they cost no Fast Origin Transfer.
const LEGACY_SITE_HOST =
  process.env.LEGACY_SITE_HOST?.trim() || "cari-foto.vercel.app";
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "").replace(
  /\/+$/,
  "",
);
const siteHost = (() => {
  try {
    return new URL(SITE_URL).host;
  } catch {
    return "";
  }
})();
const isDomainMoveActive = Boolean(siteHost) && siteHost !== LEGACY_SITE_HOST;

const nextConfig: NextConfig = {
  async redirects() {
    if (!isDomainMoveActive) return [];
    const onLegacyHost = [{ type: "host" as const, value: LEGACY_SITE_HOST }];
    return [
      // API calls and crawler files go straight to the new domain.
      {
        source: "/api/:path*",
        has: onLegacyHost,
        destination: `${SITE_URL}/api/:path*`,
        permanent: false,
      },
      {
        source: "/:file(robots\\.txt|sitemap\\.xml)",
        has: onLegacyHost,
        destination: `${SITE_URL}/:file`,
        permanent: true,
      },
      // Pages go through /pindah (static) so the rider's chat identity, which lives
      // in this origin's localStorage, can be carried to the new domain.
      {
        source:
          "/:path((?!pindah$|api/|_next/|robots\\.txt$|sitemap\\.xml$).*)",
        has: onLegacyHost,
        destination: "/pindah?path=/:path",
        permanent: false,
      },
    ];
  },
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
