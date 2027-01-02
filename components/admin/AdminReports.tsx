"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { reportReasonLabel } from "@/lib/photo-reports";
import { sessionPhotoPath } from "@/lib/photo-share";
import { formatSessionShortDate, normalizeWhatsAppNumber } from "@/lib/whatsapp";
import {
  clearAppSession,
  exchangeGoogleIdToken,
  loadAppSession,
  saveAppSession,
  type AppSession,
} from "@/lib/wm-app/api";
import { renderGoogleSignInButton } from "@/lib/wm-app/google";

type Tab = "pending" | "handled" | "hidden";

interface SessionInfo {
  location: string | null;
  session_date: string | null;
  instagram_link: string | null;
  whatsapp_number?: string | null;
}

interface Report {
  id: number;
  session_id: number;
  drive_file_id: string;
  file_name: string | null;
  reason: string;
  note: string | null;
  contact: string | null;
  status: string;
  created_at: string;
  handled_at: string | null;
}

interface HiddenPhoto {
  drive_file_id: string;
  session_id: number | null;
  file_name: string | null;
  hidden_at: string;
}

class AdminError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function adminCall<T>(session: AppSession, body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/admin/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, appToken: session.token }),
      cache: "no-store",
    });
  } catch {
    throw new AdminError("Tidak tersambung ke server. Cek koneksi internet, lalu coba lagi.", 0);
  }
  const json = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new AdminError(json.error || `Server menolak (kode ${response.status}).`, response.status);
  return json;
}

function formatTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function sessionLabel(info: SessionInfo | undefined): string {
  if (!info) return "Sesi tidak ditemukan";
  const handle = info.instagram_link?.replace(/^@+/, "").trim();
  return [info.location, formatSessionShortDate(info.session_date), handle ? `@${handle}` : ""]
    .filter(Boolean)
    .join(" · ");
}

/** Pesan WhatsApp ke fotografer: minta file yang disembunyikan ikut dihapus dari Drive-nya. */
function PhotographerWhatsApp({ info, fileName }: { info: SessionInfo | undefined; fileName: string | null }) {
  const number = normalizeWhatsAppNumber(info?.whatsapp_number ?? "");
  if (!number) return null;
  const text = `Halo, foto ${fileName || ""} di sesi ${info?.location || ""} ${formatSessionShortDate(info?.session_date)} sudah kami sembunyikan dari CariFotoku karena permintaan orang di foto itu. Mohon hapus juga dari folder Google Drive-mu. Terima kasih.`;
  return (
    <a
      href={`https://wa.me/${number}?text=${encodeURIComponent(text.replace(/\s+/g, " ").trim())}`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center text-[15px] font-bold underline decoration-2 underline-offset-4"
    >
      Kabari fotografer lewat WhatsApp
    </a>
  );
}

function Thumb({ fileId, name }: { fileId: string; name: string | null }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://lh3.googleusercontent.com/d/${fileId}=w300`}
      alt={name || "Foto yang dilaporkan"}
      width={112}
      height={84}
      loading="lazy"
      referrerPolicy="no-referrer"
      className="h-[84px] w-[112px] shrink-0 rounded-lg bg-ink/10 object-cover"
    />
  );
}

