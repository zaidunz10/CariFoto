"use client";

import { useEffect, useRef, useState } from "react";
import { copyCanvas, drawWatermark, ensureWatermarkFont, type AnyCanvas } from "@/lib/wm-app/render";
import { decodePhoto, readPhotoDate } from "@/lib/wm-app/source";
import { formatExifDisplayDate, generateOutputFileName, parseExifHourAndTime } from "@/lib/wm-app/rules";
import type { WmSettings } from "@/lib/wm-app/settings";
import { FieldGroup, Notice, SecondaryButton, SliderField, SwitchField, TextField } from "./fields";

/** Foto biasa + RAW kamera (ekstensi, karena browser tidak mengenal tipe file RAW). */
const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,.cr2,.cr3,.nef,.nrw,.arw,.srf,.sr2,.raf,.dng,.orf,.rw2,.pef,.srw,.3fr,.iiq,.erf";

const percent = (v: number) => `${Math.round(v * 100)}%`;
const fine = (v: number) => `${(v * 100).toFixed(1)}%`;

interface SampleInfo {
  name: string;
  exifDate: string;
  hourFolder: string;
}

export default function WatermarkPanel({
  settings,
  onChange,
  logo,
  logoUrl,
  logoError,
  onPickLogo,
  onRemoveLogo,
  watermarkFont,
}: {
  settings: WmSettings;
  onChange: (patch: Partial<WmSettings>) => void;
  logo: ImageBitmap | null;
  logoUrl: string | null;
  logoError: string;
  onPickLogo: (file: File) => void;
  onRemoveLogo: () => void;
  watermarkFont: string;
}) {
  const previewRef = useRef<HTMLCanvasElement>(null);
  const sampleInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [sampleFile, setSampleFile] = useState<File | null>(null);
  const [sample, setSample] = useState<{ base: AnyCanvas; info: SampleInfo; file: File; resize: number } | null>(null);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const sampleError = sampleFile !== null && failedFile === sampleFile;
  const sampleLoading =
    sampleFile !== null && !sampleError && (sample?.file !== sampleFile || sample.resize !== settings.resizePercent);
  const sampleState: "idle" | "loading" | "error" = sampleError ? "error" : sampleLoading ? "loading" : "idle";

  // Baca foto contoh sekali per ukuran ekspor (memperkecil foto besar lumayan berat).
  useEffect(() => {
    if (!sampleFile) return;
    let cancelled = false;
    const resize = settings.resizePercent;
    (async () => {
      try {
        const raw = await readPhotoDate(sampleFile);
        const base = (await decodePhoto(sampleFile, resize)).canvas;
        if (cancelled) return;
        setSample({
          base,
          file: sampleFile,
          resize,
          info: {
            name: sampleFile.name,
            exifDate: formatExifDisplayDate(raw),
            hourFolder: parseExifHourAndTime(raw, sampleFile.lastModified).hourFolder,
          },
        });
      } catch {
        if (!cancelled) setFailedFile(sampleFile);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sampleFile, settings.resizePercent]);

  // Gambar ulang pratinjau setiap pengaturan berubah, dengan jeda singkat saat slider digeser.
  useEffect(() => {
    if (!sample) return;
    const handle = window.setTimeout(async () => {
      await ensureWatermarkFont(watermarkFont);
      const target = previewRef.current;
      if (!target) return;
      const work = copyCanvas(sample.base);
      const partName = settings.showPart
        ? `${sample.info.hourFolder} / part ${settings.startPartNumber}`
        : sample.info.hourFolder;
      drawWatermark(
        work,
        settings,
        logo,
        {
          fileName: generateOutputFileName(sample.info.name, settings.fileSuffix),
          partName,
          exifDate: settings.showTimestamp ? sample.info.exifDate : "",
        },
        watermarkFont,
      );
      target.width = work.width;
      target.height = work.height;
      target.getContext("2d")?.drawImage(work, 0, 0);
    }, 120);
    return () => window.clearTimeout(handle);
  }, [sample, settings, logo, watermarkFont]);

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,1fr)] lg:items-start">
      <div className="lg:sticky lg:top-4">
        <div className="overflow-hidden rounded-2xl bg-ink">
          {sample ? (
            <canvas
              ref={previewRef}
              aria-label="Pratinjau foto dengan watermark"
              className="block h-auto max-h-[70vh] w-full object-contain"
            />
          ) : (
            <div className="on-dark flex aspect-[3/2] flex-col items-center justify-center gap-4 px-6 text-center text-white">
              <p className="max-w-sm text-[16px] leading-relaxed text-white/90">
                {sampleState === "loading"
                  ? "Membaca foto contoh..."
                  : "Pilih satu foto dari kamera untuk melihat hasil watermark persis seperti hasil ekspor."}
              </p>
              {sampleState !== "loading" && (
                <button
                  type="button"
                  onClick={() => sampleInputRef.current?.click()}
                  className="min-h-12 rounded-[10px] bg-accent px-5 text-[15px] font-bold text-ink hover:bg-accent-strong"
                >
                  Pilih foto contoh
                </button>
              )}
            </div>
          )}
        </div>
        <input
          ref={sampleInputRef}
          type="file"
          accept={PHOTO_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) setSampleFile(file);
            event.target.value = "";
          }}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[14px] text-muted">
            {sample
              ? `${sample.base.width} x ${sample.base.height} px, ukuran sama dengan hasil ekspor.`
              : "Foto contoh hanya dibaca di komputer ini, tidak diunggah."}
          </p>
          {sample && (
            <button
              type="button"
              onClick={() => sampleInputRef.current?.click()}
              className="min-h-11 rounded-md px-1 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
            >
              Ganti foto contoh
            </button>
          )}
        </div>
        {sampleState === "error" && (
          <div className="mt-3">
            <Notice tone="error">Foto ini tidak bisa dibaca. Coba foto JPG atau RAW lain.</Notice>
          </div>
        )}
      </div>

      <div>
        <FieldGroup
          title="Logo"
          note="PNG transparan paling bagus. Logo disimpan di browser ini saja, jadi di komputer lain perlu dipilih lagi."
        >
          <div className="flex flex-wrap items-center gap-4">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoUrl}
                alt="Logo watermark yang dipakai"
                width={96}
                height={64}
                className="h-16 w-24 rounded-lg border border-line bg-[repeating-conic-gradient(#e5e7eb_0_25%,#fff_0_50%)] bg-[length:16px_16px] object-contain"
              />
            ) : (
              <span className="flex h-16 w-24 items-center justify-center rounded-lg border border-dashed border-field text-[13px] text-muted">
                Belum ada
              </span>
            )}
            <div className="flex flex-wrap gap-2">
              <SecondaryButton onClick={() => logoInputRef.current?.click()}>
                {logoUrl ? "Ganti logo" : "Pilih logo"}
              </SecondaryButton>
              {logoUrl && (
                <button
                  type="button"
                  onClick={onRemoveLogo}
                  className="min-h-12 rounded-md px-2 text-[15px] font-bold text-danger underline decoration-2 underline-offset-4"
                >
                  Hapus logo
                </button>
              )}
            </div>
          </div>
          <input
            ref={logoInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onPickLogo(file);
              event.target.value = "";
            }}
          />
          {logoError && <Notice tone="error">{logoError}</Notice>}
          {logoUrl ? (
            <>
              <SliderField label="Ukuran logo" value={settings.logoScale} min={0.05} max={1} step={0.01} format={percent} onChange={(v) => onChange({ logoScale: v })} />
              <SliderField label="Opasitas" value={settings.logoOpacity} min={0} max={1} step={0.01} format={percent} onChange={(v) => onChange({ logoOpacity: v })} />
              <SliderField label="Posisi logo kiri-kanan" value={settings.logoX} min={0} max={1} step={0.005} format={percent} onChange={(v) => onChange({ logoX: v })} />
              <SliderField label="Posisi logo atas-bawah" value={settings.logoY} min={0} max={1} step={0.005} format={percent} onChange={(v) => onChange({ logoY: v })} />
            </>
          ) : (
            <>
              <TextField
                label="Teks watermark"
                hint="Dipakai selama belum ada logo, di kiri bawah foto bersama nama file."
                value={settings.watermarkText}
                maxLength={60}
                onChange={(v) => onChange({ watermarkText: v })}
              />
              <SliderField label="Ukuran teks" value={settings.logoScale} min={0.05} max={1} step={0.01} format={percent} onChange={(v) => onChange({ logoScale: v })} />
              <SliderField label="Opasitas" value={settings.logoOpacity} min={0} max={1} step={0.01} format={percent} onChange={(v) => onChange({ logoOpacity: v })} />
            </>
          )}
        </FieldGroup>

        <FieldGroup title="Nama file dan waktu" note="Rider menyebut nomor foto dari teks ini, jadi sebaiknya tetap nyala.">
          <SwitchField label="Nama file" checked={settings.showFilename} onChange={(v) => onChange({ showFilename: v })} />
          <SwitchField label="Tanggal dan jam EXIF" checked={settings.showTimestamp} onChange={(v) => onChange({ showTimestamp: v })} />
          <SwitchField
            label="Jam dan part"
            hint="Menambah teks seperti 08.00 - 09.00 / part 1, dan membuat folder part."
            checked={settings.showPart}
            onChange={(v) => onChange({ showPart: v })}
          />
          {logoUrl && (
            <>
              <SliderField label="Ukuran teks" value={settings.infoSize} min={0.01} max={0.1} step={0.001} format={fine} onChange={(v) => onChange({ infoSize: v })} />
              <SliderField label="Posisi teks kiri-kanan" value={settings.infoX} min={0} max={1} step={0.005} format={percent} onChange={(v) => onChange({ infoX: v })} />
              <SliderField label="Posisi teks atas-bawah" value={settings.infoY} min={0} max={1} step={0.005} format={percent} onChange={(v) => onChange({ infoY: v })} />
            </>
          )}
        </FieldGroup>

        <FieldGroup title="Ukuran dan kualitas foto" note="Samakan dengan pengaturan di HP supaya hasilnya sama.">
          <SliderField label="Ukuran foto" value={settings.resizePercent} min={10} max={100} step={1} format={(v) => `${v}%`} onChange={(v) => onChange({ resizePercent: v })} />
          <SliderField label="Kualitas JPEG" value={settings.jpegQuality} min={10} max={100} step={1} format={(v) => `${v}`} onChange={(v) => onChange({ jpegQuality: v })} />
        </FieldGroup>
      </div>
    </div>
  );
}
