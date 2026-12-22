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
      className={`on-dark flex flex-col gap-4 rounded-2xl bg-ink p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6 ${className}`}
    >
      <div className="min-w-0">
        <p className="text-xl font-extrabold tracking-tight text-white">
          Kamu fotografer?
        </p>
        <p className="mt-1 text-[15px] leading-relaxed text-white/80">
          Upload hasil hunting kamu lewat aplikasi CariFoto, biar rider bisa
          langsung menemukan fotonya dan chat kamu.
        </p>
      </div>
      <a
        href={PLAY_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-accent px-5 text-base font-bold text-ink transition-colors hover:bg-accent-strong"
      >
        <span aria-hidden="true">▶</span> Download di Play Store
      </a>
    </aside>
  );
}
