"use client";

import type { User } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  type ManualOrderRow,
  TopUpError,
  adminConfirmOrder,
  adminListOrders,
  adminRejectOrder,
  photos,
  rupiah,
} from "@/lib/topup";

const CARD = "w-full rounded-2xl border border-[#302A3A] bg-[#181520] p-4 shadow-xl";
const GHOST =
  "rounded-xl border border-[#302A3A] px-3 py-2 text-xs font-bold text-[#D9CBFF] transition hover:border-[#7B4FE0] disabled:opacity-50";

const STATUS_LABEL: Record<string, { text: string; color: string }> = {
  pending: { text: "Menunggu", color: "text-[#FCD34D]" },
  paid: { text: "Lunas", color: "text-[#4ADE80]" },
  expired: { text: "Lewat 24 jam", color: "text-[#AAA1B8]" },
  failed: { text: "Ditolak", color: "text-[#FCA5A5]" },
};

function timeText(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

/** Admin: cocokkan mutasi QRIS pribadi dengan pesanan, lalu tandai lunas (kredit masuk otomatis). */
export default function TopUpAdminPage() {
  const [user, setUser] = useState<User | null>(null);
  const [loadingUser, setLoadingUser] = useState<boolean>(() => Boolean(supabase));
  const [orders, setOrders] = useState<ManualOrderRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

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

  useEffect(() => {
    if (!user) return;
    let active = true;
    adminListOrders()
      .then((res) => {
        if (!active) return;
        setError(null);
        setOrders(res.orders);
      })
      .catch((err) => active && setError(err instanceof TopUpError ? err.message : "Gagal memuat pesanan."));
    return () => {
      active = false;
    };
  }, [user, reloadKey]);

  async function login() {
    if (!supabase) return;
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=/topup/admin`,
        queryParams: { prompt: "select_account" },
      },
    });
  }

  async function confirmPaid(o: ManualOrderRow) {
    const ok = window.confirm(
      `Uang ${rupiah(o.gross_amount)} SUDAH masuk ke QRIS kamu?\n\n` +
        `${photos(o.credits)} akan ditambahkan ke ${o.email}. Tidak bisa dibatalkan.`,
    );
    if (!ok) return;
    setBusyId(o.order_id);
    try {
      const res = await adminConfirmOrder(o.order_id);
      window.alert(
        res.alreadyPaid
          ? "Pesanan ini sudah lunas sebelumnya (kredit tidak ditambah dua kali)."
          : `Berhasil. Saldo ${o.email} sekarang ${photos(res.balance ?? 0)}.`,
      );
      setReloadKey((k) => k + 1);
    } catch (err) {
      window.alert(err instanceof TopUpError ? err.message : "Gagal. Coba lagi.");
    } finally {
      setBusyId(null);
    }
  }

  async function reject(o: ManualOrderRow) {
    if (!window.confirm(`Tolak pesanan ${rupiah(o.gross_amount)} dari ${o.email}?`)) return;
    setBusyId(o.order_id);
    try {
      await adminRejectOrder(o.order_id);
      setReloadKey((k) => k + 1);
    } catch (err) {
      window.alert(err instanceof TopUpError ? err.message : "Gagal. Coba lagi.");
    } finally {
      setBusyId(null);
    }
  }

  const waiting = (orders ?? []).filter((o) => o.status === "pending");
  const others = (orders ?? []).filter((o) => o.status !== "pending");

  function Row({ o }: { o: ManualOrderRow }) {
    const label = STATUS_LABEL[o.status] ?? { text: o.status, color: "text-[#AAA1B8]" };
    return (
      <div className={CARD}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xl font-bold">{rupiah(o.gross_amount)}</div>
            <div className="text-xs text-[#AAA1B8]">
              {photos(o.credits)} · {timeText(o.created_at)}
            </div>
            <div className="mt-1 break-all text-xs text-[#D9CBFF]">{o.email}</div>
          </div>
          <div className={`text-xs font-bold ${label.color}`}>{label.text}</div>
        </div>
        {o.status !== "paid" && (
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busyId === o.order_id}
              onClick={() => confirmPaid(o)}
              className="flex-1 rounded-xl bg-[#16A34A] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              ✔ Uang sudah masuk
            </button>
            {o.status === "pending" && (
              <button type="button" disabled={busyId === o.order_id} onClick={() => reject(o)} className={GHOST}>
                Tolak
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <main className="min-h-screen w-full bg-[#100E17] px-4 py-6 pb-16 text-white sm:px-8">
      <div className="mx-auto flex max-w-md flex-col gap-3">
        <header className="flex items-center justify-between border-b border-[#302A3A] pb-4">
          <Link href="/topup" className="text-sm font-bold text-[#D9CBFF]">
            ← Top Up
          </Link>
          <h1 className="text-lg font-bold">Cek Pembayaran QRIS</h1>
          <button type="button" onClick={() => setReloadKey((k) => k + 1)} className={GHOST}>
            Muat ulang
          </button>
        </header>

        <p className="text-xs text-[#AAA1B8]">
          Cocokkan nominal (termasuk 3 angka terakhir) dengan mutasi QRIS kamu. Tekan &quot;Uang sudah masuk&quot;
          hanya setelah uangnya benar-benar masuk.
        </p>

        {loadingUser ? (
          <div className={`${CARD} text-center text-sm text-[#AAA1B8]`}>Memuat...</div>
        ) : !user ? (
          <button
            type="button"
            onClick={login}
            className="rounded-xl bg-[#7B4FE0] px-4 py-3 text-sm font-bold text-white"
          >
            Masuk dengan Google (admin)
          </button>
        ) : error ? (
          <div className={`${CARD} text-sm text-[#FCA5A5]`}>{error}</div>
        ) : !orders ? (
          <div className={`${CARD} text-center text-sm text-[#AAA1B8]`}>Memuat pesanan...</div>
        ) : (
          <>
            <div className="mt-2 text-sm font-bold">Menunggu dicek ({waiting.length})</div>
            {waiting.length === 0 && <div className="text-xs text-[#AAA1B8]">Tidak ada.</div>}
            {waiting.map((o) => (
              <Row key={o.order_id} o={o} />
            ))}
            {others.length > 0 && <div className="mt-4 text-sm font-bold">3 hari terakhir</div>}
            {others.map((o) => (
              <Row key={o.order_id} o={o} />
            ))}
          </>
        )}
      </div>
    </main>
  );
}
