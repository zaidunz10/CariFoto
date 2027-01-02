"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import {
  fetchOwnedSessions,
  hideOwnedSession,
  isAppTokenError,
  restoreOwnedSession,
  type AppSession,
  type OwnedSession,
} from "@/lib/wm-app/api";
import type { RememberedDriveAccount } from "@/lib/wm-app/export-prefs";
import { photographerPath } from "@/lib/photographers";
import { Notice, PrimaryButton } from "./fields";

const numberFormat = new Intl.NumberFormat("id-ID");
const dateFormat = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const RESTORE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function formatSessionDate(raw: string | null): string {
  if (!raw) return "Tanpa tanggal";
  const date = new Date(`${raw.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? raw : dateFormat.format(date);
}

/** Sisa hari sesi terhapus masih bisa dikembalikan (sama dengan aplikasi: 30 hari). */
function restoreDaysLeft(deletedAt: string | null): number {
  const time = Date.parse(deletedAt ?? "");
  if (Number.isNaN(time)) return 0;
  return Math.max(0, RESTORE_DAYS - Math.floor((Date.now() - time) / DAY_MS));
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Ringkasan akun dan daftar sesi, sama dengan menu Sesi di aplikasi. */
export default function DashboardPanel({
  session,
  credits,
  instagram,
  driveAccount,
  refreshKey,
  onStartExport,
  onLoginExpired,
}: {
  session: AppSession;
  credits: number | null;
  instagram: string;
  driveAccount: RememberedDriveAccount | null;
  /** Berubah setiap ekspor selesai, supaya daftar sesi dimuat ulang. */
  refreshKey: number;
  onStartExport: () => void;
  onLoginExpired: (message: string) => void;
}) {
  const [sessions, setSessions] = useState<OwnedSession[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmHide, setConfirmHide] = useState<OwnedSession | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [hiddenPhotos, setHiddenPhotos] = useState<
    Array<{ drive_file_id: string; session_id: number | null; file_name: string | null; hidden_at: string }>
  >([]);

  // Foto di sesi ini yang disembunyikan admin karena permintaan rider.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/my-hidden-photos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appToken: session.token }),
      cache: "no-store",
    })
      .then((response) => (response.ok ? response.json() : { hidden: [] }))
      .then((json: { hidden?: unknown }) => {
        if (!cancelled) setHiddenPhotos(Array.isArray(json.hidden) ? json.hidden : []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [session, refreshKey]);

  useEffect(() => {
    let cancelled = false;
    fetchOwnedSessions(session)
      .then((list) => {
        if (cancelled) return;
        setSessions(list);
        setLoadError("");
      })
      .catch((error) => {
        if (cancelled) return;
        if (isAppTokenError(error)) onLoginExpired("Login sudah kedaluwarsa. Login lagi untuk melanjutkan.");
        else setLoadError(error instanceof Error ? error.message : "Daftar sesi belum bisa dimuat.");
      });
    return () => {
      cancelled = true;
    };
  }, [session, refreshKey, reloadTick, onLoginExpired]);

  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  const active = (sessions ?? [])
    .filter((s) => !s.deleted_at)
    .sort((a, b) => (b.session_date ?? "").localeCompare(a.session_date ?? "") || b.id - a.id);
  const deleted = (sessions ?? []).filter((s) => s.deleted_at && restoreDaysLeft(s.deleted_at) > 0);
  const totalPhotos = active.reduce((sum, s) => sum + (Number(s.total_photos) || 0), 0);
  const studioSource = instagram.trim() || active.find((s) => s.instagram_link?.trim())?.instagram_link || "";
  const studioPath = photographerPath(studioSource);
  const studioUrl = studioPath ? `${window.location.origin}${studioPath}` : "";

  async function hideSession(target: OwnedSession) {
    setConfirmHide(null);
    setBusyId(target.id);
    setNotice("");
    try {
      await hideOwnedSession(session, target.id);
      setNotice(`Sesi ${target.location ?? ""} dipindah ke Sesi terhapus. Bisa dikembalikan dalam 30 hari.`);
      reload();
    } catch (error) {
      if (isAppTokenError(error)) onLoginExpired("Login sudah kedaluwarsa. Login lagi untuk melanjutkan.");
      else setNotice(error instanceof Error ? error.message : "Sesi belum bisa dihapus.");
    } finally {
      setBusyId(null);
    }
  }

  async function restoreSession(target: OwnedSession) {
    setBusyId(target.id);
    setNotice("");
    try {
      const ok = await restoreOwnedSession(session, target.id);
      setNotice(ok ? `Sesi ${target.location ?? ""} tampil lagi di CariFoto.` : "Sesi belum bisa dikembalikan, coba lagi.");
      reload();
    } catch (error) {
      if (isAppTokenError(error)) onLoginExpired("Login sudah kedaluwarsa. Login lagi untuk melanjutkan.");
      else setNotice("Sesi belum bisa dikembalikan, coba lagi.");
    } finally {
      setBusyId(null);
    }
  }

  async function copyLink(text: string, label: string) {
    setNotice((await copyText(text)) ? `${label} disalin.` : `Salin manual: ${text}`);
  }

  return (
    <div className="space-y-10">
      {/* Ringkasan: semuanya dari data akun ini. */}
      <section aria-labelledby="ringkasan">
        <h2 id="ringkasan" className="sr-only">
          Ringkasan
        </h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 border-y border-line py-5 sm:grid-cols-4">
          <Stat label="Sesi aktif" value={sessions ? numberFormat.format(active.length) : "..."} />
          <Stat label="Foto di sesi aktif" value={sessions ? numberFormat.format(totalPhotos) : "..."} />
          <Stat label="Kredit AI" value={credits === null ? "..." : numberFormat.format(credits)} />
          <Stat
            label="Google Drive"
            value={
              driveAccount?.limit
                ? `${Math.round((driveAccount.usage / driveAccount.limit) * 100)}% terpakai`
                : driveAccount
                  ? "Terhubung"
                  : "Belum terhubung"
            }
          />
        </dl>
        <PrimaryButton onClick={onStartExport} className="mt-5 w-full sm:w-auto">
          Ekspor foto baru
        </PrimaryButton>
      </section>

      {hiddenPhotos.length > 0 && (
        <section aria-labelledby="foto-disembunyikan" className="rounded-2xl border-[1.5px] border-danger/60 bg-white p-4 sm:p-5">
          <h2 id="foto-disembunyikan" className="text-[19px] font-extrabold text-ink">
            Foto yang disembunyikan karena permintaan rider ({numberFormat.format(hiddenPhotos.length)})
          </h2>
          <p className="mt-1 text-[15px] text-muted">
            Foto ini sudah tidak tampil di CariFoto. Hapus juga dari folder Google Drive-mu, supaya tidak bisa
            dibuka lewat link folder.
          </p>
          <ul className="mt-3 divide-y divide-line">
            {hiddenPhotos.map((photo) => {
              const owner = (sessions ?? []).find((s) => s.id === photo.session_id);
              return (
                <li key={photo.drive_file_id} className="py-2.5">
                  <p className="break-all text-base font-bold text-ink">{photo.file_name || photo.drive_file_id}</p>
                  {owner && (
                    <p className="text-sm text-muted">
                      {[owner.location, owner.session_date?.slice(0, 10)].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="studio">
        <h2 id="studio" className="text-[19px] font-extrabold text-ink">
          Tautan studio
        </h2>
        {studioUrl ? (
          <>
            <p className="mt-1 text-[14px] text-muted">Semua sesimu di satu halaman, untuk dibagikan ke rider.</p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span className="break-all rounded-xl bg-white px-4 py-3 text-[15px] font-semibold text-ink-3 ring-1 ring-line">
                {studioUrl}
              </span>
              <button
                type="button"
                onClick={() => copyLink(studioUrl, "Tautan studio")}
                className="min-h-11 rounded-md px-1 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
              >
                Salin tautan
              </button>
              <Link
                href={studioPath!}
                target="_blank"
                rel="noopener"
                className="inline-flex min-h-11 items-center rounded-md px-1 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
              >
                Buka
              </Link>
            </div>
          </>
        ) : (
          <p className="mt-1 text-[14px] text-muted">
            Isi link Instagram di tab Folder dan sesi, supaya tautan studio bisa dibuat.
          </p>
        )}
      </section>

      {notice && <Notice tone="info">{notice}</Notice>}

      <section aria-labelledby="sesi-aktif">
        <h2 id="sesi-aktif" className="text-[19px] font-extrabold text-ink">
          Sesi saya {sessions ? `(${numberFormat.format(active.length)})` : ""}
        </h2>
        {loadError ? (
          <div className="mt-3 space-y-3">
            <Notice tone="error">{loadError}</Notice>
            <button
              type="button"
              onClick={reload}
              className="min-h-11 rounded-md px-1 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4"
            >
              Coba lagi
            </button>
          </div>
        ) : sessions === null ? (
          <p className="mt-3 text-[15px] text-muted">Memuat daftar sesi...</p>
        ) : active.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed border-field px-6 py-8 text-center">
            <p className="text-[16px] font-semibold text-ink">Belum ada sesi</p>
            <p className="mt-1 text-[14px] text-muted">Ekspor foto pertamamu, sesinya muncul di sini.</p>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {active.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4">
                <div className="min-w-0">
                  <p className="truncate text-[16px] font-bold text-ink">{s.location || "Sesi Fotografer"}</p>
                  <p className="text-[14px] text-muted">
                    {formatSessionDate(s.session_date)}
                    {s.total_photos ? ` · ${numberFormat.format(Number(s.total_photos))} foto` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-x-3">
                  <Link
                    href={`/session/${s.id}`}
                    target="_blank"
                    rel="noopener"
                    className="inline-flex min-h-11 items-center rounded-md px-1 text-[14px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
                  >
                    Buka di CariFoto
                  </Link>
                  <button
                    type="button"
                    onClick={() => copyLink(`${window.location.origin}/session/${s.id}`, "Tautan sesi")}
                    className="min-h-11 rounded-md px-1 text-[14px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
                  >
                    Salin tautan
                  </button>
                  {s.drive_folder_id?.startsWith("https://") && (
                    <a
                      href={s.drive_folder_id}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center rounded-md px-1 text-[14px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
                    >
                      Folder Drive
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => setConfirmHide(s)}
                    className="min-h-11 rounded-md px-1 text-[14px] font-bold text-danger underline decoration-2 underline-offset-4 disabled:opacity-50"
                  >
                    {busyId === s.id ? "Menghapus..." : "Hapus"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {deleted.length > 0 && (
        <section aria-labelledby="sesi-terhapus">
          <h2 id="sesi-terhapus" className="text-[19px] font-extrabold text-ink">
            Sesi terhapus ({numberFormat.format(deleted.length)})
          </h2>
          <p className="mt-1 text-[14px] text-muted">Tidak tampil di CariFoto. Bisa dikembalikan selama 30 hari.</p>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {deleted.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <p className="truncate text-[16px] font-bold text-ink">{s.location || "Sesi Fotografer"}</p>
                  <p className="text-[14px] text-muted">
                    {formatSessionDate(s.session_date)} · sisa {restoreDaysLeft(s.deleted_at)} hari
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyId === s.id}
                  onClick={() => restoreSession(s)}
                  className="min-h-11 rounded-[10px] border-[1.5px] border-ink bg-white px-4 text-[14px] font-bold text-ink hover:bg-paper disabled:opacity-50"
                >
                  {busyId === s.id ? "Mengembalikan..." : "Kembalikan"}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ConfirmDialog
        open={confirmHide !== null}
        title="Hapus sesi ini?"
        description={`Sesi ${confirmHide?.location ?? ""} tidak tampil lagi di CariFoto. Bisa dikembalikan dalam 30 hari dari bagian Sesi terhapus. Foto di Google Drive tidak ikut terhapus.`}
        confirmLabel="Hapus sesi"
        cancelLabel="Batal"
        confirmVariant="danger"
        onConfirm={() => confirmHide && hideSession(confirmHide)}
        onClose={() => setConfirmHide(null)}
      />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[14px] text-muted">{label}</dt>
      <dd className="mt-1 text-[22px] font-extrabold tabular-nums text-ink">{value}</dd>
    </div>
  );
}
