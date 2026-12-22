"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { CheckIcon, ChevronDownIcon } from "@/components/ui/Icons";

/**
 * Kolom pilihan berlabel (Lokasi, Tanggal, Jam) dengan daftar yang terbuka di bawahnya.
 * Tutup dengan Escape atau klik di luar; fokus kembali ke tombol pemicu.
 */
export function PickerField({
  id,
  icon,
  label,
  value,
  placeholder,
  open,
  onOpenChange,
  children,
  className = "",
  popoverClassName = "",
  disabled = false,
  variant = "field",
}: {
  id: string;
  icon: ReactNode;
  label: string;
  value?: string;
  placeholder: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  className?: string;
  popoverClassName?: string;
  disabled?: boolean;
  /** "compact": tombol bergaris satu baris (mis. pemilih jam di galeri). */
  variant?: "field" | "compact";
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("touchstart", onPointer);
    document.addEventListener("keydown", onKey);
    // Fokus ke isian/pilihan pertama supaya bisa langsung dipakai dengan keyboard.
    // Di layar sentuh, isian teks tidak difokuskan agar keyboard HP tidak langsung muncul.
    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const first = popoverRef.current?.querySelector<HTMLElement>(
      finePointer ? "input, [aria-pressed='true'], button" : "[aria-pressed='true'], button",
    );
    first?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("touchstart", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {variant === "compact" ? (
        <button
          ref={triggerRef}
          id={id}
          type="button"
          disabled={disabled}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-label={`${label}: ${value || placeholder}`}
          onClick={() => onOpenChange(!open)}
          className="flex min-h-12 w-full items-center gap-2.5 rounded-[10px] border-[1.5px] border-ink bg-white px-3.5 text-left text-base font-bold text-ink transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="shrink-0">{icon}</span>
          <span className={`min-w-0 flex-1 truncate ${value ? "" : "text-muted"}`}>
            {value || placeholder}
          </span>
          <ChevronDownIcon
            className={`h-5 w-5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
      ) : (
        <button
          ref={triggerRef}
          id={id}
          type="button"
          disabled={disabled}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          onClick={() => onOpenChange(!open)}
          className="flex min-h-[68px] w-full items-center gap-3.5 rounded-xl px-4 text-left transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="shrink-0 text-ink">{icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-ink/80">{label}</span>
            <span
              className={`block truncate text-lg font-extrabold leading-snug tracking-tight ${
                value ? "text-ink" : "text-muted"
              }`}
            >
              {value || placeholder}
            </span>
          </span>
          <ChevronDownIcon
            className={`h-6 w-6 shrink-0 text-ink transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
      )}
      {open && (
        <div
          ref={popoverRef}
          id={`${id}-list`}
          className={`ui-rise absolute left-0 right-0 top-full z-40 mt-2 max-h-[min(60vh,420px)] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-2 shadow-[0_18px_50px_rgba(8,30,54,0.18)] ${popoverClassName}`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function PickerOption({
  selected,
  onSelect,
  children,
  meta,
}: {
  selected: boolean;
  onSelect: () => void;
  children: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-base transition-colors ${
        selected ? "bg-accent-soft font-bold text-ink" : "font-semibold text-ink hover:bg-paper"
      }`}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {meta && <span className="shrink-0 text-sm font-medium text-muted">{meta}</span>}
      {selected && <CheckIcon className="h-5 w-5 shrink-0 text-ink" />}
    </button>
  );
}
