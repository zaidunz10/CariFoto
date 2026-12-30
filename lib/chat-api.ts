import type { ChatMessage } from "./types";

/** Error from /api/chat, with the server's code (e.g. RIDER_SECRET_MISMATCH). */
export class ChatApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ChatApiError";
  }
}

export interface RiderCredentials {
  riderId: string;
  riderSecret: string;
}

async function callChatApi<T>(
  credentials: RiderCredentials,
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ ...payload, ...credentials, action }),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new ChatApiError(
      typeof data.error === "string" ? data.error : "Live Chat sedang bermasalah.",
      response.status,
      typeof data.code === "string" ? data.code : undefined,
    );
  }
  return data as T;
}

/** The rider's realtime topic (Supabase Broadcast). Registers the rider on first use. */
export function authenticateRider(credentials: RiderCredentials) {
  return callChatApi<{ topic: string }>(credentials, "auth");
}

/** Newest first, at most 500. */
export function fetchRiderMessages(credentials: RiderCredentials) {
  return callChatApi<{ topic: string; messages: ChatMessage[] }>(credentials, "list");
}

export function sendRiderMessage(
  credentials: RiderCredentials,
  message: {
    sessionId: number;
    senderName: string;
    messageText: string;
    photoUrl?: string | null;
  },
) {
  return callChatApi<{ message: ChatMessage }>(credentials, "send", message);
}

export function markRiderMessagesRead(
  credentials: RiderCredentials,
  messageIds: Array<number | string>,
) {
  return callChatApi<{ updated: number }>(credentials, "read", { messageIds });
}
