"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { trackEvent } from "@/lib/analytics";
import { ColorSelect } from "@/components/MotorSearch";
import { CameraIcon, UploadIcon } from "@/components/ui/Icons";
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
  /** Tombol pindai dinonaktifkan dengan pesan ini, mis. saat lokasi & tanggal belum dipilih. */
  disabledReason?: string;
  idPrefix?: string;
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

const FIELD_INPUT =
  "min-h-12 w-full rounded-[10px] border-[1.5px] border-ink/80 bg-white px-3.5 py-2.5 text-base font-semibold text-ink placeholder:font-medium placeholder:text-muted";

/** Free-text field (plate, model): changes are applied on Enter or when the field loses focus. */
function EditableTextField({
  id,
  label,
  value,
  placeholder,
  uppercase = false,
  onCommit,
}: {
  id: string;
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
    <div>
      <label htmlFor={id} className="block text-sm font-bold text-ink">
        {label}
      </label>
      <input
        id={id}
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
        className={`${FIELD_INPUT} mt-1.5 ${uppercase ? "uppercase" : ""}`}
      />
    </div>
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
  disabledReason,
  idPrefix = "scan",
}: VehicleScanPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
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
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (cameraInputRef.current) cameraInputRef.current.value = "";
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
  const isBlocked = Boolean(disabledReason);

  const fileInputs = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => handleFileSelected(event.target.files?.[0])}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => handleFileSelected(event.target.files?.[0])}
      />
    </>
  );

  if (!scanResult) {
    return (
      <div className="space-y-5">
        {fileInputs}
        <div>
          <h3 className="text-[1.6rem] font-extrabold leading-tight tracking-tight text-ink">
            Ada foto motormu?
          </h3>
          <p className="mt-1 text-base text-muted">
            Pilih foto yang memperlihatkan motor dengan jelas.
          </p>
        </div>

        <div className="relative overflow-hidden rounded-2xl bg-ink">
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt="Foto motor yang kamu pilih"
              className={`aspect-[4/3] w-full object-contain ${isScanning ? "opacity-60" : ""}`}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src="/images/contoh-foto-motor.jpg"
              alt="Contoh foto: motor dan pengendara terlihat jelas dari samping depan"
              className="aspect-[4/3] w-full object-cover"
            />
          )}
          {isScanning && (
            <div
              role="status"
              className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-ink/55 text-white"
            >
              <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-white border-t-transparent" />
              <span className="text-base font-bold">Membaca ciri motor…</span>
            </div>
          )}
        </div>

        {scanError && (
          <p role="alert" className="rounded-xl border border-danger/30 bg-red-50 px-4 py-3 text-[15px] font-medium text-danger">
            {scanError}
          </p>
        )}
        {disabledReason && (
          <p className="rounded-xl bg-accent-soft px-4 py-3 text-[15px] font-medium text-ink">
            {disabledReason}
          </p>
        )}

        <div className="space-y-2">
          <button
            type="button"
            disabled={isScanning || isBlocked}
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] bg-accent px-5 text-lg font-bold text-ink transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            <UploadIcon className="h-6 w-6" />
            {isScanning ? "Memindai…" : "Pilih foto motor"}
          </button>
          <button
            type="button"
            disabled={isScanning || isBlocked}
            onClick={() => cameraInputRef.current?.click()}
            className="flex min-h-12 w-full items-center justify-center gap-3 rounded-[10px] text-base font-bold text-ink hover:bg-ink/5 disabled:cursor-not-allowed disabled:opacity-50 md:hidden"
          >
            <CameraIcon className="h-6 w-6" />
            Buka kamera
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {fileInputs}
      <div className="flex items-start gap-4">
        {previewUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="Foto motor yang dipindai"
            className="h-20 w-24 shrink-0 rounded-xl bg-ink object-contain"
          />
        )}
        <div className="min-w-0">
          <h3 className="text-xl font-extrabold tracking-tight text-ink">Ciri motor terbaca</h3>
          <p className="mt-1 text-[15px] text-muted" role="status">
            {isMatchingResults
              ? "Sedang mencocokkan foto…"
              : isScopePending
                ? "Pilih lokasi dan tanggal dulu untuk mencocokkan foto."
                : hasAnyDetectedField
                  ? `${matchedCount} foto cocok. Yang paling mirip tampil paling atas.`
                  : "Motor belum terbaca jelas. Isi cirinya sendiri atau coba foto yang lebih dekat."}
          </p>
          {scopeBadge && <p className="mt-1 text-sm font-semibold text-ink">{scopeBadge}</p>}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <EditableTextField
          key={`plate-${scanResult.plate_number ?? ""}`}
          id={`${idPrefix}-plat`}
          label="Plat nomor"
          value={scanResult.plate_number}
          placeholder="Belum terbaca"
          uppercase
          onCommit={(value) => applyEdit({ plate_number: value })}
        />
        <EditableTextField
          key={`model-${scanResult.bike_model ?? ""}`}
          id={`${idPrefix}-model`}
          label="Model motor"
          value={scanResult.bike_model}
          placeholder="Belum terbaca"
          onCommit={(value) => applyEdit({ bike_model: value })}
        />
        <ColorSelect
          id={`${idPrefix}-warna-motor`}
          label="Warna motor"
          compact
          value={scanResult.bike_color ?? ""}
          emptyLabel="Belum terbaca"
          extraOption={customColor(scanResult.bike_color)}
          onChange={(value) => applyEdit({ bike_color: value || null })}
        />
        <ColorSelect
          id={`${idPrefix}-warna-jaket`}
          label="Warna jaket"
          compact
          value={scanResult.jacket_color ?? ""}
          emptyLabel="Tidak terlihat"
          extraOption={customColor(scanResult.jacket_color)}
          onChange={(value) => applyEdit({ jacket_color: value || null })}
        />
      </div>
      <p className="text-sm text-muted">
        Ada yang kurang tepat? Ubah kolomnya, foto langsung dicocokkan ulang.
      </p>

      {matchedEvents && matchedEvents.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {matchedEvents.map((ev) => (
            <li
              key={`${ev.location}-${ev.date}`}
              className="rounded-full border border-line bg-paper px-3 py-1 text-sm font-semibold text-ink"
            >
              {ev.location}
              {ev.date ? ` · ${ev.date}` : ""} ({ev.count})
            </li>
          ))}
        </ul>
      )}

      {scanError && (
        <p role="alert" className="rounded-xl border border-danger/30 bg-red-50 px-4 py-3 text-[15px] font-medium text-danger">
          {scanError}
        </p>
      )}

      {afterResultSlot && <div className="border-t border-line pt-5">{afterResultSlot}</div>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={isScanning}
          onClick={() => fileInputRef.current?.click()}
          className="flex min-h-12 items-center gap-2 rounded-[10px] border-[1.5px] border-ink px-4 text-base font-bold text-ink hover:bg-ink/5 disabled:opacity-50"
        >
          <UploadIcon className="h-5 w-5" />
          {isScanning ? "Memindai…" : "Pakai foto lain"}
        </button>
        {!isScanning && (
          <button
            type="button"
            onClick={handleReset}
            className="min-h-12 rounded-[10px] px-4 text-base font-bold text-muted underline decoration-2 underline-offset-4 hover:text-ink"
          >
            Hapus hasil
          </button>
        )}
      </div>
    </div>
  );
}

function customColor(value: string | null): string | null {
  if (!value) return null;
  return (ALLOWED_VEHICLE_COLORS as readonly string[]).includes(value) ? null : value;
}
