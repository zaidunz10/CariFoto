"use client";

import { useState } from "react";

interface PhotographerAvatarProps {
  handle: string;
  avatarUrl: string | null;
  className: string;
}

function initials(handle: string): string {
  const letters = handle.replace(/[^a-zA-Z0-9]/g, "");
  return (letters.slice(0, 2) || "CF").toUpperCase();
}

/** Profile photo of the photographer, or their initials when there is none or it fails. */
export default function PhotographerAvatar({ handle, avatarUrl, className }: PhotographerAvatarProps) {
  const [failed, setFailed] = useState(false);

  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#7B4FE0] font-black text-white ${className}`}
    >
      {avatarUrl && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl}
          alt={`Foto profil @${handle}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        initials(handle)
      )}
    </span>
  );
}
