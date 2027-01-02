"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ColorSelect } from "@/components/MotorSearch";
import { BellIcon, CheckIcon, CloseIcon, PinIcon } from "@/components/ui/Icons";
import { addDays, ALERT_DURATIONS, alertConsentText, MAX_ALERT_RANGE_DAYS, PLATE_CONSENT_TEXT, todayWib, type AlertDuration } from "@/lib/alerts";
import {
  createAlert,
  detectPushSupport,
  fetchAlertConfig,
  getManageKey,
  loadLocalAlerts,
  saveLocalAlerts,
  subscribeToPush,
  toLocalAlert,
  type PushSupport,
} from "@/lib/alerts-client";
import { trackEvent } from "@/lib/analytics";
import { buildAndroidChromeIntentUrl } from "@/lib/client-download";

export interface AlertDialogProps {
  locationSlug: string;
  locationLabel: string;
  /** Tanggal foto awal (YYYY-MM-DD). */
  date: string;
  criteria?: {
    bikeModel?: string | null;
    bikeColor?: string | null;
    jacketColor?: string | null;
    plate?: string | null;
  };
  onClose: () => void;
}

const FIELD =
  "mt-1.5 min-h-12 w-full rounded-[10px] border-[1.5px] border-ink/80 bg-white px-3.5 text-base font-semibold text-ink";

