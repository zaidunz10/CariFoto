"use client";

import type { User } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  type CustomBy,
  type TopUpAccount,
  type TopUpCatalog,
  type TopUpOrder,
  TopUpError,
  claimPaid,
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

function whatsAppProofLink(order: TopUpOrder, email: string | undefined): string {
  const text =
    `Halo admin CariFoto, saya sudah bayar top up kredit.\n` +
    `Nominal: ${rupiah(order.amount)}\nKredit: ${photos(order.credits)}\n` +
    `Gmail: ${email ?? "-"}\nKode: ${order.orderId}\n(bukti bayar terlampir)`;
  return `https://wa.me/${CONTACT_PHONE.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

type Stage =
  | { kind: "choose" }
  | { kind: "paying"; order: TopUpOrder }
  | { kind: "paid"; credits: number; balance: number | null }
  | { kind: "ended"; message: string };

const CARD = "w-full rounded-2xl border border-[#302A3A] bg-[#181520] p-5 shadow-xl";
const BUTTON =
  "w-full rounded-xl bg-[#7B4FE0] px-4 py-3 text-sm font-bold text-white shadow-lg shadow-[#7B4FE0]/30 transition hover:bg-[#6A3FD0] disabled:cursor-not-allowed disabled:opacity-50";
const GHOST =
  "rounded-xl border border-[#302A3A] px-4 py-2 text-xs font-bold text-[#D9CBFF] transition hover:border-[#7B4FE0]";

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
      setStage({ kind: "paying", order });
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  // ---- "Saya sudah bayar" (QRIS pribadi): kabari admin lewat notifikasi ----
  const [claimedOrderId, setClaimedOrderId] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  async function sayPaid(orderId: string) {
    setClaiming(true);
    setClaimError(null);
    try {
      await claimPaid(orderId);
      setClaimedOrderId(orderId);
    } catch (err) {
      setClaimError(errorText(err));
    } finally {
      setClaiming(false);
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
  const checking = useRef(false);
  useEffect(() => {
    if (!payingOrderId) return;
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const tick = setInterval(async () => {
      if (checking.current) return;
      checking.current = true;
      try {
        const s = await fetchOrderStatus(payingOrderId);
        if (s.status === "paid") {
          setStage({ kind: "paid", credits: s.credits, balance: s.balance });
          setAccount((a) => (a && s.balance !== null ? { ...a, credits: s.balance } : a));
        } else if (s.status === "expired") {
          setStage({
            kind: "ended",
            message: payingManual
              ? "Pesanan sudah lewat 24 jam. Kalau kamu sudah bayar, kirim bukti bayar ke admin lewat WhatsApp."
              : "Kode QR sudah kedaluwarsa. Silakan buat lagi.",
          });
        } else if (s.status === "failed") {
          setStage({ kind: "ended", message: "Pembayaran gagal atau dibatalkan." });
        }
      } catch {
        // coba lagi di putaran berikutnya
      } finally {
        checking.current = false;
      }
    }, payingManual ? 15000 : 4000);
    return () => {
      clearInterval(clock);
      clearInterval(tick);
    };
  }, [payingOrderId, payingManual]);

  const secondsLeft =
    stage.kind === "paying"
      ? Math.max(0, Math.floor((new Date(stage.order.expiresAt).getTime() - now) / 1000))
      : 0;

  // ---- Tampilan ----
  return (
    <main className="min-h-screen w-full bg-[#100E17] px-4 py-6 pb-16 text-white sm:px-8">
      <div className="mx-auto flex max-w-md flex-col items-center gap-4">
        <header className="flex w-full items-center justify-between border-b border-[#302A3A] pb-4">
          <Link href="/" className="text-sm font-bold text-[#D9CBFF]">
            ← CariFotoku
          </Link>
          <h1 className="text-lg font-bold">Top Up Kredit Foto AI</h1>
          <div className="w-16" />
        </header>

        <p className="text-center text-xs text-[#AAA1B8]">
          Khusus fotografer pengguna aplikasi <b className="text-white">Watermark Pro</b>. 1 kredit = 1 foto
          yang berhasil dikenali AI (plat, motor, warna). Foto yang tidak terbaca tidak memotong kredit.
        </p>

        {loadingUser ? (
          <div className={`${CARD} text-center text-sm text-[#AAA1B8]`}>Memuat...</div>
        ) : !user ? (
          <div className={`${CARD} text-center`}>
            <p className="text-sm text-[#D9CBFF]">
              Masuk dengan <b>Gmail yang sama</b> seperti di aplikasi Watermark Pro, supaya kredit masuk ke
              akunmu.
            </p>
            <button type="button" onClick={login} className={`${BUTTON} mt-4`}>
              Masuk dengan Google
            </button>
          </div>
        ) : (
          <>
            <div className={CARD}>
              <div className="text-[11px] text-[#AAA1B8]">Kredit masuk ke:</div>
              <div className="mt-1 break-all text-sm font-bold">{user.email}</div>
              {account?.registered && (
                <div className="mt-2 text-xs text-[#AAA1B8]">
                  Sisa kredit sekarang:{" "}
                  <b className="text-[#4ADE80]">{photos(account.credits ?? 0)}</b>
                </div>
              )}
              <button type="button" onClick={switchAccount} className={`${GHOST} mt-3`}>
                Bukan akun ini? Ganti Gmail
              </button>
            </div>

            {loadError && (
              <div className={`${CARD} text-center text-sm text-[#FCA5A5]`}>
                {loadError}
                <button
                  type="button"
                  onClick={() => {
                    setLoadError(null);
                    setReloadKey((k) => k + 1);
                  }}
                  className={`${GHOST} mt-3 block w-full`}>
                  Coba lagi
                </button>
              </div>
            )}

            {account && !account.registered && (
              <div className={`${CARD} text-sm text-[#FCD34D]`}>
                {account.message ??
                  "Gmail ini belum terdaftar sebagai fotografer. Masuk dengan Gmail yang sama seperti di aplikasi Watermark Pro."}
              </div>
            )}

            {account?.registered && catalog && stage.kind === "choose" && (
              <div className={CARD}>
                {!canOrder ? (
                  <p className="text-center text-sm text-[#AAA1B8]">Top up belum dibuka. Coba lagi nanti.</p>
                ) : (
                  <>
                    {account.mode === "sandbox" && (
                      <p className="mb-3 rounded-lg bg-[#FCD34D]/15 px-3 py-2 text-xs text-[#FCD34D]">
                        Mode uji coba (Sandbox): pembayaran tidak sungguhan.
                      </p>
                    )}
                    {account.mode === "manual" && (
                      <p className="mb-3 rounded-lg bg-[#7B4FE0]/15 px-3 py-2 text-xs text-[#D9CBFF]">
                        Bayar lewat QRIS (nominal terisi otomatis). Kredit masuk setelah admin mengecek
                        pembayaran, paling lama 24 jam.
                      </p>
                    )}
                    <div className="text-sm font-bold">Pilih paket</div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {catalog.packages.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelected(p.id)}
                          className={`rounded-xl border p-3 text-left transition ${
                            selected === p.id
                              ? "border-[#7B4FE0] bg-[#7B4FE0]/20"
                              : "border-[#302A3A] hover:border-[#7B4FE0]/60"
                          }`}
                        >
                          <div className="text-sm font-bold">{p.label || photos(p.credits)}</div>
                          <div className="text-xs text-[#AAA1B8]">{photos(p.credits)}</div>
                          <div className="mt-1 text-sm font-bold text-[#D9CBFF]">{rupiah(p.price_idr)}</div>
                        </button>
                      ))}
                    </div>

                    {catalog.custom && (
                      <div
                        className={`mt-3 rounded-xl border p-3 ${
                          selected === "custom" ? "border-[#7B4FE0] bg-[#7B4FE0]/10" : "border-[#302A3A]"
                        }`}
                      >
                        <button type="button" onClick={() => setSelected("custom")} className="w-full text-left">
                          <div className="text-sm font-bold">Isi sendiri</div>
                          <div className="text-xs text-[#AAA1B8]">
                            {pricePerPhotoText(catalog.custom)} per foto · min {rupiah(catalog.custom.minIdr)}
                          </div>
                        </button>
                        {selected === "custom" && (
                          <div className="mt-3">
                            <div className="flex gap-2">
                              {(["idr", "photos"] as const).map((by) => (
                                <button
                                  key={by}
                                  type="button"
                                  onClick={() => setCustomBy(by)}
                                  className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold ${
                                    customBy === by ? "bg-[#7B4FE0] text-white" : "bg-[#23143D] text-[#AAA1B8]"
                                  }`}
                                >
                                  {by === "idr" ? "Nominal Rupiah" : "Jumlah foto"}
                                </button>
                              ))}
                            </div>
                            <input
                              inputMode="numeric"
                              value={customValue}
                              onChange={(e) => setCustomValue(e.target.value.replace(/\D/g, "").slice(0, 9))}
                              placeholder={customBy === "idr" ? "mis. 50000" : "mis. 10000"}
                              className="mt-2 w-full rounded-lg border border-[#302A3A] bg-[#100E17] px-3 py-2 text-sm outline-none focus:border-[#7B4FE0]"
                            />
                            {customValue && customQuote && (
                              <div
                                className={`mt-2 text-xs ${customQuote.ok ? "text-[#4ADE80]" : "text-[#FCA5A5]"}`}
                              >
                                {customQuote.ok
                                  ? `Bayar ${rupiah(customQuote.amount)} → dapat ${photos(customQuote.credits)}`
                                  : customQuote.reason}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {actionError && <p className="mt-3 text-sm text-[#FCA5A5]">{actionError}</p>}

                    <button
                      type="button"
                      onClick={pay}
                      disabled={busy || !selected || (selected === "custom" && !customQuote?.ok)}
                      className={`${BUTTON} mt-4`}
                    >
                      {busy ? "Membuat kode QRIS..." : "Bayar pakai QRIS"}
                    </button>
                  </>
                )}
              </div>
            )}

            {stage.kind === "paying" && (
              <div className={`${CARD} text-center`}>
                <div className="text-sm text-[#AAA1B8]">Scan pakai e-wallet / m-banking</div>
                <div className="mt-1 text-2xl font-bold">{rupiah(stage.order.amount)}</div>
                <div className="text-xs text-[#AAA1B8]">untuk {photos(stage.order.credits)}</div>
                {qrSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qrSrc} alt="Kode QRIS pembayaran" className="mx-auto mt-4 w-64 rounded-xl bg-white p-2" />
                ) : stage.order.qrString ? (
                  <p className="mt-4 text-sm text-[#AAA1B8]">Menyiapkan kode QR...</p>
                ) : (
                  <p className="mt-4 text-sm text-[#FCA5A5]">Gambar QR tidak tersedia. Coba buat lagi.</p>
                )}
                {stage.order.manual ? (
                  <>
                    <p className="mt-3 rounded-lg bg-[#7B4FE0]/15 px-3 py-2 text-xs text-[#D9CBFF]">
                      Nominal sudah terisi otomatis. Bayar <b>persis {rupiah(stage.order.amount)}</b>, termasuk 3 angka
                      terakhirnya, supaya pembayaranmu mudah dicocokkan.
                    </p>
                    <p className="mt-2 text-xs text-[#AAA1B8]">
                      Kredit masuk setelah admin mengecek pembayaran (paling lama 24 jam). Halaman ini otomatis
                      berubah begitu kredit masuk, dan bisa kamu tutup.
                    </p>
                    {qrSrc && (
                      <a href={qrSrc} download={`qris-${stage.order.amount}.png`} className={`${GHOST} mt-3 inline-block`}>
                        Simpan gambar QR
                      </a>
                    )}
                    {claimedOrderId === stage.order.orderId ? (
                      <p className="mt-3 rounded-lg bg-[#16A34A]/15 px-3 py-2 text-sm font-bold text-[#4ADE80]">
                        ✅ Admin sudah diberi tahu. Kredit masuk setelah pembayaranmu dicek.
                      </p>
                    ) : (
                      <button
                        type="button"
                        disabled={claiming}
                        onClick={() => sayPaid(stage.order.orderId)}
                        className={`${BUTTON} mt-3`}
                      >
                        {claiming ? "Memberi tahu admin..." : "✅ Saya sudah bayar"}
                      </button>
                    )}
                    {claimError && <p className="mt-2 text-xs text-[#FCA5A5]">{claimError}</p>}
                    <a
                      href={whatsAppProofLink(stage.order, user.email)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${GHOST} mt-3 inline-block`}
                    >
                      Kirim bukti ke WhatsApp (kalau perlu)
                    </a>
                  </>
                ) : (
                  <>
                    <div className="mt-3 text-xs text-[#AAA1B8]">
                      Berlaku {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")} lagi · halaman
                      ini otomatis berubah setelah pembayaran berhasil.
                    </div>
                    <p className="mt-2 text-[11px] text-[#AAA1B8]">
                      Di HP yang sama? Tekan lama gambar QR untuk menyimpannya, lalu buka di aplikasi e-wallet.
                    </p>
                  </>
                )}
                <button type="button" onClick={() => setStage({ kind: "choose" })} className={`${GHOST} mt-4`}>
                  {stage.order.manual ? "Buat pesanan lain" : "Batal / pilih ulang"}
                </button>
              </div>
            )}

            {stage.kind === "paid" && (
              <div className={`${CARD} text-center`}>
                <div className="text-4xl">✅</div>
                <div className="mt-2 text-lg font-bold">Pembayaran berhasil!</div>
                <div className="mt-1 text-sm text-[#D9CBFF]">+{photos(stage.credits)} masuk ke akunmu.</div>
                {stage.balance !== null && (
                  <div className="mt-1 text-xs text-[#AAA1B8]">Sisa kredit sekarang: {photos(stage.balance)}</div>
                )}
                <p className="mt-3 text-xs text-[#AAA1B8]">
                  Buka aplikasi Watermark Pro: saldo di kartu &quot;Sisa Kredit Foto AI&quot; ikut bertambah.
                </p>
                <button type="button" onClick={() => setStage({ kind: "choose" })} className={`${GHOST} mt-4`}>
                  Top up lagi
                </button>
              </div>
            )}

            {stage.kind === "ended" && (
              <div className={`${CARD} text-center`}>
                <p className="text-sm text-[#FCD34D]">{stage.message}</p>
                <button type="button" onClick={() => setStage({ kind: "choose" })} className={`${BUTTON} mt-4`}>
                  Pilih lagi
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
