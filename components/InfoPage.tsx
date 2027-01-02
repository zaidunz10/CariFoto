import Link from "next/link";
import BottomNav from "@/components/BottomNav";
import SiteHeader from "@/components/SiteHeader";

// Shared frame for the plain text pages (Tentang, Kontak, Syarat & Ketentuan, Kebijakan Privasi).
// The links also appear in SiteFooter on every page.
export const INFO_LINKS = [
  { href: "/tentang", label: "Tentang" },
  { href: "/kontak", label: "Kontak" },
  { href: "/syarat-ketentuan", label: "Syarat & Ketentuan" },
  { href: "/privasi", label: "Kebijakan Privasi" },
] as const;

export function InfoLinks({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Info CariFotoku" className={className}>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {INFO_LINKS.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              prefetch={false}
              className="font-bold text-ink hover:text-ink"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default function InfoPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen w-full bg-paper pb-28 text-ink md:pb-12">
      <SiteHeader />
      <div className="px-4 py-6 sm:px-[5%] md:py-10">
      <article className="mx-auto w-full max-w-2xl">
        <Link
          href="/"
          className="text-xs font-bold text-muted transition hover:text-ink"
        >
          ← Cari foto
        </Link>
        <h1 className="mt-3 text-[2rem] font-extrabold tracking-[-0.03em] sm:text-[2.6rem]">{title}</h1>
        {intro && (
          <p className="mt-1 text-xs text-muted sm:text-sm">{intro}</p>
        )}
        <div className="mt-6 space-y-4 text-base leading-relaxed text-ink [&_a]:font-bold [&_a]:text-ink [&_a]:underline [&_a]:decoration-2 [&_a]:underline-offset-4 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:text-ink [&_li]:ml-5 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ul]:list-disc [&_ul]:space-y-2">
          {children}
        </div>
      </article>
      </div>
      <BottomNav active="home" />
    </main>
  );
}
