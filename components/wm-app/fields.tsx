"use client";

import { useId, type ReactNode } from "react";

/** Bagian pengaturan: judul kecil + isi, dipisah garis (gaya daftar CariFoto, bukan kartu bertumpuk). */
export function FieldGroup({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="border-t border-line py-5 first:border-t-0 first:pt-0">
      <h2 className="text-[17px] font-extrabold text-ink">{title}</h2>
      {note && <p className="mt-1 text-[14px] leading-relaxed text-muted">{note}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

export function SliderField({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[15px] font-semibold text-ink">
          {label}
        </label>
        <output htmlFor={id} className="text-[14px] font-bold tabular-nums text-ink-3">
          {format(value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="wm-range mt-2 h-11 w-full"
      />
    </div>
  );
}

export function SwitchField({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <label htmlFor={id} className={`flex-1 ${disabled ? "text-muted" : "text-ink"}`}>
        <span className="block text-[15px] font-semibold">{label}</span>
        {hint && <span className="mt-0.5 block text-[13.5px] leading-snug text-muted">{hint}</span>}
      </label>
      {/* Area sentuh 44 px; bentuk saklar di dalamnya. */}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className="group flex h-11 w-16 shrink-0 items-center justify-center rounded-full disabled:opacity-50"
      >
        <span
          aria-hidden="true"
          className={`relative h-8 w-14 rounded-full border-[1.5px] transition-colors motion-reduce:transition-none ${
            checked ? "border-ink bg-ink" : "border-field bg-white group-hover:border-ink"
          }`}
        >
          <span
            className={`absolute top-1/2 h-5 w-5 -translate-y-1/2 rounded-full transition-[left] motion-reduce:transition-none ${
              checked ? "left-[30px] bg-accent" : "left-[5px] bg-field"
            }`}
          />
        </span>
      </button>
    </div>
  );
}

export function TextField({
  label,
  hint,
  value,
  placeholder,
  maxLength,
  inputMode,
  type = "text",
  max,
  required,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  placeholder?: string;
  maxLength?: number;
  inputMode?: "text" | "numeric" | "tel" | "url";
  type?: "text" | "date" | "tel" | "url";
  max?: string;
  required?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-[15px] font-semibold text-ink">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mt-0.5 text-[13.5px] leading-snug text-muted">
          {hint}
        </p>
      )}
      <input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        inputMode={inputMode}
        max={max}
        required={required}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className="mt-2 block min-h-12 w-full rounded-[10px] border-[1.5px] border-field bg-white px-3.5 text-[16px] text-ink placeholder:text-muted/80 hover:border-ink-3 focus:border-ink"
      />
    </div>
  );
}

/** Angka bulat; kosong = null kalau `allowEmpty`. */
export function NumberField({
  label,
  hint,
  value,
  min,
  max,
  allowEmpty,
  suffix,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number | null;
  min: number;
  max: number;
  allowEmpty?: boolean;
  suffix?: string;
  onChange: (value: number | null) => void;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-[15px] font-semibold text-ink">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mt-0.5 text-[13.5px] leading-snug text-muted">
          {hint}
        </p>
      )}
      <div className="mt-2 flex items-center gap-2">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value ?? ""}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => {
            const raw = event.target.value;
            if (raw === "") {
              onChange(allowEmpty ? null : min);
              return;
            }
            const n = Math.round(Number(raw));
            if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
          }}
          className="block min-h-12 w-full max-w-[220px] rounded-[10px] border-[1.5px] border-field bg-white px-3.5 text-[16px] tabular-nums text-ink hover:border-ink-3 focus:border-ink"
        />
        {suffix && <span className="text-[15px] text-muted">{suffix}</span>}
      </div>
    </div>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  type = "button",
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`flex min-h-14 items-center justify-center gap-3 rounded-[10px] bg-accent px-6 text-[17px] font-bold text-ink transition-colors hover:bg-accent-strong active:translate-y-px disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  disabled,
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex min-h-12 items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-[15px] font-bold text-ink transition-colors hover:bg-paper active:translate-y-px disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function Notice({ tone, children }: { tone: "info" | "warn" | "error" | "success"; children: ReactNode }) {
  const styles = {
    info: "bg-accent-soft text-ink",
    warn: "bg-amber-50 text-amber-900",
    error: "border border-danger/30 bg-white text-danger",
    success: "bg-emerald-50 text-success",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-xl px-4 py-3 text-[15px] leading-relaxed ${styles}`}>
      {children}
    </div>
  );
}
