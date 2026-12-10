"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { trackEvent } from "@/lib/analytics";
import {
  ALLOWED_VEHICLE_COLORS,
  type ScannedVehicleJson,
} from "@/lib/vehicle-scan";

export interface ScanMatchedEventSummary {
  location: string;
  date: string;
  count: number;
}

interface VehicleScanPanelProps {
  scanResult: ScannedVehicleJson | null;
  matchedCount: number;
  onScanComplete: (result: ScannedVehicleJson) => void;
  /** Called when the user corrects a field by hand; defaults to onScanComplete. */
  onScanEdit?: (result: ScannedVehicleJson) => void;
  onClearScan: () => void;
  scopeBadge?: string;
  isMatchingResults?: boolean;
  isScopePending?: boolean;
  matchedEvents?: ScanMatchedEventSummary[];
  afterResultSlot?: ReactNode;
}

const MAX_SCAN_DIMENSION = 1280;

async function compressImageForScan(file: File): Promise<Blob> {
  if (typeof window === "undefined") return file;
  if (!file.type.startsWith("image/")) return file;
  if (file.size <= 900 * 1024 && file.type === "image/jpeg") return file;

  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gagal membaca gambar"));
      el.src = objectUrl;
    });

    const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
    const scale =
      maxSide > MAX_SCAN_DIMENSION ? MAX_SCAN_DIMENSION / maxSide : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), "image/jpeg", 0.85);
    });

    return blob || file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const FIELD_BOX =
  "rounded-lg border border-[#302A3A] bg-[#181520] px-2.5 py-1.5 transition focus-within:border-[#7B4FE0] hover:border-[#7B4FE0]/60";
const FIELD_INPUT =
  "block w-full bg-transparent text-base font-bold text-white outline-none placeholder:font-medium placeholder:text-[#AAA1B8]/70 sm:text-xs";

/** Free-text field (plate, model): changes are applied on Enter or when the field loses focus. */
function EditableTextField({
  label,
  value,
  placeholder,
  uppercase = false,
  onCommit,
}: {
  label: string;
  value: string | null;
  placeholder: string;
  uppercase?: boolean;
  onCommit: (value: string | null) => void;
}) {
  // The parent remounts this field (key = value) when the value changes from outside, e.g. a new scan.
  const [draft, setDraft] = useState(value ?? "");

  function commit() {
    let cleaned = draft.replace(/\s+/g, " ").trim();
    if (uppercase) cleaned = cleaned.toUpperCase();
    setDraft(cleaned);
    onCommit(cleaned || null);
  }

  return (
    <label className={`${FIELD_BOX} cursor-text`}>
      <span className="flex items-center justify-between text-[10px] text-[#AAA1B8]">
        {label}
        <span aria-hidden="true">✏️</span>
      </span>
      <input
        type="text"
        value={draft}
        placeholder={placeholder}
        autoCapitalize={uppercase ? "characters" : "words"}
        enterKeyHint="done"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            setDraft(value ?? "");
          }
        }}
        className={`${FIELD_INPUT} ${uppercase ? "uppercase" : ""}`}
      />
    </label>
  );
}

