"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { AppSession } from "@/lib/wm-app/api";
import { fetchLocationSuggestions } from "@/lib/wm-app/api";
import { fetchDriveAccount, type DriveAccount } from "@/lib/wm-app/drive";
import {
  clearDriveAccount,
  loadDriveAccount,
  loadExportPrefs,
  saveDriveAccount,
  saveExportPrefs,
} from "@/lib/wm-app/export-prefs";
import { runExport, ExportStopError, type ExportProgress, type ExportResult } from "@/lib/wm-app/engine";
import { DriveAuthError, type DriveTokenManager } from "@/lib/wm-app/google";
import {
  canWriteToFolder,
  ensureWritePermission,
  FolderPickCancelled,
  loadLastPhotoFolder,
  photoFolderFromFileList,
  pickPhotoFolder,
  reopenPhotoFolder,
  type DirectoryHandle,
  type PhotoFolder,
} from "@/lib/wm-app/local-folder";
import { GeminiKeyPool, isKeyAvailable, type GeminiKey } from "@/lib/wm-app/gemini-keys";
import { ensureWatermarkFont } from "@/lib/wm-app/render";
import { localDateString, parseHuntingDate, sessionFolderName } from "@/lib/wm-app/rules";
import { activeRootFolder, activeSubFolders, type WmSettings } from "@/lib/wm-app/settings";
import { Notice, PrimaryButton, SecondaryButton, SwitchField, TextField } from "./fields";
import PhotoGrid from "./PhotoGrid";

const numberFormat = new Intl.NumberFormat("id-ID");

type WakeLockLike = { release: () => Promise<void> };

