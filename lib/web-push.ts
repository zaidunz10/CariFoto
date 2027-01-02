// Pengirim Web Push tanpa library: enkripsi isi pesan (RFC 8291, aes128gcm) dan tanda tangan
// VAPID (RFC 8292, ES256). Server saja. Diuji dengan contoh di RFC 8291 bagian 5.
import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  randomBytes,
  sign as signData,
  type ECDH,
} from "node:crypto";

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidKeys {
  /** Kunci publik P-256 tanpa kompresi (65 byte), base64url. */
  publicKey: string;
  /** Kunci privat (32 byte), base64url. */
  privateKey: string;
  /** mailto: atau https:, identitas pengirim untuk layanan push. */
  subject: string;
}

export function fromBase64Url(value: string): Buffer {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export function toBase64Url(value: Buffer | Uint8Array): string {
  return Buffer.from(value).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function hmac(key: Buffer, data: Buffer): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

/**
 * Enkripsi isi pesan untuk satu langganan (RFC 8291). `ephemeral` dan `salt` hanya diisi tes;
 * biasanya dibuat acak setiap pesan.
 */
export function encryptPushPayload(
  payload: Buffer,
  uaPublicKey: Buffer,
  authSecret: Buffer,
  options: { ephemeral?: ECDH; salt?: Buffer; recordSize?: number } = {},
): Buffer {
  if (uaPublicKey.length !== 65 || uaPublicKey[0] !== 0x04) throw new Error("Kunci p256dh tidak valid");
  if (authSecret.length < 16) throw new Error("Kunci auth tidak valid");
  const ephemeral = options.ephemeral ?? createECDH("prime256v1");
  if (!options.ephemeral) ephemeral.generateKeys();
  const asPublic = ephemeral.getPublicKey();
  const salt = options.salt ?? randomBytes(16);
  const recordSize = options.recordSize ?? 4096;

  const ecdhSecret = ephemeral.computeSecret(uaPublicKey);
  const prkKey = hmac(authSecret, ecdhSecret);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "utf8"), uaPublicKey, asPublic, Buffer.from([1])]);
  const ikm = hmac(prkKey, keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "binary")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "binary")).subarray(0, 12);

  // Satu record: isi + penanda record terakhir (0x02), tanpa padding tambahan.
  if (payload.length + 1 + 16 > recordSize) throw new Error("Isi notifikasi terlalu panjang");
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(recordSize, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, encrypted]);
}

/** Token VAPID (JWT ES256) untuk alamat layanan push `audience` (mis. https://fcm.googleapis.com). */
export function createVapidJwt(audience: string, vapid: VapidKeys, expiresAtSeconds: number): string {
  const publicKey = fromBase64Url(vapid.publicKey);
  if (publicKey.length !== 65) throw new Error("VAPID_PUBLIC_KEY tidak valid");
  const key = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: vapid.privateKey,
      x: toBase64Url(publicKey.subarray(1, 33)),
      y: toBase64Url(publicKey.subarray(33, 65)),
    },
    format: "jwk",
  });
  const header = toBase64Url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = toBase64Url(Buffer.from(JSON.stringify({ aud: audience, exp: expiresAtSeconds, sub: vapid.subject })));
  const signature = signData("sha256", Buffer.from(`${header}.${body}`), { key, dsaEncoding: "ieee-p1363" });
  return `${header}.${body}.${toBase64Url(signature)}`;
}

export type PushResult =
  | { ok: true }
  | { ok: false; gone: boolean; retry: boolean; status: number; message: string };

/** Kirim satu notifikasi. gone = langganan sudah tidak berlaku (hapus dari database). */
export async function sendWebPush(
  subscription: PushSubscriptionKeys,
  data: Record<string, unknown>,
  vapid: VapidKeys,
  options: { ttlSeconds?: number; urgency?: "normal" | "high"; topic?: string } = {},
): Promise<PushResult> {
  let endpoint: URL;
  try {
    endpoint = new URL(subscription.endpoint);
  } catch {
    return { ok: false, gone: true, retry: false, status: 0, message: "Alamat langganan tidak valid" };
  }
  if (endpoint.protocol !== "https:") {
    return { ok: false, gone: true, retry: false, status: 0, message: "Alamat langganan bukan https" };
  }
  let body: Buffer;
  try {
    body = encryptPushPayload(
      Buffer.from(JSON.stringify(data), "utf8"),
      fromBase64Url(subscription.p256dh),
      fromBase64Url(subscription.auth),
    );
  } catch (error) {
    return { ok: false, gone: true, retry: false, status: 0, message: error instanceof Error ? error.message : "Enkripsi gagal" };
  }
  const jwt = createVapidJwt(endpoint.origin, vapid, Math.floor(Date.now() / 1000) + 12 * 60 * 60);
  const headers: Record<string, string> = {
    "Content-Type": "application/octet-stream",
    "Content-Encoding": "aes128gcm",
    TTL: String(options.ttlSeconds ?? 24 * 60 * 60),
    Urgency: options.urgency ?? "normal",
    Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
  };
  if (options.topic) headers.Topic = options.topic.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  try {
    const response = await fetch(endpoint.href, {
      method: "POST",
      headers,
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status >= 200 && response.status < 300) return { ok: true };
    const message = (await response.text().catch(() => "")).slice(0, 200);
    return {
      ok: false,
      gone: response.status === 404 || response.status === 410,
      retry: response.status === 429 || response.status >= 500,
      status: response.status,
      message,
    };
  } catch (error) {
    return { ok: false, gone: false, retry: true, status: 0, message: error instanceof Error ? error.message : "Jaringan" };
  }
}

/** Kunci VAPID dari environment server, atau null kalau belum disetel. */
export function vapidFromEnv(): VapidKeys | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: process.env.VAPID_SUBJECT?.trim() || "https://carifotoku.com" };
}
