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

// The site answers on both www.carifotoku.com and carifotoku.com; Google counted
// every page twice. Send the www host to the main one with a permanent redirect.
// Falls back to the production domain because the host may not set the env var.
const CANONICAL_URL = SITE_URL || "https://carifotoku.com";
const canonicalHost = new URL(CANONICAL_URL).host;
const wwwRedirects = canonicalHost.startsWith("www.")
  ? []
  : [
      {
        source: "/:path*",
        has: [{ type: "host" as const, value: `www.${canonicalHost}` }],
        destination: `${CANONICAL_URL}/:path*`,
        permanent: true,
      },
    ];

const nextConfig: NextConfig = {
  // Ikon diminta di setiap halaman. Tanpa ini Next memakai max-age=0, jadi semuanya sampai ke
  // server. URL di HTML memakai ?hash, jadi ikon baru tetap langsung terpakai.
  async headers() {
    return ["/favicon.ico", "/icon.png", "/apple-icon.png"].map((source) => ({
      source,
      headers: [
        {
          key: "Cache-Control",
          value: "public, max-age=604800, stale-while-revalidate=86400",
        },
      ],
    }));
  },
  async redirects() {
    if (!isDomainMoveActive) return wwwRedirects;
    const onLegacyHost = [{ type: "host" as const, value: LEGACY_SITE_HOST }];
    return [
      ...wwwRedirects,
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
