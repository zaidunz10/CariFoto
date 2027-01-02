import test from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createHmac, createPublicKey, verify as verifySignature } from "node:crypto";
import { createVapidJwt, encryptPushPayload, fromBase64Url, toBase64Url } from "../lib/web-push";

// ---- Web Push (RFC 8291 / RFC 8292) ----

test("web push: enkripsi sama persis dengan contoh RFC 8291 bagian 5", () => {
  const asPrivate = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
  const uaPublic = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
  const authSecret = "BTBZMqHH6r4Tts7J_aSIgg";
  const salt = "DGv6ra1nlYgDCS1FRnbzlw";
  const ephemeral = createECDH("prime256v1");
  ephemeral.setPrivateKey(fromBase64Url(asPrivate));
  const body = encryptPushPayload(
    Buffer.from("When I grow up, I want to be a watermelon", "utf8"),
    fromBase64Url(uaPublic),
    fromBase64Url(authSecret),
    { ephemeral, salt: fromBase64Url(salt), recordSize: 4096 },
  );
  assert.equal(
    toBase64Url(body),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
});

function decryptForTest(body: Buffer, uaPrivate: Buffer, uaPublic: Buffer, authSecret: Buffer): string {
  const salt = body.subarray(0, 16);
  const idLength = body[20];
  const asPublic = body.subarray(21, 21 + idLength);
  const ciphertext = body.subarray(21 + idLength);
  const ua = createECDH("prime256v1");
  ua.setPrivateKey(uaPrivate);
  const secret = ua.computeSecret(asPublic);
  const h = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
  const ikm = h(h(authSecret, secret), Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]));
  const prk = h(salt, ikm);
  const cek = h(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "binary")).subarray(0, 16);
  const nonce = h(prk, Buffer.from("Content-Encoding: nonce\0\x01", "binary")).subarray(0, 12);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
  assert.equal(plain[plain.length - 1], 2);
  return plain.subarray(0, plain.length - 1).toString("utf8");
}

test("web push: pesan acak bisa dibuka lagi oleh browser penerima", () => {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const authSecret = Buffer.from("0123456789abcdef");
  const message = JSON.stringify({ title: "Ada foto baru", body: "3 foto mirip Nmax hitam", url: "/session/12" });
  const body = encryptPushPayload(Buffer.from(message), ua.getPublicKey(), authSecret);
  assert.equal(decryptForTest(body, ua.getPrivateKey(), ua.getPublicKey(), authSecret), message);
  assert.throws(() => encryptPushPayload(Buffer.from("x"), Buffer.alloc(10), authSecret));
});

