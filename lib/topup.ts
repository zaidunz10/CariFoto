// Top up kredit foto AI untuk fotografer (aplikasi Watermark Pro), dibayar lewat QRIS.
// Server (Edge Function credit-topup) yang menentukan harga & kredit; angka di sini hanya tampilan.

import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

export interface CreditPackage {
  id: string;
  credits: number;
  price_idr: number;
  label: string | null;
}

export interface CustomTopUpRule {
  /** Harga per 1.000 foto, mis. 3750 = Rp3,75 per foto. */
  pricePer1000Photos: number;
  minIdr: number;
  maxIdr: number;
  roundingIdr: number;
}

export interface TopUpCatalog {
  packages: CreditPackage[];
  sandbox: boolean;
  enabled: boolean;
  custom: CustomTopUpRule | null;
}

export interface TopUpAccount {
  email: string;
  registered: boolean;
  credits: number | null;
  message: string | null;
  /** midtrans = kredit otomatis; manual = QRIS pribadi, dicek admin; sandbox = uji coba admin. */
  mode?: "midtrans" | "manual" | "sandbox" | "off";
  /** Server mengizinkan akun ini membuat tagihan. */
  canOrder?: boolean;
  isAdmin?: boolean;
  /** Pesanan QRIS pribadi yang masih menunggu dicek admin. */
  pendingManual?: TopUpOrder | null;
}

export interface TopUpOrder {
  orderId: string;
  qrUrl: string | null;
  qrString: string | null;
  amount: number;
  credits: number;
  expiresAt: string;
  sandbox: boolean;
  /** QRIS pribadi: kredit masuk setelah admin mengecek pembayaran. */
  manual?: boolean;
}

export interface ManualOrderRow {
  order_id: string;
  email: string;
  credits: number;
  gross_amount: number;
  status: string;
  created_at: string;
  expires_at: string | null;
  paid_at: string | null;
}

export interface TopUpStatus {
  orderId: string;
  status: "creating" | "pending" | "paid" | "expired" | "failed";
  credits: number;
  balance: number | null;
}

export type CustomBy = "idr" | "photos";

export type CustomQuote =
  | { ok: true; amount: number; credits: number }
  | { ok: false; reason: string };

/** Sama dengan quoteCustom di server credit-topup. */
export function quoteCustom(rule: CustomTopUpRule, by: CustomBy, value: number): CustomQuote {
  if (!Number.isSafeInteger(value) || value <= 0) return { ok: false, reason: "Isi angkanya dulu." };
  const amount =
    by === "idr"
      ? value
      : Math.ceil(Math.floor((value * rule.pricePer1000Photos + 999) / 1000) / rule.roundingIdr) * rule.roundingIdr;
  if (amount < rule.minIdr) return { ok: false, reason: `Minimal top up ${rupiah(rule.minIdr)}.` };
  if (amount > rule.maxIdr) return { ok: false, reason: `Maksimal top up ${rupiah(rule.maxIdr)} sekali bayar.` };
  const credits = Math.floor((amount * 1000) / rule.pricePer1000Photos);
  if (credits < 1) return { ok: false, reason: "Nominal terlalu kecil." };
  return { ok: true, amount, credits };
}

export function rupiah(value: number): string {
  return "Rp" + Math.round(value).toLocaleString("id-ID");
}

export function photos(value: number): string {
  return `${Math.round(value).toLocaleString("id-ID")} foto`;
}

/** "Rp3,75" dari 3750 per 1.000 foto. */
export function pricePerPhotoText(rule: CustomTopUpRule): string {
  const whole = Math.floor(rule.pricePer1000Photos / 1000);
  const fraction = String(rule.pricePer1000Photos % 1000).padStart(3, "0").replace(/0+$/, "");
  return fraction ? `Rp${whole.toLocaleString("id-ID")},${fraction}` : `Rp${whole.toLocaleString("id-ID")}`;
}

export class TopUpError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

/** Panggil credit-topup. Saat login, supabase-js mengirim access token Google user sebagai Authorization. */
async function call<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new TopUpError("Website belum tersambung ke server.");
  const { data, error } = await supabase.functions.invoke("credit-topup", { body });
  if (error) {
    let message = "Terjadi gangguan. Coba lagi sebentar.";
    let code: string | undefined;
    if (error instanceof FunctionsHttpError) {
      const payload = await error.context.json().catch(() => null);
      if (payload?.error) message = String(payload.error);
      if (payload?.code) code = String(payload.code);
    }
    throw new TopUpError(message, code);
  }
  return data as T;
}

export const fetchCatalog = () => call<TopUpCatalog>({ action: "packages" });
export const fetchAccount = () => call<TopUpAccount>({ action: "account" });
export const createPackageOrder = (packageId: string) => call<TopUpOrder>({ action: "create", packageId });
export const createCustomOrder = (by: CustomBy, value: number) =>
  call<TopUpOrder>({ action: "create", custom: { by, value } });
export const fetchOrderStatus = (orderId: string) => call<TopUpStatus>({ action: "status", orderId });

// ---- Admin (QRIS pribadi) ----
export const adminListOrders = () => call<{ orders: ManualOrderRow[] }>({ action: "admin_list" });
export const adminConfirmOrder = (orderId: string) =>
  call<{ ok: boolean; alreadyPaid: boolean; balance: number | null }>({ action: "admin_confirm", orderId });
export const adminRejectOrder = (orderId: string) => call<{ ok: boolean }>({ action: "admin_reject", orderId });

/** Gambar QR (data URL PNG) dari teks QRIS. */
export async function qrDataUrl(text: string): Promise<string> {
  const QRCode = await import("qrcode");
  return QRCode.toDataURL(text, { errorCorrectionLevel: "M", margin: 2, width: 512 });
}
