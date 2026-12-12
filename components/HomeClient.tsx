"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BottomNav from "@/components/BottomNav";
import HomeSeoText from "@/components/HomeSeoText";
import PhotographerAppCta from "@/components/PhotographerAppCta";
import ManualPhotoSearch from "@/components/ManualPhotoSearch";
import { trackEvent } from "@/lib/analytics";
import ConfirmDialog from "@/components/ConfirmDialog";
import InAppBrowserBanner from "@/components/InAppBrowserBanner";
import InAppDownloadFallbackModal, {
  type InAppFallbackPhoto,
} from "@/components/InAppDownloadFallbackModal";
import LiveChatWidget, {
  type LiveChatOpenSignal,
} from "@/components/LiveChatWidget";
import VehicleScanPanel, {
  type ScanMatchedEventSummary,
} from "@/components/VehicleScanPanel";
import ViewportPhoto from "@/components/ViewportPhoto";
import WhatsAppIcon from "@/img/whatsapp.png";
import { buildLiveChatSignalForPhotos } from "@/lib/chat";
import { downloadPhotoCrossPlatform } from "@/lib/client-download";
import { getPhotoImageUrl } from "@/lib/drive";
import { supabase } from "@/lib/supabase";
import type { PhotoMetadata, Session } from "@/lib/types";
import { listLocations, MIN_SESSIONS_FOR_INDEX } from "@/lib/locations";
import {
  buildSupabaseScanOrFilter,
  rankGlobalPhotosByScan,
  type GlobalScanRankedPhoto,
  type ScannedVehicleJson,
} from "@/lib/vehicle-scan";
import {
  buildWhatsAppMessage,
  formatSessionDayDate,
  normalizeWhatsAppNumber,
} from "@/lib/whatsapp";

const PHOTO_METADATA_COLUMNS =
  "id,session_id,drive_file_id,file_name,exif_time,plate_number,bike_model,bike_color,jacket_color";
const SUPABASE_PAGE_SIZE = 1000;
// Session cards rendered at first; the rest appear with "Tampilkan lebih banyak".
// Rendering every session made the home page ~500 KB. Location pages link all sessions.
const SESSION_PAGE_SIZE = 24;
const POPULAR_LOCATION_COUNT = 12;
const MAX_GLOBAL_SCAN_PAGES = 25;

interface HomeClientProps {
  initialSessions: Session[];
  initialError?: string | null;
  /**
   * Location page mode (/lokasi/...): the sessions passed in all belong to this location,
   * so the location picker, home header and home-only sections are hidden and the search
   * (dates, folder list, Scan Motor AI) works inside this one location.
   */
  lockedLocation?: string;
}