test("web push: token VAPID bertanda tangan ES256 yang sah", () => {
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  const vapid = {
    publicKey: toBase64Url(keys.getPublicKey()),
    privateKey: toBase64Url(keys.getPrivateKey()),
    subject: "https://carifotoku.com",
  };
  const jwt = createVapidJwt("https://fcm.googleapis.com", vapid, 1_900_000_000);
  const [header, payload, signature] = jwt.split(".");
  assert.deepEqual(JSON.parse(fromBase64Url(header).toString()), { typ: "JWT", alg: "ES256" });
  assert.deepEqual(JSON.parse(fromBase64Url(payload).toString()), {
    aud: "https://fcm.googleapis.com",
    exp: 1_900_000_000,
    sub: "https://carifotoku.com",
  });
  const pub = keys.getPublicKey();
  const publicKey = createPublicKey({
    key: { kty: "EC", crv: "P-256", x: toBase64Url(pub.subarray(1, 33)), y: toBase64Url(pub.subarray(33)) },
    format: "jwk",
  });
  assert.equal(fromBase64Url(signature).length, 64);
  assert.ok(
    verifySignature("sha256", Buffer.from(`${header}.${payload}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, fromBase64Url(signature)),
  );
});

// ---- Plat hanya di server ----

import { attachPlateMatches, cleanPlateQuery, matchPlateRows, mergePlateRows, PLATE_TEXT_LIMIT } from "../lib/plate-privacy";
import { filterAndRankPhotos, plateQueryKey, resolvePlateMatch } from "../lib/drive";
import { rankPhotosByScan } from "../lib/vehicle-scan";
import type { DriveItem, PhotoFilters, PhotoMetadata } from "../lib/types";

const PLATE_ROWS: PhotoMetadata[] = [
  { id: 1, session_id: 7, drive_file_id: "file-aaaaaaaaaa1", plate_number: "D 5421 ABC", bike_model: "Nmax", bike_color: "Hitam", jacket_color: "Hitam" },
  { id: 2, session_id: 7, drive_file_id: "file-aaaaaaaaaa2", plate_number: "D 5437 XYZ/D 5437 XY", bike_model: "Vario", bike_color: "Putih", jacket_color: null },
  { id: 3, session_id: 7, drive_file_id: "file-aaaaaaaaaa3", plate_number: null, bike_model: "Nmax", bike_color: "Hitam", jacket_color: "Merah" },
  { id: 4, session_id: 7, drive_file_id: "file-aaaaaaaaaa4", plate_number: "B 1437 KLM", bike_model: "Aerox", bike_color: "Biru", jacket_color: "Hitam" },
];
const PLATE_DRIVE: DriveItem[] = PLATE_ROWS.map((row) => ({
  id: row.drive_file_id,
  name: `${row.id}.jpg`,
  mimeType: "image/jpeg",
  webViewLink: "",
}));

function browserRows(plate: string): PhotoMetadata[] {
  const stripped = PLATE_ROWS.map(({ plate_number: _p, ...rest }) => {
    void _p;
    return rest as PhotoMetadata;
  });
  return attachPlateMatches(stripped, matchPlateRows(PLATE_ROWS, plate), plate);
}

test("plat: server hanya mengirim foto yang cocok, nomor plat hanya untuk pencarian spesifik", () => {
  const matched = matchPlateRows(PLATE_ROWS, "437");
  assert.deepEqual(matched.map((row) => row.id), [2, 4]);
  for (const row of matched) {
    assert.ok(row.plate_match);
    assert.equal(row.plate_match_query, "437");
  }
  // Foto yang cocok: nomornya ikut. Foto yang tidak cocok tidak dikirim sama sekali.
  assert.deepEqual(matched.map((row) => row.plate_number), ["D 5437 XYZ/D 5437 XY", "B 1437 KLM"]);
  assert.equal(JSON.stringify(matched).includes("5421"), false);
  // Pencarian terlalu umum (lebih dari PLATE_TEXT_LIMIT foto cocok): fotonya ketemu, nomornya tidak ikut.
  const many: PhotoMetadata[] = Array.from({ length: PLATE_TEXT_LIMIT + 1 }, (_, i) => ({
    id: 1000 + i,
    session_id: 7,
    drive_file_id: `many-aaaaaaa${i}`,
    plate_number: `D ${1000 + i} AB`,
  }));
  const broad = matchPlateRows(many, "1");
  assert.equal(broad.length, PLATE_TEXT_LIMIT + 1);
  assert.equal(broad.some((row) => "plate_number" in row), false);
  assert.equal(matchPlateRows(many.slice(0, PLATE_TEXT_LIMIT), "1").every((row) => Boolean(row.plate_number)), true);
  // Browser: nomor plat dari server ikut tertempel ke baris yang cocok.
  const attached = attachPlateMatches([{ id: 2, session_id: 7, drive_file_id: "file-aaaaaaaaaa2" }], matched, "437");
  assert.equal(attached[0].plate_number, "D 5437 XYZ/D 5437 XY");
  assert.equal(cleanPlateQuery("  d 54 "), "d 54");
  assert.equal(cleanPlateQuery("///"), "");
  assert.equal(cleanPlateQuery(12), "");
  assert.equal(plateQueryKey(" d  5421 abc "), "D 5421 ABC");
});

test("plat: hasil cari manual lewat server sama persis dengan cara lama", () => {
  for (const plate of ["D 5421", "437", "D 437", "5437 XY", "B", "9999"]) {
    const filters: PhotoFilters = { plateNumber: plate, bikeModel: "", bikeColor: "", jacketColor: "", exifTimeFrom: "", exifTimeTo: "" };
    const before = filterAndRankPhotos(PLATE_DRIVE, PLATE_ROWS, filters).map((p) => p.id);
    const after = filterAndRankPhotos(PLATE_DRIVE, browserRows(plateQueryKey(plate)), filters).map((p) => p.id);
    assert.deepEqual(after, before, `plat ${plate}`);
  }
});

test("plat: hasil scan motor lewat server sama persis dengan cara lama", () => {
  const scans = [
    { plate_number: "D 5421 ABC", bike_model: "Nmax", bike_color: "Hitam", jacket_color: null },
    { plate_number: "D 5437 XYZ/D 5437 XY", bike_model: null, bike_color: "Putih", jacket_color: null },
    { plate_number: "1437", bike_model: "Aerox", bike_color: null, jacket_color: "Hitam" },
  ];
  for (const scan of scans) {
    const before = rankPhotosByScan(PLATE_DRIVE, PLATE_ROWS, scan).map((r) => [r.photo.id, r.matchPercent]);
    const after = rankPhotosByScan(PLATE_DRIVE, browserRows(plateQueryKey(scan.plate_number)), scan).map((r) => [
      r.photo.id,
      r.matchPercent,
    ]);
    assert.deepEqual(after, before, JSON.stringify(scan));
  }
});

test("plat: tanpa hasil dari server, foto tidak dianggap cocok platnya", () => {
  const row: PhotoMetadata = { id: 9, session_id: 1, drive_file_id: "x-aaaaaaaaaa" };
  assert.equal(resolvePlateMatch(row, "D 1"), null);
  assert.deepEqual(resolvePlateMatch(row, ""), { baseScore: 0, uncertainty: 0 });
  const stale = { ...row, plate_match: { baseScore: 0, uncertainty: 0 }, plate_match_query: "D 2" };
  assert.equal(resolvePlateMatch(stale, "D 1"), null);
  const merged = mergePlateRows([row], matchPlateRows(PLATE_ROWS, "D 5421"), "D 5421");
  assert.deepEqual(merged.map((r) => r.id), [9, 1]);
  assert.equal(merged[0].plate_match, null);
});

// ---- Laporan foto ----

import { reportReasonLabel, validateReportInput } from "../lib/photo-reports";

test("laporan: isian diperiksa dan dirapikan", () => {
  const ok = validateReportInput({
    sessionId: "12",
    driveFileId: "1AbCdEfGhIjKlMnOp",
    fileName: " IMG_1.jpg ",
    reason: "foto_saya",
    note: "  tolong  hapus ",
    contact: "",
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.sessionId, 12);
    assert.equal(ok.value.note, "tolong hapus");
    assert.equal(ok.value.contact, null);
    assert.equal(ok.value.fileName, "IMG_1.jpg");
  }
  assert.equal(validateReportInput({ sessionId: 1, driveFileId: "../etc", reason: "foto_saya" }).ok, false);
  assert.equal(validateReportInput({ sessionId: 1, driveFileId: "1AbCdEfGhIjKlMnOp", reason: "iseng" }).ok, false);
  assert.equal(validateReportInput({ sessionId: 1, driveFileId: "1AbCdEfGhIjKlMnOp", reason: "lainnya" }).ok, false);
  assert.equal(validateReportInput({ sessionId: 0, driveFileId: "1AbCdEfGhIjKlMnOp", reason: "foto_saya" }).ok, false);
  assert.equal(reportReasonLabel("tidak_pantas"), "Foto tidak pantas");
});

// ---- Tandai teman ----

import { buildPhotoShareText, buildPhotoShareUrl, photoIdFromSearch, sessionPhotoPath } from "../lib/photo-share";

test("tandai teman: tautan dan pesan", () => {
  assert.equal(buildPhotoShareUrl("https://carifotoku.com/", 12, "1AbC_dEf-GhIjK"), "https://carifotoku.com/f/12/1AbC_dEf-GhIjK");
  assert.equal(sessionPhotoPath(12, "1AbC_dEf-GhIjK"), "/session/12?foto=1AbC_dEf-GhIjK");
  assert.equal(photoIdFromSearch("?foto=1AbC_dEf-GhIjK"), "1AbC_dEf-GhIjK");
  assert.equal(photoIdFromSearch("?foto=<script>"), null);
  assert.equal(photoIdFromSearch(""), null);
  assert.equal(
    buildPhotoShareText("Ciwidey", "https://x/f/1/a"),
    "Eh, ini foto kamu bukan? Difoto di Ciwidey. Lihat di CariFotoku: https://x/f/1/a",
  );
  assert.equal(buildPhotoShareText(null, "https://x/f/1/a"), "Eh, ini foto kamu bukan? Lihat di CariFotoku: https://x/f/1/a");
});

// ---- Pembatas permintaan ----

import { clientIp, resetRateLimits, takeRateLimit } from "../lib/rate-limit";

test("pembatas permintaan per IP", () => {
  resetRateLimits();
  assert.equal(takeRateLimit("a", 2, 1000, 0), true);
  assert.equal(takeRateLimit("a", 2, 1000, 10), true);
  assert.equal(takeRateLimit("a", 2, 1000, 20), false);
  assert.equal(takeRateLimit("a", 2, 1000, 1001), true);
  assert.equal(takeRateLimit("b", 1, 1000, 20), true);
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" })), "1.2.3.4");
  assert.equal(clientIp(new Headers()), "unknown");
});

// ---- Kabari saya ----

import {
  addDays,
  buildAlertNotification,
  countAlertMatches,
  planAlertNotifications,
  SESSION_SETTLE_MS,
  todayWib,
  validateAlertInput,
  type AlertKind,
  type AlertRow,
  type AlertSession,
} from "../lib/alerts";
import { isCronSecretValid, validatePushSubscription } from "../lib/alerts-server";

test("kabari saya: isian diperiksa", () => {
  const today = "2027-01-02";
  const base = {
    locationSlug: "Ciwidey",
    locationLabel: "Ciwidey",
    dateFrom: "2027-01-03",
    dateTo: "2027-01-03",
    bikeModel: " Nmax ",
    bikeColor: "Hitam",
    jacketColor: "Ungu muda",
    plate: "",
    days: 30,
    consent: true,
  };
  const ok = validateAlertInput(base, today);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.locationSlug, "ciwidey");
    assert.equal(ok.value.bikeModel, "Nmax");
    assert.equal(ok.value.jacketColor, null);
    assert.equal(ok.value.plate, null);
  }
  assert.equal(validateAlertInput({ ...base, consent: false }, today).ok, false);
  assert.equal(validateAlertInput({ ...base, plate: "D 1234" }, today).ok, false);
  assert.equal(validateAlertInput({ ...base, plate: "D 1234", plateConsent: true }, today).ok, true);
  assert.equal(validateAlertInput({ ...base, dateTo: "2027-01-01" }, today).ok, false);
  assert.equal(validateAlertInput({ ...base, dateFrom: "2026-11-01", dateTo: "2026-11-02" }, today).ok, false);
  assert.equal(validateAlertInput({ ...base, dateFrom: "2027-01-03", dateTo: "2027-02-10" }, today).ok, false);
  assert.equal(validateAlertInput({ ...base, dateFrom: "2027-02-30", dateTo: "2027-02-30" }, today).ok, false);
  assert.equal(validateAlertInput({ ...base, days: 5 }, today).ok, false);
  assert.equal(validateAlertInput({ ...base, locationSlug: "  " }, today).ok, false);
  assert.equal(addDays("2027-01-30", 3), "2027-02-02");
  assert.equal(todayWib(Date.parse("2027-01-02T18:00:00Z")), "2027-01-03");
});

const NOW = Date.parse("2027-01-03T06:00:00Z");
function alertRow(patch: Partial<AlertRow> = {}): AlertRow {
  return {
    id: "11111111-2222-3333-4444-555555555555",
    subscription_id: "sub-1",
    location_slug: "ciwidey",
    location_label: "Ciwidey",
    date_from: "2027-01-03",
    date_to: "2027-01-03",
    bike_model: "Nmax",
    bike_color: "Hitam",
    jacket_color: null,
    plate: null,
    created_at: "2027-01-03T01:00:00.000Z",
    expires_at: "2027-02-02T01:00:00.000Z",
    ...patch,
  };
}
function sessionRow(patch: Partial<AlertSession> = {}): AlertSession {
  return {
    id: 50,
    location: "Ciwidey ",
    session_date: "2027-01-03",
    instagram_link: "@fotobandung",
    created_at: "2027-01-03T04:00:00.000Z",
    deleted_at: null,
    ...patch,
  };
}
const NMAX_PHOTO: PhotoMetadata = {
  id: 1,
  session_id: 50,
  drive_file_id: "nmax-aaaaaaaaaa",
  bike_model: "Nmax",
  bike_color: "Hitam",
  created_at: "2027-01-03T04:10:00.000Z",
  plate_number: "D 5421 ABC",
};

function plan(input: {
  alerts?: AlertRow[];
  sessions?: AlertSession[];
  photos?: PhotoMetadata[];
  delivered?: Array<[string, AlertKind[]]>;
  now?: number;
}) {
  const photosBySession = new Map<number, PhotoMetadata[]>();
  for (const photo of input.photos ?? []) {
    photosBySession.set(photo.session_id, [...(photosBySession.get(photo.session_id) ?? []), photo]);
  }
  return planAlertNotifications({
    alerts: input.alerts ?? [alertRow()],
    sessions: input.sessions ?? [sessionRow()],
    photosBySession,
    delivered: new Map((input.delivered ?? []).map(([key, kinds]) => [key, new Set(kinds)])),
    nowMs: input.now ?? NOW,
  });
}

test("kabari saya: sesi baru dengan foto cocok langsung dikabari sebagai foto cocok", () => {
  const result = plan({ photos: [NMAX_PHOTO] });
  assert.equal(result.length, 1);
  assert.equal(result[0].kind, "match");
  assert.equal(result[0].matchCount, 1);
});

test("kabari saya: sesi baru tunggu 20 menit dulu, lalu kabari sesi baru kalau belum ada yang cocok", () => {
  const fresh = sessionRow({ created_at: new Date(NOW - SESSION_SETTLE_MS + 60_000).toISOString() });
  assert.equal(plan({ sessions: [fresh], photos: [NMAX_PHOTO] }).length, 0);
  const settled = plan({ photos: [{ ...NMAX_PHOTO, bike_model: "Vario" }] });
  assert.equal(settled.length, 1);
  assert.equal(settled[0].kind, "session");
});

test("kabari saya: paling banyak dua kabar per sesi, tidak berulang", () => {
  const key = "11111111-2222-3333-4444-555555555555:50";
  assert.equal(plan({ delivered: [[key, ["session"]]] }).length, 0);
  const followUp = plan({ delivered: [[key, ["session"]]], photos: [NMAX_PHOTO] });
  assert.equal(followUp.length, 1);
  assert.equal(followUp[0].kind, "match");
  assert.equal(plan({ delivered: [[key, ["match"]]], photos: [NMAX_PHOTO] }).length, 0);
});

test("kabari saya: sesi lama hanya dikabari kalau ada foto cocok yang baru masuk", () => {
  const old = sessionRow({ created_at: "2027-01-02T23:00:00.000Z" });
  assert.equal(plan({ sessions: [old] }).length, 0);
  assert.equal(plan({ sessions: [old], photos: [{ ...NMAX_PHOTO, created_at: "2027-01-02T23:30:00.000Z" }] }).length, 0);
  const fresh = plan({ sessions: [old], photos: [NMAX_PHOTO] });
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].kind, "match");
  // Tanpa ciri motor: sesi lama tidak dikabari lagi.
  const noCriteria = alertRow({ bike_model: null, bike_color: null });
  assert.equal(plan({ alerts: [noCriteria], sessions: [old], photos: [NMAX_PHOTO] }).length, 0);
});

test("kabari saya: spot, tanggal, sesi terhapus, dan masa aktif dihormati", () => {
  assert.equal(plan({ sessions: [sessionRow({ location: "Lembang" })], photos: [NMAX_PHOTO] }).length, 0);
  assert.equal(plan({ sessions: [sessionRow({ session_date: "2027-01-04" })], photos: [NMAX_PHOTO] }).length, 0);
  assert.equal(plan({ sessions: [sessionRow({ deleted_at: "2027-01-03T05:00:00Z" })], photos: [NMAX_PHOTO] }).length, 0);
  assert.equal(plan({ alerts: [alertRow({ expires_at: "2027-01-03T05:00:00.000Z" })], photos: [NMAX_PHOTO] }).length, 0);
});

test("kabari saya: plat dicocokkan di server, tidak pernah tertulis di notifikasi", () => {
  const plateAlert = alertRow({ bike_model: null, bike_color: null, plate: "D 5421" });
  assert.equal(countAlertMatches(plateAlert, [NMAX_PHOTO], plateAlert.created_at), 1);
  assert.equal(countAlertMatches(plateAlert, [{ ...NMAX_PHOTO, plate_number: "B 1 X" }], plateAlert.created_at), 0);
  const [only] = plan({ alerts: [plateAlert], photos: [NMAX_PHOTO] });
  const message = buildAlertNotification(only);
  assert.equal(message.title, "Ada 1 foto yang mungkin kamu");
  assert.equal(`${message.title} ${message.body}`.includes("5421"), false);
  assert.match(message.url, /^\/session\/50\?kabar=11111111-2222-3333-4444-555555555555$/);
  const sessionMsg = buildAlertNotification({ alert: alertRow(), session: sessionRow(), kind: "session", matchCount: 0 });
  assert.match(sessionMsg.title, /Ada foto baru di Ciwidey/);
  assert.match(sessionMsg.body, /@fotobandung/);
});

test("kabari saya: paling banyak 5 kabar per perangkat per putaran", () => {
  const sessions = Array.from({ length: 8 }, (_, i) => sessionRow({ id: 100 + i }));
  const photos = sessions.map((s, i) => ({ ...NMAX_PHOTO, id: 200 + i, session_id: s.id }));
  assert.equal(plan({ sessions, photos }).length, 5);
});

test("kabari saya: hanya layanan push resmi yang diterima", () => {
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  const good = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    keys: { p256dh: toBase64Url(keys.getPublicKey()), auth: toBase64Url(Buffer.alloc(16, 7)) },
  };
  assert.ok(validatePushSubscription(good));
  assert.ok(validatePushSubscription({ ...good, endpoint: "https://wns2-par02p.notify.windows.com/w/?token=x" }));
  assert.ok(validatePushSubscription({ ...good, endpoint: "https://web.push.apple.com/abc" }));
  assert.equal(validatePushSubscription({ ...good, endpoint: "https://127.0.0.1/evil" }), null);
  assert.equal(validatePushSubscription({ ...good, endpoint: "https://fcm.googleapis.com.evil.com/x" }), null);
  assert.equal(validatePushSubscription({ ...good, endpoint: "http://fcm.googleapis.com/x" }), null);
  assert.equal(validatePushSubscription({ ...good, keys: { ...good.keys, auth: "short" } }), null);
});

test("kabari saya: pengiriman otomatis hanya dengan rahasia server", () => {
  const previous = process.env.SERVER_SECRET;
  try {
    process.env.SERVER_SECRET = "rahasia-panjang-sekali-123";
    assert.equal(isCronSecretValid("rahasia-panjang-sekali-123"), true);
    assert.equal(isCronSecretValid("rahasia-panjang-sekali-124"), false);
    assert.equal(isCronSecretValid(null), false);
    process.env.SERVER_SECRET = "pendek";
    assert.equal(isCronSecretValid("pendek"), false);
  } finally {
    if (previous === undefined) delete process.env.SERVER_SECRET;
    else process.env.SERVER_SECRET = previous;
  }
});

import { parseDbTime, toDbWallClock } from "../lib/alerts";

test("kabari saya: jam database (WIB tanpa zona) dibaca benar", () => {
  assert.equal(parseDbTime("2027-01-02T17:15:42.399762"), Date.parse("2027-01-02T10:15:42.399Z"));
  assert.equal(parseDbTime("2027-01-02 17:15:42"), Date.parse("2027-01-02T10:15:42Z"));
  assert.equal(parseDbTime("2027-01-02T10:15:42+00:00"), Date.parse("2027-01-02T10:15:42Z"));
  assert.equal(parseDbTime("2027-01-02T10:15:42.5Z"), Date.parse("2027-01-02T10:15:42.500Z"));
  assert.ok(Number.isNaN(parseDbTime(null)));
  assert.equal(toDbWallClock(Date.parse("2027-01-02T10:15:42.399Z")), "2027-01-02T17:15:42.399");

  // Rider mendaftar 10.00 WIB (03.00 UTC). Sesi dibuat 09.00 WIB (sebelum daftar): bukan sesi baru.
  const alert = alertRow({ created_at: "2027-01-03T03:00:00.000+00:00", bike_model: null, bike_color: null });
  const before = sessionRow({ created_at: "2027-01-03T09:00:00.000000" });
  assert.equal(plan({ alerts: [alert], sessions: [before], now: Date.parse("2027-01-03T06:00:00Z") }).length, 0);
  // Sesi dibuat 11.00 WIB (sesudah daftar), sudah lewat 20 menit saat 13.00 WIB: dikabari.
  const after = sessionRow({ created_at: "2027-01-03T11:00:00.000000" });
  const sent = plan({ alerts: [alert], sessions: [after], now: Date.parse("2027-01-03T06:00:00Z") });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].kind, "session");
  // Foto yang masuk 09.30 WIB tidak dihitung untuk pendaftaran 10.00 WIB.
  const nmaxAlert = alertRow({ created_at: "2027-01-03T03:00:00.000+00:00" });
  assert.equal(countAlertMatches(nmaxAlert, [{ ...NMAX_PHOTO, created_at: "2027-01-03T09:30:00.000000" }], nmaxAlert.created_at), 0);
  assert.equal(countAlertMatches(nmaxAlert, [{ ...NMAX_PHOTO, created_at: "2027-01-03T10:30:00.000000" }], nmaxAlert.created_at), 1);
});

// ---- Kabari saya: satu putaran pengiriman penuh (database & layanan push tiruan) ----

import { runAlertDispatch } from "../lib/alerts-server";
import type { SupabaseClient } from "@supabase/supabase-js";

type Row = Record<string, unknown>;

/** Database tiruan kecil: cukup untuk perintah yang dipakai runAlertDispatch. */
function fakeDb(tables: Record<string, Row[]>, uniqueKeys: Record<string, string[]>) {
  class Query {
    private filters: Array<(row: Row) => boolean> = [];
    private mode: "select" | "delete" | "update" | "upsert" = "select";
    private payload: Row | null = null;
    private upsertOptions: { onConflict?: string; ignoreDuplicates?: boolean } = {};
    private rangeFrom = 0;
    private rangeTo = Number.MAX_SAFE_INTEGER;
    private orderKey: string | null = null;
    constructor(private readonly table: string) {}
    select() {
      return this;
    }
    delete() {
      this.mode = "delete";
      return this;
    }
    update(values: Row) {
      this.mode = "update";
      this.payload = values;
      return this;
    }
    upsert(values: Row, options: { onConflict?: string; ignoreDuplicates?: boolean }) {
      this.mode = "upsert";
      this.payload = values;
      this.upsertOptions = options;
      return this;
    }
    eq(column: string, value: unknown) {
      this.filters.push((row) => row[column] === value);
      return this;
    }
    in(column: string, values: unknown[]) {
      this.filters.push((row) => values.includes(row[column]));
      return this;
    }
    is(column: string, value: unknown) {
      this.filters.push((row) => (row[column] ?? null) === value);
      return this;
    }
    gt(column: string, value: string | number) {
      this.filters.push((row) => String(row[column]) > String(value));
      return this;
    }
    gte(column: string, value: string | number) {
      this.filters.push((row) => (typeof value === "number" ? Number(row[column]) >= value : String(row[column]) >= value));
      return this;
    }
    lt(column: string, value: string | number) {
      this.filters.push((row) => String(row[column]) < String(value));
      return this;
    }
    order(column: string) {
      this.orderKey = column;
      return this;
    }
    range(from: number, to: number) {
      this.rangeFrom = from;
      this.rangeTo = to;
      return this;
    }
    private run(): { data: unknown; error: null } {
      const rows = tables[this.table] ?? (tables[this.table] = []);
      if (this.mode === "upsert") {
        const keys = (this.upsertOptions.onConflict ?? "").split(",");
        const exists = rows.some((row) => keys.every((key) => row[key] === this.payload![key]));
        if (exists && this.upsertOptions.ignoreDuplicates) return { data: [], error: null };
        rows.push({ ...this.payload });
        return { data: [{ ...this.payload }], error: null };
      }
      const matched = rows.filter((row) => this.filters.every((f) => f(row)));
      if (this.mode === "delete") {
        tables[this.table] = rows.filter((row) => !matched.includes(row));
        return { data: null, error: null };
      }
      if (this.mode === "update") {
        for (const row of matched) Object.assign(row, this.payload);
        return { data: null, error: null };
      }
      const sorted = this.orderKey ? [...matched].sort((a, b) => String(a[this.orderKey!]).localeCompare(String(b[this.orderKey!]))) : matched;
      return { data: sorted.slice(this.rangeFrom, this.rangeTo + 1), error: null };
    }
    then<T>(resolve: (value: { data: unknown; error: null }) => T) {
      return Promise.resolve(this.run()).then(resolve);
    }
  }
  void uniqueKeys;
  return { from: (table: string) => new Query(table) } as unknown as SupabaseClient;
}

test("kabari saya: satu putaran penuh mengirim notifikasi terenkripsi sekali saja", async () => {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = Buffer.alloc(16, 3);
  const vapidKeys = createECDH("prime256v1");
  vapidKeys.generateKeys();
  const vapid = { publicKey: toBase64Url(vapidKeys.getPublicKey()), privateKey: toBase64Url(vapidKeys.getPrivateKey()), subject: "https://carifotoku.com" };
  const now = Date.parse("2027-01-03T06:00:00Z");
  const tables: Record<string, Row[]> = {
    photo_alerts: [
      {
        id: "11111111-2222-3333-4444-555555555555",
        subscription_id: "sub-1",
        location_slug: "ciwidey",
        location_label: "Ciwidey",
        date_from: "2027-01-03",
        date_to: "2027-01-03",
        bike_model: "Nmax",
        bike_color: "Hitam",
        jacket_color: null,
        plate: "D 5421",
        created_at: "2027-01-03T01:00:00.000+00:00",
        expires_at: "2027-02-02T01:00:00.000+00:00",
      },
    ],
    push_subscriptions: [
      { id: "sub-1", endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: toBase64Url(ua.getPublicKey()), auth: toBase64Url(auth), fail_count: 0 },
    ],
    sessions: [
      // Jam WIB tanpa zona, seperti di database asli. 11.00 WIB = 04.00 UTC.
      { id: 50, location: "Ciwidey", session_date: "2027-01-03", instagram_link: "@fotobandung", created_at: "2027-01-03T11:00:00.000000", deleted_at: null },
      { id: 51, location: "Lembang", session_date: "2027-01-03", instagram_link: "@lain", created_at: "2027-01-03T11:00:00.000000", deleted_at: null },
    ],
    photos: [
      { id: 1, session_id: 50, drive_file_id: "nmax-aaaaaaaaaa", file_name: "a.jpg", exif_time: null, bike_model: "Nmax", bike_color: "Hitam", jacket_color: null, plate_number: "D 5421 ABC", created_at: "2027-01-03T11:05:00.000000" },
      { id: 2, session_id: 50, drive_file_id: "vario-aaaaaaaaa", file_name: "b.jpg", exif_time: null, bike_model: "Vario", bike_color: "Putih", jacket_color: null, plate_number: "B 1 X", created_at: "2027-01-03T11:06:00.000000" },
    ],
    photo_alert_deliveries: [],
  };
  const db = fakeDb(tables, {});
  const realFetch = globalThis.fetch;
  const sentBodies: Buffer[] = [];
  const sentHeaders: Array<Record<string, string>> = [];
  globalThis.fetch = (async (url: unknown, init?: { headers?: Record<string, string>; body?: Uint8Array }) => {
    assert.equal(String(url), "https://fcm.googleapis.com/fcm/send/abc");
    sentHeaders.push(init?.headers ?? {});
    sentBodies.push(Buffer.from(init?.body ?? new Uint8Array()));
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  try {
    const first = await runAlertDispatch(db, vapid, now);
    assert.equal(first.sent, 1);
    assert.equal(first.sessions, 1);
    assert.equal(sentBodies.length, 1);
    assert.equal(sentHeaders[0]["Content-Encoding"], "aes128gcm");
    assert.match(sentHeaders[0].Authorization, /^vapid t=[^.]+\.[^.]+\.[^.]+, k=/);
    const message = JSON.parse(decryptForTest(sentBodies[0], ua.getPrivateKey(), ua.getPublicKey(), auth));
    assert.equal(message.title, "Ada 1 foto yang mungkin kamu");
    assert.equal(message.url, "/session/50?kabar=11111111-2222-3333-4444-555555555555");
    assert.equal(JSON.stringify(message).includes("5421"), false);
    assert.equal(tables.photo_alert_deliveries.length, 1);

    // Putaran berikutnya: tidak ada kiriman ganda.
    const second = await runAlertDispatch(db, vapid, now + 10 * 60_000);
    assert.equal(second.sent, 0);
    assert.equal(sentBodies.length, 1);

    // Langganan sudah tidak berlaku (410): langganannya dihapus.
    tables.photo_alert_deliveries = [];
    globalThis.fetch = (async () => new Response(null, { status: 410 })) as typeof fetch;
    const third = await runAlertDispatch(db, vapid, now + 20 * 60_000);
    assert.equal(third.removedSubscriptions, 1);
    assert.equal(tables.push_subscriptions.length, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});
