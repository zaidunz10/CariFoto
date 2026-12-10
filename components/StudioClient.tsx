"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import BottomNav from "@/components/BottomNav";
import DriveThumb from "@/components/DriveThumb";
import LiveChatWidget, { type LiveChatOpenSignal } from "@/components/LiveChatWidget";
import PhotographerAvatar from "@/components/PhotographerAvatar";
import type { PhotographerStudio } from "@/lib/photographers";
import type { Session } from "@/lib/types";
import { formatSessionDayDate } from "@/lib/whatsapp";

interface StudioClientProps {
  studio: PhotographerStudio;
  studioUrl: string;
}

const numberFormat = new Intl.NumberFormat("id-ID");

/**
 * Copies text, also inside in-app browsers (Instagram, Facebook, TikTok) where the Clipboard API
 * is often missing or blocked: falls back to a hidden textarea and execCommand("copy").
 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // try the fallback below
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function formatShortDate(value: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" }).format(date);
}

export default function StudioClient({ studio, studioUrl }: StudioClientProps) {
  const [query, setQuery] = useState("");
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const shareMessageTimer = useRef<number | undefined>(undefined);
  const [chatSignal, setChatSignal] = useState<LiveChatOpenSignal | null>(null);

  // Chat needs a session to attach messages to; the photographer's app receives them by
  // session, so the newest session is used. No account id or email is sent to the browser.
  const chatSessions = useMemo<Session[]>(
    () =>
      studio.sessions.map((s) => ({
        id: s.id,
        location: s.location,
        session_date: s.session_date,
        created_at: s.created_at,
        instagram_link: studio.handle,
      })),
    [studio.sessions, studio.handle],
  );
  const latestSessionId = studio.sessions[0]?.id ?? null;

  function openChat() {
    if (!latestSessionId) return;
    setChatSignal({
      nonce: Date.now(),
      sessionId: latestSessionId,
      prefillText: `Halo @${studio.handle}, saya mau tanya soal foto saya. `,
    });
  }

  const visibleSessions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return studio.sessions;
    return studio.sessions.filter((session) => {
      const haystack = `${session.location} ${formatSessionDayDate(session.session_date)}`.toLowerCase();
      return haystack.includes(needle);
    });
  }, [query, studio.sessions]);

  const coverFileId = studio.sessions.find((s) => s.cover_file_id)?.cover_file_id ?? null;
  const waUrl = studio.whatsappNumber
    ? `https://wa.me/${studio.whatsappNumber}?text=${encodeURIComponent(
        `Halo @${studio.handle}, saya lihat studio kamu di CariFotoku (${studioUrl}).`,
      )}`
    : null;

  async function handleShare() {
    const shareData = {
      title: `Studio @${studio.handle} di CariFotoku`,
      text: `Cari foto kamu dari sesi @${studio.handle} di CariFotoku`,
      url: studioUrl,
    };
    if (typeof navigator.share === "function") {
      try {
        await navigator.share(shareData);
        return;
      } catch (error) {
        // Closing the share sheet is not an error; anything else falls through to copying the link.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }

    const copied = await copyText(studioUrl);
    showShareMessage(
      copied
        ? "✅ Link studio disalin, tinggal tempel di WA / IG"
        : `Salin link ini: ${studioUrl}`,
      copied ? 3000 : 10000,
    );
  }

  function showShareMessage(message: string, durationMs: number) {
    setShareMessage(message);
    window.clearTimeout(shareMessageTimer.current);
    shareMessageTimer.current = window.setTimeout(() => setShareMessage(null), durationMs);
  }

  return (
    <main className="min-h-screen w-full bg-[#100E17] px-4 py-5 pb-28 text-white sm:px-8 lg:px-12">
      <div className="mx-auto w-full max-w-3xl">
        <Link
          href="/fotografer"
          prefetch={false}
          className="text-xs font-bold text-[#AAA1B8] transition hover:text-white"
        >
          ← Semua fotografer
        </Link>

        <section className="mt-3 overflow-hidden rounded-2xl border border-[#302A3A] bg-[#181520]">
          <div className="relative h-36 w-full bg-[#23143D] sm:h-48">
            <DriveThumb
              fileId={coverFileId}
              alt={`Foto terbaru dari @${studio.handle}`}
              size={1200}
              className="h-full w-full object-cover opacity-80"
              fallback={<div className="h-full w-full bg-[#2B1B4A]" />}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#181520] via-[#181520]/30 to-transparent" />
          </div>

          <div className="relative -mt-10 px-4 pb-4 sm:px-6">
            <div className="flex items-end gap-3">
              <PhotographerAvatar
                handle={studio.handle}
                avatarUrl={studio.avatarUrl}
                className="h-20 w-20 border-4 border-[#181520] text-2xl"
              />
              <div className="min-w-0 pb-1">
                <p className="text-[10px] font-bold uppercase tracking-widest text-[#B79CFF]">
                  Studio fotografer
                </p>
                <h1 className="truncate text-xl font-black sm:text-2xl">@{studio.handle}</h1>
                {studio.topLocation && (
                  <p className="truncate text-xs text-[#AAA1B8]">📍 Sering di {studio.topLocation}</p>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[#100E17] px-2 py-2.5">
                <p className="text-lg font-black">{numberFormat.format(studio.sessionCount)}</p>
                <p className="text-[11px] text-[#AAA1B8]">sesi</p>
              </div>
              <div className="rounded-xl bg-[#100E17] px-2 py-2.5">
                <p className="text-lg font-black">{numberFormat.format(studio.photoCount)}</p>
                <p className="text-[11px] text-[#AAA1B8]">foto</p>
              </div>
              <div className="rounded-xl bg-[#100E17] px-2 py-2.5">
                <p className="text-lg font-black">{formatShortDate(studio.lastUploadAt)}</p>
                <p className="text-[11px] text-[#AAA1B8]">upload terakhir</p>
              </div>
            </div>

            {latestSessionId && (
              <button
                type="button"
                onClick={openChat}
                className="mt-3 w-full rounded-xl bg-[#7B4FE0] px-4 py-3 text-sm font-black text-white shadow-lg shadow-[#7B4FE0]/30 transition hover:bg-[#683ec9]"
              >
                💬 Tanya di sini lewat Live Chat
                <span className="mt-0.5 block text-[11px] font-medium text-[#E6DDFF]">
                  Tanpa perlu kasih nomor WhatsApp kamu
                </span>
              </button>
            )}

            <div className="mt-2 grid grid-cols-3 gap-2 text-xs font-bold">
              <a
                href={`https://instagram.com/${encodeURIComponent(studio.handle)}`}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border border-[#302A3A] px-2 py-2.5 text-center transition hover:border-[#7B4FE0]"
              >
                Instagram
              </a>
              {waUrl ? (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-xl border border-[#302A3A] px-2 py-2.5 text-center text-[#25D366] transition hover:border-[#25D366]"
                >
                  WhatsApp
                </a>
              ) : (
                <span className="rounded-xl border border-[#302A3A] px-2 py-2.5 text-center text-[#6F6680]">
                  WhatsApp
                </span>
              )}
              <button
                type="button"
                onClick={handleShare}
                className="rounded-xl border border-[#302A3A] px-2 py-2.5 transition hover:border-[#7B4FE0]"
              >
                Bagikan
              </button>
            </div>
            {shareMessage && (
              <p role="status" className="mt-2 select-all break-all text-center text-[11px] text-[#B79CFF]">{shareMessage}</p>
            )}
          </div>
        </section>

        <section className="mt-6">
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-base font-black sm:text-lg">Semua sesi</h2>
            <p className="text-xs text-[#AAA1B8]">Pilih sesi, lalu cari fotomu</p>
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari lokasi atau tanggal, misal Ciwidey"
            className="mt-3 w-full rounded-xl border border-[#302A3A] bg-[#181520] px-4 py-3 text-sm text-white outline-none placeholder:text-[#6F6680] focus:border-[#7B4FE0]"
          />

          {visibleSessions.length === 0 ? (
            <p className="mt-4 rounded-2xl border border-[#302A3A] bg-[#181520] p-5 text-center text-xs text-[#AAA1B8]">
              Tidak ada sesi yang cocok. Coba kata lain.
            </p>
          ) : (
            <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {visibleSessions.map((session) => {
                const date = formatSessionDayDate(session.session_date);
                return (
                  <li key={session.id}>
                    <Link
                      href={`/session/${session.id}`}
                      prefetch={false}
                      className="flex items-center gap-3 rounded-2xl border border-[#302A3A] bg-[#181520] p-2.5 transition hover:border-[#7B4FE0]"
                    >
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[#23143D]">
                        <DriveThumb
                          fileId={session.cover_file_id}
                          alt={`Foto sesi ${session.location}`}
                          size={200}
                          className="h-full w-full object-cover"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center text-2xl">📁</div>
                          }
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-bold">{session.location}</h3>
                        <p className="truncate text-[11px] text-[#AAA1B8]">
                          {date || "Tanggal belum diisi"}
                        </p>
                        {session.total_photos > 0 && (
                          <p className="text-[11px] text-[#AAA1B8]">
                            {numberFormat.format(session.total_photos)} foto
                          </p>
                        )}
                      </div>
                      {session.is_new ? (
                        <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          Baru
                        </span>
                      ) : (
                        <span className="shrink-0 text-lg text-[#6F6680]">›</span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <BottomNav active="home" />

      {latestSessionId && (
        <LiveChatWidget
          sessions={chatSessions}
          activeSessionId={latestSessionId}
          hasBottomNav={true}
          externalOpenSignal={chatSignal}
        />
      )}
    </main>
  );
}
