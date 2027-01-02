export interface Session {
  id: number;
  photographer_id?: string | null;
  location: string;
  session_date?: string | null;
  whatsapp_number?: string | null;
  instagram_link?: string | null;
  price_single?: number | null;
  min_qty_discount?: number | null;
  price_discount?: number | null;
  drive_folder_id?: string | null;
  total_photos?: number | null;
  created_at?: string | null;
  /** Diisi saat fotografer menghapus sesi; sesi seperti ini tidak ditampilkan. */
  deleted_at?: string | null;
  /** Urutan sematan akun prioritas (1, 2, ...), dihitung di server; 0 atau kosong = tidak disematkan. */
  pin_rank?: number;
  /** Akun yang sesinya paling atas setelah lokasi & tanggal dipilih (dihitung di server). */
  pin_top?: boolean;
}

export interface PhotoMetadata {
  id: number;
  session_id: number;
  drive_file_id: string;
  file_name?: string | null;
  exif_time?: string | null;
  created_at?: string | null;
  /** Di browser hanya terisi untuk foto yang cocok dengan plat yang diketik (dari /api/plate-match). */
  plate_number?: string | null;
  bike_model?: string | null;
  bike_color?: string | null;
  jacket_color?: string | null;
  /**
   * Hasil cocok plat dari server untuk pencarian `plate_match_query` (null = plat tidak cocok).
   * Dipakai pengganti plate_number saat mencocokkan di browser.
   */
  plate_match?: { baseScore: number; uncertainty: number } | null;
  plate_match_query?: string;
}

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  thumbnailLink?: string;
  webViewLink?: string;
  /** Hanya untuk video: durasi dari Google Drive (milidetik, berupa teks). */
  videoMediaMetadata?: {
    durationMillis?: string;
    width?: number;
    height?: number;
  };
  /** Hanya untuk foto: ukuran asli dari Google Drive, dipakai untuk menyusun galeri per orientasi. */
  imageMediaMetadata?: {
    width?: number;
    height?: number;
    rotation?: number;
    /** Waktu EXIF dari kamera, format Drive "2026:12:20 10:31:32". */
    time?: string;
  };
}

export interface PhotoFilters {
  plateNumber: string;
  bikeModel: string;
  bikeColor: string;
  jacketColor: string;
  exifTimeFrom: string;
  exifTimeTo: string;
}

export interface ChatMessage {
  id?: number | string;
  session_id: number;
  sender_type: "RIDER" | "PHOTOGRAPHER";
  sender_name: string;
  sender_id: string;
  receiver_id?: string | null;
  message_text: string;
  photo_url?: string | null;
  is_read?: boolean;
  created_at?: string;
}
