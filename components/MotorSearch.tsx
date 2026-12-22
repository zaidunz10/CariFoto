"use client";

import type { ReactNode } from "react";
import { ALLOWED_VEHICLE_COLORS } from "@/lib/vehicle-scan";
import { ChevronDownIcon, PinIcon } from "@/components/ui/Icons";

// Bagian bersama "Cari motor saya" (beranda & halaman sesi): tab cara mencari,
// kartu cakupan (lokasi + tanggal / fotografer), dan pilihan warna dengan contoh warna.

export type MotorSearchMode = "scan" | "manual";

export function MotorSearchTabs({
  mode,
  onChange,
  idPrefix = "cari-motor",
}: {
  mode: MotorSearchMode;
  onChange: (mode: MotorSearchMode) => void;
  idPrefix?: string;
}) {
  const tabs: Array<[MotorSearchMode, string]> = [
    ["scan", "Pakai foto"],
    ["manual", "Isi manual"],
  ];
  return (
    <div role="tablist" aria-label="Cara mencari motor" className="grid grid-cols-2 border-b border-line">
      {tabs.map(([key, label]) => {
        const active = key === mode;
        return (
          <button
            key={key}
            id={`${idPrefix}-tab-${key}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={`${idPrefix}-panel`}
            onClick={() => onChange(key)}
            className={`relative min-h-12 text-base transition-colors ${
              active ? "font-bold text-ink" : "font-medium text-muted hover:text-ink"
            }`}
          >
            {label}
            {active && <span className="absolute inset-x-0 -bottom-px h-1 rounded-full bg-accent" />}
          </button>
        );
      })}
    </div>
  );
}

/** Kartu cakupan pencarian: lokasi, tanggal / fotografer, dan tombol Ubah. */
export function MotorSearchScope({
  title,
  subtitle,
  onChange,
  changeLabel = "Ubah",
}: {
  title: string;
  subtitle?: string;
  onChange?: () => void;
  changeLabel?: string;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-line pb-4">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-ink text-accent">
        <PinIcon className="h-7 w-7" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xl font-extrabold tracking-tight text-ink">{title}</p>
        {subtitle && <p className="truncate text-[15px] text-muted">{subtitle}</p>}
      </div>
      {onChange && (
        <button
          type="button"
          onClick={onChange}
          className="min-h-11 shrink-0 rounded-md px-2 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
        >
          {changeLabel}
        </button>
      )}
    </div>
  );
}

const SWATCH: Record<string, string> = {
  Hitam: "#111827",
  Putih: "#FFFFFF",
  "Abu-abu": "#9AA3AE",
  Merah: "#D92D20",
  Biru: "#1F6FE0",
  Hijau: "#12B76A",
  Kuning: "#FDB022",
  Oranye: "#F97316",
  Ungu: "#7A5AF8",
  Pink: "#EE46BC",
};

export function colorSwatch(name?: string | null): string | null {
  if (!name) return null;
  return SWATCH[name] ?? null;
}

/** Pilihan warna (motor/jaket) dari daftar warna database, dengan kotak contoh warna. */
export function ColorSelect({
  id,
  label,
  value,
  emptyLabel,
  onChange,
  extraOption,
  compact = false,
}: {
  id: string;
  label: string;
  value: string;
  emptyLabel: string;
  onChange: (value: string) => void;
  /** Nilai di luar daftar (mis. hasil AI "Hitam/Abu-abu") tetap bisa dipilih. */
  extraOption?: string | null;
  compact?: boolean;
}) {
  const swatch = colorSwatch(value);
  return (
    <div>
      <label htmlFor={id} className={`block font-bold text-ink ${compact ? "text-sm" : "text-[15px]"}`}>
        {label}
      </label>
      <div className="relative mt-1.5">
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-md border ${
            swatch ? "border-field" : "border-dashed border-field"
          }`}
          style={swatch ? { backgroundColor: swatch } : undefined}
        />
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-12 w-full cursor-pointer appearance-none rounded-[10px] border-[1.5px] border-ink/80 bg-white py-2.5 pl-12 pr-10 text-base font-semibold text-ink"
        >
          <option value="">{emptyLabel}</option>
          {extraOption && <option value={extraOption}>{extraOption}</option>}
          {ALLOWED_VEHICLE_COLORS.map((color) => (
            <option key={color} value={color}>
              {color}
            </option>
          ))}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink" />
      </div>
    </div>
  );
}

/** Ringkasan ciri motor untuk judul hasil: "Aerox · Putih · Jaket hitam". */
export function describeCriteria(criteria: {
  plate_number?: string | null;
  bike_model?: string | null;
  bike_color?: string | null;
  jacket_color?: string | null;
}): string {
  return [
    criteria.plate_number,
    criteria.bike_model,
    criteria.bike_color,
    criteria.jacket_color ? `Jaket ${criteria.jacket_color.toLowerCase()}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function MotorSearchCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-line bg-white p-4 shadow-[0_10px_30px_rgba(8,30,54,0.08)] sm:p-6 ${className}`}>
      {children}
    </div>
  );
}
