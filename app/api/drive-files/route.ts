import { NextRequest, NextResponse } from "next/server";
import { getHiddenPhotoIds } from "@/lib/hidden-photos";
import type { DriveItem } from "@/lib/types";

const FOLDER_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const MAX_DRIVE_PAGES = 10;

interface DriveApiListResponse {
  nextPageToken?: string;
  files?: DriveItem[];
  error?: {
    code?: number;
    message?: string;
  };
}

function getReadableDriveError(status: number, rawMessage?: string): string {
  if (status === 403) {
    if (rawMessage?.toLowerCase().includes("quota") || rawMessage?.toLowerCase().includes("rate")) {
      return "Kuota Google Drive API sedang penuh. Silakan coba lagi beberapa saat.";
    }
    return "Folder Google Drive tidak dapat diakses. Pastikan folder diset publik.";
  }
  if (status === 404) {
    return "Folder Google Drive tidak ditemukan.";
  }
  if (status === 429) {
    return "Terlalu banyak permintaan ke Google Drive. Silakan coba lagi sebentar.";
  }
  return "Gagal memuat isi folder Google Drive.";
}

/** Satu foto (untuk tautan "Tandai teman"): nama & ukuran dari Drive, kecuali yang disembunyikan. */
async function getSingleFile(fileId: string, apiKey: string) {
  if ((await getHiddenPhotoIds()).has(fileId)) {
    return NextResponse.json({ error: "Foto ini sudah tidak ditampilkan." }, { status: 404 });
  }
  const fields = encodeURIComponent(
    "id,name,mimeType,thumbnailLink,webViewLink,imageMediaMetadata(width,height,rotation,time)",
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?fields=${fields}&supportsAllDrives=true&key=${encodeURIComponent(apiKey)}`,
    { cache: "no-store" },
  );
  const json = (await res.json().catch(() => ({}))) as DriveItem & { error?: { message?: string } };
  if (!res.ok || !json.mimeType?.startsWith("image/")) {
    return NextResponse.json(
      { error: res.ok ? "Foto tidak ditemukan." : getReadableDriveError(res.status, json.error?.message) },
      { status: res.ok ? 404 : res.status },
    );
  }
  return NextResponse.json(
    {
      file: {
        id: json.id,
        name: json.name,
        mimeType: json.mimeType,
        thumbnailLink: json.thumbnailLink,
        webViewLink: json.webViewLink,
        imageMediaMetadata: json.imageMediaMetadata,
      },
    },
    { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
  );
}

export async function GET(request: NextRequest) {
  const folderId = request.nextUrl.searchParams.get("folderId");
  const fileId = request.nextUrl.searchParams.get("fileId");

  try {
    if (fileId) {
      const key = process.env.GOOGLE_DRIVE_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_DRIVE_API_KEY;
      if (!FOLDER_ID_REGEX.test(fileId)) {
        return NextResponse.json({ error: "ID foto tidak valid." }, { status: 400 });
      }
      if (!key) {
        return NextResponse.json({ error: "Google Drive API key belum dikonfigurasi di server." }, { status: 500 });
      }
      return await getSingleFile(fileId, key);
    }


    if (!folderId || !FOLDER_ID_REGEX.test(folderId)) {
      return NextResponse.json(
        { error: "ID folder Google Drive tidak valid." },
        { status: 400 },
      );
    }

    const apiKey =
      process.env.GOOGLE_DRIVE_API_KEY ||
      process.env.NEXT_PUBLIC_GOOGLE_DRIVE_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: "Google Drive API key belum dikonfigurasi di server." },
        { status: 500 },
      );
    }

    const query = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
    const fields = encodeURIComponent(
      "nextPageToken,files(id,name,mimeType,thumbnailLink,webViewLink,videoMediaMetadata(durationMillis,width,height),imageMediaMetadata(width,height,rotation,time))",
    );

    const allFiles: DriveItem[] = [];
    let pageToken = "";

    for (let page = 0; page < MAX_DRIVE_PAGES; page += 1) {
      const tokenParam = pageToken
        ? `&pageToken=${encodeURIComponent(pageToken)}`
        : "";
      const url = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=${fields}&key=${encodeURIComponent(apiKey)}&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${tokenParam}`;

      const res = await fetch(url, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as DriveApiListResponse;

      if (!res.ok) {
        const message = getReadableDriveError(res.status, json?.error?.message);
        console.error("Google Drive List API Error:", {
          status: res.status,
          detail: json?.error?.message,
          folderId,
        });
        return NextResponse.json({ error: message }, { status: res.status });
      }

      if (json.files?.length) {
        allFiles.push(...json.files);
      }

      if (!json.nextPageToken) break;
      pageToken = json.nextPageToken;
    }

   const folders = allFiles
      .filter((item) => item.mimeType === "application/vnd.google-apps.folder")
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      );

    // Foto yang disembunyikan admin (permintaan rider) tidak ikut ditampilkan.
    const hiddenIds = await getHiddenPhotoIds();
    const photos = allFiles
      .filter((item) => item.mimeType.startsWith("image/") && !hiddenIds.has(item.id))
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      );

    // Video hasil aplikasi (folder "Video/<jam>"): hanya ditonton & dipesan, tidak bisa diunduh lewat situs ini.
    const videos = allFiles
      .filter((item) => item.mimeType.startsWith("video/"))
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      );

    return NextResponse.json(
      {
        folders,
        photos,
        videos,
        totalCount: allFiles.length,
      },
      {
        status: 200,
        headers: {
          // Folder listings change rarely; share one result per minute at the CDN.
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      },
    );
  } catch (error) {
    console.error("Drive files route error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat membaca folder Google Drive." },
      { status: 500 },
    );
  }
}
