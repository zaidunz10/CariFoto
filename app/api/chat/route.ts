import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isRiderChatId } from "@/lib/chat";
import { getServiceSupabaseClient } from "@/lib/supabase-server";
import type { ChatMessage } from "@/lib/types";

// Rider Live Chat goes through this route: the public Supabase key cannot read or write the
// messages table (see 20261218_private_chat_step2.sql in the app repo). A rider proves who
// they are with their rider id plus a secret that only their browser holds. The first
// request for a rider id registers the secret's hash; later requests must match it.

const MESSAGE_COLUMNS =
  "id,session_id,sender_type,sender_name,sender_id,receiver_id,message_text,photo_url,is_read,created_at";
const SECRET_REGEX = /^[a-f0-9]{64}$/;
const MAX_TEXT_LENGTH = 4000;
const MAX_NAME_LENGTH = 50;
const MAX_URL_LENGTH = 2000;
// Inline images (lib/chat-upload.ts fallback) are at most 450 KB, about 600 K characters.
const MAX_DATA_URL_LENGTH = 650_000;
const MAX_HISTORY = 500;
const SEND_LIMIT_PER_MINUTE = 20;

const recentSends = new Map<string, number[]>();

function fail(status: number, error: string, code?: string) {
  return NextResponse.json({ error, ...(code ? { code } : {}) }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function ok(payload: Record<string, unknown>) {
  return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Akun fotografer (email / nomor akun Google) tidak dikirim ke browser rider. Widget hanya
 * membandingkan dengan id rider sendiri, jadi pihak fotografer cukup ditulis "PHOTOGRAPHER".
 */
function forRider(row: ChatMessage): ChatMessage {
  if (row.sender_type === "RIDER") return { ...row, receiver_id: "PHOTOGRAPHER" };
  if (row.sender_type === "PHOTOGRAPHER") return { ...row, sender_id: "PHOTOGRAPHER" };
  return row;
}

function hashSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

type ServiceClient = NonNullable<ReturnType<typeof getServiceSupabaseClient>>;

/** Registers the rider on first use; returns the realtime topic, or null if the secret is wrong. */
async function authenticateRider(
  db: ServiceClient,
  riderId: string,
  secret: string,
): Promise<string | null> {
  const secretHash = hashSecret(secret);
  const read = () =>
    db.from("chat_riders").select("secret_hash,topic").eq("rider_id", riderId).maybeSingle();

  let { data, error } = await read();
  if (error) throw error;
  if (!data) {
    const { error: insertError } = await db
      .from("chat_riders")
      .upsert({ rider_id: riderId, secret_hash: secretHash }, {
        onConflict: "rider_id",
        ignoreDuplicates: true,
      });
    if (insertError) throw insertError;
    ({ data, error } = await read());
    if (error) throw error;
  }
  if (!data || data.secret_hash !== secretHash) return null;
  return `chat-rider:${data.topic}`;
}

function cleanName(raw: unknown) {
  const value = String(raw ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return [...value].slice(0, MAX_NAME_LENGTH).join("") || "Rider";
}

/** undefined = no photo, null = not allowed. */
function cleanPhotoUrl(raw: unknown): string | null | undefined {
  const value = String(raw ?? "").trim();
  if (!value) return undefined;
  if (value.startsWith("data:")) {
    return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) &&
      value.length <= MAX_DATA_URL_LENGTH
      ? value
      : null;
  }
  if (value.length > MAX_URL_LENGTH) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

function allowSend(riderId: string) {
  const now = Date.now();
  const recent = (recentSends.get(riderId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= SEND_LIMIT_PER_MINUTE) {
    recentSends.set(riderId, recent);
    return false;
  }
  recent.push(now);
  recentSends.set(riderId, recent);
  if (recentSends.size > 5000) recentSends.clear();
  return true;
}

/** Push notification to the photographer's phone. Never fails the send. */
async function notifyPhotographer(messageId: number) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return;
  await fetch(`${url}/functions/v1/chat-push`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${anonKey}`,
      apikey: anonKey,
    },
    body: JSON.stringify({ messageId }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => undefined);
}

export async function POST(request: NextRequest) {
  const db = getServiceSupabaseClient();
  if (!db) return fail(503, "Live Chat belum disetel di server.", "NOT_CONFIGURED");

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return fail(400, "Permintaan tidak valid.");

  const riderId = String(body.riderId ?? "");
  const secret = String(body.riderSecret ?? "");
  // Hanya id rider ("rider_..."). Id fotografer (email / nomor akun Google, ada di pesan lama)
  // tidak boleh didaftarkan, karena riwayat di bawah dicari berdasarkan id ini.
  if (!isRiderChatId(riderId) || !SECRET_REGEX.test(secret)) {
    return fail(400, "Identitas chat tidak valid.", "INVALID_RIDER");
  }

  try {
    const topic = await authenticateRider(db, riderId, secret);
    if (!topic) {
      return fail(403, "Identitas chat ini dipakai perangkat lain.", "RIDER_SECRET_MISMATCH");
    }

    switch (String(body.action ?? "")) {
      case "auth":
        return ok({ topic });

      case "list": {
        // Pesan yang dikirim rider ini, dan balasan fotografer untuknya. Jenis pengirim ikut
        // dicek supaya pesan rider lain ke fotografer tidak pernah ikut terbaca.
        const [sent, received] = await Promise.all([
          db.from("messages").select(MESSAGE_COLUMNS)
            .eq("sender_type", "RIDER").eq("sender_id", riderId)
            .order("id", { ascending: false }).limit(MAX_HISTORY),
          db.from("messages").select(MESSAGE_COLUMNS)
            .eq("sender_type", "PHOTOGRAPHER").eq("receiver_id", riderId)
            .order("id", { ascending: false }).limit(MAX_HISTORY),
        ]);
        if (sent.error) throw sent.error;
        if (received.error) throw received.error;
        const byId = new Map<number, ChatMessage>();
        for (const row of [...(sent.data ?? []), ...(received.data ?? [])] as ChatMessage[]) {
          byId.set(Number(row.id), row);
        }
        const messages = [...byId.values()]
          .sort((a, b) => Number(b.id) - Number(a.id))
          .slice(0, MAX_HISTORY)
          .map(forRider);
        return ok({ topic, messages });
      }

      case "send": {
        const sessionId = Number(body.sessionId);
        const messageText = String(body.messageText ?? "").replace(/\u0000/g, "").trim();
        const photoUrl = cleanPhotoUrl(body.photoUrl);
        if (
          !Number.isSafeInteger(sessionId) || sessionId <= 0 ||
          photoUrl === null ||
          (!messageText && !photoUrl) ||
          [...messageText].length > MAX_TEXT_LENGTH
        ) {
          return fail(400, "Pesan tidak valid.", "INVALID_MESSAGE");
        }
        if (!allowSend(riderId)) {
          return fail(429, "Terlalu banyak pesan, tunggu sebentar ya.", "RATE_LIMITED");
        }

        const { data: session, error: sessionError } = await db
          .from("sessions")
          .select("id")
          .eq("id", sessionId)
          .is("deleted_at", null)
          .maybeSingle();
        if (sessionError) throw sessionError;
        if (!session) return fail(404, "Sesi foto tidak ditemukan.", "SESSION_NOT_FOUND");

        const { data, error } = await db
          .from("messages")
          .insert({
            session_id: sessionId,
            sender_type: "RIDER",
            sender_name: cleanName(body.senderName),
            sender_id: riderId,
            // The database fills in the session owner (trigger fill_rider_message_receiver).
            receiver_id: "PHOTOGRAPHER",
            message_text: messageText,
            photo_url: photoUrl ?? null,
            is_read: false,
          })
          .select(MESSAGE_COLUMNS)
          .single();
        if (error) throw error;
        await notifyPhotographer(Number(data.id));
        return ok({ message: forRider(data as ChatMessage) });
      }

      case "read": {
        const ids = (Array.isArray(body.messageIds) ? body.messageIds : [])
          .map((v) => Number(v))
          .filter((v) => Number.isSafeInteger(v) && v > 0)
          .slice(0, 500);
        if (ids.length === 0) return ok({ updated: 0 });
        const { data, error } = await db
          .from("messages")
          .update({ is_read: true })
          .in("id", ids)
          .eq("receiver_id", riderId)
          .eq("sender_type", "PHOTOGRAPHER")
          .select("id");
        if (error) throw error;
        return ok({ updated: data?.length ?? 0 });
      }

      default:
        return fail(400, "Aksi tidak dikenal.", "INVALID_ACTION");
    }
  } catch (error) {
    console.error("Live Chat API error:", error);
    return fail(500, "Live Chat sedang bermasalah, coba lagi sebentar.");
  }
}
