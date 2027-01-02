"use client";

import Link from "next/link";
import { useState } from "react";
import { registerGeminiKey, verifyGeminiKey } from "@/lib/wm-app/gemini";
import { maskApiKey, type GeminiKey } from "@/lib/wm-app/gemini-keys";
import type { AiMode } from "@/lib/wm-app/settings";
import { FieldGroup, Notice, PrimaryButton, TextField } from "./fields";

const numberFormat = new Intl.NumberFormat("id-ID");

/** Pilihan mode AI dan API key Gemini, sama dengan halaman Kredit AI di aplikasi. */
export default function CreditPanel({
  email,
  credits,
  aiMode,
  onAiModeChange,
  keys,
  onKeysChange,
}: {
  email: string;
  credits: number | null;
  aiMode: AiMode;
  onAiModeChange: (mode: AiMode) => void;
  keys: GeminiKey[];
  onKeysChange: (keys: GeminiKey[]) => void;
}) {
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [state, setState] = useState<{ busy: boolean; error: string; success: string }>({ busy: false, error: "", success: "" });

  async function addKey() {
    const clean = apiKey.trim();
    if (!clean) {
      setState({ busy: false, error: "Tempel API key dulu.", success: "" });
      return;
    }
    if (keys.some((key) => key.apiKey === clean)) {
      setState({ busy: false, error: "API key ini sudah ada di daftar.", success: "" });
      return;
    }
    setState({ busy: true, error: "", success: "" });
    // Urutan sama dengan aplikasi: daftarkan ke server (batas 5 akun Gmail per key), lalu cek ke Google.
    const registered = await registerGeminiKey(email, clean);
    if (!registered.ok) {
      setState({ busy: false, error: registered.message, success: "" });
      return;
    }
    const verified = await verifyGeminiKey(clean);
    if (!verified.ok) {
      setState({ busy: false, error: verified.message, success: "" });
      return;
    }
    const next: GeminiKey = {
      id: crypto.randomUUID(),
      label: label.trim().slice(0, 40) || `Akun ${keys.length + 1}`,
      apiKey: clean,
      isActive: true,
      isQuotaExceeded: false,
    };
    onKeysChange([...keys, next]);
    setLabel("");
    setApiKey("");
    setState({ busy: false, error: "", success: `API key "${next.label}" berhasil dicek dan disimpan.` });
  }

  const hasQuotaFlags = keys.some((key) => key.isQuotaExceeded);

  return (
    <div className="grid gap-x-12 lg:grid-cols-2">
      <div>
        <FieldGroup title="Mode AI" note="Dipakai untuk tag otomatis model motor, plat, dan warna saat ekspor.">
          <div role="radiogroup" aria-label="Mode AI" className="grid gap-3 sm:grid-cols-2">
            <ModeOption
              checked={aiMode === "free"}
              title="Mode Gratis"
              description="Memakai API key Gemini milikmu sendiri. Tidak memotong kredit, tapi ada batas kuota harian dari Google."
              onSelect={() => onAiModeChange("free")}
            />
            <ModeOption
              checked={aiMode === "paid"}
              title="API Berbayar"
              description={`Memakai kredit AI, 1 kredit per foto yang berhasil dikenali. Sisa ${
                credits === null ? "..." : numberFormat.format(credits)
              } kredit.`}
              onSelect={() => onAiModeChange("paid")}
            />
          </div>
          {aiMode === "paid" && (
            <p className="text-[14px] text-muted">
              Kredit sama dengan di aplikasi HP.{" "}
              <Link
                href="/topup"
                className="inline-flex min-h-11 items-center font-bold text-ink underline decoration-2 underline-offset-4"
              >
                Isi kredit
              </Link>
            </p>
          )}
        </FieldGroup>
      </div>

      <div>
        <FieldGroup
          title="API key Gemini (Mode Gratis)"
          note="Key yang tersimpan di HP tidak ikut ke sini: masukkan lagi di browser ini. Key hanya disimpan di browser ini; ke server hanya dikirim sidiknya untuk batas 5 akun Gmail per key."
        >
          <a
            href="https://aistudio.google.com/api-keys"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-md px-1 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
          >
            Buat API key gratis di Google AI Studio
          </a>
          <TextField label="Label (opsional)" placeholder="Akun 1" value={label} maxLength={40} onChange={setLabel} />
          <TextField label="API key" placeholder="AIzaSy..." value={apiKey} maxLength={200} onChange={setApiKey} />
          <PrimaryButton onClick={addKey} disabled={state.busy} className="w-full">
            {state.busy ? "Mengecek API key..." : "Tes dan simpan key"}
          </PrimaryButton>
          {state.error && <Notice tone="error">{state.error}</Notice>}
          {state.success && <Notice tone="success">{state.success}</Notice>}
        </FieldGroup>

        <FieldGroup title={`Key tersimpan (${keys.length})`}>
          {keys.length === 0 ? (
            <p className="text-[14px] text-muted">Belum ada API key. Tambahkan minimal satu untuk memakai Mode Gratis.</p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {keys.map((key) => (
                <li key={key.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-bold text-ink">{key.label}</p>
                    <p className="text-[13.5px] text-muted">
                      {maskApiKey(key.apiKey)} ·{" "}
                      <span className={key.isQuotaExceeded ? "font-semibold text-amber-800" : key.isActive ? "font-semibold text-success" : ""}>
                        {key.isQuotaExceeded ? "Limit 429 (kuota habis)" : key.isActive ? "Aktif" : "Nonaktif"}
                      </span>
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => onKeysChange(keys.map((k) => (k.id === key.id ? { ...k, isActive: !k.isActive } : k)))}
                      className="min-h-11 rounded-md px-2 text-[14px] font-bold text-ink underline decoration-2 underline-offset-4"
                    >
                      {key.isActive ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onKeysChange(keys.filter((k) => k.id !== key.id))}
                      aria-label={`Hapus API key ${key.label}`}
                      className="min-h-11 rounded-md px-2 text-[14px] font-bold text-danger underline decoration-2 underline-offset-4"
                    >
                      Hapus
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {hasQuotaFlags && (
            <div className="space-y-2">
              <p className="text-[14px] text-muted">Kuota gratis Google biasanya pulih keesokan harinya.</p>
              <button
                type="button"
                onClick={() => onKeysChange(keys.map((k) => ({ ...k, isQuotaExceeded: false })))}
                className="min-h-11 rounded-[10px] border-[1.5px] border-ink bg-white px-4 text-[15px] font-bold text-ink hover:bg-paper"
              >
                Reset limit
              </button>
            </div>
          )}
        </FieldGroup>
      </div>
    </div>
  );
}

function ModeOption({
  checked,
  title,
  description,
  onSelect,
}: {
  checked: boolean;
  title: string;
  description: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`flex min-h-24 flex-col items-start gap-1 rounded-xl border-[1.5px] px-4 py-3 text-left transition-colors motion-reduce:transition-none ${
        checked ? "border-ink bg-ink text-white" : "border-line bg-white text-ink hover:border-ink"
      }`}
    >
      <span className="flex items-center gap-2 text-[16px] font-extrabold">
        <span
          aria-hidden="true"
          className={`h-4 w-4 rounded-full border-2 ${checked ? "border-accent bg-accent" : "border-field bg-white"}`}
        />
        {title}
      </span>
      <span className={`text-[14px] leading-snug ${checked ? "text-white/85" : "text-muted"}`}>{description}</span>
    </button>
  );
}
