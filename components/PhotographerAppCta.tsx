import { PLAY_STORE_URL } from "@/lib/site";

// Invites photographers to upload their sessions through the Android app.
export default function PhotographerAppCta({
  className = "",
}: {
  className?: string;
}) {
  return (
    <aside
      aria-label="Gabung sebagai fotografer"
      className={`flex flex-col gap-3 rounded-2xl border border-[#7B4FE0]/40 bg-gradient-to-r from-[#23143D] to-[#181520] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 ${className}`}
    >
      <div className="min-w-0">
        <p className="text-sm font-bold text-white sm:text-base">
          📸 Kamu fotografer?
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[#AAA1B8] sm:text-sm">
          Upload hasil hunting kamu lewat aplikasi CariFoto, biar rider bisa
          langsung menemukan fotonya dan chat kamu.
        </p>
      </div>
      <a
        href={PLAY_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#7B4FE0] px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-[#7B4FE0]/25 transition hover:bg-[#683ec9] sm:text-sm"
      >
        <span aria-hidden="true">▶</span> Download di Play Store
      </a>
    </aside>
  );
}
