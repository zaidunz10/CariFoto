import { InfoLinks } from "@/components/InfoPage";

/**
 * Footer di semua halaman: tautan Tentang, Kontak, Syarat & Ketentuan, dan Kebijakan Privasi.
 * Rata kiri, dengan ruang bawah di HP, supaya tidak tertutup BottomNav (±60px) dan
 * tombol Live Chat yang mengambang di kanan bawah (sampai ±120px dari bawah).
 */
export default function SiteFooter() {
  return (
    <footer className="border-t border-line bg-paper px-4 pb-[calc(8.5rem+env(safe-area-inset-bottom))] pt-6 text-sm text-muted sm:px-[5%] md:pb-10">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-3">
        <p>
          <span className="font-bold text-ink">CariFotoku</span> · tempat rider menemukan foto motorannya.
        </p>
        <InfoLinks />
      </div>
    </footer>
  );
}