/** Colour field limited to the colours the photo database uses. */
function ColorSelectField({
  label,
  value,
  emptyLabel,
  onChange,
}: {
  label: string;
  value: string | null;
  emptyLabel: string;
  onChange: (value: string | null) => void;
}) {
  // The AI may return several candidates ("Hitam/Abu-abu"); keep that as an option until the user picks one.
  const isCustom =
    Boolean(value) &&
    !(ALLOWED_VEHICLE_COLORS as readonly string[]).includes(value as string);

  return (
    <label className={`${FIELD_BOX} cursor-pointer`}>
      <span className="flex items-center justify-between text-[10px] text-[#AAA1B8]">
        {label}
        <span aria-hidden="true">▾</span>
      </span>
      <select
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
        className={`${FIELD_INPUT} cursor-pointer appearance-none [&>option]:bg-[#181520]`}
      >
        <option value="">{emptyLabel}</option>
        {isCustom && <option value={value as string}>{value}</option>}
        {ALLOWED_VEHICLE_COLORS.map((color) => (
          <option key={color} value={color}>
            {color}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function VehicleScanPanel({
  scanResult,
  matchedCount,
  onScanComplete,
  onScanEdit,
  onClearScan,
  scopeBadge,
  isMatchingResults = false,
  isScopePending = false,
  matchedEvents,
  afterResultSlot,
}: VehicleScanPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setScanError("Pilih file gambar (JPG, PNG, atau WEBP).");
      return;
    }

    const nextPreview = URL.createObjectURL(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return nextPreview;
    });

    setIsScanning(true);
    setScanError(null);

    try {
      const compressed = await compressImageForScan(file);
      const formData = new FormData();
      formData.append(
        "image",
        compressed,
        file.name.replace(/\.[^.]+$/, "") + ".jpg",
      );

      const response = await fetch("/api/scan-vehicle", {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        result?: ScannedVehicleJson;
        error?: string;
      };

      if (!response.ok || !payload.result) {
        throw new Error(
          payload.error || "Gagal memindai foto motor dengan AI.",
        );
      }

      trackEvent("scan_motor", {
        plat_terbaca: Boolean(payload.result.plate_number),
      });
      onScanComplete(payload.result);
    } catch (err) {
      trackEvent("scan_motor_gagal", {
        alasan: err instanceof Error ? err.message.slice(0, 90) : "unknown",
      });
      setScanError(
        err instanceof Error
          ? err.message
          : "Terjadi kendala saat memindai foto motor.",
      );
    } finally {
      setIsScanning(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function handleReset() {
    setScanError(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    onClearScan();
  }

  function applyEdit(patch: Partial<ScannedVehicleJson>) {
    if (!scanResult) return;
    const next = { ...scanResult, ...patch };
    const unchanged = (Object.keys(patch) as Array<keyof ScannedVehicleJson>).every(
      (key) => next[key] === scanResult[key],
    );
    if (unchanged) return;
    trackEvent("scan_motor_ubah", { kolom: Object.keys(patch).join(",") });
    (onScanEdit ?? onScanComplete)(next);
  }

  const hasAnyDetectedField = Boolean(
    scanResult &&
      (scanResult.plate_number ||
        scanResult.bike_model ||
        scanResult.bike_color ||
        scanResult.jacket_color),
  );

  return (
    <div className="mb-4 rounded-xl border border-[#7B4FE0]/45 bg-[#100E17]/90 p-3.5 shadow-lg">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-white">
              📷 Scan Foto Motor (AI)
            </span>
            <span className="rounded-full border border-[#7B4FE0]/40 bg-[#7B4FE0]/15 px-2 py-0.5 text-[10px] font-bold text-[#D9CBFF]">
              Auto AI Scan &amp; Ranking 100% ↓
            </span>
            {scopeBadge && (
              <span className="rounded-full border border-sky-500/40 bg-sky-950/60 px-2.5 py-0.5 text-[10px] font-bold text-sky-200">
                {scopeBadge}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#AAA1B8]">
            Unggah foto motor kamu untuk deteksi otomatis plat, model, warna,
            dan jaket — hasil paling akurat (100%) langsung diurutkan paling
            atas.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => handleFileSelected(event.target.files?.[0])}
          />

          <button
            type="button"
            disabled={isScanning}
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg bg-[#7B4FE0] px-3.5 py-2 text-xs font-bold text-white shadow-md shadow-[#7B4FE0]/25 transition hover:bg-[#683ec9] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isScanning ? (
              <>
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                <span>Memindai AI...</span>
              </>
            ) : (
              <span>{scanResult ? "📷 Scan Ulang" : "📷 Pilih Foto Motor"}</span>
            )}
          </button>

          {(scanResult || previewUrl || scanError) && !isScanning && (
            <button
              type="button"
              onClick={handleReset}
              className="rounded-lg border border-[#302A3A] bg-[#181520] px-3 py-2 text-xs font-bold text-[#AAA1B8] transition hover:border-[#7B4FE0] hover:text-white"
            >
              Reset Scan
            </button>
          )}
        </div>
      </div>

      {scanError && (
        <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs font-medium text-rose-200">
          ⚠️ {scanError}
        </div>
      )}

      {scanResult && (
        <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[#302A3A] pt-3 lg:grid-cols-12">
          {previewUrl && (
            <div className="flex items-center justify-center overflow-hidden rounded-lg border border-[#302A3A] bg-[#0F172A] p-1 lg:col-span-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt="Foto motor yang dipindai"
                className="max-h-28 w-full rounded object-contain"
              />
            </div>
          )}

          <div
            className={`space-y-2 ${previewUrl ? "lg:col-span-10" : "lg:col-span-12"}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#D9CBFF]">
                Hasil Analisis AI:
              </span>
              {isMatchingResults ? (
                <span className="rounded-full border border-[#7B4FE0]/40 bg-[#7B4FE0]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#D9CBFF]">
                  Mencocokkan foto sesi...
                </span>
              ) : isScopePending ? (
                <span className="rounded-full border border-sky-500/40 bg-sky-950/60 px-2.5 py-0.5 text-[10px] font-bold text-sky-200">
                  Pilih Event &amp; Tanggal di bawah untuk mencocokkan
                </span>
              ) : hasAnyDetectedField ? (
                <span className="rounded-full border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200">
                  Ditemukan {matchedCount} foto (urutan 100% → menurun)
                </span>
              ) : (
                <span className="rounded-full border border-amber-500/40 bg-amber-950/60 px-2.5 py-0.5 text-[10px] font-bold text-amber-200">
                  Kendaraan belum terbaca jelas — coba foto lebih dekat
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <EditableTextField
                key={`plate-${scanResult.plate_number ?? ""}`}
                label="Plat Nomor"
                value={scanResult.plate_number}
                placeholder="Belum terdeteksi"
                uppercase
                onCommit={(value) => applyEdit({ plate_number: value })}
              />
              <EditableTextField
                key={`model-${scanResult.bike_model ?? ""}`}
                label="Model Motor"
                value={scanResult.bike_model}
                placeholder="Belum terdeteksi"
                onCommit={(value) => applyEdit({ bike_model: value })}
              />
              <ColorSelectField
                label="Warna Motor"
                value={scanResult.bike_color}
                emptyLabel="Belum terdeteksi"
                onChange={(value) => applyEdit({ bike_color: value })}
              />
              <ColorSelectField
                label="Warna Jaket"
                value={scanResult.jacket_color}
                emptyLabel="Tidak terlihat"
                onChange={(value) => applyEdit({ jacket_color: value })}
              />
            </div>
            <p className="text-[10px] text-[#AAA1B8]">
              ✏️ Hasil AI kurang tepat? Ketuk kolom di atas untuk mengubahnya,
              hasil foto langsung dicocokkan ulang.
            </p>

            {matchedEvents && matchedEvents.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[10px] font-bold text-[#AAA1B8]">
                  Event &amp; Tanggal:
                </span>
                {matchedEvents.map((ev) => (
                  <span
                    key={`${ev.location}-${ev.date}`}
                    className="rounded-full border border-[#7B4FE0]/40 bg-[#181520] px-2 py-0.5 text-[10px] font-bold text-[#D9CBFF]"
                  >
                    📍 {ev.location}
                    {ev.date ? ` • 📅 ${ev.date}` : ""} ({ev.count})
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {scanResult && afterResultSlot && (
        <div className="mt-3 border-t border-[#302A3A] pt-3">
          {afterResultSlot}
        </div>
      )}
    </div>
  );
}
