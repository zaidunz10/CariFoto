import { NextRequest, NextResponse } from "next/server";
import { sanitizeDownloadFilename } from "@/lib/drive";

async function tryFetchImageResponse(url: string): Promise<Response | null> {
  try {
    const res = await fetch(url, {
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    });
    const contentType = res.headers.get("content-type") || "";
    if (res.ok && contentType.startsWith("image/")) {
      return res;
    }
    return null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const fileId = request.nextUrl.searchParams.get("id");
  const requestedName = request.nextUrl.searchParams.get("name");
  const isInline = request.nextUrl.searchParams.get("inline") === "1";
  const safeFilename = sanitizeDownloadFilename(requestedName);

  try {
    if (!fileId || !/^[a-zA-Z0-9_-]+$/.test(fileId)) {
      return NextResponse.json(
        { error: "ID foto tidak valid" },
        { status: 400 },
      );
    }

    const apiKey =
      process.env.GOOGLE_DRIVE_API_KEY ||
      process.env.NEXT_PUBLIC_GOOGLE_DRIVE_API_KEY;

    let response: Response | null = null;

    // 1. Coba unduh via Google Drive REST API v3 jika API key tersedia
    if (apiKey) {
      const driveApiUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(apiKey)}`;
      const apiResponse = await fetch(driveApiUrl, {
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      }).catch(() => null);

      if (apiResponse?.ok) {
        response = apiResponse;
      } else if (apiResponse) {
        const errorDetail = await apiResponse.text().catch(() => "");
        console.warn("Google Drive API v3 fallback triggered:", {
          status: apiResponse.status,
          fileId,
          detail: errorDetail.slice(0, 300),
        });
      }
    }

    // 2. Fallback berurutan: direct usercontent -> lh3 full size -> thumbnail w4096
    if (!response) {
      const fallbackUrls = [
        `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`,
        `https://lh3.googleusercontent.com/d/${fileId}=s0`,
        `https://drive.google.com/thumbnail?id=${fileId}&sz=w4096`,
      ];

      for (const fallbackUrl of fallbackUrls) {
        response = await tryFetchImageResponse(fallbackUrl);
        if (response) break;
      }
    }

    if (!response) {
      return NextResponse.json(
        { error: "Google Drive gagal mengirim foto" },
        { status: 502 },
      );
    }

    const contentType = response.headers.get("content-type") || "image/jpeg";
    const dispositionType = isInline ? "inline" : "attachment";
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Disposition": `${dispositionType}; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`,
      // A Drive file ID always points to the same photo, so let the browser and
      // Vercel's CDN reuse it. Repeat downloads then skip the function and the
      // Google round-trip, which is what was eating the Vercel quota.
      "Cache-Control":
        "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400",
    };

    const contentLength = response.headers.get("content-length");
    if (contentLength) {
      headers["Content-Length"] = contentLength;
    }

    return new NextResponse(response.body, {
      status: 200,
      headers,
    });
  } catch (error) {
    console.error("Drive download error:", error);

    return NextResponse.json(
      { error: "Terjadi kesalahan pada server download" },
      { status: 500 },
    );
  }
}
