import Link from "next/link";
import { BagIcon, SearchIcon, UserIcon } from "@/components/ui/Icons";

interface BottomNavProps {
  active: "home" | "orders" | "profile";
}

const NAV_ITEMS = [
  { key: "home", href: "/", Icon: SearchIcon, label: "Cari foto" },
  { key: "orders", href: "/orders", Icon: BagIcon, label: "Pesanan" },
  { key: "profile", href: "/profile", Icon: UserIcon, label: "Profil" },
] as const;

/** Navigasi bawah khusus HP; di layar lebar menu ada di SiteHeader. */
export default function BottomNav({ active }: BottomNavProps) {
  return (
    <nav
      aria-label="Menu utama"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-3">
        {NAV_ITEMS.map(({ key, href, Icon, label }) => {
          const isActive = active === key;
          return (
            <li key={key}>
              <Link
                href={href}
                prefetch={false}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex min-h-[60px] flex-col items-center justify-center gap-1 text-[13px] font-semibold ${
                  isActive ? "text-ink" : "text-muted hover:text-ink"
                }`}
              >
                <Icon className="h-6 w-6" />
                {label}
                {isActive && (
                  <span className="absolute inset-x-6 bottom-0 h-[3px] rounded-full bg-accent" />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
