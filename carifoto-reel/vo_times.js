export const VO_END = 86.38;

export const CAPS = [
  { id: 'c01', t0: 0.00, t1: 3.85, text: 'Siapa nih yang habis pulang {Sunmori} atau riding,' },
  { id: 'c02', t0: 3.85, t1: 8.45, text: 'tapi malah pusing nyari foto kerennya karena lupa {nama akun fotografernya}?' },
  { id: 'c03', t0: 8.75, t1: 11.42, text: '{Tenang!} Sekarang nggak perlu bingung lagi,' },
  { id: 'c04', t0: 11.42, t1: 18.10, text: 'karena sudah ada {CariFoto} di cari-foto.vercel.app!' },
  { id: 'c05', t0: 18.15, t1: 21.65, text: 'Cara pakainya gampang banget! Pertama, {buka situsnya},' },
  { id: 'c06', t0: 21.65, t1: 26.75, text: 'lalu pilih lokasi atau event riding kamu, misalnya di {Ciwidey}.' },
  { id: 'c07', t0: 26.75, t1: 29.50, text: 'Setelah itu, pilih {tanggal hunting-nya}.' },
  { id: 'c08', t0: 29.50, t1: 35.80, text: 'Semua {folder sesi fotografer} di lokasi dan tanggal tersebut bakal langsung muncul.' },
  { id: 'c09', t0: 35.95, t1: 41.30, text: 'Klik salah satu folder fotografernya, lalu pakai fitur {Cari Foto} di atas.' },
  { id: 'c10', t0: 41.30, t1: 44.75, text: 'Di sini kamu bisa filter pencarian berdasarkan {jenis kendaraan},' },
  { id: 'c11', t0: 44.75, t1: 48.95, text: 'misalnya pilih motor {Aerox}, lalu tekan Cari Foto.' },
  { id: 'c12', t0: 49.00, t1: 53.25, text: '{Dalam sekejap!} Semua foto motor Aerox di sesi itu langsung terkumpul rapi,' },
  { id: 'c13', t0: 53.25, t1: 57.45, text: 'lengkap dengan detail {warna motor}, {warna jaket}, dan {jam fotonya}.' },
  { id: 'c14', t0: 57.45, t1: 61.65, text: 'Kalau mau tebus satu foto, tinggal klik tombol {Kirim ke WhatsApp}.' },
  { id: 'c15', t0: 61.65, t1: 66.20, text: 'Kalau fotomu banyak, klik tombol {Pilih Banyak} di pojok kiri atas,' },
  { id: 'c16', t0: 66.20, t1: 70.55, text: 'centang semua foto terbaikmu, lalu tekan {Kirim WA}!' },
  { id: 'c17', t0: 70.55, t1: 76.95, text: 'Otomatis diarahkan ke {chat WhatsApp fotografer} dengan format pesanan & kode file rapi.' },
  { id: 'c18', t0: 76.95, t1: 81.40, text: 'Tinggal kirim pesannya, dan tunggu foto {HD tanpa watermark} dikirimkan.' },
  { id: 'c19', t0: 81.75, t1: 86.30, text: 'Yuk, cobain sekarang di {cari-foto.vercel.app}!' },
];

export function buildSubs() {
  const subs = CAPS.map((c) => ({
    t0: +c.t0.toFixed(3),
    t1: +c.t1.toFixed(3),
    text: c.text.replace(/[{}]/g, ''),
  }));
  return { caps: CAPS, subs };
}
