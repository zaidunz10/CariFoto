import Link from "next/link";

/**
 * Wordmark "cari foto": huruf o pertama di "foto" diganti lensa bergagang cyan,
 * sesuai logo pemilik. Warna huruf mengikuti currentColor (putih di atas navy).
 */
export function LogoMark({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-baseline font-extrabold leading-none tracking-[-0.03em] ${className}`}
    >
      <span>cari f</span>
      <svg
        viewBox="0 0 40 40"
        aria-hidden="true"
        focusable="false"
        className="mx-[0.02em] h-[0.78em] w-[0.78em] translate-y-[0.08em] overflow-visible"
      >
        <path d="M12 29 3.5 39" stroke="#55DFFF" strokeWidth="5.5" strokeLinecap="round" />
        <circle cx="21" cy="19" r="14" fill="none" stroke="currentColor" strokeWidth="6" />
        <circle cx="21" cy="19" r="8.5" fill="#1F6FE0" />
        <circle cx="21" cy="19" r="8.5" fill="none" stroke="#55DFFF" strokeWidth="2" />
        <circle cx="21" cy="19" r="3.6" fill="#081E36" />
        <circle cx="17.6" cy="15.4" r="2" fill="#fff" />
      </svg>
      <span>to</span>
    </span>
  );
}

export default function Logo({
  className = "",
  href = "/",
}: {
  className?: string;
  href?: string;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-label="CariFotoku, ke beranda"
      className={`inline-flex rounded-md text-white ${className}`}
    >
      <LogoMark className="text-[1.7rem] sm:text-[2rem]" />
    </Link>
  );
}
