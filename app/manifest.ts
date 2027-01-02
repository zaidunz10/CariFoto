import type { MetadataRoute } from "next";

// Dibutuhkan iPhone untuk notifikasi "Kabari saya": situs harus ditambahkan ke Layar Utama
// dan dibuka dari sana. Juga membuat CariFotoku bisa dipasang di HP Android.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CariFotoku",
    short_name: "CariFotoku",
    description: "Cari foto motor kamu dari fotografer hunting.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#faf9f5",
    theme_color: "#081E36",
    lang: "id",
    icons: [
      { src: "/icon.png", sizes: "192x192", type: "image/png" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
