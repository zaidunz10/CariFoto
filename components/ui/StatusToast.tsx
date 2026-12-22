"use client";

import { CheckIcon, CloseIcon } from "@/components/ui/Icons";

export interface StatusAlert {
  type: "loading" | "success" | "error";
  message: string;
}

/** Pemberitahuan singkat di atas layar (unduh foto, dsb.). */
export default function StatusToast({
  alert,
  onClose,
}: {
  alert: StatusAlert | null;
  onClose: () => void;
}) {
  if (!alert) return null;
  const isError = alert.type === "error";

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      className="fixed left-1/2 top-4 z-[80] w-[92%] max-w-md -translate-x-1/2"
    >
      <div
        className={`ui-rise flex items-center gap-3 rounded-2xl px-4 py-3 text-[15px] font-semibold shadow-[0_18px_50px_rgba(8,30,54,0.28)] ${
          isError ? "border border-danger/30 bg-white text-danger" : "on-dark bg-ink text-white"
        }`}
      >
        {alert.type === "loading" && (
          <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        )}
        {alert.type === "success" && (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-ink">
            <CheckIcon className="h-4 w-4" />
          </span>
        )}
        {isError && (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-danger text-sm font-black text-white">
            !
          </span>
        )}
        <span className="min-w-0 flex-1">{alert.message}</span>
        {alert.type !== "loading" && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pemberitahuan"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full opacity-80 hover:opacity-100"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  );
}
