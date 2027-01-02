import { NextRequest, NextResponse } from "next/server";
import { sanitizeDownloadFilename } from "@/lib/drive";
import { isPhotoHidden } from "@/lib/hidden-photos";

// Only images are passed through, and never SVG (the one image format that can carry a script).
// Anything else in a public Drive (HTML, PDF, video, ...) is refused, so this route cannot serve
// someone else's page or script as if it came from this site. The site itself only lists image/*
// files (see /api/drive-files), so real photos are unaffected.
const SCRIPTABLE_TYPE = /svg|xml|html|script/;

/** The response's content type if it is a safe image type, otherwise null. */
function allowedImageType(res: Response): string | null {
  const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!type.startsWith("image/") || SCRIPTABLE_TYPE.test(type)) return null;
  return type;
}

async function discardBody(res: Response) {
  await res.body?.cancel().catch(() => undefined);
}

async function tryFetchImageResponse(url: string): Promise<Response | null> {
  try {
    const res = await fetch(url, {
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    });
    if (res.ok && allowedImageType(res)) {
      return res;
    }
    await discardBody(res);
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
    if (await isPhotoHidden(fileId)) {
      return NextResponse.json({ error: "Foto ini sudah tidak ditampilkan." }, { status: 404 });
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
        if (!allowedImageType(apiResponse)) {
          // A public file that is not a photo: the fallbacks would fetch the same file.
          await discardBody(apiResponse);
          return NextResponse.json(
            { error: "File ini bukan foto" },
            { status: 415 },
          );
        }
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

    const contentType = allowedImageType(response) || "image/jpeg";
    const dispositionType = isInline ? "inline" : "attachment";
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Disposition": `${dispositionType}; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`,
      // The browser must treat this strictly as the image type above.
      "X-Content-Type-Options": "nosniff",
      // A Drive file ID always points to the same photo, so let the browser and
      // Vercel's CDN reuse it. Repeat downloads then skip the function and the
      // Google round-trip, which is what was eating the Vercel quota.
      "Cache-Control":
        "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400",
    };

    if (isInline) {
      // Shown in the browser: even if it were opened as a page, it gets no scripts and no
      // access to this site's data. Not set on downloads, where it is not needed.
      headers["Content-Security-Policy"] = "sandbox";
    }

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