export default function AdminReports({ googleClientId }: { googleClientId: string }) {
  const [session, setSession] = useState<AppSession | null>(() => loadAppSession());
  const [loginError, setLoginError] = useState("");
  const [tab, setTab] = useState<Tab>("pending");
  const [state, setState] = useState<{
    key: string;
    reports: Report[];
    hidden: HiddenPhoto[];
    sessions: Record<number, SessionInfo>;
    error: string | null;
    forbidden: boolean;
  }>({ key: "", reports: [], hidden: [], sessions: {}, error: null, forbidden: false });
  const [reloadCount, setReloadCount] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<
    | { kind: "hide"; report: Report }
    | { kind: "restore"; photo: HiddenPhoto }
    | null
  >(null);
  const [notice, setNotice] = useState("");
  const buttonRef = useRef<HTMLDivElement | null>(null);

  const loadKey = session ? `${tab}:${reloadCount}` : "";
  const loading = Boolean(session) && state.key !== loadKey;

  const logout = useCallback(() => {
    clearAppSession();
    setSession(null);
  }, []);

  // Tombol login Google (kalau belum login).
  useEffect(() => {
    if (session || !buttonRef.current) return;
    if (!googleClientId) return;
    renderGoogleSignInButton(buttonRef.current, googleClientId, async (idToken) => {
      try {
        const next = await exchangeGoogleIdToken(idToken);
        saveAppSession(next);
        setLoginError("");
        setSession(next);
      } catch (error) {
        setLoginError(error instanceof Error ? error.message : "Login belum berhasil. Coba lagi.");
      }
    }).catch((error: unknown) => {
      setLoginError(error instanceof Error ? error.message : "Login Google tidak bisa dimuat.");
    });
  }, [session, googleClientId]);

  // Muat daftar sesuai tab.
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const key = `${tab}:${reloadCount}`;
    const request =
      tab === "hidden"
        ? adminCall<{ hidden: HiddenPhoto[]; sessions: Record<number, SessionInfo> }>(session, { action: "hidden-list" })
        : adminCall<{ reports: Report[]; sessions: Record<number, SessionInfo> }>(session, {
            action: "list",
            status: tab === "handled" ? "handled" : "pending",
          });
    request
      .then((data) => {
        if (cancelled) return;
        setState({
          key,
          reports: "reports" in data ? data.reports : [],
          hidden: "hidden" in data ? data.hidden : [],
          sessions: data.sessions || {},
          error: null,
          forbidden: false,
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof AdminError && error.status === 401) {
          logout();
          setLoginError("Login kedaluwarsa. Login lagi dengan Google.");
          return;
        }
        setState({
          key,
          reports: [],
          hidden: [],
          sessions: {},
          error: error instanceof Error ? error.message : "Daftar belum bisa dimuat.",
          forbidden: error instanceof AdminError && error.status === 403,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [session, tab, reloadCount, logout]);

  async function runAction(id: string, body: Record<string, unknown>, doneText: string) {
    if (!session) return;
    setBusyId(id);
    setNotice("");
    try {
      await adminCall(session, body);
      setNotice(doneText);
      setReloadCount((count) => count + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Aksi belum berhasil. Coba lagi.");
    } finally {
      setBusyId(null);
    }
  }

  if (!session) {
    return (
      <main className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col justify-center px-4 py-12 text-ink">
        <h1 className="text-3xl font-extrabold tracking-tight">Laporan foto</h1>
        <p className="mt-2 text-base text-muted">Khusus admin CariFotoku. Login dengan akun Google admin.</p>
        {googleClientId ? (
          <div ref={buttonRef} className="mt-6 min-h-12" />
        ) : (
          <p role="alert" className="mt-6 text-[15px] font-semibold text-danger">
            Login Google belum disetel di website (NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID kosong).
          </p>
        )}
        {loginError && (
          <p role="alert" className="mt-4 text-[15px] font-semibold text-danger">
            {loginError}
          </p>
        )}
      </main>
    );
  }

  const tabs: Array<[Tab, string]> = [
    ["pending", "Menunggu"],
    ["handled", "Sudah ditangani"],
    ["hidden", "Foto tersembunyi"],
  ];

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-24 pt-8 text-ink">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Laporan foto</h1>
          <p className="mt-1 text-[15px] text-muted">Masuk sebagai {session.email}</p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="min-h-11 rounded-md px-2 text-[15px] font-bold underline decoration-2 underline-offset-4"
        >
          Keluar
        </button>
      </div>

      <div role="tablist" aria-label="Jenis laporan" className="no-scrollbar mt-6 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key);
              setNotice("");
            }}
            className={`relative min-h-12 shrink-0 px-4 text-base ${
              tab === key ? "font-bold text-ink" : "font-medium text-muted hover:text-ink"
            }`}
          >
            {label}
            {tab === key && <span className="absolute inset-x-0 -bottom-px h-1 rounded-full bg-accent" />}
          </button>
        ))}
      </div>

      {notice && (
        <p role="status" className="mt-4 rounded-xl bg-accent-soft px-4 py-3 text-[15px] font-semibold">
          {notice}
        </p>
      )}

      {loading ? (
        <div role="status" className="flex flex-col items-center gap-3 py-16">
          <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
          <p className="text-base font-bold">Memuat…</p>
        </div>
      ) : state.error ? (
        <div role="alert" className="py-14 text-center">
          <p className="text-xl font-extrabold">{state.forbidden ? "Akun ini bukan admin" : "Daftar belum bisa dimuat"}</p>
          <p className="mt-1 text-[15px] text-muted">{state.error}</p>
          {state.forbidden ? (
            <button
              type="button"
              onClick={logout}
              className="mt-5 inline-flex min-h-12 items-center rounded-[10px] bg-accent px-6 text-base font-bold hover:bg-accent-strong"
            >
              Login dengan akun lain
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setReloadCount((count) => count + 1)}
              className="mt-5 inline-flex min-h-12 items-center rounded-[10px] bg-accent px-6 text-base font-bold hover:bg-accent-strong"
            >
              Coba lagi
            </button>
          )}
        </div>
      ) : tab === "hidden" ? (
        state.hidden.length === 0 ? (
          <p className="py-14 text-center text-lg font-bold">Belum ada foto yang disembunyikan.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {state.hidden.map((photo) => {
              const info = photo.session_id ? state.sessions[photo.session_id] : undefined;
              return (
                <li key={photo.drive_file_id} className="flex flex-wrap items-center gap-4 py-4">
                  <Thumb fileId={photo.drive_file_id} name={photo.file_name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-bold">{photo.file_name || photo.drive_file_id}</p>
                    <p className="truncate text-[15px] text-muted">{sessionLabel(info)}</p>
                    <p className="text-sm text-muted">Disembunyikan {formatTime(photo.hidden_at)}</p>
                    <PhotographerWhatsApp info={info} fileName={photo.file_name} />
                  </div>
                  <button
                    type="button"
                    disabled={busyId === photo.drive_file_id}
                    onClick={() => setConfirm({ kind: "restore", photo })}
                    className="min-h-12 rounded-[10px] border-[1.5px] border-ink bg-white px-4 text-base font-bold hover:bg-paper disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Tampilkan lagi
                  </button>
                </li>
              );
            })}
          </ul>
        )
      ) : state.reports.length === 0 ? (
        <p className="py-14 text-center text-lg font-bold">
          {tab === "pending" ? "Tidak ada laporan yang menunggu." : "Belum ada laporan yang ditangani."}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-line">
          {state.reports.map((report) => {
            const info = state.sessions[report.session_id];
            const busy = busyId === String(report.id);
            return (
              <li key={report.id} className="flex flex-wrap gap-4 py-5">
                <Thumb fileId={report.drive_file_id} name={report.file_name} />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-base font-bold">{reportReasonLabel(report.reason)}</p>
                  {report.note && <p className="break-words text-[15px]">&ldquo;{report.note}&rdquo;</p>}
                  <p className="truncate text-[15px] text-muted">
                    {report.file_name || report.drive_file_id} · {sessionLabel(info)}
                  </p>
                  {report.contact && <p className="break-words text-[15px]">Kontak pelapor: {report.contact}</p>}
                  <p className="text-sm text-muted">
                    Dilaporkan {formatTime(report.created_at)}
                    {report.status !== "pending" &&
                      ` · ${report.status === "hidden" ? "Disembunyikan" : "Ditolak"} ${formatTime(report.handled_at)}`}
                  </p>
                  <div className="flex flex-wrap gap-x-5">
                    <Link
                      href={sessionPhotoPath(report.session_id, report.drive_file_id)}
                      target="_blank"
                      className="inline-flex min-h-11 items-center text-[15px] font-bold underline decoration-2 underline-offset-4"
                    >
                      Lihat foto di sesinya
                    </Link>
                    {report.status === "hidden" && <PhotographerWhatsApp info={info} fileName={report.file_name} />}
                  </div>
                </div>
                {report.status === "pending" && (
                  <div className="flex w-full flex-col gap-2 sm:w-auto">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirm({ kind: "hide", report })}
                      className="min-h-12 rounded-[10px] bg-danger px-4 text-base font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Hapus dari CariFotoku
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(String(report.id), { action: "reject", reportId: report.id }, "Laporan ditolak.")
                      }
                      className="min-h-12 rounded-[10px] border-[1.5px] border-ink bg-white px-4 text-base font-bold hover:bg-paper disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Tolak
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === "restore" ? "Tampilkan foto ini lagi?" : "Hapus foto ini dari CariFotoku?"}
        description={
          confirm?.kind === "restore"
            ? "Foto tampil lagi di daftar sesi dan bisa diunduh. Tanda AI-nya (plat, motor, warna) sudah terhapus, jadi foto ini tidak muncul di pencarian motor."
            : "Foto tidak tampil lagi di daftar sesi, pencarian motor, dan unduhan CariFotoku. File aslinya tetap di Google Drive fotografer. Fotografer pengguna versi PC melihat pemberitahuan di Dashboard; yang lain bisa dikabari lewat tombol WhatsApp di tab Foto tersembunyi."
        }
        confirmLabel={confirm?.kind === "restore" ? "Tampilkan lagi" : "Hapus dari CariFotoku"}
        confirmVariant={confirm?.kind === "restore" ? "primary" : "danger"}
        onConfirm={() => {
          if (confirm?.kind === "hide") {
            runAction(
              String(confirm.report.id),
              { action: "hide", reportId: confirm.report.id },
              "Foto disembunyikan dari CariFotoku.",
            );
          } else if (confirm?.kind === "restore") {
            runAction(
              confirm.photo.drive_file_id,
              { action: "restore", driveFileId: confirm.photo.drive_file_id },
              "Foto ditampilkan lagi.",
            );
          }
        }}
        onClose={() => setConfirm(null)}
      />
    </main>
  );
}
