import Link from "next/link";
import BottomNav from "@/components/BottomNav";

// Shared frame for the plain text pages (Tentang, Kontak, Syarat & Ketentuan).
export const INFO_LINKS = [
  { href: "/tentang", label: "Tentang" },
  { href: "/kontak", label: "Kontak" },
  { href: "/syarat-ketentuan", label: "Syarat & Ketentuan" },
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
              className="font-bold text-[#B79CFF] hover:text-white"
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
    <main className="min-h-screen w-full bg-[#100E17] px-4 py-5 pb-28 text-white sm:px-8 lg:px-12">
      <article className="mx-auto w-full max-w-2xl">
        <Link
          href="/"
          className="text-xs font-bold text-[#AAA1B8] transition hover:text-white"
        >
          ← Cari foto
        </Link>
        <h1 className="mt-3 text-2xl font-black">{title}</h1>
        {intro && (
          <p className="mt-1 text-xs text-[#AAA1B8] sm:text-sm">{intro}</p>
        )}
        <div className="mt-6 space-y-4 text-sm leading-relaxed text-[#C9C1D6] [&_a]:font-bold [&_a]:text-[#B79CFF] [&_a:hover]:text-white [&_h2]:mt-8 [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-white [&_li]:ml-5 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ul]:list-disc [&_ul]:space-y-2">
          {children}
        </div>
        <InfoLinks className="mt-10 border-t border-[#302A3A] pt-4 text-xs" />
      </article>
      <BottomNav active="home" />
    </main>
  );
}
