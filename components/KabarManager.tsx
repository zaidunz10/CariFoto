"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { BellIcon } from "@/components/ui/Icons";
import { describeAlertLook } from "@/lib/alerts";
import {
  deleteAlert,
  getManageKey,
  listAlerts,
  saveLocalAlerts,
  sendTestNotification,
  stopAllAlerts,
  toLocalAlert,
  type ServerAlert,
} from "@/lib/alerts-client";
import { formatSessionShortDate } from "@/lib/whatsapp";

function dateRange(alert: ServerAlert): string {
  const from = formatSessionShortDate(alert.date_from);
  return alert.date_from === alert.date_to ? from : `${from} sampai ${formatSessionShortDate(alert.date_to)}`;
}

/** Halaman /kabar: semua "Kabari saya" di perangkat ini. */
export default function KabarManager() {
  const [manageKey] = useState<string | null>(() => getManageKey(false));
  const [state, setState] = useState<{ key: number; alerts: ServerAlert[]; error: string | null }>({
    key: -1,
    alerts: [],
    error: null,
  });
  const [reloadCount, setReloadCount] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmStop, setConfirmStop] = useState(false);
  const loading = Boolean(manageKey) && state.key !== reloadCount;

  useEffect(() => {
    if (!manageKey) return;
    let cancelled = false;
    listAlerts(manageKey)
      .then((alerts) => {
        if (cancelled) return;
        saveLocalAlerts(alerts.map(toLocalAlert));
        setState({ key: reloadCount, alerts, error: null });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({ key: reloadCount, alerts: [], error: error instanceof Error ? error.message : "Belum bisa dimuat." });
      });
    return () => {
      cancelled = true;
    };
  }, [manageKey, reloadCount]);

  async function run(id: string, action: () => Promise<void>, doneText: string) {
    setBusy(id);
    setNotice("");
    try {
      await action();
      setNotice(doneText);
      setReloadCount((count) => count + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Belum berhasil. Coba lagi.");
    } finally {
      setBusy(null);
    }
  }

  const alerts = state.alerts;

  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-28 pt-8 text-ink">
      <h1 className="flex items-center gap-2 text-3xl font-extrabold tracking-tight">
        <BellIcon className="h-8 w-8" />
        Kabari saya
      </h1>
      <p className="mt-2 text-base text-muted">
        Notifikasi foto baru yang cocok, di perangkat ini. Tidak perlu login, jadi daftar ini hanya ada di browser ini.
      </p>

      {notice && (
        <p role="status" className="mt-5 rounded-xl bg-accent-soft px-4 py-3 text-[15px] font-semibold">
          {notice}
        </p>
      )}

      {!manageKey ? (
        <div className="py-14 text-center">
          <p className="text-xl font-extrabold">Belum ada Kabari saya di perangkat ini</p>
          <p className="mx-auto mt-2 max-w-md text-[15px] text-muted">
            Buka halaman sesi atau lokasi, cari motormu, lalu ketuk Kabari saya. Kamu akan dikabari kalau ada foto baru yang
            cocok.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent px-6 text-base font-bold hover:bg-accent-strong"
          >
            Cari foto
          </Link>
        </div>
      ) : loading ? (
        <div role="status" className="flex flex-col items-center gap-3 py-16">
          <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
          <p className="text-base font-bold">Memuat…</p>
        </div>
      ) : state.error ? (
        <div role="alert" className="py-14 text-center">
          <p className="text-xl font-extrabold">Daftar belum bisa dimuat</p>
          <p className="mt-1 text-[15px] text-muted">{state.error}</p>
          <button
            type="button"
            onClick={() => setReloadCount((count) => count + 1)}
            className="mt-5 inline-flex min-h-12 items-center rounded-[10px] bg-accent px-6 text-base font-bold hover:bg-accent-strong"
          >
            Coba lagi
          </button>
        </div>
      ) : alerts.length === 0 ? (
        <div className="py-14 text-center">
          <p className="text-xl font-extrabold">Tidak ada Kabari saya yang aktif</p>
          <p className="mx-auto mt-2 max-w-md text-[15px] text-muted">
            Yang sudah lewat masa aktifnya terhapus sendiri. Cari motormu di halaman sesi, lalu ketuk Kabari saya.
          </p>
        </div>
      ) : (
        <>
          <ul className="mt-6 divide-y divide-line border-y border-line">
            {alerts.map((alert) => {
              const look = describeAlertLook(alert);
              return (
                <li key={alert.id} className="flex flex-wrap items-start gap-3 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-extrabold">{alert.location_label}</p>
                    <p className="text-[15px]">{dateRange(alert)}</p>
                    <p className="text-[15px] text-muted">
                      {look || "Semua sesi baru"}
                      {alert.plate && (alert.bike_model || alert.bike_color || alert.jacket_color) ? " · plat terdaftar" : ""}
                    </p>
                    <p className="text-sm text-muted">
                      Aktif sampai{" "}
                      {new Date(alert.expires_at).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy === alert.id}
                    onClick={() => run(alert.id, () => deleteAlert(manageKey, alert.id), "Kabari saya dihapus.")}
                    className="min-h-11 rounded-[10px] border-[1.5px] border-ink bg-white px-4 text-[15px] font-bold hover:bg-paper disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Hapus
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={busy === "test"}
              onClick={() =>
                run("test", () => sendTestNotification(manageKey), "Notifikasi uji dikirim. Cek layar notifikasi HP-mu.")
              }
              className="min-h-12 rounded-[10px] bg-accent px-5 text-base font-bold hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60"
            >
              Kirim notifikasi uji
            </button>
            <button
              type="button"
              disabled={busy === "stop"}
              onClick={() => setConfirmStop(true)}
              className="min-h-12 rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-base font-bold hover:bg-paper disabled:cursor-not-allowed disabled:opacity-60"
            >
              Hentikan semua
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmStop}
        title="Hentikan semua Kabari saya?"
        description="Semua pantauan di perangkat ini dihapus dan notifikasi berhenti dikirim."
        confirmLabel="Hentikan semua"
        confirmVariant="danger"
        onConfirm={() => {
          if (!manageKey) return;
          run(
            "stop",
            async () => {
              await stopAllAlerts(manageKey);
              saveLocalAlerts([]);
            },
            "Semua Kabari saya dihentikan.",
          );
        }}
        onClose={() => setConfirmStop(false)}
      />
    </main>
  );
}