export default function ExportPanel({
  session,
  credits,
  settings,
  logo,
  watermarkFont,
  driveTokens,
  driveNeedsAuth,
  geminiKeys,
  onGeminiKeysChange,
  onOpenAiTab,
  onExportFinished,
  onLoginExpired,
}: {
  session: AppSession;
  credits: number | null;
  geminiKeys: GeminiKey[];
  onGeminiKeysChange: (keys: GeminiKey[]) => void;
  onOpenAiTab: () => void;
  settings: WmSettings;
  logo: ImageBitmap | null;
  watermarkFont: string;
  driveTokens: DriveTokenManager;
  driveNeedsAuth: boolean;
  onExportFinished: () => void;
  onLoginExpired: (message: string) => void;
}) {
  // Dirender hanya di browser (WmAppLoader), jadi kemampuan browser boleh dicek langsung.
  const [canPickFolder] = useState(() => canWriteToFolder());
  const fallbackInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [folder, setFolder] = useState<PhotoFolder | null>(null);
  const [folderState, setFolderState] = useState<{ loading: boolean; error: string }>({ loading: false, error: "" });
  // Pilihan yang diingat browser (lokasi terakhir, saklar AI, simpan ke folder komputer).
  const [initialPrefs] = useState(() => loadExportPrefs());
  const [location, setLocation] = useState(initialPrefs.location);
  const [huntingDate, setHuntingDate] = useState(() => localDateString());
  const [useAi, setUseAi] = useState(initialPrefs.useAi);
  const [saveLocal, setSaveLocal] = useState(initialPrefs.saveLocal);
  // Akun Drive yang terakhir terhubung: tetap dianggap terhubung, izinnya diperpanjang saat mulai ekspor.
  const [rememberedDrive] = useState(() => loadDriveAccount(session.email));
  const [driveEmail, setDriveEmail] = useState(rememberedDrive?.email ?? "");
  const [driveQuota, setDriveQuota] = useState<DriveAccount | null>(rememberedDrive);
  const [lastFolder, setLastFolder] = useState<{ name: string; handle: DirectoryHandle } | null>(null);
  const [locationSuggestions, setLocationSuggestions] = useState<string[] | null>(null);
  const [driveError, setDriveError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [stopError, setStopError] = useState("");
  const [formError, setFormError] = useState("");

  useEffect(() => {
    // <input webkitdirectory> untuk browser tanpa pemilih folder (atribut ini belum ada di tipe React).
    fallbackInputRef.current?.setAttribute("webkitdirectory", "");
  }, []);

  // Lokasi yang pernah dipakai di sesi CariFoto (sama dengan "Database Lokasi Hunting" di aplikasi).
  useEffect(() => {
    let cancelled = false;
    fetchLocationSuggestions()
      .then((list) => {
        if (!cancelled) setLocationSuggestions(list);
      })
      .catch(() => {
        if (!cancelled) setLocationSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    saveExportPrefs({ location, useAi, saveLocal });
  }, [location, useAi, saveLocal]);

  // Folder foto terakhir: langsung dibuka kalau browser masih memberi izin, kalau tidak tampil tombol "Buka lagi".
  useEffect(() => {
    let cancelled = false;
    loadLastPhotoFolder()
      .then(async (last) => {
        if (!last || cancelled) return;
        const reopened = await reopenPhotoFolder(last.handle, false).catch(() => null);
        if (cancelled) return;
        if (reopened) setFolder(reopened);
        else setLastFolder(last);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Sisa penyimpanan Drive diperbarui diam-diam kalau izin Drive masih berlaku.
  useEffect(() => {
    if (!rememberedDrive || !driveTokens.hasValidToken(10_000)) return;
    let cancelled = false;
    fetchDriveAccount(driveTokens.getToken)
      .then((account) => {
        if (cancelled || account.email !== session.email) return;
        setDriveQuota(account);
        saveDriveAccount({ ...account, checkedAt: Date.now() });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [rememberedDrive, driveTokens, session.email]);

  // Jangan sampai tab tertutup di tengah ekspor.
  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const freeMode = settings.aiMode === "free";
  const hasCredits = (credits ?? 0) > 0;
  const activeKeyCount = geminiKeys.filter(isKeyAvailable).length;
  const aiAvailable = freeMode ? activeKeyCount > 0 : hasCredits;
  const aiOn = useAi && aiAvailable;
  const canSaveLocal = folder?.kind === "handle";
  const validDate = parseHuntingDate(huntingDate);
  const drivePath = [
    activeRootFolder(settings),
    ...activeSubFolders(settings),
    sessionFolderName(validDate ?? huntingDate, location),
  ].join(" / ");

  async function choosePhotoFolder() {
    setFolderState({ loading: true, error: "" });
    try {
      const picked = await pickPhotoFolder();
      setFolder(picked);
      setLastFolder(null);
      setResult(null);
      setFolderState({ loading: false, error: "" });
    } catch (error) {
      setFolderState({
        loading: false,
        error: error instanceof FolderPickCancelled ? "" : error instanceof Error ? error.message : "Folder tidak bisa dibuka.",
      });
    }
  }

  async function reopenLastFolder() {
    if (!lastFolder) return;
    setFolderState({ loading: true, error: "" });
    try {
      const reopened = await reopenPhotoFolder(lastFolder.handle, true);
      if (reopened) {
        setFolder(reopened);
        setLastFolder(null);
        setFolderState({ loading: false, error: "" });
      } else {
        setFolderState({ loading: false, error: "Browser belum diizinkan membuka folder itu. Klik lagi lalu pilih Izinkan." });
      }
    } catch (error) {
      setLastFolder(null);
      setFolderState({ loading: false, error: error instanceof Error ? error.message : "Folder tidak bisa dibuka." });
    }
  }

  function disconnectDrive() {
    driveTokens.forget();
    clearDriveAccount();
    setDriveEmail("");
    setDriveQuota(null);
  }

  async function connectDrive() {
    setConnecting(true);
    setDriveError("");
    try {
      await driveTokens.requestFromClick();
      const account = await fetchDriveAccount(driveTokens.getToken);
      if (account.email && account.email !== session.email) {
        driveTokens.revoke();
        setDriveEmail("");
        setDriveQuota(null);
        setDriveError(
          `Izin Drive diberikan dari akun ${account.email}, padahal login memakai ${session.email}. Pilih akun yang sama.`,
        );
        return;
      }
      setDriveEmail(account.email || session.email);
      setDriveQuota(account);
      saveDriveAccount({ ...account, email: account.email || session.email, checkedAt: Date.now() });
    } catch (error) {
      setDriveError(error instanceof Error ? error.message : "Google Drive belum terhubung.");
    } finally {
      setConnecting(false);
    }
  }

  async function renewDrive() {
    setDriveError("");
    try {
      await driveTokens.requestFromClick();
    } catch (error) {
      setDriveError(error instanceof DriveAuthError ? error.message : "Izin Google Drive belum diperpanjang.");
    }
  }

  async function startExport() {
    setFormError("");
    setStopError("");
    if (!folder || folder.photos.length === 0) {
      setFormError("Pilih folder yang berisi foto dulu.");
      return;
    }
    if (!location.trim()) {
      setFormError("Isi lokasi hunting dulu, misalnya Ciwidey.");
      return;
    }
    if (!validDate) {
      setFormError("Tanggal hunting tidak valid (tidak boleh lewat dari hari ini).");
      return;
    }
    const keepLocal = saveLocal && folder.kind === "handle";
    if (keepLocal && !(await ensureWritePermission(folder))) {
      setFormError("Browser belum diizinkan menyimpan ke folder ini. Izinkan, atau matikan 'Simpan juga ke folder komputer'.");
      return;
    }
    if (!driveTokens.hasValidToken(10 * 60_000)) {
      if (!driveEmail) {
        setFormError("Hubungkan Google Drive dulu.");
        return;
      }
      // Akun sudah pernah terhubung: izin diperpanjang otomatis (jendela Google muncul sebentar).
      try {
        await driveTokens.requestFromClick();
      } catch (error) {
        setFormError(
          error instanceof DriveAuthError
            ? `${error.message} Klik Mulai lagi, atau hubungkan ulang Google Drive.`
            : "Izin Google Drive belum diperpanjang. Klik Mulai lagi.",
        );
        return;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setResult(null);
    setProgress(null);
    let wakeLock: WakeLockLike | null = null;
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockLike> } };
      wakeLock = (await nav.wakeLock?.request("screen").catch(() => null)) ?? null;
      await ensureWatermarkFont(watermarkFont);
      const finished = await runExport({
        session,
        settings,
        logo,
        fontFamily: watermarkFont,
        folder,
        saveLocal: keepLocal,
        huntingDate: validDate,
        location: location.trim(),
        useAi: aiOn,
        credits: credits ?? 0,
        // Tanda "Limit 429" ikut tersimpan, supaya terlihat di tab Kredit AI.
        geminiPool: freeMode ? new GeminiKeyPool(geminiKeys, onGeminiKeysChange) : null,
        getDriveToken: driveTokens.getToken,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setResult(finished);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Ekspor berhenti.";
      if (error instanceof ExportStopError && message.startsWith("Login kedaluwarsa")) onLoginExpired(message);
      setStopError(message);
    } finally {
      await wakeLock?.release().catch(() => undefined);
      abortRef.current = null;
      setRunning(false);
      onExportFinished();
      // Sisa penyimpanan Drive setelah unggah (tanpa membuka jendela izin kalau token sudah habis).
      if (driveTokens.hasValidToken(10_000)) {
        fetchDriveAccount(driveTokens.getToken)
          .then(setDriveQuota)
          .catch(() => undefined);
      }
    }
  }

  function stopExport() {
    abortRef.current?.abort();
    driveTokens.cancelWaiting();
  }

  const percentDone = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  const driveConnected = Boolean(driveEmail) && !driveNeedsAuth;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Kiri: yang harus diisi sebelum ekspor, berurutan. */}
      <div className="space-y-8">
        <section aria-labelledby="step-folder">
          <StepTitle id="step-folder" number={1} title="Folder foto" />
          <p className="mt-1 text-[14px] text-muted">
            Folder berisi foto dari kamera: JPG, PNG, WEBP, atau RAW (CR2, CR3, NEF, ARW, RAF, DNG, dan lainnya).
            Subfolder di dalamnya tidak ikut dibaca.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {canPickFolder ? (
              <SecondaryButton onClick={choosePhotoFolder} disabled={running || folderState.loading}>
                {folderState.loading ? "Membaca folder..." : folder ? "Ganti folder" : "Pilih folder foto"}
              </SecondaryButton>
            ) : (
              <label className="flex min-h-12 cursor-pointer items-center justify-center rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-[15px] font-bold text-ink hover:bg-paper focus-within:outline focus-within:outline-2 focus-within:outline-ink">
                {folder ? "Ganti folder" : "Pilih folder foto"}
                <input
                  ref={fallbackInputRef}
                  type="file"
                  multiple
                  className="sr-only"
                  disabled={running}
                  onChange={(event) => {
                    const picked = photoFolderFromFileList(event.target.files);
                    setFolder(picked);
                    setResult(null);
                    setFolderState({ loading: false, error: picked ? "" : "Folder kosong." });
                  }}
                />
              </label>
            )}
            {!folder && lastFolder && (
              <SecondaryButton onClick={reopenLastFolder} disabled={running || folderState.loading}>
                Buka lagi folder &quot;{lastFolder.name}&quot;
              </SecondaryButton>
            )}
            {folder && (
              <p className="text-[15px] text-ink">
                <span className="font-bold">{folder.name}</span>: {numberFormat.format(folder.photos.length)} foto
                {folder.rawCount > 0 ? ` (${numberFormat.format(folder.rawCount)} RAW)` : ""}
              </p>
            )}
          </div>
          {folder && folder.photos.length > 0 && <PhotoGrid key={folder.name} photos={folder.photos} />}
          {folderState.error && (
            <div className="mt-3">
              <Notice tone="error">{folderState.error}</Notice>
            </div>
          )}
          {folder && folder.photos.length === 0 && (
            <div className="mt-3">
              <Notice tone="warn">Tidak ada foto (JPG, PNG, WEBP, atau RAW) langsung di folder ini.</Notice>
            </div>
          )}
          {folder && folder.rawCount > 0 && (
            <p className="mt-3 text-[14px] leading-relaxed text-muted">
              RAW otomatis diubah ke JPG memakai gambar JPEG yang disimpan kamera di dalam file RAW, jadi warnanya
              sama dengan JPG kamera. Nama hasilnya .jpg, misalnya IMG_0001.CR2 menjadi IMG_0001.jpg.
            </p>
          )}
          {folder && folder.rawTwinsSkipped > 0 && (
            <p className="mt-2 text-[14px] leading-relaxed text-muted">
              {numberFormat.format(folder.rawTwinsSkipped)} file RAW dilewati karena sudah ada JPG bernama sama (kamera
              RAW+JPG), supaya fotonya tidak dobel.
            </p>
          )}
          {!canPickFolder && (
            <div className="mt-3">
              <Notice tone="info">
                Browser ini hanya bisa membaca folder, jadi hasil langsung diunggah ke Google Drive tanpa disimpan di komputer.
                Pakai Chrome atau Edge supaya hasil juga tersimpan di folder.
              </Notice>
            </div>
          )}
        </section>

        <section aria-labelledby="step-session" className="space-y-4">
          <StepTitle id="step-session" number={2} title="Sesi hunting" />
          <LocationField value={location} suggestions={locationSuggestions} disabled={running} onChange={setLocation} />
          <TextField label="Tanggal hunting" type="date" value={huntingDate} max={localDateString()} required onChange={setHuntingDate} />
          <p className="rounded-xl bg-white px-4 py-3 text-[14px] leading-relaxed text-ink-3 ring-1 ring-line">
            Masuk ke Google Drive: <span className="break-words font-semibold">{drivePath}</span>
          </p>
          <SwitchField
            label="Scan motor dengan AI"
            hint={
              freeMode
                ? activeKeyCount > 0
                  ? `Mode Gratis: memakai ${numberFormat.format(activeKeyCount)} API key Gemini milikmu, tidak memotong kredit.`
                  : "Mode Gratis: belum ada API key Gemini yang aktif, foto diunggah tanpa tag AI."
                : hasCredits
                  ? `API Berbayar: kredit terpotong 1 per foto yang berhasil dikenali. Sisa ${numberFormat.format(credits ?? 0)} kredit.`
                  : credits === null
                    ? "Membaca sisa kredit..."
                    : "Kredit AI habis, foto tetap diunggah tanpa tag AI."
            }
            checked={aiOn}
            disabled={running || !aiAvailable}
            onChange={setUseAi}
          />
          <button
            type="button"
            onClick={onOpenAiTab}
            className="min-h-11 rounded-md px-1 text-left text-[14px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
          >
            {freeMode ? "Atur API key atau pindah ke API Berbayar" : "Pindah ke Mode Gratis (API key Gemini sendiri)"}
          </button>
          {!freeMode && credits === 0 && (
            <p className="text-[14px] text-muted">
              Isi kredit di{" "}
              <Link href="/topup" className="font-bold text-ink underline decoration-2 underline-offset-4">
                halaman Top Up
              </Link>
              .
            </p>
          )}
          {canSaveLocal && (
            <SwitchField
              label="Simpan juga ke folder komputer"
              hint="Hasil watermark disimpan di dalam folder foto, urutan foldernya sama dengan di Drive."
              checked={saveLocal}
              disabled={running}
              onChange={setSaveLocal}
            />
          )}
        </section>

        <section aria-labelledby="step-drive">
          <StepTitle id="step-drive" number={3} title="Google Drive" />
          {driveConnected ? (
            <>
              <p className="mt-2 text-[15px] text-ink">
                Terhubung sebagai <span className="font-bold">{driveEmail}</span>.
              </p>
              {!driveTokens.hasValidToken(10 * 60_000) && (
                <p className="mt-1 text-[14px] text-muted">
                  Izin Drive diperpanjang otomatis saat kamu klik Mulai (jendela Google muncul sebentar).
                </p>
              )}
              {driveQuota && <DriveStorage quota={driveQuota} />}
              <button
                type="button"
                onClick={disconnectDrive}
                disabled={running}
                className="mt-2 min-h-11 rounded-md px-1 text-[14px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3 disabled:opacity-50"
              >
                Putuskan atau ganti akun Drive
              </button>
            </>
          ) : (
            <>
              <p className="mt-1 text-[14px] text-muted">
                Izin yang sama dengan aplikasi HP: hanya folder dan foto yang dibuat Watermark Pro.
              </p>
              <div className="mt-4">
                <SecondaryButton onClick={connectDrive} disabled={connecting || running}>
                  {connecting ? "Menunggu izin Google..." : "Hubungkan Google Drive"}
                </SecondaryButton>
              </div>
            </>
          )}
          {driveError && (
            <div className="mt-3">
              <Notice tone="error">{driveError}</Notice>
            </div>
          )}
        </section>

        {formError && <Notice tone="error">{formError}</Notice>}
        <PrimaryButton onClick={startExport} disabled={running || !folder || folder.photos.length === 0} className="w-full">
          {running ? "Ekspor sedang berjalan" : "Mulai ekspor dan upload"}
        </PrimaryButton>
      </div>

      {/* Kanan: jalannya ekspor dan hasilnya. */}
      <div aria-live="polite" className="lg:border-l lg:border-line lg:pl-10">
        {driveNeedsAuth && running && (
          <div className="mb-5 space-y-3 rounded-2xl bg-amber-50 p-4 text-amber-900">
            <p className="text-[15px] font-semibold">
              Izin Google Drive habis (berlaku sekitar 1 jam). Ekspor menunggu, tidak ada foto yang hilang.
            </p>
            <PrimaryButton onClick={renewDrive} className="w-full">
              Perpanjang izin Google Drive
            </PrimaryButton>
          </div>
        )}

        {!progress && !result && !stopError && (
          <div className="rounded-2xl border border-dashed border-field px-6 py-10 text-center">
            <p className="text-[16px] font-semibold text-ink">Belum ada ekspor</p>
            <p className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-muted">
              Jalannya ekspor tampil di sini. Biarkan tab ini terbuka sampai selesai; foto yang sudah masuk Drive
              tidak diunggah dua kali kalau ekspor diulang.
            </p>
          </div>
        )}

        {progress && (running || result) && (
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-[18px] font-extrabold text-ink">{running ? "Sedang berjalan" : result?.cancelled ? "Dihentikan" : "Selesai"}</h2>
              <span className="text-[15px] font-bold tabular-nums text-ink">{percentDone}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Kemajuan ekspor"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
              className="mt-3 h-3 overflow-hidden rounded-full bg-ink/10"
            >
              <div className="h-full rounded-full bg-ink transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${percentDone}%` }} />
            </div>
            <p className="mt-3 text-[14px] text-muted">
              {progress.message}
              {progress.totalBatches > 0 && progress.stage === "photos"
                ? ` (bagian ${progress.batchIndex} dari ${progress.totalBatches})`
                : ""}
            </p>
            {running && progress.currentFile && (
              <p className="mt-1 truncate text-[14px] font-semibold text-ink-3">{progress.currentFile}</p>
            )}
            <dl className="mt-5 divide-y divide-line border-y border-line text-[15px]">
              <Row label="Selesai ditangani" value={`${numberFormat.format(progress.done)} dari ${numberFormat.format(progress.total)}`} />
              <Row label="Diunggah ke Drive" value={numberFormat.format(progress.uploaded)} />
              <Row label="Sudah ada di Drive (dilewati)" value={numberFormat.format(progress.alreadyOnDrive)} />
              {aiOn && <Row label="Dikenali AI" value={numberFormat.format(progress.aiTagged)} />}
              {aiOn && (
                <Row
                  label={freeMode ? "Tidak dikenali AI" : "Tidak dikenali AI (tidak memotong kredit)"}
                  value={numberFormat.format(progress.aiUntagged)}
                />
              )}
              {aiOn && !freeMode && <Row label="Kredit terpakai" value={numberFormat.format(progress.creditsUsed)} />}
              {progress.failed > 0 && <Row label="Gagal" value={numberFormat.format(progress.failed)} danger />}
            </dl>
            {running && (
              <SecondaryButton onClick={stopExport} className="mt-5 w-full">
                Hentikan ekspor
              </SecondaryButton>
            )}
          </div>
        )}

        {stopError && (
          <div className="mt-5">
            <Notice tone="error">{stopError}</Notice>
          </div>
        )}

        {result && !running && <ResultSummary result={result} />}
      </div>
    </div>
  );
}

const gbFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const toGb = (bytes: number) => gbFormat.format(bytes / 1024 ** 3);

/** Penyimpanan Google Drive (kuota akun Google: Drive, Gmail, dan Foto). */
function DriveStorage({ quota }: { quota: DriveAccount }) {
  if (quota.limit === null) {
    return <p className="mt-2 text-[14px] text-muted">Penyimpanan terpakai {toGb(quota.usage)} GB (tanpa batas).</p>;
  }
  const free = Math.max(0, quota.limit - quota.usage);
  const percent = Math.min(100, Math.round((quota.usage / quota.limit) * 100));
  const almostFull = percent >= 90 || free < 1024 ** 3;
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between gap-3 text-[14px]">
        <span className="text-muted">Penyimpanan Google Drive</span>
        <span className={`font-bold tabular-nums ${almostFull ? "text-danger" : "text-ink"}`}>
          {toGb(quota.usage)} dari {toGb(quota.limit)} GB
        </span>
      </div>
      <div
        role="meter"
        aria-label="Penyimpanan Google Drive terpakai"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-ink/10"
      >
        <div className={`h-full rounded-full ${almostFull ? "bg-danger" : "bg-ink"}`} style={{ width: `${percent}%` }} />
      </div>
      <p className={`mt-2 text-[14px] ${almostFull ? "font-semibold text-danger" : "text-muted"}`}>
        Sisa {toGb(free)} GB
        {almostFull ? ". Hampir penuh: kosongkan Drive dulu supaya unggahan tidak berhenti di tengah." : "."}
      </p>
    </div>
  );
}

/** Lokasi hunting: ketik bebas, atau pilih lokasi yang pernah dipakai (sama dengan aplikasi). */
function LocationField({
  value,
  suggestions,
  disabled,
  onChange,
}: {
  value: string;
  suggestions: string[] | null;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const query = value.trim().toLowerCase();
  const matches = (suggestions ?? []).filter((item) => item.toLowerCase().includes(query)).slice(0, 6);
  return (
    <div>
      <TextField label="Lokasi atau acara" placeholder="Ciwidey" value={value} maxLength={60} required onChange={onChange} />
      <div className="mt-3">
        <p id="lokasi-saran" className="text-[13.5px] font-semibold text-muted">
          Lokasi yang pernah dipakai
        </p>
        {suggestions === null ? (
          <p className="mt-2 text-[14px] text-muted">Memuat daftar lokasi...</p>
        ) : matches.length === 0 ? (
          <p className="mt-2 text-[14px] text-muted">
            {suggestions.length === 0 ? "Belum ada daftar lokasi." : "Lokasi tidak ada di daftar, nama yang diketik akan dipakai."}
          </p>
        ) : (
          <ul aria-labelledby="lokasi-saran" className="mt-2 flex flex-wrap gap-2">
            {matches.map((item) => {
              const selected = item.toLowerCase() === query;
              return (
                <li key={item}>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={() => onChange(item)}
                    className={`min-h-11 rounded-[10px] border-[1.5px] px-3.5 text-[15px] font-semibold transition-colors motion-reduce:transition-none disabled:opacity-50 ${
                      selected ? "border-ink bg-ink text-white" : "border-line bg-white text-ink hover:border-ink"
                    }`}
                  >
                    {item}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function StepTitle({ id, number, title }: { id: string; number: number; title: string }) {
  return (
    <h2 id={id} className="flex items-center gap-3 text-[19px] font-extrabold text-ink">
      <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-[15px] text-accent">
        {number}
      </span>
      {title}
    </h2>
  );
}

function Row({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className={`font-bold tabular-nums ${danger ? "text-danger" : "text-ink"}`}>{value}</dd>
    </div>
  );
}

function ResultSummary({ result }: { result: ExportResult }) {
  return (
    <div className="mt-6 space-y-4">
      {result.cancelled ? (
        <Notice tone="warn">
          Ekspor dihentikan. Jalankan lagi dengan folder dan tanggal yang sama untuk melanjutkan; foto yang sudah masuk
          Drive dilewati.
        </Notice>
      ) : (
        <Notice tone={result.failed > 0 ? "warn" : "success"}>
          {numberFormat.format(result.uploaded)} foto diunggah ke Google Drive
          {result.alreadyOnDrive > 0 ? `, ${numberFormat.format(result.alreadyOnDrive)} sudah ada sebelumnya` : ""}.
          {result.failed > 0 ? ` ${numberFormat.format(result.failed)} foto gagal, daftarnya di bawah.` : ""}
        </Notice>
      )}
      {result.aiStoppedNoKeys && (
        <Notice tone="warn">
          Semua API key Gemini kena batas kuota harian di tengah ekspor. Sisa foto tetap diunggah, tapi tanpa tag AI.
          Tambah key lain atau pakai API Berbayar di tab Kredit AI.
        </Notice>
      )}
      {result.aiStoppedNoCredits && (
        <Notice tone="warn">
          Kredit AI habis di tengah ekspor. Sisa foto tetap diunggah, tapi tanpa tag AI.{" "}
          <Link href="/topup" className="font-bold underline decoration-2 underline-offset-4">
            Isi kredit
          </Link>
        </Notice>
      )}
      {result.rawSmallPreviews > 0 && (
        <Notice tone="warn">
          {numberFormat.format(result.rawSmallPreviews)} file RAW hanya menyimpan gambar JPEG kecil (di bawah 2000 px),
          jadi hasilnya lebih kecil dari ukuran RAW aslinya. Untuk kamera ini, memotret RAW+JPG memberi hasil terbaik.
        </Notice>
      )}
      {result.localSaveFailed && (
        <Notice tone="warn">Sebagian hasil tidak bisa disimpan ke folder komputer. Foto di Google Drive tidak terpengaruh.</Notice>
      )}
      <div className="flex flex-wrap gap-3">
        {result.sessionId > 0 && (
          <Link
            href={`/session/${result.sessionId}`}
            target="_blank"
            rel="noopener"
            className="flex min-h-12 items-center rounded-[10px] bg-ink px-5 text-[15px] font-bold text-white hover:bg-ink-2"
          >
            Lihat sesi di CariFoto
          </Link>
        )}
        {result.driveLink && (
          <a
            href={result.driveLink}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 items-center rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-[15px] font-bold text-ink hover:bg-paper"
          >
            Buka folder Google Drive
          </a>
        )}
      </div>
      {result.failures.length > 0 && (
        <details className="rounded-xl bg-white px-4 py-3 ring-1 ring-line">
          <summary className="min-h-8 text-[15px] font-bold text-ink">Foto yang gagal ({result.failures.length})</summary>
          <ul className="mt-3 max-h-64 space-y-2 overflow-auto text-[14px]">
            {result.failures.map((failure, index) => (
              <li key={`${failure.name}-${index}`}>
                <span className="font-semibold text-ink">{failure.name}</span>
                <span className="text-muted">: {failure.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
