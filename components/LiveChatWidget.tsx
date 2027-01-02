"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { trackEvent } from "@/lib/analytics";
import InAppDownloadFallbackModal, {
  type InAppFallbackPhoto,
} from "@/components/InAppDownloadFallbackModal";
import {
  buildChatThreadSummaries,
  extractCopyablePaymentTargets,
  formatChatTime,
  formatMessagePreviewText,
  getChatMessageReadState,
  getMessageTimestampMs,
  getOrCreateGuestRiderId,
  getOrCreateRiderSecret,
  getStoredReadTimestamps,
  getStoredRiderName,
  isRiderChatId,
  mergeRealtimeChatMessage,
  parseChatPhotoAttachment,
  parseWhatsAppBoldSegments,
  resetRiderIdentity,
  saveRiderChatStatus,
  saveSessionReadTimestamp,
  saveStoredRiderName,
  shouldLoadChatOnPageOpen,
  type ChatMessageReadState,
  type ChatPhotoAttachment,
  type LiveChatOpenSignal,
} from "@/lib/chat";
import {
  ChatApiError,
  fetchRiderMessages,
  markRiderMessagesRead,
  sendRiderMessage,
} from "@/lib/chat-api";
import {
  isSupportedChatImageFile,
  uploadChatImageAttachment,
} from "@/lib/chat-upload";
import {
  copyTextToClipboard,
  downloadDirectImageUrlCrossPlatform,
  downloadPhotoCrossPlatform,
} from "@/lib/client-download";
import { BROWSER_SESSION_COLUMNS } from "@/lib/session-columns";
import { supabase } from "@/lib/supabase";
import type { ChatMessage, Session } from "@/lib/types";
import { formatSessionDayDate } from "@/lib/whatsapp";

export type { LiveChatOpenSignal };

interface LiveChatWidgetProps {
  sessions: Session[];
  activeSessionId?: number | null;
  hasBottomNav?: boolean;
  /** Halaman sesi dengan bilah pesan di bawah: tombol chat naik di atasnya. */
  aboveActionBar?: boolean;
  externalOpenSignal?: LiveChatOpenSignal | null;
}

function ChatReadStatusTicks({
  state,
  className = "",
}: {
  state: ChatMessageReadState;
  className?: string;
}) {
  if (state === "pending") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        aria-label="Mengirim"
        className={`h-3 w-3 shrink-0 ${className}`}
      >
        <circle cx="12" cy="12" r="9" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
      </svg>
    );
  }

  if (state === "read") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.3}
        aria-label="Sudah dibaca"
        className={`h-3.5 w-3.5 shrink-0 ${className}`}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M2 12.5l4.5 4.5L15 7.5" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M8.5 13l4 4L21.5 7.5" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.3}
      aria-label="Terkirim"
      className={`h-3.5 w-3.5 shrink-0 ${className}`}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

const SCROLLBAR_CLASS =
  "[&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/15 hover:[&::-webkit-scrollbar-thumb]:bg-white/25";

