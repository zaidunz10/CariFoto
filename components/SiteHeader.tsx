import Link from "next/link";
import Logo from "@/components/ui/Logo";
import { UserIcon } from "@/components/ui/Icons";

export type SiteNavKey = "home" | "photographers" | "orders" | "profile" | null;

const NAV_ITEMS: Array<{ key: Exclude<SiteNavKey, null>; href: string; label: string }> = [
  { key: "home", href: "/", label: "Cari foto" },
  { key: "photographers", href: "/fotografer", label: "Fotografer" },
  { key: "orders", href: "/orders", label: "Pesanan" },
];

/**
 * Bilah atas situs. `overlay` dipakai di atas foto beranda (transparan, digelapkan
 * oleh lapisan navy di halaman); `solid` untuk halaman lain (navy penuh).
 * Di HP hanya logo + Fotografer; menu lain ada di bottom nav.
 */
export default function SiteHeader({
  active = null,
  variant = "solid",
  className = "",
}: {
  active?: SiteNavKey;
  variant?: "solid" | "overlay";
  className?: string;
}) {
  return (
    <header
      className={`on-dark relative z-30 text-white ${
        variant === "solid" ? "bg-ink" : "bg-transparent"
      } ${className}`}
    >
      <div
        className={`mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-4 px-4 sm:h-[72px] sm:px-[5%] ${
          variant === "overlay" ? "border-b border-white/25" : ""
        }`}
      >
        <Logo />
        <nav aria-label="Menu utama" className="flex items-center gap-1 sm:gap-2">
          {NAV_ITEMS.map((item) => {
            const isActive = active === item.key;
            return (
              <Link
                key={item.key}
                href={item.href}
                prefetch={false}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex min-h-11 items-center rounded-md px-2.5 text-[15px] font-semibold transition-colors hover:text-accent sm:px-3.5 ${
                  item.key === "photographers" ? "" : "hidden md:flex"
                } ${isActive ? "text-white" : "text-white/85"}`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute inset-x-2.5 bottom-1 h-[3px] rounded-full bg-accent sm:inset-x-3.5" />
                )}
              </Link>
            );
          })}
          <Link
            href="/profile"
            prefetch={false}
            aria-current={active === "profile" ? "page" : undefined}
            className={`relative ml-2 hidden min-h-11 items-center gap-2 rounded-md px-3 text-[15px] font-semibold transition-colors hover:text-accent md:flex ${
              active === "profile" ? "text-white" : "text-white/85"
            }`}
          >
            <UserIcon className="h-6 w-6" />
            Profil
            {active === "profile" && (
              <span className="absolute inset-x-3 bottom-1 h-[3px] rounded-full bg-accent" />
            )}
          </Link>
        </nav>
      </div>
    </header>
  );
}
