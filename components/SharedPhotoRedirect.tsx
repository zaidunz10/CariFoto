"use client";

import { useEffect } from "react";

/** Teruskan pengunjung tautan "Tandai teman" ke fotonya (perayap WhatsApp tidak menjalankan ini). */
export default function SharedPhotoRedirect({ href }: { href: string }) {
  useEffect(() => {
    window.location.replace(href);
  }, [href]);
  return null;
}
