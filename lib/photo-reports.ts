// Laporan "minta hapus foto" dari rider. Fungsi murni: dipakai form di browser, route
// /api/photo-report, dan halaman admin.

export const REPORT_REASONS = [
  { value: "foto_saya", label: "Ini foto saya, saya tidak mau fotonya tampil" },
  { value: "tidak_pantas", label: "Foto tidak pantas" },
  { value: "salah_tempat", label: "Bukan foto motor atau salah sesi" },
  { value: "lainnya", label: "Alasan lain" },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["value"];

export const REPORT_NOTE_MAX = 500;
export const REPORT_CONTACT_MAX = 100;

const DRIVE_FILE_ID = /^[A-Za-z0-9_-]{10,200}$/;

export function reportReasonLabel(value: string): string {
  return REPORT_REASONS.find((reason) => reason.value === value)?.label ?? "Alasan lain";
}

export function isDriveFileId(value: unknown): value is string {
  return typeof value === "string" && DRIVE_FILE_ID.test(value);
}

export interface ReportInput {
  sessionId: number;
  driveFileId: string;
  fileName: string | null;
  reason: ReportReason;
  note: string | null;
  contact: string | null;
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim().slice(0, max);
  return text || null;
}

export function validateReportInput(raw: unknown): { ok: true; value: ReportInput } | { ok: false; error: string } {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const sessionId = Number(body.sessionId);
  if (!Number.isInteger(sessionId) || sessionId <= 0) return { ok: false, error: "Sesi foto tidak valid." };
  if (!isDriveFileId(body.driveFileId)) return { ok: false, error: "Foto tidak valid." };
  const reason = REPORT_REASONS.find((item) => item.value === body.reason)?.value;
  if (!reason) return { ok: false, error: "Pilih alasan laporan dulu." };
  const note = cleanText(body.note, REPORT_NOTE_MAX);
  if (reason === "lainnya" && !note) return { ok: false, error: "Tulis alasannya singkat saja." };
  return {
    ok: true,
    value: {
      sessionId,
      driveFileId: body.driveFileId as string,
      fileName: cleanText(body.fileName, 200),
      reason,
      note,
      contact: cleanText(body.contact, REPORT_CONTACT_MAX),
    },
  };
}