function getInitials(label: string): string {
  const cleaned = label.replace(/^@/, "").trim();
  if (!cleaned) return "FT";
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function ChatAttachmentImage({
  src,
  fallbackUrls,
  alt,
  className,
  onImageLoad,
}: {
  src: string;
  fallbackUrls: string[];
  alt: string;
  className: string;
  onImageLoad?: () => void;
}) {
  const [attemptIndex, setAttemptIndex] = useState(0);
  const candidates = [src, ...fallbackUrls];
  const currentSrc = candidates[attemptIndex] || null;

  if (!currentSrc) {
    return (
      <div className="flex h-24 w-full flex-col items-center justify-center gap-1 bg-black/25 px-3 text-center text-[11px] text-white/60">
        <span>Preview tidak tersedia</span>
        <span className="max-w-full truncate text-[10px] opacity-75">{alt}</span>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={currentSrc}
      alt={alt}
      onLoad={() => onImageLoad?.()}
      onError={() => setAttemptIndex((prev) => prev + 1)}
      className={className}
    />
  );
}

export default function LiveChatWidget({
  sessions,
  activeSessionId = null,
  hasBottomNav = false,
  aboveActionBar = false,
  externalOpenSignal = null,
}: LiveChatWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [shouldRenderPanel, setShouldRenderPanel] = useState(false);
  const [isPanelVisible, setIsPanelVisible] = useState(false);
  const [viewMode, setViewMode] = useState<"inbox" | "chat">(
    activeSessionId ? "chat" : "inbox",
  );
  const [riderId, setRiderId] = useState("");
  const [riderSecret, setRiderSecret] = useState("");
  const [realtimeTopic, setRealtimeTopic] = useState<string | null>(null);
  // Server chat baru dihubungi bila rider punya riwayat atau membuka Live Chat.
  const [isChatActive, setIsChatActive] = useState(false);
  const [riderName, setRiderName] = useState("Rider");
  const [isEditingName, setIsEditingName] = useState(false);
  const [isPickingNewChat, setIsPickingNewChat] = useState(false);
  const [sessionSearchQuery, setSessionSearchQuery] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(
    activeSessionId,
  );
  const [allMessages, setAllMessages] = useState<ChatMessage[]>([]);
  const [extraSessions, setExtraSessions] = useState<Record<number, Session>>(
    {},
  );
  const [readTimestamps, setReadTimestamps] = useState<Record<number, number>>(
    {},
  );
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isRealtimeLive, setIsRealtimeLive] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [attachedPhotoUrl, setAttachedPhotoUrl] = useState<string | null>(null);
  const [attachedPhotoCount, setAttachedPhotoCount] = useState(0);
  const [pendingImageFile, setPendingImageFile] = useState<{
    file: File;
    previewUrl: string;
  } | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [otherThreadAlert, setOtherThreadAlert] = useState<ChatMessage | null>(
    null,
  );
  const [dismissedFloatingKey, setDismissedFloatingKey] = useState<string | null>(
    null,
  );
  const [previewAttachment, setPreviewAttachment] =
    useState<ChatPhotoAttachment | null>(null);
  const [downloadingAttachmentKey, setDownloadingAttachmentKey] =
    useState<string | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [inAppFallback, setInAppFallback] =
    useState<InAppFallbackPhoto | null>(null);

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const isOpenRef = useRef(isOpen);
  const viewModeRef = useRef(viewMode);
  const activeSessionIdRef = useRef<number | null>(null);
  const lastHandledNonceRef = useRef<number>(0);
  const attemptedMissingSessionsRef = useRef<Set<number>>(new Set());
  const hasFetchedAllSessionsRef = useRef(false);
  const prevChatKeyRef = useRef<string | null>(null);
  const markingReadMessageIdsRef = useRef<Set<string>>(new Set());

  const allSessions = useMemo(() => {
    const map = new Map<number, Session>();
    for (const s of sessions) {
      map.set(Number(s.id), s);
    }
    for (const extra of Object.values(extraSessions)) {
      if (!map.has(Number(extra.id))) {
        map.set(Number(extra.id), extra);
      }
    }
    return Array.from(map.values());
  }, [sessions, extraSessions]);

  const effectiveSession = useMemo(() => {
    const targetId = selectedSessionId ?? activeSessionId;
    if (targetId) {
      const found = allSessions.find((s) => Number(s.id) === Number(targetId));
      if (found) return found;
      return {
        id: Number(targetId),
        location: `Sesi #${targetId}`,
      } as Session;
    }
    return allSessions[0] || null;
  }, [allSessions, activeSessionId, selectedSessionId]);

  const activeViewedSessionId =
    isOpen && viewMode === "chat" && effectiveSession
      ? Number(effectiveSession.id)
      : null;

  const threadSummaries = useMemo(
    () =>
      buildChatThreadSummaries(
        allMessages,
        allSessions,
        readTimestamps,
        activeViewedSessionId,
      ),
    [allMessages, allSessions, readTimestamps, activeViewedSessionId],
  );

  const threadMessages = useMemo(() => {
    if (!effectiveSession) return [];
    const targetId = Number(effectiveSession.id);
    return allMessages.filter((msg) => Number(msg.session_id) === targetId);
  }, [allMessages, effectiveSession]);

  const totalUnreadCount = useMemo(
    () => threadSummaries.reduce((sum, item) => sum + item.unreadCount, 0),
    [threadSummaries],
  );

  // Show the unread count in the browser tab title, e.g. "(2) CariFoto".
  useEffect(() => {
    const baseTitle = document.title.replace(/^\(\d+\)\s*/, "");
    document.title =
      totalUnreadCount > 0 ? `(${totalUnreadCount}) ${baseTitle}` : baseTitle;
  }, [totalUnreadCount]);

  useEffect(
    () => () => {
      document.title = document.title.replace(/^\(\d+\)\s*/, "");
    },
    [],
  );

  const latestUnreadThread = useMemo(
    () => threadSummaries.find((item) => item.unreadCount > 0) || null,
    [threadSummaries],
  );

  const activeThreadSummary = useMemo(() => {
    if (!effectiveSession) return null;
    return (
      threadSummaries.find(
        (item) => Number(item.sessionId) === Number(effectiveSession.id),
      ) || null
    );
  }, [threadSummaries, effectiveSession]);

  const filteredNewSessions = useMemo(() => {
    const q = sessionSearchQuery.trim().toLowerCase();
    if (!q) return allSessions;
    return allSessions.filter((item) => {
      const hay = `${item.location} ${item.instagram_link || ""} ${item.session_date || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allSessions, sessionSearchQuery]);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);

  useEffect(() => {
    activeSessionIdRef.current = activeViewedSessionId;
  }, [activeViewedSessionId]);

  // Lazily fetch metadata for any session_id present in messages that wasn't passed in `sessions`
  useEffect(() => {
    const client = supabase;
    if (!client || allMessages.length === 0) return;

    const knownIds = new Set(allSessions.map((s) => Number(s.id)));
    const missingIds = Array.from(
      new Set(
        allMessages
          .map((m) => Number(m.session_id))
          .filter(
            (id) =>
              Number.isInteger(id) &&
              id > 0 &&
              !knownIds.has(id) &&
              !attemptedMissingSessionsRef.current.has(id),
          ),
      ),
    );
    if (missingIds.length === 0) return;

    for (const id of missingIds) {
      attemptedMissingSessionsRef.current.add(id);
    }

    let isCancelled = false;
    client
      .from("sessions")
      .select(BROWSER_SESSION_COLUMNS)
      .in("id", missingIds)
      .then(({ data, error }) => {
        if (isCancelled || error || !data) return;
        setExtraSessions((prev) => {
          const next = { ...prev };
          for (const item of data as Session[]) {
            next[Number(item.id)] = item;
          }
          return next;
        });
      });

    return () => {
      isCancelled = true;
    };
  }, [allMessages, allSessions]);

  // On /session/[id] (where only 1 session is passed via props), lazily fetch all sessions
  // when the rider opens the Inbox or New Chat picker so they can switch to other photographers.
  useEffect(() => {
    const client = supabase;
    if (
      !client ||
      !isOpen ||
      viewMode !== "inbox" ||
      sessions.length > 1 ||
      hasFetchedAllSessionsRef.current
    ) {
      return;
    }

    hasFetchedAllSessionsRef.current = true;
    let isCancelled = false;

    client
      .from("sessions")
      .select(BROWSER_SESSION_COLUMNS)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(200)
      .then(({ data, error }) => {
        if (isCancelled || error || !data) {
          if (!isCancelled) hasFetchedAllSessionsRef.current = false;
          return;
        }
        setExtraSessions((prev) => {
          const next = { ...prev };
          for (const item of data as Session[]) {
            next[Number(item.id)] = item;
          }
          return next;
        });
      });

    return () => {
      isCancelled = true;
    };
  }, [isOpen, viewMode, sessions.length]);

  const markSessionRead = useCallback(
    (sessionId: number, explicitTsMs?: number) => {
      const targetId = Number(sessionId);
      if (!Number.isInteger(targetId) || targetId <= 0) return;

      const updated = saveSessionReadTimestamp(
        targetId,
        Math.max(Date.now(), explicitTsMs || 0),
      );
      setReadTimestamps(updated);
    },
    [],
  );

  // Initialize anonymous guest rider identity & read receipts (no login required)
  useEffect(() => {
    const id = getOrCreateGuestRiderId();
    const secret = getOrCreateRiderSecret();
    const storedName = getStoredRiderName();
    const storedReads = getStoredReadTimestamps();
    const loadNow = shouldLoadChatOnPageOpen();
    Promise.resolve().then(() => {
      if (loadNow) setIsChatActive(true);
      setRiderId(id);
      setRiderSecret(secret);
      setRiderName(storedName);
      setReadTimestamps(storedReads);
    });
  }, []);

  // Chat rider lewat server (/api/chat): id rider + kunci rahasia browser ini. Kunci publik
  // Supabase tidak dipakai untuk membaca atau menulis pesan.
  const riderCredentials = useMemo(
    () =>
      isRiderChatId(riderId) && riderSecret
        ? { riderId, riderSecret }
        : null,
    [riderId, riderSecret],
  );

  // Server menolak identitas ini (dipakai browser lain, atau id tidak sah): lanjut dengan
  // identitas baru. Percakapan lama tetap di browser pemiliknya.
  const handleChatApiError = useCallback((err: unknown) => {
    if (
      err instanceof ChatApiError &&
      (err.code === "RIDER_SECRET_MISMATCH" || err.code === "INVALID_RIDER")
    ) {
      const fresh = resetRiderIdentity();
      setAllMessages([]);
      setReadTimestamps({});
      setRealtimeTopic(null);
      setRiderId(fresh.riderId);
      setRiderSecret(fresh.riderSecret);
      return true;
    }
    return false;
  }, []);

  // Revoke object URL created for local image attachment preview when replaced/unmounted
  useEffect(() => {
    return () => {
      if (pendingImageFile?.previewUrl) {
        URL.revokeObjectURL(pendingImageFile.previewUrl);
      }
    };
  }, [pendingImageFile]);

  // Handle external trigger from photo modals ("Tanya di Live Chat")
  useEffect(() => {
    if (!externalOpenSignal) return;
    if (externalOpenSignal.nonce === lastHandledNonceRef.current) return;
    lastHandledNonceRef.current = externalOpenSignal.nonce;

    Promise.resolve().then(() => {
      const targetSessionId = externalOpenSignal.sessionId ?? activeSessionId;
      setIsOpen(true);
      setIsChatActive(true);
      setViewMode("chat");
      setIsPickingNewChat(false);
      setOtherThreadAlert(null);
      setPendingImageFile(null);
      if (targetSessionId) {
        setSelectedSessionId(targetSessionId);
        markSessionRead(targetSessionId);
      }
      if (externalOpenSignal.photoUrl !== undefined) {
        setAttachedPhotoUrl(externalOpenSignal.photoUrl);
        setAttachedPhotoCount(
          externalOpenSignal.photoCount ??
            (externalOpenSignal.photoUrl ? 1 : 0),
        );
      }
      if (externalOpenSignal.prefillText) {
        setDraftText(externalOpenSignal.prefillText);
      }
    });
  }, [externalOpenSignal, activeSessionId, markSessionRead]);

  const loadAllMessages = useCallback(
    async (silent: boolean = false) => {
      if (!riderCredentials) return;

      try {
        if (!silent) {
          setIsLoadingHistory(true);
          setChatError(null);
        }

        const { topic, messages: fetched } =
          await fetchRiderMessages(riderCredentials);
        setRealtimeTopic(topic);
        saveRiderChatStatus(fetched.length > 0);
        setAllMessages((prev) => {
          // prev dipertahankan: pesan bisa terkirim selagi riwayat pertama masih dimuat.
          let merged = [...prev];
          for (const row of fetched) {
            merged = mergeRealtimeChatMessage(merged, row);
          }
          for (const item of prev) {
            if (typeof item.id === "string" && item.id.startsWith("temp_")) {
              merged = mergeRealtimeChatMessage(merged, item);
            }
          }
          return merged;
        });
      } catch (err) {
        if (handleChatApiError(err)) return;
        console.error("Gagal memuat riwayat Live Chat:", err);
        if (!silent) {
          setChatError(
            err instanceof Error
              ? err.message
              : "Gagal memuat riwayat pesan.",
          );
        }
      } finally {
        if (!silent) {
          setIsLoadingHistory(false);
        }
      }
    },
    [riderCredentials, handleChatApiError],
  );

  useEffect(() => {
    if (!riderCredentials || !isChatActive) return;
    let isCancelled = false;
    Promise.resolve().then(() => {
      if (!isCancelled) {
        void loadAllMessages(false);
      }
    });
    return () => {
      isCancelled = true;
    };
  }, [riderCredentials, isChatActive, loadAllMessages]);

  useEffect(() => {
    if (!riderCredentials || !isChatActive) return;

    // Muat ulang hanya jika tab disembunyikan cukup lama (>= 1 menit); bolak-balik tab sebentar
    // tidak perlu mengambil 500 pesan lagi, pesan baru tetap masuk lewat Realtime.
    let hiddenAt = 0;
    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
      } else if (document.visibilityState === "visible" && hiddenAt > 0 && Date.now() - hiddenAt >= 60000) {
        void loadAllMessages(true);
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [riderCredentials, isChatActive, loadAllMessages]);

  // Pesan baru & perubahan (tanda dibaca) datang lewat Supabase Realtime Broadcast di saluran
  // acak milik rider ini, dikirim trigger database broadcast_chat_message. Nama saluran hanya
  // diberikan /api/chat setelah kunci rahasia rider dicek.
  useEffect(() => {
    const client = supabase;
    if (!client || !realtimeTopic || !isRiderChatId(riderId)) return;

    const readRecord = (payload: Record<string, unknown> | undefined) => {
      const record = payload?.record as ChatMessage | undefined;
      if (!record || !record.session_id) return null;
      return record.sender_id === riderId || record.receiver_id === riderId
        ? record
        : null;
    };

    const handleRealtimeInsert = (payload: Record<string, unknown> | undefined) => {
      const incoming = readRecord(payload);
      if (!incoming) return;

      setAllMessages((prev) => mergeRealtimeChatMessage(prev, incoming));

      if (incoming.sender_type === "PHOTOGRAPHER") {
        const incomingSid = Number(incoming.session_id);
        const currentlyViewingSameThread =
          isOpenRef.current &&
          viewModeRef.current === "chat" &&
          activeSessionIdRef.current !== null &&
          Number(activeSessionIdRef.current) === incomingSid;

        if (currentlyViewingSameThread) {
          markSessionRead(incomingSid, getMessageTimestampMs(incoming));
        } else {
          setDismissedFloatingKey(null);
          if (isOpenRef.current && viewModeRef.current === "chat") {
            setOtherThreadAlert(incoming);
          }
        }
      }
    };

    const handleRealtimeUpdate = (payload: Record<string, unknown> | undefined) => {
      const updated = readRecord(payload);
      if (!updated) return;
      setAllMessages((prev) => mergeRealtimeChatMessage(prev, updated));
    };

    // supabase-js mengembalikan channel lama bila topiknya sama, dan removeChannel() berjalan
    // async. Setelah remount (pindah halaman, StrictMode) listener baru bisa menempel ke channel
    // yang sedang ditutup sehingga realtime diam-diam mati. Sisa channel dibuang dulu.
    let channel: ReturnType<typeof client.channel> | null = null;
    let isCancelled = false;
    (async () => {
      const leftover = client
        .getChannels()
        .find((item) => item.topic === `realtime:${realtimeTopic}`);
      if (leftover) await client.removeChannel(leftover);
      if (isCancelled) return;
      channel = client
        .channel(realtimeTopic)
        .on("broadcast", { event: "INSERT" }, ({ payload }) =>
          handleRealtimeInsert(payload),
        )
        .on("broadcast", { event: "UPDATE" }, ({ payload }) =>
          handleRealtimeUpdate(payload),
        )
        .subscribe((status) => {
          setIsRealtimeLive(status === "SUBSCRIBED");
        });
    })();

    return () => {
      isCancelled = true;
      setIsRealtimeLive(false);
      if (channel) void client.removeChannel(channel);
    };
  }, [realtimeTopic, riderId, markSessionRead]);

  // Fallback when realtime is down (blocked websocket, flaky mobile network):
  // poll so new photographer replies still show up as unread. Every 2 minutes and only while
  // the tab is visible (was 20 s, a large share of the messages SELECT load).
  useEffect(() => {
    if (!riderCredentials || !isChatActive || isRealtimeLive) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadAllMessages(true);
      }
    }, 120000);
    return () => window.clearInterval(timer);
  }, [riderCredentials, isChatActive, isRealtimeLive, loadAllMessages]);

  // Tandai pesan fotografer sudah dibaca (lewat server) saat rider membuka percakapannya
  useEffect(() => {
    if (
      !riderCredentials ||
      !isOpen ||
      viewMode !== "chat" ||
      !effectiveSession
    ) {
      return;
    }

    const unreadIncomingIds: Array<number | string> = [];
    for (const msg of threadMessages) {
      if (
        msg.sender_type === "PHOTOGRAPHER" &&
        msg.receiver_id === riderId &&
        !msg.is_read &&
        msg.id !== undefined &&
        msg.id !== null &&
        !String(msg.id).startsWith("temp_")
      ) {
        const idKey = String(msg.id);
        if (!markingReadMessageIdsRef.current.has(idKey)) {
          markingReadMessageIdsRef.current.add(idKey);
          unreadIncomingIds.push(msg.id);
        }
      }
    }

    if (unreadIncomingIds.length === 0) return;
    const idKeySet = new Set(unreadIncomingIds.map((id) => String(id)));

    markRiderMessagesRead(riderCredentials, unreadIncomingIds)
      .then(() => {
        setAllMessages((prev) =>
          prev.map((item) =>
            item.id !== undefined && idKeySet.has(String(item.id))
              ? { ...item, is_read: true }
              : item,
          ),
        );
      })
      .catch((error) => {
        if (handleChatApiError(error)) return;
        console.error("Gagal memperbarui status baca pesan:", error);
      });
  }, [
    isOpen,
    viewMode,
    effectiveSession,
    riderId,
    riderCredentials,
    threadMessages,
    handleChatApiError,
  ]);

  useEffect(() => {
    let rafOuter = 0;
    let rafInner = 0;
    let closeTimer: number | null = null;

    if (isOpen) {
      rafOuter = window.requestAnimationFrame(() => {
        setShouldRenderPanel(true);
        rafInner = window.requestAnimationFrame(() => {
          setIsPanelVisible(true);
        });
      });
    } else {
      rafOuter = window.requestAnimationFrame(() => {
        setIsPanelVisible(false);
      });
      closeTimer = window.setTimeout(() => {
        setShouldRenderPanel(false);
      }, 230);
    }

    return () => {
      if (rafOuter) window.cancelAnimationFrame(rafOuter);
      if (rafInner) window.cancelAnimationFrame(rafInner);
      if (closeTimer !== null) window.clearTimeout(closeTimer);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !shouldRenderPanel || viewMode !== "chat") {
      prevChatKeyRef.current = null;
      return;
    }
    const chatKey = `${effectiveSession?.id ?? "none"}`;
    const isInitialOpenOrSwitch = prevChatKeyRef.current !== chatKey;
    prevChatKeyRef.current = chatKey;

    const raf = window.requestAnimationFrame(() => {
      if (isInitialOpenOrSwitch) {
        const container = messagesContainerRef.current;
        if (container) {
          container.scrollTop = container.scrollHeight;
        }
        return;
      }
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [
    isOpen,
    shouldRenderPanel,
    viewMode,
    effectiveSession?.id,
    threadMessages.length,
  ]);

  const handleAttachmentImageLoad = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 260) {
      messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
    }
  }, []);

  async function handleCopyText(text: string, copyKey: string) {
    const copied = await copyTextToClipboard(text);
    if (!copied) return;

    setCopiedKey(copyKey);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === copyKey ? null : curr));
    }, 2000);
  }

  /** Saat pertama diaktifkan, efek di atas yang memuat riwayat; sesudahnya muat ulang di sini. */
  function refreshMessages() {
    if (isChatActive) void loadAllMessages(true);
    else setIsChatActive(true);
  }

  function openSessionThread(sessionId: number) {
    setSelectedSessionId(sessionId);
    setViewMode("chat");
    setIsOpen(true);
    setIsPickingNewChat(false);
    setSessionSearchQuery("");
    setOtherThreadAlert(null);
    setChatError(null);
    let latestMs = 0;
    for (const msg of allMessages) {
      if (Number(msg.session_id) === Number(sessionId)) {
        latestMs = Math.max(latestMs, getMessageTimestampMs(msg));
      }
    }
    markSessionRead(sessionId, latestMs);
    refreshMessages();
  }

  function handleToggleWidget() {
    if (isOpen) {
      setIsOpen(false);
      setIsEditingName(false);
      return;
    }

    setIsOpen(true);
    setIsEditingName(false);
    setOtherThreadAlert(null);
    setChatError(null);
    refreshMessages();

    if (activeSessionId) {
      setSelectedSessionId(activeSessionId);
      setViewMode("chat");
      setIsPickingNewChat(false);
      let latestMs = 0;
      for (const msg of allMessages) {
        if (Number(msg.session_id) === Number(activeSessionId)) {
          latestMs = Math.max(latestMs, getMessageTimestampMs(msg));
        }
      }
      markSessionRead(activeSessionId, latestMs);
      return;
    }

    setViewMode("inbox");
    setIsPickingNewChat(false);
  }

  function handleSelectImageFile(file?: File) {
    if (!file) return;
    if (!isSupportedChatImageFile(file)) {
      setChatError("Pilih file gambar (JPG, PNG, atau WEBP).");
      return;
    }

    setChatError(null);
    setAttachedPhotoUrl(null);
    setAttachedPhotoCount(0);
    setPendingImageFile({
      file,
      previewUrl: URL.createObjectURL(file),
    });
  }

  async function handleSendMessage(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!effectiveSession) {
      setChatError("Pilih sesi fotografer terlebih dahulu.");
      return;
    }
    if (!riderCredentials) {
      setChatError("Identitas sesi chat belum siap. Coba muat ulang.");
      return;
    }

    const trimmedText = draftText.trim();
    if (!trimmedText && !attachedPhotoUrl && !pendingImageFile) return;
    if (isSending) return;

    const cleanName = riderName.trim() || "Rider";
    saveStoredRiderName(cleanName);

    const prevPhotoUrl = attachedPhotoUrl;
    const prevPhotoCount = attachedPhotoCount;
    const activePendingImage = pendingImageFile;
    let tempId: string | null = null;

    setChatError(null);
    setIsSending(true);

    try {
      let finalPhotoUrl = prevPhotoUrl || null;
      let uploadedFilename: string | null = null;

      if (activePendingImage) {
        const uploaded = await uploadChatImageAttachment(
          activePendingImage.file,
          effectiveSession.id,
          riderId,
        );
        finalPhotoUrl = uploaded.url;
        uploadedFilename = uploaded.filename;
      }

      const outgoingPayload: Omit<ChatMessage, "id" | "created_at"> = {
        session_id: effectiveSession.id,
        sender_type: "RIDER",
        sender_name: cleanName,
        sender_id: riderId,
        // Hanya untuk gelembung sementara. Server yang menyimpan pesan, dan database mengisi
        // penerima sebenarnya dari pemilik sesi (trigger fill_rider_message_receiver).
        receiver_id: "PHOTOGRAPHER",
        message_text:
          trimmedText ||
          (uploadedFilename
            ? `📷 ${uploadedFilename}`
            : "(Mengirim lampiran foto)"),
        photo_url: finalPhotoUrl,
        is_read: false,
      };

      tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const optimisticMessage: ChatMessage = {
        ...outgoingPayload,
        id: tempId,
        created_at: new Date().toISOString(),
      };

      setAllMessages((prev) => mergeRealtimeChatMessage(prev, optimisticMessage));
      markSessionRead(effectiveSession.id);
      setDraftText("");
      setAttachedPhotoUrl(null);
      setAttachedPhotoCount(0);
      setPendingImageFile(null);

      // Dicatat sebelum mengirim: pesan bisa tersimpan walau jawaban server tidak sampai.
      saveRiderChatStatus(true);
      // Server juga meminta chat-push mengirim notifikasi ke HP fotografer.
      const { message: saved } = await sendRiderMessage(riderCredentials, {
        sessionId: effectiveSession.id,
        senderName: outgoingPayload.sender_name,
        messageText: outgoingPayload.message_text,
        photoUrl: outgoingPayload.photo_url,
      });
      trackEvent("live_chat_kirim", { dengan_foto: Boolean(pendingImageFile || attachedPhotoUrl) });
      if (saved) {
        // Gelembung sementara diganti pesan asli dari server.
        setAllMessages((prev) =>
          mergeRealtimeChatMessage(
            prev.filter((item) => item.id !== tempId),
            saved,
          ),
        );
      }
    } catch (err) {
      console.error("Gagal mengirim pesan Live Chat:", err);
      handleChatApiError(err);
      if (tempId) {
        setAllMessages((prev) => prev.filter((item) => item.id !== tempId));
      }
      setDraftText(trimmedText);
      setAttachedPhotoUrl(prevPhotoUrl || null);
      setAttachedPhotoCount(prevPhotoCount);
      if (activePendingImage) {
        setPendingImageFile({
          file: activePendingImage.file,
          previewUrl: URL.createObjectURL(activePendingImage.file),
        });
      }
      setChatError(
        err instanceof Error
          ? err.message
          : "Gagal mengirim pesan ke fotografer.",
      );
    } finally {
      setIsSending(false);
    }
  }

  async function handleDownloadAttachment(
    attachment: ChatPhotoAttachment,
    downloadKey: string,
  ) {
    if (downloadingAttachmentKey) return;

    try {
      setDownloadingAttachmentKey(downloadKey);
      setChatError(null);
      setDownloadNotice(null);

      const result = attachment.driveFileId
        ? await downloadPhotoCrossPlatform({
            id: attachment.driveFileId,
            name: attachment.filename,
          })
        : await downloadDirectImageUrlCrossPlatform(
            attachment.fullPreviewUrl,
            attachment.filename,
          );

      if (result.status === "inapp-fallback") {
        setInAppFallback({
          name: attachment.filename,
          inlineUrl: result.inlineUrl,
          downloadUrl: result.downloadUrl,
        });
      } else if (result.status === "downloaded" || result.status === "shared") {
        const noticeText = `${attachment.filename} tersimpan`;
        setDownloadNotice(noticeText);
        window.setTimeout(() => {
          setDownloadNotice((curr) => (curr === noticeText ? null : curr));
        }, 3000);
      }
    } catch (err) {
      console.error("Gagal mengunduh foto dari Live Chat:", err);
      setChatError(
        err instanceof Error
          ? err.message
          : "Gagal mengunduh foto dari chat.",
      );
    } finally {
      setDownloadingAttachmentKey(null);
    }
  }

  // Bottom nav hanya ada di HP (di bawah md); bilah pesan sesi ~140px di HP, ~84px di layar lebar.
  const positionClass = aboveActionBar
    ? "bottom-[calc(9.5rem+env(safe-area-inset-bottom))] right-4 md:bottom-28 md:right-6"
    : hasBottomNav
      ? "bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 md:bottom-6 md:right-6"
      : "bottom-4 right-4 sm:bottom-6 sm:right-6";

  const activeIg = effectiveSession?.instagram_link?.replace(/^@/, "").trim();
  const activeHeaderTitle =
    activeThreadSummary?.photographerLabel ||
    (activeIg ? `@${activeIg}` : effectiveSession?.location) ||
    "Chat Fotografer";
  const activeHeaderSubtitle = effectiveSession
    ? `${effectiveSession.location}${effectiveSession.session_date ? ` • ${formatSessionDayDate(effectiveSession.session_date)}` : ""}${activeIg && !activeHeaderTitle.includes(`@${activeIg}`) ? ` • @${activeIg}` : ""}`
    : "Belum ada sesi";

  const otherUnreadCount = activeViewedSessionId
    ? threadSummaries
        .filter((t) => Number(t.sessionId) !== Number(activeViewedSessionId))
        .reduce((sum, t) => sum + t.unreadCount, 0)
    : totalUnreadCount;

  const canShowInboxButton = true;

  const floatingAlertKey = latestUnreadThread
    ? `${latestUnreadThread.sessionId}-${latestUnreadThread.lastMessageTimestampMs}`
    : null;
  const shouldShowFloatingAlert = Boolean(
    !isOpen &&
      !shouldRenderPanel &&
      latestUnreadThread &&
      floatingAlertKey &&
      dismissedFloatingKey !== floatingAlertKey,
  );

  const composerAttachment = attachedPhotoUrl
    ? parseChatPhotoAttachment(attachedPhotoUrl)
    : null;

  const showSessionPicker =
    viewMode === "inbox" && (isPickingNewChat || threadSummaries.length === 0);

  const popupMaxHeightClass = aboveActionBar
    ? "max-h-[calc(100dvh-16rem)] md:max-h-[min(70vh,560px)]"
    : hasBottomNav
    ? "max-h-[calc(100dvh-10.5rem)] sm:max-h-[min(78vh,620px)]"
    : "max-h-[calc(100dvh-6.5rem)] sm:max-h-[min(78vh,620px)]";

  return (
    <div className={`fixed z-[45] ${positionClass}`}>
      {shouldRenderPanel && (
        <div
          aria-hidden={!isPanelVisible}
          className={`absolute bottom-full right-0 mb-3 flex ${popupMaxHeightClass} w-[calc(100vw-2rem)] origin-bottom-right flex-col overflow-hidden rounded-3xl border border-white/10 bg-ink/95 text-white shadow-[0_24px_60px_rgba(0,0,0,0.65)] backdrop-blur-xl will-change-[opacity,transform] motion-reduce:transition-none sm:w-[390px] ${
            isPanelVisible
              ? "pointer-events-auto translate-y-0 scale-100 opacity-100 transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              : "pointer-events-none translate-y-3 scale-[0.94] opacity-0 transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.4,0,1,1)]"
          }`}
        >
          {/* Clean Header */}
          <div className="flex items-center justify-between gap-2.5 border-b border-white/[0.07] px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              {viewMode === "chat" && canShowInboxButton ? (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode("inbox");
                    setIsPickingNewChat(false);
                    setOtherThreadAlert(null);
                  }}
                  aria-label="Kembali ke daftar chat"
                  className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-white/80 transition hover:bg-white/15 hover:text-white"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.2}
                    className="h-4 w-4"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15 19l-7-7 7-7"
                    />
                  </svg>
                  {otherUnreadCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-400 px-1 text-[9px] font-extrabold text-ink">
                      {otherUnreadCount}
                    </span>
                  )}
                </button>
              ) : viewMode === "inbox" &&
                ((isPickingNewChat && threadSummaries.length > 0) ||
                  (!threadSummaries.length && Boolean(activeSessionId))) ? (
                <button
                  type="button"
                  onClick={() => {
                    if (isPickingNewChat && threadSummaries.length > 0) {
                      setIsPickingNewChat(false);
                      setSessionSearchQuery("");
                    } else if (activeSessionId) {
                      openSessionThread(activeSessionId);
                    }
                  }}
                  aria-label="Kembali"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-white/80 transition hover:bg-white/15 hover:text-white"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.2}
                    className="h-4 w-4"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15 19l-7-7 7-7"
                    />
                  </svg>
                </button>
              ) : null}

              {viewMode === "chat" && (
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/25 text-xs font-bold text-accent">
                  {getInitials(activeHeaderTitle)}
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-white">
                    {viewMode === "inbox"
                      ? showSessionPicker
                        ? "Chat Fotografer"
                        : "Pesan"
                      : activeHeaderTitle}
                  </span>
                  <span
                    title={isRealtimeLive ? "Realtime terhubung" : "Menghubungkan"}
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isRealtimeLive ? "bg-emerald-400" : "bg-white/30"
                    }`}
                  />
                </div>
                <p className="truncate text-[11px] text-white/55">
                  {viewMode === "inbox"
                    ? showSessionPicker
                      ? "Ketuk satu untuk langsung chat"
                      : totalUnreadCount > 0
                        ? `${totalUnreadCount} pesan baru belum dibaca`
                        : "Balasan fotografer masuk realtime"
                    : activeHeaderSubtitle}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {/* Compact Rider Name Edit Pill */}
              <button
                type="button"
                onClick={() => setIsEditingName((prev) => !prev)}
                title="Ubah nama tampilan Anda"
                className="flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-white/75 transition hover:bg-white/12 hover:text-white"
              >
                <span className="max-w-[70px] truncate">{riderName || "Rider"}</span>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className="h-3 w-3 opacity-70"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M16.862 4.487a2.121 2.121 0 113 3L7.5 19.849l-4 1 1-4L16.862 4.487z"
                  />
                </svg>
              </button>

              {viewMode === "inbox" &&
                !isPickingNewChat &&
                threadSummaries.length > 0 &&
                allSessions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsPickingNewChat(true);
                      setSessionSearchQuery("");
                    }}
                    title="Chat fotografer lain"
                    className="flex h-8 items-center gap-1 rounded-full bg-accent/20 px-2.5 text-[11px] font-semibold text-accent transition hover:bg-accent hover:text-ink"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.2}
                      className="h-3.5 w-3.5"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 5v14m7-7H5"
                      />
                    </svg>
                    <span>Baru</span>
                  </button>
                )}

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Tutup Live Chat"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-white/65 transition hover:bg-white/15 hover:text-white"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.2}
                  className="h-4 w-4"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
          </div>

          {/* Inline Rider Name Editor (only shown when clicking name pill) */}
          {isEditingName && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveStoredRiderName(riderName);
                setIsEditingName(false);
              }}
              className="chat-view-enter flex items-center gap-2 border-b border-white/[0.07] bg-white/[0.03] px-4 py-2"
            >
              <input
                type="text"
                autoFocus
                value={riderName}
                onChange={(event) => setRiderName(event.target.value)}
                onBlur={() => saveStoredRiderName(riderName)}
                placeholder="Nama Anda / Plat Motor..."
                maxLength={50}
                className="min-w-0 flex-1 rounded-full border border-white/10 bg-[#061629] px-3 py-1.5 text-xs text-white outline-none placeholder:text-white/35 focus:border-accent"
              />
              <button
                type="submit"
                className="rounded-full bg-accent px-3 py-1.5 text-[11px] font-semibold text-ink hover:bg-accent-strong"
              >
                Simpan
              </button>
            </form>
          )}

          {viewMode === "inbox" ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {showSessionPicker ? (
                <div
                  key="inbox-picker"
                  className="chat-view-enter flex min-h-0 flex-1 flex-col overflow-hidden"
                >
                  {/* Search Filter */}
                  {allSessions.length > 4 && (
                    <div className="border-b border-white/[0.06] px-4 py-2.5">
                      <div className="flex items-center gap-2 rounded-full bg-white/[0.06] px-3 py-1.5">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2}
                          className="h-3.5 w-3.5 shrink-0 text-white/45"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
                          />
                        </svg>
                        <input
                          type="text"
                          value={sessionSearchQuery}
                          onChange={(e) =>
                            setSessionSearchQuery(e.target.value)
                          }
                          placeholder="Cari lokasi atau @instagram..."
                          className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-white/40"
                        />
                      </div>
                    </div>
                  )}

                  {/* 1-tap Photographer / Session List */}
                  <div
                    className={`flex-1 divide-y divide-white/[0.06] overflow-y-auto min-h-[260px] max-h-[54vh] ${SCROLLBAR_CLASS}`}
                  >
                    {filteredNewSessions.length === 0 ? (
                      <p className="py-10 text-center text-xs text-white/50">
                        Sesi tidak ditemukan
                      </p>
                    ) : (
                      filteredNewSessions.map((item) => {
                        const ig = item.instagram_link
                          ?.replace(/^@/, "")
                          .trim();
                        const displayTitle = ig ? `@${ig}` : item.location;
                        const dateText = formatSessionDayDate(
                          item.session_date,
                        );
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => openSessionThread(item.id)}
                            className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.05] active:bg-white/[0.08]"
                          >
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-xs font-bold text-accent">
                              {getInitials(displayTitle)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-white">
                                {displayTitle}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-white/55">
                                {item.location}
                                {dateText ? ` • ${dateText}` : ""}
                              </p>
                            </div>
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={2}
                              className="h-4 w-4 shrink-0 text-white/30"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M9 5l7 7-7 7"
                              />
                            </svg>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <div
                  key="inbox-list"
                  className={`chat-view-enter flex-1 divide-y divide-white/[0.06] overflow-y-auto min-h-[260px] max-h-[54vh] ${SCROLLBAR_CLASS}`}
                >
                  {isLoadingHistory ? (
                    <p className="py-10 text-center text-xs text-white/50">
                      Memuat pesan...
                    </p>
                  ) : (
                    threadSummaries.map((thread) => {
                      const hasUnread = thread.unreadCount > 0;
                      const isLastFromPhotographer =
                        thread.lastMessage.sender_type === "PHOTOGRAPHER";
                      const lastReadState = getChatMessageReadState(
                        thread.lastMessage,
                      );
                      const previewLine = formatMessagePreviewText(
                        thread.lastMessage,
                      );
                      const sessionDateText = formatSessionDayDate(
                        thread.session?.session_date,
                      );

                      return (
                        <button
                          key={thread.sessionId}
                          type="button"
                          onClick={() => openSessionThread(thread.sessionId)}
                          className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-white/[0.05] active:bg-white/[0.08]"
                        >
                          <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/25 text-xs font-bold text-accent">
                            {getInitials(thread.photographerLabel)}
                            {hasUnread && (
                              <span className="absolute right-0 top-0 h-3 w-3 rounded-full border-2 border-ink bg-emerald-400" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[13px] font-semibold text-white">
                                {thread.photographerLabel}
                              </span>
                              <span
                                className={`shrink-0 text-[10px] ${
                                  hasUnread
                                    ? "font-semibold text-emerald-400"
                                    : "text-white/45"
                                }`}
                              >
                                {formatChatTime(thread.lastMessage.created_at)}
                              </span>
                            </div>

                            <p className="truncate text-[11px] text-white/45">
                              {thread.sessionSubtitle}
                              {sessionDateText ? ` • ${sessionDateText}` : ""}
                            </p>

                            <div className="mt-1 flex items-center justify-between gap-2">
                              <div
                                className={`flex min-w-0 items-center gap-1 text-xs ${
                                  hasUnread
                                    ? "font-medium text-white"
                                    : "text-white/65"
                                }`}
                              >
                                {!isLastFromPhotographer && (
                                  <ChatReadStatusTicks
                                    state={lastReadState}
                                    className={
                                      lastReadState === "read"
                                        ? "text-emerald-400"
                                        : "text-white/50"
                                    }
                                  />
                                )}
                                <p className="truncate">
                                  {isLastFromPhotographer
                                    ? previewLine
                                    : `Anda: ${previewLine}`}
                                </p>
                              </div>
                              {hasUnread ? (
                                <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-400 px-1.5 text-[10px] font-bold text-ink">
                                  {thread.unreadCount}
                                </span>
                              ) : !isLastFromPhotographer ? (
                                <span
                                  className={`shrink-0 text-[10px] font-medium ${
                                    lastReadState === "read"
                                      ? "text-emerald-400"
                                      : "text-white/40"
                                  }`}
                                >
                                  {lastReadState === "pending"
                                    ? "Mengirim"
                                    : lastReadState === "read"
                                      ? "Dibaca"
                                      : "Terkirim"}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          ) : (
            <div
              key={`chat-${activeViewedSessionId ?? "empty"}`}
              className="chat-view-enter flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              {/* Alert banner if another photographer replied while in this chat */}
              {otherThreadAlert && (
                <div className="flex items-center justify-between gap-2 border-b border-emerald-500/30 bg-emerald-500/15 px-4 py-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      openSessionThread(Number(otherThreadAlert.session_id))
                    }
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate font-semibold text-emerald-300">
                      Pesan baru dari{" "}
                      {otherThreadAlert.sender_name || "Fotografer"}
                    </p>
                    <p className="truncate text-[10px] text-white/75">
                      {formatMessagePreviewText(otherThreadAlert)} • Ketuk buka
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOtherThreadAlert(null)}
                    aria-label="Tutup notifikasi chat lain"
                    className="shrink-0 text-xs text-white/60 hover:text-white"
                  >
                    ×
                  </button>
                </div>
              )}

              {/* Messages List */}
              <div
                ref={messagesContainerRef}
                className={`flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3 min-h-[180px] max-h-[45vh] ${SCROLLBAR_CLASS}`}
              >
                {isLoadingHistory ? (
                  <p className="py-10 text-center text-xs text-white/50">
                    Memuat percakapan...
                  </p>
                ) : threadMessages.length === 0 ? (
                  <div className="flex h-full min-h-[190px] flex-col items-center justify-center px-4 text-center">
                    <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-accent/20 text-sm font-bold text-accent">
                      {getInitials(activeHeaderTitle)}
                    </div>
                    <p className="text-xs font-semibold text-white">
                      Mulai chat dengan {activeHeaderTitle}
                    </p>
                    <p className="mt-1 max-w-[230px] text-[11px] text-white/55">
                      Tanpa login — tanyakan foto atau harga dan balasan muncul
                      realtime di sini.
                    </p>
                  </div>
                ) : (
                  threadMessages.map((msg, msgIndex) => {
                    const isRider = msg.sender_type === "RIDER";
                    const isLastThreadMsg = msgIndex === threadMessages.length - 1;
                    const readState = getChatMessageReadState(msg);
                    const msgKey = String(
                      msg.id || `${msg.created_at}-${msg.message_text}`,
                    );
                    const attachment = msg.photo_url
                      ? parseChatPhotoAttachment(msg.photo_url, msg.message_text)
                      : null;
                    const trimmedBody = msg.message_text.trim();
                    const isRedundantDocLabel = Boolean(
                      attachment &&
                        (trimmedBody === attachment.filename ||
                          trimmedBody === `📄 ${attachment.filename}` ||
                          trimmedBody === `📷 ${attachment.filename}` ||
                          trimmedBody === "(Mengirim lampiran foto)"),
                    );

                    return (
                      <div
                        key={msgKey}
                        className={`flex flex-col ${
                          isRider ? "items-end" : "items-start"
                        }`}
                      >
                        <div
                          className={`max-w-[84%] rounded-2xl px-3 py-2 text-[13px] leading-snug ${
                            isRider
                              ? "rounded-br-sm bg-accent text-ink"
                              : "rounded-bl-sm bg-ink-2 text-white/95"
                          }`}
                        >
                          {!isRider && (
                            <p className="mb-1 text-[10px] font-semibold text-accent">
                              {msg.sender_name || activeHeaderTitle}
                            </p>
                          )}

                          {attachment && (
                            <div className="mb-1 overflow-hidden rounded-xl bg-black/30">
                              <button
                                type="button"
                                onClick={() => setPreviewAttachment(attachment)}
                                title="Ketuk untuk perbesar foto"
                                className="group relative block w-full overflow-hidden text-left"
                              >
                                <ChatAttachmentImage
                                  key={attachment.previewUrl}
                                  src={attachment.previewUrl}
                                  fallbackUrls={attachment.fallbackPreviewUrls}
                                  alt={attachment.filename}
                                  onImageLoad={handleAttachmentImageLoad}
                                  className="max-h-48 w-full object-contain transition duration-200 group-hover:scale-[1.02]"
                                />
                              </button>

                              <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-[11px] font-semibold text-white">
                                    {attachment.filename}
                                  </p>
                                  <p className="text-[10px] text-white/65">
                                    {attachment.driveFileId
                                      ? "Foto HD"
                                      : "Lampiran"}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDownloadAttachment(attachment, msgKey)
                                  }
                                  disabled={downloadingAttachmentKey === msgKey}
                                  className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:opacity-60 ${
                                    isRider
                                      ? "bg-white text-ink hover:bg-white/90"
                                      : "bg-accent text-ink hover:bg-accent-strong"
                                  }`}
                                >
                                  {downloadingAttachmentKey === msgKey ? (
                                    <span>Mengunduh...</span>
                                  ) : (
                                    <>
                                      <svg
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth={2.2}
                                        className="h-3.5 w-3.5"
                                      >
                                        <path
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          d="M12 4v12m0 0l-4-4m4 4l4-4M4 20h16"
                                        />
                                      </svg>
                                      <span>Unduh</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          )}

                          {!isRedundantDocLabel && (() => {
                            const formattedSegments = parseWhatsAppBoldSegments(
                              msg.message_text,
                            );
                            const paymentTargets =
                              extractCopyablePaymentTargets(msg.message_text);

                            return (
                              <>
                                <p className="select-text whitespace-pre-wrap break-words">
                                  {formattedSegments.map((seg, idx) =>
                                    seg.bold ? (
                                      <strong
                                        key={idx}
                                        className="font-semibold"
                                      >
                                        {seg.text}
                                      </strong>
                                    ) : (
                                      <span key={idx}>{seg.text}</span>
                                    ),
                                  )}
                                </p>

                                {paymentTargets.length > 0 && (
                                  <div className="mt-2 flex flex-wrap gap-1.5">
                                    {paymentTargets.map((target) => {
                                      const targetCopyKey = `rek-${msgKey}-${target.value}`;
                                      const isTargetCopied =
                                        copiedKey === targetCopyKey;
                                      return (
                                        <button
                                          key={targetCopyKey}
                                          type="button"
                                          onClick={() =>
                                            handleCopyText(
                                              target.value,
                                              targetCopyKey,
                                            )
                                          }
                                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition active:scale-95 ${
                                            isTargetCopied
                                              ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                                              : "border-white/15 bg-white/10 text-white hover:border-accent hover:bg-accent/25"
                                          }`}
                                        >
                                          {isTargetCopied ? (
                                            <span>
                                              ✓ Tersalin: {target.value}
                                            </span>
                                          ) : (
                                            <>
                                              <svg
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth={2}
                                                className="h-3.5 w-3.5 shrink-0 opacity-80"
                                              >
                                                <path
                                                  strokeLinecap="round"
                                                  strokeLinejoin="round"
                                                  d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                                                />
                                              </svg>
                                              <span>Salin {target.label}:</span>
                                              <span className="font-mono font-bold tracking-wide">
                                                {target.value}
                                              </span>
                                            </>
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </>
                            );
                          })()}

                          <div
                            className={`mt-1 flex items-center justify-end gap-2 text-[9px] ${
                              isRider ? "text-white/70" : "text-white/45"
                            }`}
                          >
                            {!isRedundantDocLabel && trimmedBody && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopyText(
                                    msg.message_text,
                                    `msg-${msgKey}`,
                                  )
                                }
                                title="Salin isi pesan"
                                className="rounded px-1.5 py-0.5 font-medium transition hover:bg-white/10 hover:text-white"
                              >
                                {copiedKey === `msg-${msgKey}`
                                  ? "✓ Tersalin"
                                  : "Salin"}
                              </button>
                            )}
                            {msg.created_at && (
                              <span>{formatChatTime(msg.created_at)}</span>
                            )}
                            {isRider && (
                              <span
                                title={
                                  readState === "pending"
                                    ? "Mengirim pesan..."
                                    : readState === "read"
                                      ? "Sudah dibaca fotografer"
                                      : "Terkirim · Belum dibaca fotografer"
                                }
                                className={`inline-flex items-center ${
                                  readState === "read"
                                    ? "text-emerald-300"
                                    : readState === "pending"
                                      ? "text-white/55"
                                      : "text-white/75"
                                }`}
                              >
                                <ChatReadStatusTicks state={readState} />
                              </span>
                            )}
                          </div>
                        </div>
                        {isLastThreadMsg && isRider && (
                          <span
                            className={`mt-1 px-1 text-[10px] ${
                              readState === "read"
                                ? "font-medium text-emerald-300"
                                : "text-white/50"
                            }`}
                          >
                            {readState === "pending"
                              ? "Mengirim pesan..."
                              : readState === "read"
                                ? "✓✓ Sudah dibaca fotografer"
                                : "✓ Terkirim · Belum dibaca"}
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {downloadNotice && (
                <div className="bg-emerald-500/15 px-4 py-1.5 text-[11px] font-medium text-emerald-300">
                  ✓ {downloadNotice}
                </div>
              )}

              {chatError && (
                <div className="bg-rose-500/15 px-4 py-1.5 text-[11px] text-rose-200">
                  {chatError}
                </div>
              )}

              {/* Attached photo / pending upload preview */}
              {(pendingImageFile || composerAttachment) && (
                <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] bg-white/[0.03] px-4 py-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {pendingImageFile ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={pendingImageFile.previewUrl}
                        alt={pendingImageFile.file.name}
                        className="h-10 w-10 shrink-0 rounded-lg object-cover"
                      />
                    ) : composerAttachment ? (
                      <ChatAttachmentImage
                        key={composerAttachment.previewUrl}
                        src={composerAttachment.previewUrl}
                        fallbackUrls={composerAttachment.fallbackPreviewUrls}
                        alt={composerAttachment.filename}
                        className="h-10 w-10 shrink-0 rounded-lg object-cover"
                      />
                    ) : null}
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-medium text-white/85">
                        {pendingImageFile
                          ? pendingImageFile.file.name
                          : attachedPhotoCount > 1
                            ? `${attachedPhotoCount} foto dipilih (cover foto #1)`
                            : "Foto terlampir"}
                      </p>
                      {pendingImageFile && (
                        <p className="text-[10px] text-white/50">
                          Siap dikirim ke fotografer
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingImageFile(null);
                      setAttachedPhotoUrl(null);
                      setAttachedPhotoCount(0);
                    }}
                    aria-label="Hapus lampiran"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs text-white/70 hover:bg-white/20 hover:text-white"
                  >
                    ×
                  </button>
                </div>
              )}

              {/* Clean Pill Composer */}
              <form
                onSubmit={handleSendMessage}
                className="flex items-end gap-2 border-t border-white/[0.07] px-3 py-2.5"
              >
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    handleSelectImageFile(event.target.files?.[0]);
                    event.currentTarget.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => imageInputRef.current?.click()}
                  title="Kirim gambar / bukti transfer"
                  aria-label="Kirim gambar"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white/80 transition hover:bg-white/15 hover:text-white active:scale-95 disabled:opacity-45"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.9}
                    className="h-4 w-4"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z"
                    />
                  </svg>
                </button>
                <textarea
                  rows={
                    draftText.includes("\n")
                      ? Math.min(4, draftText.split("\n").length)
                      : 1
                  }
                  value={draftText}
                  onChange={(event) => setDraftText(event.target.value)}
                  onPaste={(event) => {
                    const items = event.clipboardData?.items;
                    if (!items) return;
                    for (const item of items) {
                      if (item.kind === "file" && item.type.startsWith("image/")) {
                        const pasted = item.getAsFile();
                        if (pasted) {
                          event.preventDefault();
                          handleSelectImageFile(pasted);
                          break;
                        }
                      }
                    }
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      void handleSendMessage();
                    }
                  }}
                  placeholder="Tulis pesan..."
                  className={`min-w-0 flex-1 resize-none rounded-2xl border border-white/10 bg-ink-2 px-3.5 py-2 text-xs leading-relaxed text-white outline-none placeholder:text-white/40 focus:border-accent ${SCROLLBAR_CLASS}`}
                />
                <button
                  type="submit"
                  disabled={
                    isSending ||
                    (!draftText.trim() && !attachedPhotoUrl && !pendingImageFile)
                  }
                  aria-label="Kirim pesan"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-ink transition hover:bg-accent-strong active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isSending ? (
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  ) : (
                    <svg
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      className="h-4 w-4 translate-x-0.5"
                    >
                      <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
                    </svg>
                  )}
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Floating Notification Toast when closed */}
      {shouldShowFloatingAlert && latestUnreadThread && (
        <div className="chat-toast-enter mb-2.5 ml-auto flex max-w-[270px] items-center gap-2.5 rounded-2xl border border-white/15 bg-ink/95 p-2.5 text-white shadow-2xl backdrop-blur-md">
          <button
            type="button"
            onClick={() => openSessionThread(latestUnreadThread.sessionId)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-[11px] font-bold text-ink">
              {getInitials(latestUnreadThread.photographerLabel)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold text-white">
                {latestUnreadThread.photographerLabel}
              </p>
              <p className="truncate text-[11px] text-white/75">
                {formatMessagePreviewText(latestUnreadThread.lastMessage)}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setDismissedFloatingKey(floatingAlertKey)}
            aria-label="Tutup pratinjau pesan baru"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs text-white/50 hover:bg-white/10 hover:text-white"
          >
            ×
          </button>
        </div>
      )}

      {/* Clean Floating Toggle Button */}
      <button
        type="button"
        onClick={handleToggleWidget}
        aria-expanded={isOpen}
        className="on-dark ml-auto flex min-h-12 items-center gap-2.5 rounded-full border border-white/15 bg-ink px-5 text-base font-bold text-white shadow-[0_12px_30px_rgba(8,30,54,0.35)] transition-colors duration-200 ease-out hover:bg-ink-2 active:scale-95 motion-reduce:transition-none"
      >
        <span className="relative flex h-6 w-6 shrink-0 items-center justify-center">
          <svg
            viewBox="0 0 24 24"
            fill="currentColor"
            className={`absolute inset-0 h-6 w-6 transition-all duration-200 ease-out motion-reduce:transition-none ${
              isOpen
                ? "-rotate-12 scale-50 opacity-0"
                : "rotate-0 scale-100 opacity-100"
            }`}
          >
            <path
              fillRule="evenodd"
              d="M4.804 21.644A6.707 6.707 0 006 21.75a6.721 6.721 0 003.583-1.029c.774.182 1.584.279 2.417.279 5.322 0 9.75-3.97 9.75-9 0-5.03-4.428-9-9.75-9s-9.75 3.97-9.75 9c0 2.409 1.025 4.587 2.674 6.192.232.226.277.428.254.543a3.73 3.73 0 01-.814 1.686.75.75 0 00.44 1.223z"
              clipRule="evenodd"
            />
          </svg>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.5}
            className={`absolute inset-0 h-6 w-6 transition-all duration-200 ease-out motion-reduce:transition-none ${
              isOpen
                ? "rotate-0 scale-100 opacity-100"
                : "rotate-45 scale-50 opacity-0"
            }`}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M19.5 8.25l-7.5 7.5-7.5-7.5"
            />
          </svg>
        </span>
        <span>Live Chat</span>
        {totalUnreadCount > 0 && (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-400 px-1.5 text-[10px] font-extrabold text-ink">
            {totalUnreadCount}
          </span>
        )}
      </button>

      {/* In-chat Lightbox Preview Modal */}
      {previewAttachment && (
        <div
          onClick={() => setPreviewAttachment(null)}
          className="chat-backdrop-enter fixed inset-0 z-[65] flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="chat-modal-enter w-full max-w-lg space-y-3 rounded-3xl border border-white/10 bg-ink p-4 text-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {previewAttachment.filename}
                </p>
                <p className="text-[11px] text-white/55">
                  Foto HD siap diunduh di sini
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAttachment(null)}
                aria-label="Tutup preview foto chat"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 hover:text-white"
              >
                ×
              </button>
            </div>

            <div className="overflow-hidden rounded-2xl bg-black/50">
              <ChatAttachmentImage
                key={previewAttachment.fullPreviewUrl}
                src={previewAttachment.fullPreviewUrl}
                fallbackUrls={previewAttachment.fullFallbackUrls}
                alt={previewAttachment.filename}
                className="max-h-[60vh] w-full object-contain"
              />
            </div>

            <button
              type="button"
              onClick={() =>
                handleDownloadAttachment(
                  previewAttachment,
                  `modal-${previewAttachment.previewUrl}`,
                )
              }
              disabled={
                downloadingAttachmentKey ===
                `modal-${previewAttachment.previewUrl}`
              }
              className="block w-full rounded-full bg-accent py-3 text-sm font-semibold text-ink transition hover:bg-accent-strong active:scale-[0.99] disabled:opacity-65"
            >
              {downloadingAttachmentKey ===
              `modal-${previewAttachment.previewUrl}`
                ? "Sedang mengunduh..."
                : "Unduh Foto HD"}
            </button>
          </div>
        </div>
      )}

      <InAppDownloadFallbackModal
        fallback={inAppFallback}
        onClose={() => setInAppFallback(null)}
      />
    </div>
  );
}
