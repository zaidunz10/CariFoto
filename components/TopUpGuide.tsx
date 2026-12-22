"use client";

import { useRef, useState, type ReactNode } from "react";

/**
 * Panduan "Cara top up" di halaman /topup (khusus fotografer; halaman ini tidak ditautkan untuk rider).
 * Tidak muncul sendiri: baru terbuka saat kartu "Lihat cara top up" diketuk.
 * Animasi (jari mengetuk, garis pindai QR, centang) mati saat prefers-reduced-motion.
 */

interface Slide {
  title: string;
  body: string;
  mock: ReactNode;
}

function Finger({ className = "" }: { className?: string }) {
  return (
    <span className={`pointer-events-none absolute ${className}`} aria-hidden="true">
      <span className="tg-ripple absolute -left-2 -top-2 h-9 w-9 rounded-full bg-accent-soft" />
      <span className="tg-finger relative block text-3xl drop-shadow-lg">👆</span>
    </span>
  );
}

function MockButton({ children, tone = "primary" }: { children: ReactNode; tone?: "primary" | "green" }) {
  return (
    <div
      className={`rounded-xl px-4 py-3 text-center text-sm font-bold text-ink ${
        tone === "green" ? "bg-accent" : "bg-accent"
      }`}
    >
      {children}
    </div>
  );
}

/** Pola titik QR tiruan (9×9), tetap sama setiap render. */
const QR_CELLS = Array.from({ length: 81 }, (_, i) => ((i * 37 + (i % 7) * 11) % 5) < 2);

const SLIDES: Slide[] = [
  {
    title: "1. Masuk dengan Google",
    body: "Pakai Gmail yang sama seperti di aplikasi Watermark Pro, supaya kredit masuk ke akunmu.",
    mock: (
      <div className="relative space-y-3">
        <div className="text-center text-[11px] text-muted">Top Up Kredit Foto AI</div>
        <MockButton>Masuk dengan Google</MockButton>
        <Finger className="right-6 top-9" />
      </div>
    ),
  },
  {
    title: "2. Pilih paket",
    body: "Pilih paket yang tersedia, atau isi sendiri nominal Rupiah / jumlah foto yang kamu mau.",
    mock: (
      <div className="relative space-y-2">
        <div className="rounded-xl border-2 border-ink bg-accent-soft px-3 py-2.5 text-sm font-bold">Paket A</div>
        <div className="rounded-xl border border-line px-3 py-2.5 text-sm text-muted">Paket B</div>
        <div className="rounded-xl border border-dashed border-line px-3 py-2.5 text-sm text-muted">
          Isi sendiri…
        </div>
        <Finger className="right-8 top-3" />
      </div>
    ),
  },
  {
    title: "3. Bayar pakai QRIS",
    body: "Ketuk “Bayar pakai QRIS”. Nominal sudah terisi otomatis. Selesaikan dalam 5 menit.",
    mock: (
      <div className="relative space-y-3">
        <div className="flex items-center justify-between rounded-xl border border-line px-3 py-2 text-xs text-muted">
          <span>Batas waktu</span>
          <span className="font-bold text-ink">04:59</span>
        </div>
        <MockButton>Bayar pakai QRIS</MockButton>
        <Finger className="right-6 top-14" />
      </div>
    ),
  },
  {
    title: "4. Scan QR",
    body: "Buka e-wallet atau m-banking (DANA, GoPay, OVO, ShopeePay, BCA, dll.), lalu scan kode QR-nya.",
    mock: (
      <div className="relative mx-auto h-36 w-36 overflow-hidden rounded-xl bg-white p-2">
        <div className="grid h-full w-full grid-cols-9 grid-rows-9 gap-[2px]">
          {QR_CELLS.map((on, i) => (
            <span key={i} className={on ? "bg-[#111]" : "bg-transparent"} />
          ))}
        </div>
        {/* Tiga kotak penanda di sudut, seperti kode QR sungguhan */}
        {["left-2 top-2", "right-2 top-2", "bottom-2 left-2"].map((pos) => (
          <span key={pos} className={`absolute ${pos} h-9 w-9 border-[5px] border-[#111] bg-white p-[5px]`}>
            <span className="block h-full w-full bg-[#111]" />
          </span>
        ))}
        <div className="tg-scan absolute left-1 right-1 h-1 rounded bg-accent shadow-[0_0_12px_#55DFFF]" style={{ top: "8%" }} />
      </div>
    ),
  },
  {
    title: "5. Kirim nota ke WhatsApp admin",
    body: "Setelah bayar, ketuk tombol kirim nota ke WhatsApp admin. Kredit masuk setelah pembayaran dicek.",
    mock: (
      <div className="relative space-y-3">
        <MockButton tone="green">Kirim nota ke WhatsApp</MockButton>
        <div className="flex items-center justify-center gap-2 text-sm font-bold text-success">
          <span className="tg-pop inline-flex h-7 w-7 items-center justify-center rounded-full bg-accent text-ink">
            ✓
          </span>
          Kredit masuk
        </div>
        <Finger className="-right-1 top-6" />
      </div>
    ),
  },
];

export default function TopUpGuide({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const slide = SLIDES[index];
  const isLast = index === SLIDES.length - 1;

  const go = (next: number) => setIndex(Math.max(0, Math.min(SLIDES.length - 1, next)));
  const close = () => {
    setIndex(0);
    onClose();
  };

  return (
    <section
      className="ui-rise w-full rounded-2xl border border-line bg-white p-5 shadow-[0_18px_44px_rgba(8,30,54,0.12)] sm:p-6"
      aria-label="Cara top up kredit"
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const start = touchStartX.current;
        const end = e.changedTouches[0]?.clientX;
        touchStartX.current = null;
        if (start == null || end == null || Math.abs(end - start) < 40) return;
        go(end < start ? index + 1 : index - 1);
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-extrabold tracking-tight text-ink">Cara top up kredit</h2>
        <button
          type="button"
          onClick={close}
          className="min-h-11 rounded-md px-2 text-[15px] font-bold text-muted underline decoration-2 underline-offset-4 hover:text-ink"
        >
          Tutup
        </button>
      </div>

      {/* key: isi slide diganti → animasi naik + fade */}
      <div key={index} className="ui-rise" aria-live="polite">
        <div className="rounded-2xl border border-line bg-paper p-4">{slide.mock}</div>
        <h3 className="mt-4 text-lg font-bold text-ink">{slide.title}</h3>
        <p className="mt-1 text-[15px] text-muted">{slide.body}</p>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {SLIDES.map((s, i) => (
            <button
              key={s.title}
              type="button"
              aria-label={`Langkah ${i + 1}`}
              aria-current={i === index ? "step" : undefined}
              onClick={() => go(i)}
              className={`h-2 rounded-full transition-all ${i === index ? "w-6 bg-ink" : "w-2 bg-line"}`}
            />
          ))}
        </div>
        <div className="flex gap-2">
          {index > 0 && (
            <button
              type="button"
              onClick={() => go(index - 1)}
              className="min-h-11 rounded-[10px] border-[1.5px] border-ink px-4 text-[15px] font-bold text-ink"
            >
              Kembali
            </button>
          )}
          <button
            type="button"
            onClick={() => (isLast ? close() : go(index + 1))}
            className="min-h-11 rounded-[10px] bg-accent px-5 text-[15px] font-bold text-ink hover:bg-accent-strong"
          >
            {isLast ? "Mengerti" : "Lanjut"}
          </button>
        </div>
      </div>
    </section>
  );
}