export default function HomeClient({
  initialSessions,
  initialError = null,
  lockedLocation,
}: HomeClientProps) {
  const isLocationPage = Boolean(lockedLocation);
  const [sessions, setSessions] = useState<Session[]>(initialSessions);
  const [loadError, setLoadError] = useState<string | null>(initialError);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const [selectedLocation, setSelectedLocation] = useState<string>(
    lockedLocation ?? "",
  );
  const [selectedDate, setSelectedDate] = useState<string>("");
  // Typed location search ("lemb" matches "Satmori Lembang" and "Morning Ride Lembang").
  // A tapped chip (selectedLocation) is an exact match and wins over the typed text.
  const [locationQuery, setLocationQuery] = useState<string>("");
  // How many session cards to show; starts again from one page when the filter changes.
  const sessionFilterKey = `${selectedLocation}|${locationQuery}|${selectedDate}`;
  const [sessionLimitState, setSessionLimitState] = useState({
    key: sessionFilterKey,
    limit: SESSION_PAGE_SIZE,
  });
  const sessionLimit =
    sessionLimitState.key === sessionFilterKey
      ? sessionLimitState.limit
      : SESSION_PAGE_SIZE;
  const popularLocations = useMemo(
    () =>
      listLocations(sessions)
        .filter((l) => l.sessionCount >= MIN_SESSIONS_FOR_INDEX)
        .slice(0, POPULAR_LOCATION_COUNT),
    [sessions],
  );
  const [isSearchTriggered, setIsSearchTriggered] = useState<boolean>(false);

  // "Cari Motor": one entry, then the rider picks how: upload a photo for the AI (scan) or
  // type plate/model/colours (manual). Both search every photographer's photos in scope.
  const [isMotorSearchOpen, setIsMotorSearchOpen] = useState<boolean>(false);
  const [motorSearchMode, setMotorSearchMode] = useState<"scan" | "manual">(
    "scan",
  );
  const [scanResult, setScanResult] = useState<ScannedVehicleJson | null>(null);
  const [scanScopeMode, setScanScopeMode] = useState<
    "idle" | "scoped" | "global"
  >("idle");
  const [scanLocation, setScanLocation] = useState<string>("");
  const [scanDate, setScanDate] = useState<string>("");
  const [scanMetadataState, setScanMetadataState] = useState<{
    key: string;
    rows: PhotoMetadata[];
  }>({ key: "", rows: [] });
  const [isLoadingMetadata, setIsLoadingMetadata] = useState<boolean>(false);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [selectedScanPhoto, setSelectedScanPhoto] =
    useState<GlobalScanRankedPhoto | null>(null);
  const [downloadingScanPhotoId, setDownloadingScanPhotoId] = useState<
    string | null
  >(null);
  const [downloadAlert, setDownloadAlert] = useState<{
    type: "loading" | "success" | "error";
    message: string;
  } | null>(null);
  const [inAppFallback, setInAppFallback] =
    useState<InAppFallbackPhoto | null>(null);
  const swipeStartXRef = useRef<number | null>(null);
  const downloadAlertTimerRef = useRef<number | null>(null);

  const [pendingWhatsAppUrl, setPendingWhatsAppUrl] = useState<string | null>(
    null,
  );
  const [activeUserId, setActiveUserId] = useState<string | null>(null);
  const [activeUserEmail, setActiveUserEmail] = useState<string | null>(null);
  const [chatOpenSignal, setChatOpenSignal] =
    useState<LiveChatOpenSignal | null>(null);

  const scheduleClearDownloadAlert = useCallback((delayMs: number) => {
    if (downloadAlertTimerRef.current) {
      window.clearTimeout(downloadAlertTimerRef.current);
    }
    downloadAlertTimerRef.current = window.setTimeout(() => {
      setDownloadAlert(null);
      downloadAlertTimerRef.current = null;
    }, delayMs);
  }, []);

  useEffect(() => {
    return () => {
      if (downloadAlertTimerRef.current) {
        window.clearTimeout(downloadAlertTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!supabase) return;

    let isMounted = true;

    supabase.auth.getUser().then(({ data }) => {
      if (!isMounted) return;
      setActiveUserId(data.user?.id || null);
      setActiveUserEmail(data.user?.email?.toLowerCase() || null);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (_event, authSession) => {
        if (!isMounted) return;
        setActiveUserId(authSession?.user.id || null);
        setActiveUserEmail(authSession?.user.email?.toLowerCase() || null);
      },
    );

    return () => {
      isMounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const shouldShowSessions = Boolean(
    isSearchTriggered ||
      selectedLocation ||
      locationQuery ||
      selectedDate ||
      sessions.length > 0 ||
      loadError,
  );

  async function refreshSessions() {
    if (!supabase) {
      setLoadError("Supabase belum dikonfigurasi.");
      return;
    }

    try {
      setIsRefreshing(true);
      setLoadError(null);
      const { data, error } = await supabase
        .from("sessions")
        .select("*")
        .is("deleted_at", null)
        .order("created_at", { ascending: false });

      if (error) {
        setLoadError(error.message);
        return;
      }

      setSessions((data || []) as Session[]);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Gagal mengambil data sesi dari server.",
      );
    } finally {
      setIsRefreshing(false);
    }
  }
  // Deduplikasi lokasi secara case-insensitive & sematkan Ciwidey di awal
  const availableLocations = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sessions) {
      const trimmed = s.location?.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      const existing = map.get(key);
      if (
        !existing ||
        (existing === existing.toLowerCase() && trimmed !== trimmed.toLowerCase())
      ) {
        map.set(key, trimmed);
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      const aPinned = a.toLowerCase().includes("ciwidey");
      const bPinned = b.toLowerCase().includes("ciwidey");
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;
      return 0;
    });
  }, [sessions]);

  const locationQueryNeedle = locationQuery.trim().toLowerCase();

  const matchingLocations = useMemo(
    () =>
      locationQueryNeedle
        ? availableLocations.filter((loc) =>
            loc.toLowerCase().includes(locationQueryNeedle),
          )
        : availableLocations,
    [availableLocations, locationQueryNeedle],
  );

  // Range for the date picker: oldest to newest session date.
  const sessionDateRange = useMemo(() => {
    const dates = sessions
      .map((s) => s.session_date?.substring(0, 10))
      .filter((d): d is string => Boolean(d) && d !== "null")
      .sort();
    return { min: dates[0] ?? "", max: dates[dates.length - 1] ?? "" };
  }, [sessions]);

  // Tanggal unik untuk lokasi yang dipilih, urut terbaru dulu
  const availableDatesForLocation = useMemo(() => {
    if (!selectedLocation) return [];

    const needle = selectedLocation.trim().toLowerCase();
    const dates = sessions
      .filter((s) => s.location?.trim().toLowerCase() === needle)
      .map((s) => s.session_date?.substring(0, 10))
      .filter(Boolean) as string[];

    return Array.from(new Set(dates)).sort((a, b) => b.localeCompare(a));
  }, [sessions, selectedLocation]);

  // Sesi terfilter + sematkan Ciwidey & akun prioritas di atas
  const visibleSessions = useMemo(() => {
    if (sessions.length === 0) return [];
    const locNeedle = selectedLocation.trim().toLowerCase();

    const filtered = sessions.filter((s) => {
      const sessionLoc = s.location?.trim().toLowerCase() ?? "";
      const matchLoc = locNeedle
        ? sessionLoc === locNeedle
        : !locationQueryNeedle || sessionLoc.includes(locationQueryNeedle);
      const matchDate =
        !selectedDate || s.session_date?.substring(0, 10) === selectedDate;
      return matchLoc && matchDate;
    });

    const getPinnedAccountRank = (session: Session) => {
      const photographerId = session.photographer_id?.trim().toLowerCase();

      const matchesAccount = (email: string) =>
        photographerId === email ||
        (activeUserEmail === email &&
          Boolean(
            activeUserId && photographerId === activeUserId.toLowerCase(),
          ));

      if (matchesAccount("zdnsyh10@gmail.com")) return 1;
      if (matchesAccount("zindantaqiyanew@gmail.com")) return 2;
      return 0;
    };

    return [...filtered].sort((a, b) => {
      const aIsCiwidey = a.location?.trim().toLowerCase().includes("ciwidey") ?? false;
      const bIsCiwidey = b.location?.trim().toLowerCase().includes("ciwidey") ?? false;

      if (aIsCiwidey !== bIsCiwidey) {
        return aIsCiwidey ? -1 : 1;
      }

      if (selectedDate) {
        const aRank = getPinnedAccountRank(a);
        const bRank = getPinnedAccountRank(b);

        if (aRank !== bRank) {
          if (aRank === 0) return 1;
          if (bRank === 0) return -1;
          return aRank - bRank;
        }
      }

      return 0;
    });
  }, [
    sessions,
    selectedLocation,
    locationQueryNeedle,
    selectedDate,
    activeUserId,
    activeUserEmail,
  ]);

  const availableDatesForScanLocation = useMemo(() => {
    if (!scanLocation) return [];

    const needle = scanLocation.trim().toLowerCase();
    const dates = sessions
      .filter((s) => s.location?.trim().toLowerCase() === needle)
      .map((s) => s.session_date?.substring(0, 10))
      .filter(Boolean) as string[];

    return Array.from(new Set(dates)).sort((a, b) => b.localeCompare(a));
  }, [sessions, scanLocation]);

  const scanTargetSessions = useMemo(() => {
    if (scanScopeMode === "idle") return [];
    if (scanScopeMode === "global") return sessions;

    const locNeedle = scanLocation.trim().toLowerCase();
    return sessions.filter((s) => {
      const matchLoc =
        !locNeedle || s.location?.trim().toLowerCase() === locNeedle;
      const matchDate =
        !scanDate || s.session_date?.substring(0, 10) === scanDate;
      return matchLoc && matchDate;
    });
  }, [sessions, scanScopeMode, scanLocation, scanDate]);

  const targetScopeKey = useMemo(() => {
    if (!scanResult || scanScopeMode === "idle") return "";
    if (scanScopeMode === "global") {
      return `GLOBAL::${JSON.stringify(scanResult)}`;
    }
    const ids = scanTargetSessions
      .map((s) => s.id)
      .sort((a, b) => a - b)
      .join(",");
    return `SCOPED::${ids}`;
  }, [scanResult, scanScopeMode, scanTargetSessions]);

  const scanTargetSessionsById = useMemo(
    () => new Map(scanTargetSessions.map((s) => [s.id, s])),
    [scanTargetSessions],
  );

  useEffect(() => {
    if (!scanResult || scanScopeMode === "idle") return;
    if (!targetScopeKey || scanMetadataState.key === targetScopeKey) return;

    const client = supabase;
    if (!client) return;
    if (scanScopeMode === "scoped" && scanTargetSessions.length === 0) return;

    let isCancelled = false;

    async function fetchScopedPhotoMetadata() {
      try {
        setIsLoadingMetadata(true);
        setMetadataError(null);

        const rows: PhotoMetadata[] = [];

        if (scanScopeMode === "global") {
          const orFilter = buildSupabaseScanOrFilter(scanResult!);
          if (orFilter) {
            for (let page = 0; page < MAX_GLOBAL_SCAN_PAGES; page += 1) {
              const from = page * SUPABASE_PAGE_SIZE;
              const { data, error } = await client!
                .from("photos")
                .select(PHOTO_METADATA_COLUMNS)
                .or(orFilter)
                .order("id", { ascending: false })
                .range(from, from + SUPABASE_PAGE_SIZE - 1);

              if (error) throw error;

              const batch = (data || []) as PhotoMetadata[];
              rows.push(...batch);
              if (batch.length < SUPABASE_PAGE_SIZE) break;
            }
          }
        } else {
          const sessionIds = scanTargetSessions.map((s) => s.id);
          const chunkSize = 100;

          for (let start = 0; start < sessionIds.length; start += chunkSize) {
            const idChunk = sessionIds.slice(start, start + chunkSize);

            for (let page = 0; ; page += 1) {
              const from = page * SUPABASE_PAGE_SIZE;
              const { data, error } = await client!
                .from("photos")
                .select(PHOTO_METADATA_COLUMNS)
                .in("session_id", idChunk)
                .order("id", { ascending: true })
                .range(from, from + SUPABASE_PAGE_SIZE - 1);

              if (error) throw error;

              const batch = (data || []) as PhotoMetadata[];
              rows.push(...batch);
              if (batch.length < SUPABASE_PAGE_SIZE) break;
            }
          }
        }

        if (!isCancelled) {
          setScanMetadataState({ key: targetScopeKey, rows });
        }
      } catch (err) {
        console.error("Gagal memuat metadata foto scan:", err);
        if (!isCancelled) {
          setMetadataError(
            err instanceof Error
              ? err.message
              : "Gagal mengambil data foto untuk pencarian AI.",
          );
        }
      } finally {
        if (!isCancelled) {
          setIsLoadingMetadata(false);
        }
      }
    }

    fetchScopedPhotoMetadata();

    return () => {
      isCancelled = true;
    };
  }, [
    scanResult,
    scanScopeMode,
    scanMetadataState.key,
    targetScopeKey,
    scanTargetSessions,
  ]);

  const effectiveMetadataError =
    !supabase && scanResult && scanScopeMode !== "idle"
      ? "Konfigurasi Supabase belum tersedia."
      : metadataError;

  const globalScanResults = useMemo(() => {
    if (!scanResult || scanScopeMode === "idle") return [];
    return rankGlobalPhotosByScan(
      scanMetadataState.rows,
      scanTargetSessionsById,
      scanResult,
    );
  }, [
    scanResult,
    scanScopeMode,
    scanMetadataState.rows,
    scanTargetSessionsById,
  ]);

  const matchedEventSummaries = useMemo<ScanMatchedEventSummary[]>(() => {
    const map = new Map<string, ScanMatchedEventSummary>();

    for (const item of globalScanResults) {
      const location = item.session.location?.trim() || "Lokasi Hunting";
      const date = item.session.session_date?.slice(0, 10) || "";
      const key = `${location.toLowerCase()}::${date}`;
      const existing = map.get(key);

      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { location, date, count: 1 });
      }
    }

    return Array.from(map.values());
  }, [globalScanResults]);

  const scanScopeLabel = useMemo(() => {
    if (scanScopeMode === "idle") {
      return "Menunggu pilih lokasi & tanggal hunting";
    }
    if (scanScopeMode === "global") {
      return `🌐 Global • Semua Event & Tanggal (${scanTargetSessions.length} sesi)`;
    }
    if (scanLocation && scanDate) {
      return `📍 ${scanLocation} • 📅 ${formatSessionDayDate(scanDate) || scanDate} (${scanTargetSessions.length} sesi)`;
    }
    if (scanLocation) {
      return `📍 ${scanLocation} • Semua Tanggal (${scanTargetSessions.length} sesi)`;
    }
    return `📅 ${formatSessionDayDate(scanDate) || scanDate} (${scanTargetSessions.length} sesi)`;
  }, [
    scanScopeMode,
    scanLocation,
    scanDate,
    scanTargetSessions.length,
  ]);

  const selectedScanIndex = useMemo(() => {
    if (!selectedScanPhoto) return -1;
    return globalScanResults.findIndex(
      (item) =>
        item.session.id === selectedScanPhoto.session.id &&
        item.metadata.id === selectedScanPhoto.metadata.id,
    );
  }, [selectedScanPhoto, globalScanResults]);

  const goToPreviousScanPhoto = useCallback(() => {
    if (selectedScanIndex <= 0) return;
    setSelectedScanPhoto(globalScanResults[selectedScanIndex - 1]);
  }, [selectedScanIndex, globalScanResults]);

  const goToNextScanPhoto = useCallback(() => {
    if (
      selectedScanIndex < 0 ||
      selectedScanIndex >= globalScanResults.length - 1
    ) {
      return;
    }
    setSelectedScanPhoto(globalScanResults[selectedScanIndex + 1]);
  }, [selectedScanIndex, globalScanResults]);

  useEffect(() => {
    if (!selectedScanPhoto) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedScanPhoto(null);
      } else if (event.key === "ArrowLeft") {
        goToPreviousScanPhoto();
      } else if (event.key === "ArrowRight") {
        goToNextScanPhoto();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedScanPhoto, goToPreviousScanPhoto, goToNextScanPhoto]);

  async function handleDownloadScanPhoto(item: GlobalScanRankedPhoto) {
    if (downloadingScanPhotoId) return;

    const filename = item.photo.name || "photo.jpg";

    try {
      setDownloadingScanPhotoId(item.photo.id);
      if (downloadAlertTimerRef.current) {
        window.clearTimeout(downloadAlertTimerRef.current);
        downloadAlertTimerRef.current = null;
      }

      setDownloadAlert({
        type: "loading",
        message: `Sedang mengunduh ${filename}... Mohon tunggu sebentar.`,
      });

      const outcome = await downloadPhotoCrossPlatform(item.photo, {
        allowShareSheet: true,
      });

      if (outcome.status === "cancelled") {
        setDownloadAlert(null);
        return;
      }

      if (outcome.status === "inapp-fallback") {
        setDownloadAlert(null);
        setInAppFallback({
          name: filename,
          inlineUrl: outcome.inlineUrl,
          downloadUrl: outcome.downloadUrl,
        });
        return;
      }

      setDownloadAlert({
        type: "success",
        message:
          outcome.status === "shared"
            ? `Silakan pilih "Simpan Gambar" di menu bagikan untuk ${filename}!`
            : `Berhasil mengunduh ${filename}!`,
      });
      scheduleClearDownloadAlert(3000);
    } catch (err) {
      console.error("Download global scan error:", err);
      setDownloadAlert({
        type: "error",
        message: "Gagal mengunduh foto. Silakan coba kembali.",
      });
      scheduleClearDownloadAlert(4000);
    } finally {
      setDownloadingScanPhotoId(null);
    }
  }

  // Scan and manual search look in the chosen location and/or date (every photographer's
  // sessions there), or everywhere when nothing is chosen.
  function applyMotorSearchScope() {
    // A location and date already picked in "Lokasi & Tanggal Hunting" stay: searching again
    // with other motor details must not jump back to the filters at the top of the page.
    if (scanScopeMode === "scoped" && scanLocation && scanDate) return;

    setScanLocation(selectedLocation);
    if (selectedLocation && selectedDate) {
      setScanDate(selectedDate);
      setScanScopeMode("scoped");
    } else {
      // Missing location or date: the picker below asks for it before any photo is matched.
      setScanDate("");
      setScanScopeMode("idle");
    }
  }

  // After a scan or manual entry the rider must say where and when they rode: photos are
  // only matched inside one location and one hunting date.
  const isHuntingScopeMissing = Boolean(scanResult) && scanScopeMode === "idle";
  const huntingScopePicker = (
    <div
      className={`space-y-3 rounded-xl ${
        isHuntingScopeMissing
          ? "border border-amber-400/60 bg-amber-400/10 p-3"
          : ""
      }`}
    >
      <div>
        <p className="text-xs font-bold text-white sm:text-sm">
          {isHuntingScopeMissing
            ? "⚠️ Pilih lokasi & tanggal hunting dulu"
            : "📅 Lokasi & Tanggal Hunting"}
        </p>
        <p className="text-[11px] text-[#AAA1B8]">
          {isHuntingScopeMissing
            ? "Data motor kamu sudah siap. Pilih di mana dan kapan kamu riding, fotomu langsung dicari dari semua fotografer di sesi itu."
            : "Ganti lokasi atau tanggal untuk mencari di sesi lain."}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-[11px] font-bold text-[#AAA1B8]">
          📍 Lokasi hunting
          <select
            value={scanLocation}
            disabled={isLocationPage}
            onChange={(event) => {
              setScanLocation(event.target.value);
              setScanDate("");
              setScanScopeMode("idle");
              setSelectedScanPhoto(null);
            }}
            className="mt-1.5 w-full rounded-lg border border-[#302A3A] bg-[#181520] px-3 py-2 text-xs text-white outline-none focus:border-[#7B4FE0] disabled:opacity-70"
          >
            <option value="">-- Pilih Lokasi --</option>
            {availableLocations.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>
        </label>

        <label className="text-[11px] font-bold text-[#AAA1B8]">
          📅 Tanggal hunting
          <select
            value={scanDate}
            disabled={!scanLocation}
            onChange={(event) => {
              const nextDate = event.target.value;
              setSelectedScanPhoto(null);
              setScanDate(nextDate);
              setScanScopeMode(nextDate ? "scoped" : "idle");
            }}
            className="mt-1.5 w-full rounded-lg border border-[#302A3A] bg-[#181520] px-3 py-2 text-xs text-white outline-none focus:border-[#7B4FE0] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="">
              {!scanLocation
                ? "Pilih lokasi dulu"
                : availableDatesForScanLocation.length === 0
                  ? "Belum ada tanggal di lokasi ini"
                  : "-- Pilih Tanggal --"}
            </option>
            {availableDatesForScanLocation.map((date) => (
              <option key={date} value={date}>
                {formatSessionDayDate(date) || date}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );

  // On a location page this sits inside that page's <main>.
  const Root = isLocationPage ? "div" : "main";

  return (
    <Root
      className={
        isLocationPage
          ? "w-full text-white"
          : "min-h-screen w-full bg-[#100E17] px-4 py-6 pb-28 text-white sm:px-8 lg:px-12"
      }
    >
      <div
        className={`flex w-full flex-col ${isLocationPage ? "" : "min-h-screen"}`}
      >
        {/* Header Brand */}
        {!isLocationPage && (
        <header className="flex items-center justify-between border-b border-[#302A3A] pb-4">
          <div>
            <p className="text-2xl font-bold text-[#7B4FE0] sm:text-3xl">
              CariFoto
            </p>
            <h1 className="text-xs font-normal text-[#AAA1B8] sm:text-sm">
              Cari foto motoran sunmori &amp; satmori kamu
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/orders"
              className="rounded-full border border-[#302A3A] bg-[#181520] px-3.5 py-1.5 text-xs font-medium text-[#AAA1B8] transition-all hover:border-[#7B4FE0]"
            >
              🛒 Pesanan
            </Link>
          </div>
        </header>
        )}

        <div className="mt-4">
          <InAppBrowserBanner compact />
        </div>

        {/* Filter Card Container */}
        <section className="my-6 rounded-2xl border border-[#302A3A] bg-[#181520] p-4 shadow-xl sm:p-6">
          <div
            className={`mb-4 grid grid-cols-1 gap-4 ${isLocationPage ? "" : "md:grid-cols-2"}`}
          >
            {/* Lokasi / Event */}
            {!isLocationPage && (
            <div>
              <label
                htmlFor="cari-lokasi"
                className="mb-2 block text-xs font-bold text-white sm:text-sm"
              >
                📍 Cari Lokasi / Event
              </label>
              <div className="relative mb-2">
                <input
                  id="cari-lokasi"
                  type="search"
                  value={locationQuery}
                  onChange={(e) => {
                    setLocationQuery(e.target.value);
                    setSelectedLocation("");
                    setSelectedDate("");
                    setIsSearchTriggered(true);
                  }}
                  placeholder="Ketik lokasi, misal Lembang atau Cijapati"
                  autoComplete="off"
                  className="w-full rounded-xl border border-[#302A3A] bg-[#100E17] px-3.5 py-2.5 text-sm text-white placeholder:text-[#6F6680] focus:border-[#7B4FE0] focus:outline-none"
                />
              </div>
              {availableLocations.length === 0 ? (
                <p className="py-1 text-xs text-[#AAA1B8]">
                  Belum ada data lokasi sesi.
                </p>
              ) : matchingLocations.length === 0 ? (
                <p className="py-1 text-xs text-[#AAA1B8]">
                  Lokasi &ldquo;{locationQuery.trim()}&rdquo; belum ada. Coba
                  kata lain.
                </p>
              ) : (
                <div className="no-scrollbar flex w-full gap-2 overflow-x-auto pb-2 pt-1">
                  {matchingLocations.map((loc) => {
                    const isSelected =
                      selectedLocation.toLowerCase() === loc.toLowerCase();
                    return (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => {
                          setSelectedLocation(isSelected ? "" : loc);
                          setSelectedDate("");
                          setIsSearchTriggered(true);
                        }}
                        className={`shrink-0 cursor-pointer touch-manipulation whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs transition-all sm:text-sm ${
                          isSelected
                            ? "bg-[#7B4FE0] font-bold text-white shadow-lg shadow-[#7B4FE0]/30"
                            : "border border-[#302A3A] bg-[#100E17] text-[#AAA1B8] hover:border-[#7B4FE0]"
                        }`}
                      >
                        {loc}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            )}

            {/* Tanggal Hunting */}
            <div>
              <label
                htmlFor="cari-tanggal"
                className="mb-2 block text-xs font-bold text-white sm:text-sm"
              >
                📅 Cari Tanggal Hunting
              </label>
              <div className="mb-2 flex gap-2">
                <input
                  id="cari-tanggal"
                  type="date"
                  value={selectedDate}
                  min={sessionDateRange.min || undefined}
                  max={sessionDateRange.max || undefined}
                  onChange={(e) => {
                    setSelectedDate(e.target.value);
                    setIsSearchTriggered(true);
                  }}
                  className="min-w-0 flex-1 rounded-xl border border-[#302A3A] bg-[#100E17] px-3.5 py-2 text-sm text-white [color-scheme:dark] focus:border-[#7B4FE0] focus:outline-none"
                />
                {selectedDate && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate("")}
                    className="shrink-0 rounded-xl border border-[#302A3A] px-3 text-xs font-bold text-[#AAA1B8] hover:border-[#7B4FE0] hover:text-white"
                  >
                    Semua tanggal
                  </button>
                )}
              </div>
              {!selectedLocation ? (
                <p className="py-1 text-xs text-[#AAA1B8]">
                  Pilih tanggal di atas, atau pilih lokasi untuk melihat tanggal
                  yang tersedia.
                </p>
              ) : availableDatesForLocation.length === 0 ? (
                <p className="py-1 text-xs text-[#AAA1B8]">
                  Belum ada riwayat tanggal untuk lokasi ini
                </p>
              ) : (
                <div className="no-scrollbar flex w-full gap-2 overflow-x-auto pb-2 pt-1">
                  {availableDatesForLocation.map((date) => {
                    const isSelected = selectedDate === date;
                    return (
                      <button
                        key={date}
                        type="button"
                        onClick={() => {
                          setSelectedDate(isSelected ? "" : date);
                          setIsSearchTriggered(true);
                        }}
                        className={`shrink-0 cursor-pointer touch-manipulation whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs transition-all sm:text-sm ${
                          isSelected
                            ? "bg-[#7B4FE0] font-bold text-white shadow-lg shadow-[#7B4FE0]/30"
                            : "border border-[#302A3A] bg-[#100E17] text-[#AAA1B8] hover:border-[#7B4FE0]"
                        }`}
                      >
                        {formatSessionDayDate(date) || date}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Tombol Cari Folder Sesi & Cari Motor */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setIsSearchTriggered(true)}
              className="flex w-full cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-xl bg-[#7B4FE0] py-3 text-sm font-bold text-white shadow-lg shadow-[#7B4FE0]/25 transition-all hover:bg-[#683ec9] sm:text-base"
            >
              <span>🔍</span> Cari Folder Sesi
            </button>

            <button
              type="button"
              onClick={() => setIsMotorSearchOpen((prev) => !prev)}
              className={`flex w-full cursor-pointer touch-manipulation flex-col items-center justify-center rounded-xl border py-2 text-sm font-bold transition-all sm:text-base ${
                isMotorSearchOpen || scanResult
                  ? "border-[#7B4FE0] bg-[#7B4FE0]/20 text-white shadow-lg shadow-[#7B4FE0]/20"
                  : "border-[#7B4FE0]/50 bg-[#100E17] text-[#D9CBFF] hover:border-[#7B4FE0] hover:text-white"
              }`}
            >
              <span>
                🏍️{" "}
                {selectedLocation
                  ? `Cari Motor di ${selectedLocation}`
                  : "Cari Motor Kamu"}
              </span>
              <span className="text-[11px] font-normal text-[#AAA1B8]">
                {selectedDate
                  ? `${formatSessionDayDate(selectedDate)} • semua fotografer`
                  : "Scan atau isi manual • semua fotografer"}
              </span>
            </button>
          </div>

          {isMotorSearchOpen && (
            <div className="mt-4">
              <p className="mb-2 text-xs font-bold text-white sm:text-sm">
                Mau cari pakai apa?
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {
                      mode: "scan",
                      title: "📷 Scan Motor (AI)",
                      hint: "Upload 1 foto motor kamu",
                    },
                    {
                      mode: "manual",
                      title: "🔎 Isi Manual",
                      hint: "Plat, model, warna motor & jaket",
                    },
                  ] as const
                ).map((option) => {
                  const active = motorSearchMode === option.mode;
                  return (
                    <button
                      key={option.mode}
                      type="button"
                      onClick={() => {
                        if (option.mode === motorSearchMode) return;
                        // Each way has its own results: switching starts clean.
                        setMotorSearchMode(option.mode);
                        setScanResult(null);
                        setSelectedScanPhoto(null);
                        setMetadataError(null);
                        setScanScopeMode("idle");
                        setScanLocation("");
                        setScanDate("");
                      }}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? "border-[#7B4FE0] bg-[#7B4FE0]/25 text-white"
                          : "border-[#302A3A] bg-[#100E17] text-[#AAA1B8] hover:border-[#7B4FE0]"
                      }`}
                    >
                      <span className="block text-xs font-bold sm:text-sm">
                        {option.title}
                      </span>
                      <span className="mt-0.5 block text-[11px]">{option.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {isMotorSearchOpen && motorSearchMode === "manual" && (
            <div className="mt-4">
              <ManualPhotoSearch
                scopeLabel={
                  selectedLocation || selectedDate
                    ? [
                        selectedLocation && `📍 ${selectedLocation}`,
                        selectedDate && `📅 ${formatSessionDayDate(selectedDate)}`,
                      ]
                        .filter(Boolean)
                        .join(" • ")
                    : "Lokasi & tanggal dipilih setelah ini"
                }
                onSearch={(criteria) => {
                  trackEvent("cari_foto_langsung", {
                    plat: Boolean(criteria.plate_number),
                    model: Boolean(criteria.bike_model),
                    warna_motor: Boolean(criteria.bike_color),
                    warna_jaket: Boolean(criteria.jacket_color),
                    cakupan:
                      selectedLocation && selectedDate ? "terpilih" : "belum_pilih",
                  });
                  setScanResult(criteria);
                  setSelectedScanPhoto(null);
                  setMetadataError(null);
                  applyMotorSearchScope();
                }}
              />
              {scanResult && <div className="mt-3">{huntingScopePicker}</div>}
            </div>
          )}

          {motorSearchMode === "scan" && (isMotorSearchOpen || scanResult) && (
            <div className="mt-4">
              <VehicleScanPanel
                scanResult={scanResult}
                matchedCount={globalScanResults.length}
                scopeBadge={scanScopeLabel}
                isMatchingResults={isLoadingMetadata}
                isScopePending={scanScopeMode === "idle"}
                matchedEvents={
                  scanScopeMode === "global" ||
                  (scanScopeMode === "scoped" && !scanDate)
                    ? matchedEventSummaries
                    : undefined
                }
                onScanComplete={(result) => {
                  setScanResult(result);
                  setSelectedScanPhoto(null);
                  setMetadataError(null);
                  applyMotorSearchScope();
                }}
                onScanEdit={(result) => {
                  // A hand correction keeps the chosen event and date; only the match is redone.
                  setScanResult(result);
                  setSelectedScanPhoto(null);
                  setMetadataError(null);
                }}
                onClearScan={() => {
                  setScanResult(null);
                  setScanScopeMode("idle");
                  setScanLocation("");
                  setScanDate("");
                  setSelectedScanPhoto(null);
                  setMetadataError(null);
                }}
                afterResultSlot={huntingScopePicker}
              />
            </div>
          )}
        </section>

        {/* Hasil Scan AI Global / Event (baru tampil setelah Event & Tanggal atau Global dipilih) */}
        {scanResult && scanScopeMode !== "idle" && (
          <section className="mb-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white sm:text-base">
                  {motorSearchMode === "manual"
                    ? "Hasil Cari Foto Motor"
                    : "Hasil Scan Foto Motor"}
                </h2>
                <p className="text-[11px] text-[#AAA1B8] sm:text-xs">
                  Cakupan:{" "}
                  <strong className="text-[#D9CBFF]">{scanScopeLabel}</strong> —
                  diurutkan 100% paling cocok ke bawah.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setScanResult(null);
                  setScanScopeMode("idle");
                  setScanLocation("");
                  setScanDate("");
                  setSelectedScanPhoto(null);
                  setMetadataError(null);
                }}
                className="text-xs font-bold text-[#FFB4A2] hover:underline"
              >
                Tutup Hasil Scan
              </button>
            </div>

            {isLoadingMetadata ? (
              <div className="rounded-2xl border border-[#302A3A] bg-[#181520] py-12 text-center text-xs text-[#AAA1B8]">
                Sedang mencocokkan motor di {scanTargetSessions.length} sesi
                fotografer...
              </div>
            ) : effectiveMetadataError ? (
              <div className="rounded-2xl border border-rose-500/40 bg-[#181520] px-5 py-8 text-center">
                <p className="text-sm font-bold text-rose-200">
                  Gagal Memuat Data Foto
                </p>
                <p className="mt-1 text-xs text-[#AAA1B8]">
                  {effectiveMetadataError}
                </p>
              </div>
            ) : globalScanResults.length === 0 ? (
              <div className="rounded-2xl border border-[#302A3A] bg-[#181520] py-12 text-center">
                <p className="text-sm font-bold text-white">
                  Belum ditemukan foto yang cocok
                </p>
                <p className="mt-1 text-xs text-[#AAA1B8]">
                  Coba ganti tanggal hunting, atau kurangi isian (misal
                  hapus warna jaket) lalu cari lagi.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {globalScanResults.map((item) => {
                  const formattedSessionDate = formatSessionDayDate(
                    item.session.session_date,
                  );
                  const igHandle = item.session.instagram_link
                    ?.replace(/^@/, "")
                    .trim();

                  return (
                    <div
                      key={`${item.session.id}-${item.metadata.id}`}
                      onClick={() => setSelectedScanPhoto(item)}
                      className="group cursor-pointer overflow-hidden rounded-xl border border-[#302A3A] bg-[#181520] shadow-md transition-all hover:border-[#7B4FE0]"
                    >
                      <div className="relative aspect-square w-full bg-[#0F172A] p-1">
                        <ViewportPhoto
                          src={getPhotoImageUrl(item.photo, 800)}
                          fallbackSrc={`https://drive.google.com/thumbnail?id=${item.photo.id}&sz=w800`}
                          alt={item.photo.name || "Foto"}
                          className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-105"
                        />

                        <div
                          className={`pointer-events-none absolute left-1.5 top-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-bold backdrop-blur-sm ${
                            item.matchPercent === 100
                              ? "border-emerald-400/50 bg-emerald-950/85 text-emerald-200"
                              : "border-[#7B4FE0]/50 bg-[#181520]/85 text-[#D9CBFF]"
                          }`}
                        >
                          {item.matchPercent}%
                        </div>

                        {item.metadata.plate_number && (
                          <div className="pointer-events-none absolute right-1.5 top-1.5 max-w-[65%] truncate rounded-md border border-white/15 bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-[#D9CBFF] backdrop-blur-sm">
                            {item.metadata.plate_number}
                          </div>
                        )}
                      </div>

                      <div className="space-y-0.5 border-t border-[#302A3A] p-2.5 text-left">
                        <p className="truncate text-xs font-bold text-white">
                          📍 {item.session.location}
                        </p>
                        <p className="truncate text-[10px] font-medium text-[#D9CBFF]">
                          📅{" "}
                          {formattedSessionDate ||
                            item.session.session_date?.slice(0, 10) ||
                            "Tanggal tidak tersedia"}
                        </p>
                        <p className="truncate text-[10px] text-[#AAA1B8]">
                          {item.metadata.bike_model || "Motor"}
                          {igHandle ? ` • @${igHandle}` : ""}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Daftar Sesi Fotografer */}
        {shouldShowSessions && (
          <section className="space-y-4 pb-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-baseline gap-3">
                <h2 className="text-sm font-bold text-white sm:text-base">
                  Folder Sesi Fotografer
                </h2>
                <Link
                  href="/fotografer"
                  prefetch={false}
                  className="shrink-0 text-xs font-bold text-[#B79CFF] hover:text-white"
                >
                  Lihat per fotografer ›
                </Link>
              </div>
              {((!isLocationPage && (selectedLocation || locationQuery)) ||
                selectedDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setLocationQuery("");
                    setSelectedLocation(lockedLocation ?? "");
                    setSelectedDate("");
                  }}
                  className="text-xs font-bold text-[#AAA1B8] hover:text-white"
                >
                  Reset Filter
                </button>
              )}
            </div>

            {loadError ? (
              <div className="rounded-2xl border border-rose-500/40 bg-[#181520] px-5 py-10 text-center">
                <p className="text-sm font-bold text-rose-200">
                  Gagal memuat daftar sesi
                </p>
                <p className="mt-1 text-xs text-[#AAA1B8]">{loadError}</p>
                <button
                  type="button"
                  onClick={refreshSessions}
                  disabled={isRefreshing}
                  className="mt-4 rounded-xl bg-[#7B4FE0] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#683ec9] disabled:opacity-60"
                >
                  {isRefreshing ? "Memuat..." : "Muat Ulang"}
                </button>
              </div>
            ) : visibleSessions.length === 0 ? (
              <div className="rounded-2xl border border-[#302A3A] bg-[#181520] py-12 text-center">
                <p className="text-sm font-bold text-white">
                  Belum ada sesi hunting
                </p>
                <p className="mt-1 text-xs text-[#AAA1B8]">
                  Coba pilih lokasi atau tanggal lainnya.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {visibleSessions.slice(0, sessionLimit).map((session) => {
                  const rawIg = session.instagram_link?.replace(/^@/, "").trim();
                  const normalizedWa = normalizeWhatsAppNumber(
                    session.whatsapp_number,
                  );
                  const formattedDate = formatSessionDayDate(
                    session.session_date,
                  );
                  const waUrl = normalizedWa
                    ? `https://wa.me/${normalizedWa}?text=${encodeURIComponent(
                        buildWhatsAppMessage({
                          sessionLocation: session.location,
                          sessionDate: session.session_date,
                          instagramLink: session.instagram_link,
                          photos: [],
                        }),
                      )}`
                    : "";

                  return (
                    <div
                      key={session.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-[#302A3A] bg-[#181520] p-4 shadow-md transition-all hover:border-[#7B4FE0]"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span className="shrink-0 text-3xl">📁</span>
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-white sm:text-base">
                            {session.location}
                          </h3>
                          {formattedDate && (
                            <p className="mt-0.5 truncate text-[11px] font-medium text-[#AAA1B8]">
                              📅 {formattedDate}
                            </p>
                          )}
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-bold">
                            {rawIg && (
                              <a
                                href={`https://instagram.com/${encodeURIComponent(rawIg)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[#7B4FE0] hover:underline"
                              >
                                @{rawIg}
                              </a>
                            )}
                            {rawIg && waUrl && (
                              <span className="text-[#AAA1B8]">•</span>
                            )}
                            {waUrl && (
                              <a
                                href={waUrl}
                                onClick={(e) => {
                                  e.preventDefault();
                                  setPendingWhatsAppUrl(waUrl);
                                }}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-[#25D366] hover:underline"
                              >
                                <Image
                                  src={WhatsAppIcon}
                                  alt="WhatsApp"
                                  className="h-4 w-4 object-contain"
                                />
                                <span>Whatsapp Fotografer</span>
                              </a>
                            )}
                          </div>
                        </div>
                      </div>

                      <Link
                        href={`/session/${session.id}`}
                        // Long list: viewport prefetch rendered every visible session
                        // on the server, burning Vercel Fast Origin Transfer.
                        prefetch={false}
                        className="shrink-0 cursor-pointer touch-manipulation rounded-xl bg-[#7B4FE0]/25 px-4 py-2 text-xs font-bold text-white transition-all hover:bg-[#7B4FE0] sm:text-sm"
                      >
                        BUKA ›
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}

            {!loadError && visibleSessions.length > sessionLimit && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() =>
                    setSessionLimitState({
                      key: sessionFilterKey,
                      limit: sessionLimit + SESSION_PAGE_SIZE,
                    })
                  }
                  className="rounded-xl border border-[#302A3A] bg-[#181520] px-5 py-2.5 text-xs font-bold text-white transition hover:border-[#7B4FE0] sm:text-sm"
                >
                  Tampilkan lebih banyak ({visibleSessions.length - sessionLimit} sesi lagi)
                </button>
              </div>
            )}
          </section>
        )}

        <PhotographerAppCta className="mt-8" />

        {!isLocationPage && <HomeSeoText locations={popularLocations} />}
      </div>

      {!isLocationPage && <BottomNav active="home" />}

      {downloadAlert && (
        <div className="fixed left-1/2 top-4 z-[60] w-[92%] max-w-md -translate-x-1/2">
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-bold shadow-2xl backdrop-blur-xl sm:text-sm ${
              downloadAlert.type === "loading"
                ? "border-[#7B4FE0] bg-[#181520]/95 text-[#D9CBFF]"
                : downloadAlert.type === "success"
                  ? "border-emerald-500/60 bg-emerald-950/95 text-emerald-200"
                  : "border-rose-500/60 bg-rose-950/95 text-rose-200"
            }`}
          >
            <span>{downloadAlert.message}</span>
            {downloadAlert.type !== "loading" && (
              <button
                type="button"
                onClick={() => setDownloadAlert(null)}
                className="shrink-0 text-white/70 hover:text-white"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      )}

      {/* Modal Preview Foto Hasil Scan Global */}
      {selectedScanPhoto && (
        <div
          onClick={() => setSelectedScanPhoto(null)}
          className="fixed inset-0 z-50 overflow-y-auto bg-black/95 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="mx-auto flex min-h-full max-w-xl flex-col justify-center gap-3 py-2"
          >
            <div className="flex w-full items-center justify-between gap-3 text-white">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-xs font-bold sm:text-sm">
                  {selectedScanPhoto.photo.name}
                </span>
                {selectedScanIndex >= 0 && globalScanResults.length > 0 && (
                  <span className="shrink-0 rounded-full border border-[#302A3A] bg-[#181520] px-2 py-0.5 text-[10px] font-bold text-[#AAA1B8]">
                    {selectedScanIndex + 1} / {globalScanResults.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedScanPhoto(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/5 text-xl font-bold text-white transition hover:text-[#7B4FE0]"
                aria-label="Tutup modal foto"
              >
                ✕
              </button>
            </div>

            <div
              className="relative flex w-full items-center justify-center overflow-hidden rounded-xl bg-[#0F172A]"
              onTouchStart={(event) => {
                swipeStartXRef.current = event.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(event) => {
                const startX = swipeStartXRef.current;
                swipeStartXRef.current = null;
                if (startX === null) return;
                const endX = event.changedTouches[0]?.clientX;
                if (typeof endX !== "number") return;
                const diff = endX - startX;
                if (diff > 50) goToPreviousScanPhoto();
                else if (diff < -50) goToNextScanPhoto();
              }}
            >
              {selectedScanIndex > 0 && (
                <button
                  type="button"
                  onClick={goToPreviousScanPhoto}
                  aria-label="Foto sebelumnya"
                  className="absolute left-2 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-xl font-bold text-white backdrop-blur-sm transition hover:border-[#7B4FE0] hover:bg-[#7B4FE0]"
                >
                  ‹
                </button>
              )}

              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={selectedScanPhoto.photo.id}
                src={getPhotoImageUrl(selectedScanPhoto.photo, 1200)}
                alt={selectedScanPhoto.photo.name}
                referrerPolicy="no-referrer"
                className="max-h-[62vh] w-full object-contain"
                onError={(e) => {
                  if (e.currentTarget.dataset.fallbackApplied === "1") return;
                  e.currentTarget.dataset.fallbackApplied = "1";
                  e.currentTarget.src = `https://drive.google.com/thumbnail?id=${selectedScanPhoto.photo.id}&sz=w1200`;
                }}
              />

              {selectedScanIndex >= 0 &&
                selectedScanIndex < globalScanResults.length - 1 && (
                  <button
                    type="button"
                    onClick={goToNextScanPhoto}
                    aria-label="Foto berikutnya"
                    className="absolute right-2 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-xl font-bold text-white backdrop-blur-sm transition hover:border-[#7B4FE0] hover:bg-[#7B4FE0]"
                  >
                    ›
                  </button>
                )}
            </div>

            <div className="w-full rounded-2xl border border-[#302A3A] bg-[#181520] p-4 shadow-2xl">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-white sm:text-sm">
                    📍 {selectedScanPhoto.session.location}
                  </p>
                  <p className="text-[11px] font-medium text-[#D9CBFF]">
                    📅{" "}
                    {formatSessionDayDate(selectedScanPhoto.session.session_date) ||
                      selectedScanPhoto.session.session_date?.slice(0, 10) ||
                      "Tanggal tidak tersedia"}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200">
                    Cocok {selectedScanPhoto.matchPercent}%
                  </span>
                  {selectedScanPhoto.metadata.exif_time && (
                    <span className="rounded-full border border-[#7B4FE0]/40 bg-[#7B4FE0]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#D9CBFF]">
                      ⏰ EXIF {selectedScanPhoto.metadata.exif_time}
                    </span>
                  )}
                </div>
              </div>

              <div className="mb-4 grid grid-cols-2 gap-2.5 text-left">
                <div className="rounded-xl border border-[#302A3A] bg-[#100E17] p-2.5">
                  <span className="block text-[10px] font-medium text-[#AAA1B8]">
                    🪪 Plat Nomor
                  </span>
                  <span className="mt-0.5 block text-xs font-bold text-white sm:text-sm">
                    {selectedScanPhoto.metadata.plate_number || "Belum terdeteksi"}
                  </span>
                </div>
                <div className="rounded-xl border border-[#302A3A] bg-[#100E17] p-2.5">
                  <span className="block text-[10px] font-medium text-[#AAA1B8]">
                    🏍️ Motor / Kendaraan
                  </span>
                  <span className="mt-0.5 block text-xs font-bold text-white sm:text-sm">
                    {selectedScanPhoto.metadata.bike_model || "-"}
                  </span>
                </div>
                <div className="rounded-xl border border-[#302A3A] bg-[#100E17] p-2.5">
                  <span className="block text-[10px] font-medium text-[#AAA1B8]">
                    🎨 Warna Motor
                  </span>
                  <span className="mt-0.5 block text-xs font-bold text-white sm:text-sm">
                    {selectedScanPhoto.metadata.bike_color || "-"}
                  </span>
                </div>
                <div className="rounded-xl border border-[#302A3A] bg-[#100E17] p-2.5">
                  <span className="block text-[10px] font-medium text-[#AAA1B8]">
                    🧥 Baju / Jaket
                  </span>
                  <span className="mt-0.5 block text-xs font-bold text-white sm:text-sm">
                    {selectedScanPhoto.metadata.jacket_color || "-"}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                {normalizeWhatsAppNumber(selectedScanPhoto.session.whatsapp_number) && (
                  <button
                    type="button"
                    onClick={() => {
                      const waNum = normalizeWhatsAppNumber(
                        selectedScanPhoto.session.whatsapp_number,
                      );
                      const msg = buildWhatsAppMessage({
                        sessionLocation: selectedScanPhoto.session.location,
                        sessionDate: selectedScanPhoto.session.session_date,
                        instagramLink: selectedScanPhoto.session.instagram_link,
                        photos: [
                          {
                            id: selectedScanPhoto.photo.id,
                            webViewLink: selectedScanPhoto.photo.webViewLink,
                            name: selectedScanPhoto.photo.name,
                          },
                        ],
                      });
                      setPendingWhatsAppUrl(
                        `https://wa.me/${waNum}?text=${encodeURIComponent(msg)}`,
                      );
                    }}
                    className="block w-full rounded-xl bg-[#25D366] py-3 text-sm font-bold text-white shadow-lg shadow-[#25D366]/30 transition-all hover:bg-[#1ebc5c] sm:text-base"
                  >
                    Kirim ke WhatsApp 💬
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleDownloadScanPhoto(selectedScanPhoto)}
                  disabled={downloadingScanPhotoId === selectedScanPhoto.photo.id}
                  className="block w-full rounded-xl bg-[#7B4FE0] py-3 text-sm font-bold text-white shadow-lg shadow-[#7B4FE0]/30 transition-all hover:bg-[#683ec9] disabled:cursor-not-allowed disabled:opacity-70 sm:text-base"
                >
                  {downloadingScanPhotoId === selectedScanPhoto.photo.id
                    ? "Sedang mengunduh... ⏳"
                    : "Unduh Foto HD ⬇️"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const targetPhoto = selectedScanPhoto;
                    setSelectedScanPhoto(null);
                    const signal = buildLiveChatSignalForPhotos(
                      [targetPhoto.photo],
                      {
                        sessionId: targetPhoto.session.id,
                        sessionLocation: targetPhoto.session.location,
                        sessionDate: targetPhoto.session.session_date,
                        instagramLink: targetPhoto.session.instagram_link,
                      },
                    );
                    if (signal) setChatOpenSignal(signal);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#7B4FE0]/50 bg-[#7B4FE0]/15 py-2.5 text-xs font-bold text-[#E6DDFF] transition hover:border-[#7B4FE0] hover:bg-[#7B4FE0]/25 sm:text-sm"
                >
                  <span>💬</span>
                  <span>Live Chat Fotografer</span>
                </button>

                <Link
                  href={`/session/${selectedScanPhoto.session.id}`}
                  className="block w-full rounded-xl border border-[#302A3A] bg-[#100E17] py-2.5 text-center text-xs font-bold text-[#D9CBFF] transition hover:border-[#7B4FE0] hover:text-white sm:text-sm"
                >
                  Buka Folder Sesi Fotografer ›
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      <InAppDownloadFallbackModal
        fallback={inAppFallback}
        onClose={() => setInAppFallback(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingWhatsAppUrl)}
        title="Buka WhatsApp Fotografer?"
        description="Kamu akan diarahkan ke chat WhatsApp fotografer untuk sesi ini."
        confirmLabel="Lanjut ke WhatsApp"
        confirmVariant="whatsapp"
        onConfirm={() => {
          if (pendingWhatsAppUrl) {
            window.open(pendingWhatsAppUrl, "_blank", "noopener,noreferrer");
          }
        }}
        onClose={() => setPendingWhatsAppUrl(null)}
      />

      <LiveChatWidget
        sessions={sessions}
        hasBottomNav={true}
        externalOpenSignal={chatOpenSignal}
      />
    </Root>
  );
}
