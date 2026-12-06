"use client";

import { useState } from "react";

interface DriveThumbProps {
  fileId: string | null;
  alt: string;
  size?: number;
  className?: string;
  /** Shown when there is no photo or every source failed. */
  fallback: React.ReactNode;
}

// Google sometimes rate-limits one image host, so fall back to the other before giving up.
export default function DriveThumb({ fileId, alt, size = 400, className, fallback }: DriveThumbProps) {
  const [attempt, setAttempt] = useState(0);
  const sources = fileId
    ? [
        `https://lh3.googleusercontent.com/d/${fileId}=s${size}`,
        `https://drive.google.com/thumbnail?id=${fileId}&sz=w${size}`,
      ]
    : [];

  if (attempt >= sources.length) return <>{fallback}</>;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={sources[attempt]}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={className}
      onError={() => setAttempt((value) => value + 1)}
    />
  );
}
