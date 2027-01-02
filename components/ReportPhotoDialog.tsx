"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon, CloseIcon } from "@/components/ui/Icons";
import { REPORT_CONTACT_MAX, REPORT_NOTE_MAX, REPORT_REASONS, type ReportReason } from "@/lib/photo-reports";

/**
 * Rider minta foto dihapus dari CariFotoku. Admin yang memutuskan. Dipasang dengan
 * key per foto supaya isian kosong lagi untuk foto lain.
 */
export default function ReportPhotoDialog({
  sessionId,
  driveFileId,
  fileName,
  onClose,
}: {
  sessionId: number;
  driveFileId: string;
  fileName?: string | null;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<ReportReason | "">("");
  const [note, setNote] = useState("");
  const [contact, setContact] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const firstFieldRef = useRef<HTMLInputElement | null>(null);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Fokus ke pilihan pertama sekali saja; Escape menutup dialog ini (bukan pratinjau di belakangnya).
  useEffect(() => {
    firstFieldRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!reason) {
      setError("Pilih alasan laporan dulu.");
      return;
    }
    if (reason === "lainnya" && !note.trim()) {
      setError("Tulis alasannya singkat saja.");
      return;
    }
    setStatus("sending");
    setError("");
    try {
      const response = await fetch("/api/photo-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, driveFileId, fileName, reason, note, contact }),
      });
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(json.error || "Laporan belum terkirim. Coba lagi sebentar.");
      setStatus("sent");
    } catch (err) {
      setStatus("idle");
      setError(
        err instanceof TypeError
          ? "Tidak tersambung ke server. Cek koneksi internet, lalu coba lagi."
          : err instanceof Error
            ? err.message
            : "Laporan belum terkirim. Coba lagi sebentar.",
      );
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lapor-judul"
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-end justify-center overflow-y-auto bg-ink/70 p-4 backdrop-blur-sm sm:items-center"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="ui-rise my-auto w-full max-w-md rounded-2xl bg-white p-5 text-ink shadow-[0_24px_60px_rgba(8,30,54,0.35)] sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="lapor-judul" className="text-xl font-extrabold tracking-tight">
            {status === "sent" ? "Laporan terkirim" : "Laporkan foto ini"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-paper"
          >
            <CloseIcon className="h-6 w-6" />
          </button>
        </div>

        {status === "sent" ? (
          <div className="mt-3">
            <p className="flex items-start gap-3 text-[15px] leading-relaxed text-muted">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-ink">
                <CheckIcon className="h-4 w-4" />
              </span>
              Terima kasih. Admin CariFotoku akan memeriksa foto ini. Kalau disetujui, foto ini tidak
              tampil lagi di CariFotoku.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-6 flex min-h-12 w-full items-center justify-center rounded-[10px] bg-accent px-5 text-base font-bold text-ink hover:bg-accent-strong"
            >
              Tutup
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-2 space-y-4">
            <p className="text-[15px] leading-relaxed text-muted">
              Admin CariFotoku akan memeriksa laporanmu. Kalau disetujui, foto ini tidak tampil lagi di
              CariFotoku.
            </p>
            <fieldset>
              <legend className="text-[15px] font-bold">Alasan</legend>
              <div className="mt-2 space-y-1">
                {REPORT_REASONS.map((item, index) => (
                  <label
                    key={item.value}
                    className="flex min-h-12 cursor-pointer items-center gap-3 rounded-[10px] px-2 text-[15px] font-semibold hover:bg-paper"
                  >
                    <input
                      ref={index === 0 ? firstFieldRef : undefined}
                      type="radio"
                      name="alasan-lapor"
                      value={item.value}
                      checked={reason === item.value}
                      onChange={() => {
                        setReason(item.value);
                        setError("");
                      }}
                      className="h-5 w-5 shrink-0 accent-[var(--color-ink)]"
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label htmlFor="lapor-keterangan" className="block text-[15px] font-bold">
                {reason === "lainnya" ? "Keterangan" : "Keterangan (boleh dikosongkan)"}
              </label>
              <textarea
                id="lapor-keterangan"
                value={note}
                maxLength={REPORT_NOTE_MAX}
                rows={2}
                onChange={(event) => setNote(event.target.value)}
                className="mt-1.5 w-full rounded-[10px] border-[1.5px] border-ink/80 bg-white px-3.5 py-2.5 text-base text-ink"
              />
            </div>
            <div>
              <label htmlFor="lapor-kontak" className="block text-[15px] font-bold">
                WhatsApp atau email (kalau mau dikabari)
              </label>
              <input
                id="lapor-kontak"
                value={contact}
                maxLength={REPORT_CONTACT_MAX}
                inputMode="email"
                autoComplete="off"
                onChange={(event) => setContact(event.target.value)}
                className="mt-1.5 min-h-12 w-full rounded-[10px] border-[1.5px] border-ink/80 bg-white px-3.5 text-base text-ink"
              />
              <p className="mt-1 text-sm text-muted">Hanya dilihat admin CariFotoku.</p>
            </div>
            {error && (
              <p role="alert" className="text-[15px] font-semibold text-danger">
                {error}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-12 rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-base font-bold hover:bg-paper"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={status === "sending"}
                className="flex min-h-12 items-center justify-center rounded-[10px] bg-ink px-5 text-base font-bold text-white hover:bg-ink-3 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {status === "sending" ? "Mengirim…" : "Kirim laporan"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
