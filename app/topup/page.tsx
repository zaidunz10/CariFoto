"use client";

import type { User } from "@supabase/supabase-js";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  type CustomBy,
  type TopUpAccount,
  type TopUpCatalog,
  type TopUpOrder,
  TopUpError,
  cancelOrder,
  createCustomOrder,
  createPackageOrder,
  fetchAccount,
  fetchCatalog,
  fetchOrderStatus,
  photos,
  qrDataUrl,
  pricePerPhotoText,
  quoteCustom,
  rupiah,
} from "@/lib/topup";
import { CONTACT_PHONE } from "@/lib/site";
import TopUpGuide from "@/components/TopUpGuide";
import Logo from "@/components/ui/Logo";
import {
  ApertureIcon,
  ArrowLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  DownloadIcon,
  GoogleIcon,
  HelpIcon,
  QrScanIcon,
  WhatsAppIcon,
} from "@/components/ui/Icons";

/** Nota pesanan untuk dikirim ke WhatsApp admin. */
function whatsAppNotaLink(order: TopUpOrder, email: string | undefined): string {
  const text =
    `*NOTA TOP UP KREDIT FOTO AI*\n` +
    `Kode: ${order.orderId}\n` +
    `Gmail: ${email ?? "-"}\n` +
    `Kredit: ${photos(order.credits)}\n` +
    `Nominal: ${rupiah(order.amount)}\n` +
    `Saya sudah bayar lewat QRIS. (bukti bayar terlampir)`;
  return `https://wa.me/${CONTACT_PHONE.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

type Stage =
  | { kind: "choose" }
  | { kind: "paying"; order: TopUpOrder }
  | { kind: "paid"; credits: number; balance: number | null; amount?: number }
  | { kind: "ended"; message: string; order?: TopUpOrder };

function errorText(err: unknown): string {
  if (err instanceof TopUpError || err instanceof Error) return err.message;
  return "Terjadi gangguan. Coba lagi sebentar.";
}

export default function TopUpPage() {
  const [user, setUser] = useState<User | null>(null);
  const [loadingUser, setLoadingUser] = useState<boolean>(() => Boolean(supabase));
  const [account, setAccount] = useState<TopUpAccount | null>(null);
  const [catalog, setCatalog] = useState<TopUpCatalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selected, setSelected] = useState<string | null>(null); // id paket atau "custom"
  const [customBy, setCustomBy] = useState<CustomBy>("idr");
  const [customValue, setCustomValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: "choose" });
  const [guideOpen, setGuideOpen] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [showQrAgain, setShowQrAgain] = useState(false);
  const [statusCheckFailed, setStatusCheckFailed] = useState(false);
  // Jam untuk hitung mundur QR; diisi saat QR dibuat (bukan saat render, supaya aman di server).
  const [now, setNow] = useState(0);

  // ---- Login Google (akun yang sama dengan aplikasi Watermark Pro) ----
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let mounted = true;
    client.auth
      .getUser()
      .then(({ data }) => mounted && setUser(data.user ?? null))
      .finally(() => mounted && setLoadingUser(false));
    const { data: listener } = client.auth.onAuthStateChange((_e, session) => {
      if (!mounted) return;
      setUser(session?.user ?? null);
      setLoadingUser(false);
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([fetchAccount(), fetchCatalog()])
      .then(([acc, cat]) => {
        if (!active) return;
        setLoadError(null);
        setAccount(acc);
        setCatalog(cat);
        // Masih ada pesanan QRIS pribadi yang menunggu dicek: tampilkan lagi QR-nya
        if (acc.pendingManual) {
          setNow(Date.now());
          setStage((st) => (st.kind === "choose" ? { kind: "paying", order: acc.pendingManual! } : st));
        }
      })
      .catch((err) => active && setLoadError(errorText(err)));
    return () => {
      active = false;
    };
  }, [user, reloadKey]);

  // Belum login: daftar paket & harga tetap tampil (data paket publik, tidak butuh akun).
  useEffect(() => {
    if (loadingUser || user) return;
    let active = true;
    fetchCatalog()
      .then((cat) => active && setCatalog(cat))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [loadingUser, user]);

  async function login() {
    if (!supabase) return;
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=/topup`,
        queryParams: { prompt: "select_account" },
      },
    });
  }

  async function switchAccount() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setAccount(null);
    setStage({ kind: "choose" });
    await login();
  }

  // ---- Pilihan paket / isi sendiri ----
  const customValueNumber = Number(customValue.replace(/\D/g, "")) || 0;
  const customQuote = useMemo(
    () => (catalog?.custom ? quoteCustom(catalog.custom, customBy, customValueNumber) : null),
    [catalog, customBy, customValueNumber],
  );
  const canOrder = Boolean(account?.canOrder);

  async function pay() {
    if (!selected) return;
    setBusy(true);
    setActionError(null);
    try {
      const order =
        selected === "custom"
          ? await createCustomOrder(customBy, customValueNumber)
          : await createPackageOrder(selected);
      setNow(Date.now());
      setShowQrAgain(false);
      setStatusCheckFailed(false);
      setStage({ kind: "paying", order });
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  // ---- QRIS pribadi: nota ke WhatsApp admin, tombol Batalkan ----
  const [notaSentFor, setNotaSentFor] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  async function cancelPaying(orderId: string) {
    setCancelling(true);
    try {
      await cancelOrder(orderId);
    } catch {
      // tetap kembali ke pilihan paket; pesanan juga batal sendiri setelah 5 menit
    } finally {
      setCancelling(false);
      setStage({ kind: "choose" });
    }
  }

  // ---- Gambar QR dari teks QRIS (QRIS pribadi tidak punya gambar dari Midtrans) ----
  const payingQrText = stage.kind === "paying" && !stage.order.qrUrl ? stage.order.qrString : null;
  const [qrImage, setQrImage] = useState<{ text: string; url: string } | null>(null);
  useEffect(() => {
    if (!payingQrText) return;
    let active = true;
    qrDataUrl(payingQrText)
      .then((url) => active && setQrImage({ text: payingQrText, url }))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [payingQrText]);
  const qrSrc =
    stage.kind === "paying"
      ? stage.order.qrUrl ?? (qrImage && qrImage.text === payingQrText ? qrImage.url : null)
      : null;

  // ---- Menunggu pembayaran: Midtrans dicek tiap 4 detik, QRIS pribadi tiap 15 detik ----
  const payingOrderId = stage.kind === "paying" ? stage.order.orderId : null;
  const payingManual = stage.kind === "paying" && Boolean(stage.order.manual);
  const payingExpiresAt = stage.kind === "paying" ? stage.order.expiresAt : null;
  const notaSentRef = useRef<string | null>(null);
  const stageRef = useRef<Stage>(stage);
  useEffect(() => {
    notaSentRef.current = notaSentFor;
    stageRef.current = stage;
  }, [notaSentFor, stage]);
  const checking = useRef(false);
  useEffect(() => {
    if (!payingOrderId) return;
    const deadline = payingExpiresAt ? new Date(payingExpiresAt).getTime() : 0;
    // Waktu habis (QRIS pribadi): pesanan batal otomatis
    const endManual = (order: TopUpOrder | undefined) =>
      setStage({
        kind: "ended",
        order,
        message:
          notaSentRef.current === payingOrderId
            ? "Waktu bayar habis. Nota sudah kamu kirim: kredit masuk setelah admin mengecek pembayaranmu."
            : "Waktu habis, pesanan dibatalkan otomatis. Kalau kamu sudah terlanjur bayar, kirim nota ke WhatsApp admin.",
      });
    const clock = setInterval(() => {
      const t = Date.now();
      setNow(t);
      const st = stageRef.current;
      if (payingManual && deadline && t >= deadline && st.kind === "paying" && st.order.orderId === payingOrderId) {
        endManual(st.order);
      }
    }, 1000);
    const tick = setInterval(async () => {
      if (checking.current) return;
      checking.current = true;
      try {
        const s = await fetchOrderStatus(payingOrderId);
        setStatusCheckFailed(false);
        if (s.status === "paid") {
          const st = stageRef.current;
          setStage({
            kind: "paid",
            credits: s.credits,
            balance: s.balance,
            amount: st.kind === "paying" ? st.order.amount : undefined,
          });
          setAccount((a) => (a && s.balance !== null ? { ...a, credits: s.balance } : a));
        } else if (s.status === "expired") {
          const st = stageRef.current;
          if (payingManual) {
            if (st.kind === "paying" && st.order.orderId === payingOrderId) endManual(st.order);
          } else {
            setStage({ kind: "ended", message: "Kode QR sudah kedaluwarsa. Silakan buat lagi." });
          }
        } else if (s.status === "cancelled") {
          setStage({ kind: "ended", message: "Pesanan dibatalkan." });
        } else if (s.status === "failed") {
          setStage({ kind: "ended", message: "Pembayaran gagal atau dibatalkan." });
        }
      } catch {
        // coba lagi di putaran berikutnya; beri tahu supaya tidak bayar dua kali
        setStatusCheckFailed(true);
      } finally {
        checking.current = false;
      }
    }, payingManual ? 15000 : 4000);
    return () => {
      clearInterval(clock);
      clearInterval(tick);
    };
  }, [payingOrderId, payingManual, payingExpiresAt]);

  const secondsLeft =
    stage.kind === "paying"
      ? Math.max(0, Math.floor((new Date(stage.order.expiresAt).getTime() - now) / 1000))
      : 0;
  const countdown = `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:${String(secondsLeft % 60).padStart(2, "0")}`;

  // ---- Ringkasan pilihan: kredit tambahan, saldo sesudahnya, total bayar ----
  const selectedPackage =
    catalog && selected && selected !== "custom"
      ? catalog.packages.find((p) => p.id === selected) ?? null
      : null;
  const selection: { credits: number; amount: number } | null = selectedPackage
    ? { credits: selectedPackage.credits, amount: selectedPackage.price_idr }
    : selected === "custom" && customQuote?.ok
      ? { credits: customQuote.credits, amount: customQuote.amount }
      : null;
  const balance = account?.registered ? account.credits : null;
  const isManual = account?.mode === "manual";
  const canPay = Boolean(selection) && !busy;

  const balanceCard = (
    <div className="on-dark relative overflow-hidden rounded-2xl bg-ink px-6 py-5 text-white">
      <LensDecoration className="pointer-events-none absolute -right-8 top-1/2 h-48 w-48 -translate-y-1/2 sm:-right-4" />
      <p className="relative text-lg font-medium text-white/90">Sisa kredit</p>
      <p className="relative mt-1 text-[2.4rem] font-extrabold leading-none tracking-[-0.03em]">
        {balance === null || balance === undefined ? "–" : photos(balance)}
      </p>
    </div>
  );

  const accountRow = user && (
    <div className="flex items-center justify-between gap-3 px-1 py-3">
      <p className="min-w-0 truncate text-base text-ink" title={user.email ?? undefined}>
        {user.email}
      </p>
      <button
        type="button"
        onClick={switchAccount}
        className="min-h-11 shrink-0 rounded-md px-1 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
      >
        Ganti akun
      </button>
    </div>
  );

  const summaryAndPay = (
    <div>
      {selection ? (
        <dl className="divide-y divide-line border-y border-line">
          <SummaryRow label="Kredit tambahan" value={`+${photos(selection.credits)}`} />
          {typeof balance === "number" && (
            <SummaryRow label="Saldo setelah top up" value={photos(balance + selection.credits)} />
          )}
          <SummaryRow label="Total bayar" value={rupiah(selection.amount)} strong />
        </dl>
      ) : (
        <p className="border-y border-line py-4 text-[15px] text-muted">
          Pilih paket atau isi sendiri untuk melihat total bayar.
        </p>
      )}
      <p className="mt-4 text-[15px] text-ink">
        {isManual
          ? "Setelah bayar, kirim bukti ke admin lewat WhatsApp. Admin memeriksanya sebelum kredit masuk."
          : "Halaman ini akan diperbarui setelah pembayaran dikonfirmasi."}
      </p>
      {actionError && (
        <p role="alert" className="mt-3 text-[15px] font-medium text-danger">
          {actionError}
        </p>
      )}
      <button
        type="button"
        onClick={pay}
        disabled={!canPay}
        className="mt-5 flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] bg-accent px-5 text-lg font-bold text-ink transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
      >
        <QrScanIcon className="h-7 w-7" />
        {busy ? "Menyiapkan QRIS…" : "Bayar pakai QRIS"}
      </button>
    </div>
  );

  const packageList = catalog && (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-[1.75rem] font-extrabold leading-tight tracking-[-0.03em] text-ink sm:text-[2.6rem]">
            Pilih paket
          </h2>
          <p className="mt-1 hidden text-lg text-ink sm:block">
            1 kredit untuk setiap foto yang berhasil dikenali AI.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          className="min-h-11 shrink-0 rounded-md px-1 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4 sm:hidden"
        >
          Cara top up
        </button>
      </div>
      <div role="radiogroup" aria-label="Paket kredit" className="mt-5 border-t border-line">
        {catalog.packages.map((p) => {
          const active = selected === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setSelected(p.id)}
              className={`-mx-px my-1 flex min-h-16 w-full items-center gap-4 rounded-xl border-[1.5px] px-4 text-left transition-colors ${
                active ? "border-ink bg-accent-soft" : "border-transparent hover:bg-white"
              }`}
            >
              <RadioDot checked={active} />
              <span className="min-w-0 flex-1">
                <span className="block text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
                  {photos(p.credits)}
                </span>
                {p.label && p.label !== photos(p.credits) && (
                  <span className="block text-sm text-muted">{p.label}</span>
                )}
              </span>
              <span className="shrink-0 text-lg font-medium text-ink sm:text-2xl">{rupiah(p.price_idr)}</span>
            </button>
          );
        })}
        {catalog.custom && (
          <button
            type="button"
            onClick={() => {
              setSelected("custom");
              setShowCustom(true);
            }}
            className="mt-1 flex min-h-16 w-full items-center gap-4 border-y border-line px-4 py-3 text-left hover:bg-white"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-xl font-extrabold tracking-tight text-ink">Isi sendiri</span>
              <span className="block text-[15px] text-muted">Tentukan nominal atau jumlah foto</span>
            </span>
            <ChevronRightIcon className="h-6 w-6 shrink-0 text-ink" />
          </button>
        )}
      </div>
      <p className="mt-4 text-[15px] text-ink sm:hidden">
        Kredit hanya terpakai untuk foto yang berhasil dikenali AI.
      </p>
    </div>
  );

  const customForm = catalog?.custom && (
    <div>
      <button
        type="button"
        onClick={() => {
          setShowCustom(false);
          if (selected === "custom") setSelected(null);
        }}
        className="flex min-h-11 items-center gap-3 rounded-md text-[1.6rem] font-extrabold tracking-tight text-ink sm:text-[2.2rem]"
      >
        <ArrowLeftIcon className="h-7 w-7" />
        Isi sendiri
      </button>
      <div role="tablist" aria-label="Isi berdasarkan" className="mt-5 grid grid-cols-2 border-b border-line">
        {(["idr", "photos"] as const).map((by) => {
          const active = customBy === by;
          return (
            <button
              key={by}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setCustomBy(by);
                setCustomValue("");
              }}
              className={`relative min-h-12 text-lg ${active ? "font-bold text-ink" : "font-medium text-muted hover:text-ink"}`}
            >
              {by === "idr" ? "Rupiah" : "Jumlah foto"}
              {active && <span className="absolute inset-x-0 -bottom-px h-1 rounded-full bg-ink" />}
            </button>
          );
        })}
      </div>
      <label htmlFor="nominal-topup" className="mt-6 block text-lg font-bold text-ink">
        {customBy === "idr" ? "Nominal top up" : "Jumlah foto"}
      </label>
      <div className="relative mt-2">
        {customBy === "idr" && (
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-extrabold text-ink">
            Rp
          </span>
        )}
        <input
          id="nominal-topup"
          inputMode="numeric"
          autoComplete="off"
          value={customValue ? Number(customValue).toLocaleString("id-ID") : ""}
          onChange={(e) => setCustomValue(e.target.value.replace(/\D/g, "").slice(0, 9))}
          placeholder={customBy === "idr" ? "50.000" : "10.000"}
          aria-describedby="nominal-topup-info"
          className={`min-h-16 w-full rounded-[10px] border-[1.5px] border-ink bg-white pr-4 text-2xl font-extrabold text-ink placeholder:font-semibold placeholder:text-muted ${
            customBy === "idr" ? "pl-14" : "pl-4"
          }`}
        />
      </div>
      <p id="nominal-topup-info" className="mt-2 text-[15px] text-ink">
        {pricePerPhotoText(catalog.custom)} per foto · {rupiah(catalog.custom.minIdr)} sampai {rupiah(catalog.custom.maxIdr)}
        {customValue && customQuote && !customQuote.ok && (
          <span className="mt-1 block font-semibold text-danger">{customQuote.reason}</span>
        )}
        {customValue && customQuote?.ok && customBy === "photos" && (
          <span className="mt-1 block text-muted">
            Dibulatkan menjadi {rupiah(customQuote.amount)} untuk {photos(customQuote.credits)}.
          </span>
        )}
      </p>
    </div>
  );

  const pendingOrder =
    stage.kind === "paying" ? stage.order : stage.kind === "ended" ? stage.order : undefined;
  const notaSent = Boolean(pendingOrder && notaSentFor === pendingOrder.orderId);

  // ---- Tampilan ----
  return (
    <main className="min-h-screen w-full bg-paper pb-16 text-ink">
      <header className="on-dark bg-ink text-white">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-4 sm:h-[72px] sm:px-[5%]">
          <Logo />
          <div className="flex items-center gap-2 sm:gap-4">
            {account?.mode === "sandbox" && (
              <span className="rounded-full bg-amber-300 px-3 py-1 text-sm font-bold text-ink">
                Mode uji coba
              </span>
            )}
            <button
              type="button"
              onClick={() => setGuideOpen((v) => !v)}
              aria-expanded={guideOpen}
              className="flex min-h-11 items-center gap-2 rounded-md px-2 text-[15px] font-semibold text-white hover:text-accent"
            >
              <HelpIcon className="h-7 w-7" />
              <span className="hidden sm:inline">Cara top up</span>
            </button>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden md:bg-ink md:text-white">
        {!user && !loadingUser && (
          <div className="relative aspect-[16/11] w-full md:hidden">
            <Image
              src="/images/topup-photo.jpg"
              alt="Fotografer memotret pengendara di jalan kebun teh"
              fill
              sizes="100vw"
              loading="eager"
              className="object-cover"
            />
          </div>
        )}
        <div className="absolute inset-y-0 right-0 hidden w-[60%] md:block">
          <Image
            src="/images/topup-banner.jpg"
            alt=""
            fill
            sizes="60vw"
            loading="eager"
            className="object-cover object-right"
          />
        </div>
        <div
          aria-hidden="true"
          className="absolute inset-0 hidden bg-[linear-gradient(90deg,#081E36_0%,#081E36_40%,rgba(8,30,54,0.55)_58%,rgba(8,30,54,0.05)_85%)] md:block"
        />
        <div className="relative mx-auto max-w-[1200px] px-4 pb-2 pt-6 sm:px-[5%] md:py-14">
          <h1 className="text-[2.1rem] font-extrabold leading-[1.02] tracking-[-0.04em] sm:text-[3.6rem]">
            Top up kredit <em className="font-serif font-semibold tracking-[-0.02em]">foto</em> AI
          </h1>
          <p className="mt-2 text-lg text-ink md:text-xl md:text-white/90">
            Khusus fotografer Watermark Pro
          </p>
        </div>
      </section>

      <div className="mx-auto mt-6 max-w-[1200px] px-4 sm:px-[5%] md:mt-10">
        {guideOpen && (
          <div className="mb-8 max-w-xl">
            <TopUpGuide onClose={() => setGuideOpen(false)} />
          </div>
        )}

        {loadingUser ? (
          <div role="status" className="max-w-md space-y-4">
            <div className="h-[104px] animate-pulse rounded-2xl bg-ink/10" />
            <p className="text-base font-semibold text-muted">Memeriksa akun…</p>
          </div>
        ) : !user ? (
          <div className="max-w-md">
            <p className="text-lg text-ink">
              Masuk dengan akun Google yang kamu pakai di Watermark Pro agar kredit masuk ke akun yang tepat.
            </p>
            <button
              type="button"
              onClick={login}
              className="mt-6 flex min-h-14 w-full items-center justify-center gap-4 rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-lg font-bold text-ink transition-colors hover:bg-paper"
            >
              <GoogleIcon className="h-7 w-7" />
              Masuk dengan Google
            </button>
            <div className="mt-8 flex items-center gap-4 border-t border-line pt-6">
              <ApertureIcon className="h-11 w-11 shrink-0 text-ink" />
              <p className="text-base text-ink">1 kredit untuk setiap foto yang berhasil dikenali AI.</p>
            </div>
            {catalog && (catalog.packages.length > 0 || catalog.custom) && (
              <section aria-labelledby="harga-kredit" className="mt-8">
                <h2 id="harga-kredit" className="text-xl font-extrabold tracking-tight text-ink">
                  Harga kredit
                </h2>
                <dl className="mt-2 divide-y divide-line border-y border-line">
                  {catalog.packages.map((p) => (
                    <SummaryRow key={p.id} label={photos(p.credits)} value={rupiah(p.price_idr)} />
                  ))}
                  {catalog.custom && (
                    <SummaryRow label="Isi sendiri" value={`${pricePerPhotoText(catalog.custom)} per foto`} />
                  )}
                </dl>
                <p className="mt-3 text-[15px] text-muted">
                  {catalog.custom &&
                    `Isi sendiri mulai ${rupiah(catalog.custom.minIdr)} sampai ${rupiah(catalog.custom.maxIdr)}. `}
                  Pilih paket dan bayar setelah masuk dengan Google.
                </p>
              </section>
            )}
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="mx-auto mt-6 block min-h-11 rounded-md px-2 text-base font-bold text-ink underline decoration-2 underline-offset-4"
            >
              Lihat cara top up
            </button>
          </div>
        ) : stage.kind === "choose" ? (
          <>
            {loadError ? (
              <div role="alert" className="max-w-md">
                {accountRow}
                <p className="mt-4 text-xl font-extrabold text-ink">Paket belum bisa dimuat.</p>
                <p className="mt-1 text-[15px] text-muted">{loadError}</p>
                <button
                  type="button"
                  onClick={() => {
                    setLoadError(null);
                    setReloadKey((k) => k + 1);
                  }}
                  className="mt-5 inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent px-6 text-base font-bold text-ink hover:bg-accent-strong"
                >
                  Coba lagi
                </button>
              </div>
            ) : !account || !catalog ? (
              <div role="status" className="max-w-md space-y-4">
                <div className="h-[104px] animate-pulse rounded-2xl bg-ink/10" />
                <p className="text-base font-semibold text-muted">Memeriksa akun…</p>
              </div>
            ) : !account.registered ? (
              <div className="max-w-md">
                {accountRow}
                <p className="mt-3 text-xl font-extrabold text-ink">Akun ini belum terdaftar</p>
                <p className="mt-1 text-[15px] text-ink">
                  {account.message ??
                    "Gmail ini belum terdaftar sebagai fotografer. Masuk dengan Gmail yang sama seperti di aplikasi Watermark Pro."}
                </p>
                <button
                  type="button"
                  onClick={switchAccount}
                  className="mt-5 flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-lg font-bold text-ink hover:bg-paper"
                >
                  <GoogleIcon className="h-6 w-6" />
                  Ganti akun
                </button>
              </div>
            ) : !canOrder ? (
              <div className="max-w-md">
                {balanceCard}
                {accountRow}
                <p className="mt-3 text-xl font-extrabold text-ink">Top up belum tersedia.</p>
                <p className="mt-1 text-[15px] text-muted">Coba lagi nanti.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] md:items-start md:gap-12">
                <aside className="md:sticky md:top-6 md:order-2 md:rounded-2xl md:border md:border-line md:bg-white md:p-3 md:shadow-[0_18px_44px_rgba(8,30,54,0.1)]">
                  {balanceCard}
                  <div className="md:px-3">{accountRow}</div>
                  <div className="hidden md:block md:px-3 md:pb-3">{summaryAndPay}</div>
                </aside>
                <div className="md:order-1">{showCustom ? customForm : packageList}</div>
                <div className="md:hidden">{summaryAndPay}</div>
              </div>
            )}
          </>
        ) : stage.kind === "paying" && !(notaSent && !showQrAgain) ? (
          <div className="mx-auto max-w-md text-center">
            <h2 className="text-[1.9rem] font-extrabold tracking-tight text-ink">Bayar pakai QRIS</h2>
            <p className="mt-2 text-[2.8rem] font-extrabold leading-none tracking-[-0.03em] text-ink">
              {rupiah(stage.order.amount)}
            </p>
            <p className="mt-1 text-xl text-ink">{photos(stage.order.credits)}</p>
            <div className="mx-auto mt-5 w-fit rounded-2xl border border-line bg-white p-3">
              {qrSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qrSrc} alt={`Kode QRIS pembayaran ${rupiah(stage.order.amount)}`} className="h-64 w-64" />
              ) : stage.order.qrString ? (
                <div role="status" className="flex h-64 w-64 items-center justify-center text-base text-muted">
                  Menyiapkan QRIS…
                </div>
              ) : (
                <div className="flex h-64 w-64 items-center justify-center px-6 text-base text-danger">
                  Gambar QR tidak tersedia. Batalkan lalu buat lagi.
                </div>
              )}
            </div>
            <p
              className={`mt-4 flex items-center justify-center gap-2 text-lg ${secondsLeft <= 60 ? "text-danger" : "text-ink"}`}
              role="timer"
            >
              <ClockIcon className="h-6 w-6" />
              {stage.order.manual ? "Bayar dalam" : "Berlaku"} <b className="font-extrabold">{countdown}</b>
            </p>
            {qrSrc && (
              <a
                href={qrSrc}
                download={`qris-${stage.order.amount}.png`}
                className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-base font-semibold text-ink underline decoration-2 underline-offset-4"
              >
                <DownloadIcon className="h-5 w-5" />
                Simpan gambar QR
              </a>
            )}
            {statusCheckFailed && (
              <p role="alert" className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-left text-[15px] font-medium text-amber-900">
                Kami belum bisa mengecek pembayaran. Jika sudah bayar, jangan bayar lagi.
              </p>
            )}
            <div className="mt-5 border-t border-line pt-5 text-left">
              {stage.order.manual ? (
                <>
                  <p className="text-[15px] text-ink">
                    Setelah bayar, kirim nota dan bukti pembayaran ke admin. Kredit masuk setelah admin memeriksanya.
                    Lewat {countdown}, pesanan batal otomatis.
                  </p>
                  <a
                    href={whatsAppNotaLink(stage.order, user.email)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      setNotaSentFor(stage.order.orderId);
                      setShowQrAgain(false);
                    }}
                    className="mt-5 flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] bg-accent px-5 text-lg font-bold text-ink hover:bg-accent-strong"
                  >
                    <WhatsAppIcon className="h-7 w-7" />
                    Kirim nota via WhatsApp
                  </a>
                </>
              ) : (
                <>
                  <p className="text-[15px] text-ink">Halaman ini akan diperbarui setelah pembayaran dikonfirmasi.</p>
                  <p className="mt-2 text-sm text-muted">
                    Di HP yang sama? Tekan lama gambar QR untuk menyimpannya, lalu buka di aplikasi e-wallet.
                  </p>
                </>
              )}
            </div>
            {stage.order.manual ? (
              <button
                type="button"
                disabled={cancelling}
                onClick={() => cancelPaying(stage.order.orderId)}
                className="mt-3 min-h-11 rounded-md px-2 text-base font-semibold text-ink underline decoration-2 underline-offset-4 disabled:opacity-50"
              >
                {cancelling ? "Membatalkan…" : "Batalkan pesanan"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStage({ kind: "choose" })}
                className="mt-3 min-h-11 rounded-md px-2 text-base font-semibold text-ink underline decoration-2 underline-offset-4"
              >
                Pilih paket lagi
              </button>
            )}
          </div>
        ) : (stage.kind === "paying" || stage.kind === "ended") && pendingOrder && notaSent ? (
          <div className="mx-auto max-w-md text-center">
            <ClockIcon className="mx-auto h-28 w-28 text-ink [&_path]:stroke-accent" strokeWidth={1.6} />
            <h2 className="mt-4 text-[1.9rem] font-extrabold tracking-tight text-ink">Menunggu konfirmasi</h2>
            <p className="mt-2 text-lg text-ink">
              Sudah bayar? Pastikan nota dan bukti pembayaran sudah dikirim ke admin.
            </p>
            <dl className="mt-6 divide-y divide-line border-y border-line text-left">
              <SummaryRow label="Akun" value={user.email ?? "-"} />
              <SummaryRow label="Paket" value={photos(pendingOrder.credits)} />
              <SummaryRow label="Total bayar" value={rupiah(pendingOrder.amount)} />
            </dl>
            <p className="mt-5 text-left text-[15px] text-ink">
              Kredit masuk setelah admin memeriksa pembayaran. Jika sudah bayar, jangan bayar lagi.
            </p>
            <a
              href={whatsAppNotaLink(pendingOrder, user.email)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-6 flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] bg-accent px-5 text-lg font-bold text-ink hover:bg-accent-strong"
            >
              <WhatsAppIcon className="h-7 w-7" />
              Buka WhatsApp admin
            </a>
            {stage.kind === "paying" && (
              <button
                type="button"
                onClick={() => setShowQrAgain(true)}
                className="mt-3 min-h-11 rounded-md px-2 text-base font-semibold text-ink underline decoration-2 underline-offset-4"
              >
                Lihat QR lagi ({countdown})
              </button>
            )}
            <Link
              href="/"
              className="mt-2 block min-h-11 py-2 text-base font-semibold text-ink underline decoration-2 underline-offset-4"
            >
              Kembali ke Cari Foto
            </Link>
          </div>
        ) : stage.kind === "paid" ? (
          <div className="mx-auto max-w-md text-center">
            <SuccessMark className="mx-auto h-32 w-32" />
            <h2 className="mt-4 text-[1.9rem] font-extrabold tracking-tight text-ink">Kredit sudah masuk</h2>
            <p className="mt-1 text-lg text-ink">Pembayaranmu sudah dikonfirmasi.</p>
            <dl className="mt-6 divide-y divide-line border-y border-line text-left">
              <SummaryRow label="Akun" value={user.email ?? "-"} />
              <SummaryRow label="Kredit ditambahkan" value={`+${photos(stage.credits)}`} />
              {typeof stage.amount === "number" && (
                <SummaryRow label="Total bayar" value={rupiah(stage.amount)} />
              )}
              {stage.balance !== null && (
                <SummaryRow label="Saldo sekarang" value={photos(stage.balance)} strong />
              )}
            </dl>
            <p className="mt-5 text-[15px] text-ink">
              {stage.balance !== null
                ? "Cek saldo di aplikasi Watermark Pro."
                : "Saldo terbaru ada di kartu Sisa Kredit Foto AI di aplikasi Watermark Pro."}
            </p>
            <button
              type="button"
              onClick={() => setStage({ kind: "choose" })}
              className="mt-6 flex min-h-14 w-full items-center justify-center rounded-[10px] bg-accent px-5 text-lg font-bold text-ink hover:bg-accent-strong"
            >
              Top up lagi
            </button>
            <Link
              href="/"
              className="mt-2 block min-h-11 py-2 text-base font-semibold text-ink underline decoration-2 underline-offset-4"
            >
              Kembali ke Cari Foto
            </Link>
          </div>
        ) : stage.kind === "ended" ? (
          <div className="mx-auto max-w-md text-center">
            <h2 className="text-[1.9rem] font-extrabold tracking-tight text-ink">
              {stage.order ? "QR ini sudah kedaluwarsa." : stage.message}
            </h2>
            {stage.order ? (
              <>
                <p className="mt-2 text-lg text-ink">
                  Sudah terlanjur bayar? Jangan bayar lagi. Kirim nota dan bukti ke admin jika belum.
                </p>
                <a
                  href={whatsAppNotaLink(stage.order, user.email)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setNotaSentFor(stage.order!.orderId)}
                  className="mt-6 flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-lg font-bold text-ink hover:bg-paper"
                >
                  <WhatsAppIcon className="h-7 w-7" />
                  Kirim nota via WhatsApp
                </a>
              </>
            ) : null}
            <button
              type="button"
              onClick={() => setStage({ kind: "choose" })}
              className="mt-3 flex min-h-14 w-full items-center justify-center rounded-[10px] bg-accent px-5 text-lg font-bold text-ink hover:bg-accent-strong"
            >
              Pilih paket lagi
            </button>
          </div>
        ) : null}
      </div>
    </main>
  );
}

function SummaryRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <dt className={strong ? "text-xl font-extrabold text-ink" : "text-base text-ink"}>{label}</dt>
      <dd className={`min-w-0 truncate text-right ${strong ? "text-2xl font-extrabold text-ink" : "text-base font-semibold text-ink"}`}>
        {value}
      </dd>
    </div>
  );
}

function RadioDot({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
        checked ? "bg-accent text-ink ring-2 ring-ink" : "border-[2.5px] border-ink"
      }`}
    >
      {checked && <CheckIcon className="h-5 w-5" />}
    </span>
  );
}

/** Hiasan lensa kamera di kartu saldo (dekoratif). */
function LensDecoration({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <radialGradient id="lensGlass" cx="40%" cy="38%" r="65%">
          <stop offset="0%" stopColor="#55DFFF" stopOpacity="0.9" />
          <stop offset="35%" stopColor="#1F6FE0" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#081E36" stopOpacity="1" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="96" fill="#0F2C4D" />
      <circle cx="100" cy="100" r="82" fill="#081E36" stroke="#1D4068" strokeWidth="6" />
      <circle cx="100" cy="100" r="64" fill="#0B2540" stroke="#1D4068" strokeWidth="3" />
      <circle cx="100" cy="100" r="46" fill="url(#lensGlass)" />
      <path d="M78 74a34 34 0 0 1 30-12" stroke="#fff" strokeOpacity="0.7" strokeWidth="6" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** Tanda sukses: bilah aperture navy dengan centang cyan. */
function SuccessMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false" className={className}>
      <circle cx="60" cy="60" r="56" fill="#081E36" />
      <g stroke="#FAF9F5" strokeWidth="3" strokeLinecap="round" opacity="0.9">
        <path d="M70 8 48 50M108 44H62M98 96 74 56M50 112l22-42M12 76h46M22 24l24 40" />
      </g>
      <circle cx="60" cy="60" r="27" fill="#55DFFF" />
      <path d="m47 61 9 9 18-19" fill="none" stroke="#081E36" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