function untilLabel(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function SupportHelp({ support }: { support: Exclude<PushSupport, { ok: true }> }) {
  if (support.reason === "inapp") {
    const intent = support.isAndroid ? buildAndroidChromeIntentUrl(window.location.href) : null;
    return (
      <div className="mt-4 rounded-xl bg-accent-soft p-4 text-[15px] leading-relaxed">
        <p className="font-bold">Buka di {support.isAndroid ? "Chrome" : "Safari"} dulu</p>
        <p className="mt-1">
          Browser di dalam {support.appName || "aplikasi ini"} tidak bisa menerima notifikasi.
          {support.isAndroid ? "" : " Ketuk menu ••• lalu pilih Buka di browser."}
        </p>
        {intent && (
          <a
            href={intent}
            className="mt-3 inline-flex min-h-12 items-center justify-center rounded-[10px] bg-ink px-5 text-base font-bold text-white"
          >
            Buka di Chrome
          </a>
        )}
      </div>
    );
  }
  if (support.reason === "ios-install") {
    return (
      <div className="mt-4 rounded-xl bg-accent-soft p-4 text-[15px] leading-relaxed">
        <p className="font-bold">Di iPhone, tambahkan ke Layar Utama dulu</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          <li>Ketuk tombol Bagikan (kotak dengan panah ke atas) di Safari.</li>
          <li>Pilih Tambahkan ke Layar Utama.</li>
          <li>Buka CariFotoku dari ikon baru itu, lalu ketuk Kabari saya lagi.</li>
        </ol>
      </div>
    );
  }
  if (support.reason === "denied") {
    return (
      <div className="mt-4 rounded-xl bg-accent-soft p-4 text-[15px] leading-relaxed">
        <p className="font-bold">Notifikasi untuk situs ini diblokir</p>
        <p className="mt-1">
          Ketuk ikon di samping alamat situs (gembok atau pengaturan), buka Izin atau Notifikasi, pilih Izinkan, lalu muat
          ulang halaman.
        </p>
      </div>
    );
  }
  return (
    <div className="mt-4 rounded-xl bg-accent-soft p-4 text-[15px] leading-relaxed">
      <p className="font-bold">Browser ini belum bisa menerima notifikasi</p>
      <p className="mt-1">Buka CariFotoku di Chrome terbaru, lalu ketuk Kabari saya lagi.</p>
    </div>
  );
}

export default function AlertDialog({ locationSlug, locationLabel, date, criteria, onClose }: AlertDialogProps) {
  const today = todayWib();
  const [support] = useState<PushSupport>(() => detectPushSupport());
  const [config, setConfig] = useState<{ enabled: boolean; publicKey: string | null } | null>(null);
  const [dateFrom, setDateFrom] = useState(date || today);
  const [dateTo, setDateTo] = useState(date || today);
  const [bikeModel, setBikeModel] = useState(criteria?.bikeModel?.split("/")[0]?.trim() || "");
  const [bikeColor, setBikeColor] = useState(criteria?.bikeColor?.split("/")[0]?.trim() || "");
  const [jacketColor, setJacketColor] = useState(criteria?.jacketColor?.split("/")[0]?.trim() || "");
  const [plate, setPlate] = useState(criteria?.plate?.split("/")[0]?.trim() || "");
  const [plateConsent, setPlateConsent] = useState(false);
  const [days, setDays] = useState<AlertDuration>(30);
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchAlertConfig().then((value) => {
      if (!cancelled) setConfig(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!dateFrom || !dateTo) return setError("Isi tanggal fotonya dulu.");
    if (dateTo < dateFrom) return setError("Tanggal akhir tidak boleh sebelum tanggal awal.");
    if (addDays(dateFrom, MAX_ALERT_RANGE_DAYS - 1) < dateTo) {
      return setError(`Rentang tanggal paling panjang ${MAX_ALERT_RANGE_DAYS} hari.`);
    }
    if (plate.trim() && !plateConsent) return setError("Centang persetujuan plat nomor, atau kosongkan platnya.");
    if (!consent) return setError("Centang persetujuan dulu.");
    if (!config?.enabled || !config.publicKey) return setError("Kabari saya belum aktif. Coba lagi nanti.");

    setStatus("sending");
    try {
      // Izin notifikasi diminta langsung dari klik ini (syarat browser).
      const subscription = await subscribeToPush(config.publicKey);
      const manageKey = getManageKey(true);
      if (!manageKey) throw new Error("Browser memblokir penyimpanan. Matikan mode penyamaran, lalu coba lagi.");
      const alert = await createAlert({
        subscription,
        manageKey,
        consent,
        plateConsent: Boolean(plate.trim()) && plateConsent,
        alert: {
          locationSlug,
          locationLabel,
          dateFrom,
          dateTo,
          bikeModel: bikeModel.trim() || null,
          bikeColor: bikeColor || null,
          jacketColor: jacketColor || null,
          plate: plate.trim() || null,
          days,
        },
      });
      saveLocalAlerts([toLocalAlert(alert), ...loadLocalAlerts().filter((item) => item.id !== alert.id)]);
      trackEvent("kabari_saya", {
        ciri: Boolean(bikeModel || bikeColor || jacketColor || plate),
        plat: Boolean(plate.trim()),
        lama: days,
      });
      setStatus("done");
    } catch (err) {
      setStatus("idle");
      setError(err instanceof Error ? err.message : "Kabari saya belum tersimpan. Coba lagi sebentar.");
    }
  }

  const dateSummary = dateFrom === dateTo ? dateFrom : `${dateFrom} sampai ${dateTo}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kabari-judul"
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/70 p-3 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="ui-rise max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl bg-white p-5 text-ink shadow-[0_24px_60px_rgba(8,30,54,0.35)] sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="kabari-judul" className="flex items-center gap-2 text-xl font-extrabold tracking-tight">
            <BellIcon className="h-6 w-6" />
            {status === "done" ? "Kabari saya aktif" : "Kabari saya"}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-paper"
          >
            <CloseIcon className="h-6 w-6" />
          </button>
        </div>

        {status === "done" ? (
          <div className="mt-3">
            <p className="flex items-start gap-3 text-[15px] leading-relaxed">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent">
                <CheckIcon className="h-4 w-4" />
              </span>
              Kamu akan dapat notifikasi di perangkat ini kalau ada foto baru di {locationLabel} ({dateSummary}) yang cocok.
            </p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Link
                href="/kabar"
                className="flex min-h-12 items-center justify-center rounded-[10px] border-[1.5px] border-ink px-5 text-base font-bold hover:bg-paper"
              >
                Atur Kabari saya
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="min-h-12 rounded-[10px] bg-accent px-5 text-base font-bold hover:bg-accent-strong"
              >
                Selesai
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-1 text-[15px] leading-relaxed text-muted">
              Kami kirim notifikasi ke perangkat ini kalau ada foto baru yang cocok. Gratis, tanpa login.
            </p>
            {!support.ok ? (
              <SupportHelp support={support} />
            ) : config && !config.enabled ? (
              <p role="alert" className="mt-4 rounded-xl bg-accent-soft p-4 text-[15px] font-semibold">
                Kabari saya belum aktif di situs ini. Coba lagi nanti.
              </p>
            ) : (
              <form onSubmit={submit} className="mt-4 space-y-4">
                <p className="flex items-center gap-2 text-base font-bold">
                  <PinIcon className="h-5 w-5 shrink-0" />
                  {locationLabel}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="kabari-dari" className="block text-[15px] font-bold">
                      Tanggal foto
                    </label>
                    <input
                      id="kabari-dari"
                      type="date"
                      value={dateFrom}
                      min={addDays(today, -30)}
                      max={addDays(today, 60)}
                      onChange={(event) => setDateFrom(event.target.value)}
                      className={FIELD}
                    />
                  </div>
                  <div>
                    <label htmlFor="kabari-sampai" className="block text-[15px] font-bold">
                      Sampai
                    </label>
                    <input
                      id="kabari-sampai"
                      type="date"
                      value={dateTo}
                      min={dateFrom || addDays(today, -30)}
                      max={addDays(today, 60)}
                      onChange={(event) => setDateTo(event.target.value)}
                      className={FIELD}
                    />
                  </div>
                </div>

                <fieldset className="space-y-3">
                  <legend className="text-[15px] font-bold">Ciri motor (boleh dikosongkan)</legend>
                  <p className="text-sm text-muted">Dikosongkan: dikabari setiap ada sesi baru di spot dan tanggal ini.</p>
                  <div>
                    <label htmlFor="kabari-model" className="block text-sm font-bold">
                      Model motor
                    </label>
                    <input
                      id="kabari-model"
                      value={bikeModel}
                      maxLength={40}
                      placeholder="Misalnya NMAX, Vario"
                      onChange={(event) => setBikeModel(event.target.value)}
                      className={`${FIELD} placeholder:font-medium placeholder:text-muted`}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <ColorSelect
                      id="kabari-warna-motor"
                      label="Warna motor"
                      value={bikeColor}
                      emptyLabel="Semua warna"
                      onChange={setBikeColor}
                      compact
                    />
                    <ColorSelect
                      id="kabari-warna-jaket"
                      label="Warna jaket"
                      value={jacketColor}
                      emptyLabel="Semua warna"
                      onChange={setJacketColor}
                      compact
                    />
                  </div>
                  <div>
                    <label htmlFor="kabari-plat" className="block text-sm font-bold">
                      Plat nomor (boleh dikosongkan)
                    </label>
                    <input
                      id="kabari-plat"
                      value={plate}
                      maxLength={40}
                      autoCapitalize="characters"
                      placeholder="Misalnya D 5421 ABC"
                      onChange={(event) => setPlate(event.target.value)}
                      className={`${FIELD} placeholder:font-medium placeholder:text-muted`}
                    />
                    {plate.trim() && (
                      <label className="mt-2 flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                        <input
                          type="checkbox"
                          checked={plateConsent}
                          onChange={(event) => setPlateConsent(event.target.checked)}
                          className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-ink)]"
                        />
                        {PLATE_CONSENT_TEXT} Plat tidak pernah ditulis di notifikasi.
                      </label>
                    )}
                  </div>
                </fieldset>

                <fieldset>
                  <legend className="text-[15px] font-bold">Aktif selama</legend>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {ALERT_DURATIONS.map((value) => (
                      <label
                        key={value}
                        className={`flex min-h-12 cursor-pointer items-center justify-center rounded-[10px] border-[1.5px] text-[15px] font-bold ${
                          days === value ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink"
                        }`}
                      >
                        <input
                          type="radio"
                          name="kabari-lama"
                          value={value}
                          checked={days === value}
                          onChange={() => setDays(value)}
                          className="sr-only"
                        />
                        {value} hari
                      </label>
                    ))}
                  </div>
                </fieldset>

                <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-relaxed">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-ink)]"
                  />
                  {alertConsentText(untilLabel(days))}
                </label>

                {error && (
                  <p role="alert" className="text-[15px] font-semibold text-danger">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={status === "sending" || !config}
                  className="flex min-h-14 w-full items-center justify-center gap-2 rounded-[10px] bg-accent px-5 text-lg font-bold text-ink hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <BellIcon className="h-6 w-6" />
                  {status === "sending" ? "Mengaktifkan…" : !config ? "Menyiapkan…" : "Aktifkan Kabari saya"}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
