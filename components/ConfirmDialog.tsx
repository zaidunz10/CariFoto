"use client";

import { useEffect } from "react";
import { WhatsAppIcon } from "@/components/ui/Icons";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: "primary" | "whatsapp" | "danger";
  hideCancel?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Lanjutkan",
  cancelLabel = "Batal",
  confirmVariant = "primary",
  hideCancel = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const confirmClass =
    confirmVariant === "danger"
      ? "bg-danger text-white hover:bg-red-700"
      : "bg-accent text-ink hover:bg-accent-strong";

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/70 p-4 backdrop-blur-sm sm:items-center"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="ui-rise w-full max-w-sm rounded-2xl bg-white p-6 text-ink shadow-[0_24px_60px_rgba(8,30,54,0.35)]"
      >
        <h3 id="confirm-dialog-title" className="text-xl font-extrabold tracking-tight text-ink">
          {title}
        </h3>
        <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-muted">
          {description}
        </p>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {!hideCancel && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-12 rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-base font-bold text-ink transition-colors hover:bg-paper"
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            autoFocus
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={`flex min-h-12 items-center justify-center gap-2 rounded-[10px] px-5 text-base font-bold transition-colors ${confirmClass}`}
          >
            {confirmVariant === "whatsapp" && <WhatsAppIcon className="h-6 w-6" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
