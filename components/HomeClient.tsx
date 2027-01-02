"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BottomNav from "@/components/BottomNav";
import HomeSeoText from "@/components/HomeSeoText";
import PhotographerAppCta from "@/components/PhotographerAppCta";
import ManualPhotoSearch from "@/components/ManualPhotoSearch";
import SiteHeader from "@/components/SiteHeader";
import PhotoPreviewModal from "@/components/PhotoPreviewModal";
import ReportPhotoDialog from "@/components/ReportPhotoDialog";
import SharePhotoDialog from "@/components/SharePhotoDialog";
import AlertDialog from "@/components/AlertDialog";
import StatusToast from "@/components/ui/StatusToast";
import { PickerField, PickerOption } from "@/components/ui/Picker";
import {
  MotorSearchCard,
  MotorSearchScope,
  MotorSearchTabs,
  describeCriteria,
  type MotorSearchMode,
} from "@/components/MotorSearch";
import {
  BellIcon,
  CalendarIcon,
  ChatIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  EmptyScooterIllustration,
  ExpandIcon,
  PinIcon,
  ScanIcon,
  SearchIcon,
  WhatsAppIcon,
} from "@/components/ui/Icons";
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
import DriveThumb from "@/components/DriveThumb";
import PhotographerAvatar from "@/components/PhotographerAvatar";
import { photographerSlug } from "@/lib/photographers";
import { buildLiveChatSignalForPhotos } from "@/lib/chat";
import { downloadPhotoCrossPlatform } from "@/lib/client-download";
import { getPhotoImageUrl, plateQueryKey } from "@/lib/drive";
import { attachPlateMatches, BROWSER_PHOTO_COLUMNS, mergePlateRows } from "@/lib/plate-privacy";
import { fetchPlateMatches } from "@/lib/plate-search-client";
import { BROWSER_SESSION_COLUMNS } from "@/lib/session-columns";
import { supabase } from "@/lib/supabase";
import type { PhotoMetadata, Session } from "@/lib/types";
import { listLocations, locationSlug, MIN_SESSIONS_FOR_INDEX } from "@/lib/locations";
import {
  buildSupabaseScanOrFilter,
  rankGlobalPhotosByScan,
  type GlobalScanRankedPhoto,
  type ScannedVehicleJson,
} from "@/lib/vehicle-scan";
import {
  buildWhatsAppMessage,
  formatSessionDayDate,
  formatSessionShortDate,
  normalizeWhatsAppNumber,
} from "@/lib/whatsapp";
import { formatExifClock, resolveOrderHourLabel } from "@/lib/shooting-hours";

// Pilihan lokasi & tanggal diingat selama tab terbuka, supaya kembali dari galeri
// tidak mengulang pencarian dari awal.
const FILTER_STORAGE_KEY = "cf_home_filter_v1";

// "global" (semua lokasi & tanggal) tidak lagi dibuka dari UI, tetapi jalurnya tetap ada.
function scanScopeModeFor(
  hasResult: boolean,
  location: string,
  date: string,
): "idle" | "scoped" | "global" {
  return hasResult && location && date ? "scoped" : "idle";
}

// Hasil cari motor dimuat bertahap supaya galeri tetap ringan.
const RESULT_PAGE_SIZE = 60;

function handleKeyOf(session: Session): string {
  return session.instagram_link?.replace(/^@+/, "").trim().toLowerCase() || "";
}

function clampRatio(ratio: number): number {
  return Math.min(2.2, Math.max(0.55, ratio));
}


// Tanpa plate_number: teks plat hanya dibaca server (/api/plate-match).
const PHOTO_METADATA_COLUMNS = BROWSER_PHOTO_COLUMNS;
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
  /** Foto profil Google tiap fotografer, per handle (photographerSlug). */
  avatarsByHandle?: Record<string, string>;
}

export default function HomeClient({
  initialSessions,
  initialError = null,
  lockedLocation,
  avatarsByHandle = {},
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
  const [motorSearchMode, setMotorSearchMode] =
    useState<MotorSearchMode>("manual");
  const [scanResult, setScanResult] = useState<ScannedVehicleJson | null>(null);
  // Foto motor hanya dicocokkan di satu lokasi + satu tanggal: pilihan yang sama dengan
  // kolom Lokasi & Tanggal di atas, jadi cakupannya mengikuti kolom itu.
  const scanLocation = selectedLocation;
  const scanDate = selectedDate;
  const scanScopeMode = scanScopeModeFor(Boolean(scanResult), scanLocation, scanDate);
  const [openPicker, setOpenPicker] = useState<"location" | "date" | null>(
    null,
  );
  const searchBarRef = useRef<HTMLDivElement | null>(null);
  const sessionListRef = useRef<HTMLElement | null>(null);
  const motorPanelRef = useRef<HTMLDivElement | null>(null);
  const motorResultsRef = useRef<HTMLElement | null>(null);
  const [manualFormKey, setManualFormKey] = useState(0);
  const [scanMetadataState, setScanMetadataState] = useState<{
    key: string;
    rows: PhotoMetadata[];
  }>({ key: "", rows: [] });
  const [isLoadingMetadata, setIsLoadingMetadata] = useState<boolean>(false);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [selectedScanPhoto, setSelectedScanPhoto] =
    useState<GlobalScanRankedPhoto | null>(null);
  const [shareScanPhoto, setShareScanPhoto] = useState<GlobalScanRankedPhoto | null>(null);
  const [reportScanPhoto, setReportScanPhoto] = useState<GlobalScanRankedPhoto | null>(null);
  const [alertOpen, setAlertOpen] = useState(false);
  const [downloadingScanPhotoId, setDownloadingScanPhotoId] = useState<
    string | null
  >(null);
  const [downloadAlert, setDownloadAlert] = useState<{
    type: "loading" | "success" | "error";
    message: string;
  } | null>(null);
  const [inAppFallback, setInAppFallback] =
    useState<InAppFallbackPhoto | null>(null);
  const downloadAlertTimerRef = useRef<number | null>(null);

  const [pendingWhatsApp, setPendingWhatsApp] = useState<{
    url: string;
    title: string;
    description: string;
  } | null>(null);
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


  // Kembali dari galeri: pulihkan lokasi & tanggal terakhir (bukan di halaman lokasi).
  useEffect(() => {
    if (isLocationPage) return;
    try {
      const raw = window.sessionStorage.getItem(FILTER_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { location?: string; date?: string };
      // eslint-disable-next-line react-hooks/set-state-in-effect -- dibaca sekali dari sessionStorage setelah hidrasi
      if (saved.location) setSelectedLocation(saved.location);
      if (saved.date) setSelectedDate(saved.date);
      if (saved.location || saved.date) setIsSearchTriggered(true);
    } catch {
      // sessionStorage tidak tersedia (mode privat): mulai dari awal saja
    }
  }, [isLocationPage]);

  function rememberFilter(location: string, date: string) {
    if (isLocationPage) return;
    try {
      window.sessionStorage.setItem(
        FILTER_STORAGE_KEY,
        JSON.stringify({ location, date }),
      );
    } catch {
      // abaikan
    }
  }

  function chooseLocation(location: string) {
    setSelectedLocation(location);
    setLocationQuery("");
    setSelectedDate("");
    setIsSearchTriggered(true);
    setSelectedScanPhoto(null);
    rememberFilter(location, "");
    // Lanjut ke tanggal: tampilkan hanya tanggal yang punya sesi di lokasi ini.
    setOpenPicker(location ? "date" : null);
  }

  function chooseDate(date: string) {
    setSelectedDate(date);
    setIsSearchTriggered(true);
    setSelectedScanPhoto(null);
    rememberFilter(selectedLocation, date);
    setOpenPicker(null);
  }

  function showSessions() {
    setOpenPicker(null);
    setIsSearchTriggered(true);
    sessionListRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function openFilterPicker() {
    searchBarRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    setOpenPicker(isLocationPage ? "date" : "location");
  }

  function openMotorSearch() {
    setIsMotorSearchOpen(true);
    window.setTimeout(() => {
      motorPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }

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
        .select(BROWSER_SESSION_COLUMNS)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });

      if (error) {
        setLoadError(error.message);
        return;
      }

      // Pin ranks come from the server render; keep them for sessions already known.
      setSessions((prev) => {
        const ranks = new Map(prev.map((s) => [Number(s.id), s.pin_rank ?? 0]));
        const tops = new Set(prev.filter((s) => s.pin_top).map((s) => Number(s.id)));
        return ((data || []) as Session[]).map((s) => ({
          ...s,
          pin_rank: ranks.get(Number(s.id)) ?? 0,
          pin_top: tops.has(Number(s.id)),
        }));
      });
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

  // Semua tanggal yang punya sesi (dipakai saat lokasi belum dipilih), terbaru dulu.
  const allSessionDates = useMemo(() => {
    const dates = sessions
      .map((s) => s.session_date?.substring(0, 10))
      .filter((d): d is string => Boolean(d) && d !== "null");
    return Array.from(new Set(dates)).sort((a, b) => b.localeCompare(a));
  }, [sessions]);

  const sessionCountByLocation = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      const key = s.location?.trim().toLowerCase();
      if (!key) continue;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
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

    // Ranked on the server (lib/supabase-server.ts), which keeps the accounts private.
    const getPinnedAccountRank = (session: Session) => session.pin_rank ?? 0;

    // Sematan akun hanya berlaku setelah lokasi DAN tanggal dipilih; tanpa itu urutannya
    // tetap terbaru dulu (Ciwidey di depan).
    const isPinActive = Boolean(locNeedle && selectedDate);

    return [...filtered].sort((a, b) => {
      if (isPinActive) {
        const aTop = a.pin_top ? 1 : 0;
        const bTop = b.pin_top ? 1 : 0;
        if (aTop !== bTop) return bTop - aTop;
      }

      const aIsCiwidey = a.location?.trim().toLowerCase().includes("ciwidey") ?? false;
      const bIsCiwidey = b.location?.trim().toLowerCase().includes("ciwidey") ?? false;

      if (aIsCiwidey !== bIsCiwidey) {
        return aIsCiwidey ? -1 : 1;
      }

      if (isPinActive) {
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
  ]);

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
    // Plat dicocokkan server per pencarian, jadi plat ikut menentukan data yang dimuat.
    return `SCOPED::${ids}::${plateQueryKey(scanResult.plate_number || "")}`;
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

        let rows: PhotoMetadata[] = [];
        const plateKey = plateQueryKey(scanResult!.plate_number || "");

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
          if (plateKey) {
            rows = mergePlateRows(rows, await fetchPlateMatches(plateKey, { global: true }), plateKey);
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
          if (plateKey) {
            rows = attachPlateMatches(rows, await fetchPlateMatches(plateKey, { sessionIds }), plateKey);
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

  // Tampilan hasil: saring per fotografer + jumlah yang ditampilkan; mulai dari awal
  // setiap kali ciri motor atau cakupan berubah.
  const resultViewKey = `${targetScopeKey}|${JSON.stringify(scanResult)}`;
  const [resultViewState, setResultViewState] = useState({
    key: "",
    limit: RESULT_PAGE_SIZE,
    handle: "",
  });
  const resultView =
    resultViewState.key === resultViewKey
      ? resultViewState
      : { key: resultViewKey, limit: RESULT_PAGE_SIZE, handle: "" };
  const resultPhotographers = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const item of globalScanResults) {
      const key = handleKeyOf(item.session);
      if (!key) continue;
      const existing = map.get(key);
      if (existing) existing.count += 1;
      else
        map.set(key, {
          key,
          label: `@${item.session.instagram_link?.replace(/^@+/, "").trim()}`,
          count: 1,
        });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [globalScanResults]);
  const visibleScanResults = useMemo(
    () =>
      resultView.handle
        ? globalScanResults.filter((item) => handleKeyOf(item.session) === resultView.handle)
        : globalScanResults,
    [globalScanResults, resultView.handle],
  );
  // Rasio foto hasil (diukur setelah termuat; metadata ukuran tidak ikut di tabel foto).
  const [resultRatios, setResultRatios] = useState<Record<string, number>>({});
  const [isCriteriaCollapsed, setIsCriteriaCollapsed] = useState(false);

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
    if (scanScopeMode === "idle") return "";
    return `${scanTargetSessions.length} sesi fotografer di ${scanLocation}`;
  }, [scanScopeMode, scanLocation, scanTargetSessions.length]);

  const selectedScanIndex = useMemo(() => {
    if (!selectedScanPhoto) return -1;
    return visibleScanResults.findIndex(
      (item) =>
        item.session.id === selectedScanPhoto.session.id &&
        item.metadata.id === selectedScanPhoto.metadata.id,
    );
  }, [selectedScanPhoto, visibleScanResults]);

  const goToPreviousScanPhoto = useCallback(() => {
    if (selectedScanIndex <= 0) return;
    setSelectedScanPhoto(visibleScanResults[selectedScanIndex - 1]);
  }, [selectedScanIndex, visibleScanResults]);

  const goToNextScanPhoto = useCallback(() => {
    if (
      selectedScanIndex < 0 ||
      selectedScanIndex >= visibleScanResults.length - 1
    ) {
      return;
    }
    setSelectedScanPhoto(visibleScanResults[selectedScanIndex + 1]);
  }, [selectedScanIndex, visibleScanResults]);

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

  // Setelah mencari: bawa hasil ke layar (di HP hasil ada di bawah formulir).
  function scrollToMotorResults() {
    setIsCriteriaCollapsed(true);
    window.setTimeout(() => {
      motorResultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  function resetMotorSearch() {
    setIsCriteriaCollapsed(false);
    setScanResult(null);
    setSelectedScanPhoto(null);
    setMetadataError(null);
  }

  function changeMotorSearchMode(mode: MotorSearchMode) {
    if (mode === motorSearchMode) return;
    // Each way has its own results: switching starts clean.
    setMotorSearchMode(mode);
    resetMotorSearch();
  }

  const scopeMissingReason =
    !selectedLocation && !selectedDate
      ? "Pilih lokasi dan tanggal riding dulu, supaya fotomu dicari di sesi yang tepat."
      : !selectedLocation
        ? "Pilih lokasi riding dulu, supaya fotomu dicari di sesi yang tepat."
        : !selectedDate
          ? `Pilih tanggal riding di ${selectedLocation} dulu, supaya fotomu dicari di sesi yang tepat.`
          : undefined;

  const dateOptions = selectedLocation ? availableDatesForLocation : allSessionDates;
  const locationLabel =
    selectedLocation || (locationQuery.trim() ? `“${locationQuery.trim()}”` : "");
  const sessionHeading = selectedLocation
    ? `Sesi di ${selectedLocation}`
    : locationQuery.trim()
      ? `Sesi untuk “${locationQuery.trim()}”`
      : selectedDate
        ? "Sesi di semua lokasi"
        : "Sesi terbaru";
  const shownSessions = visibleSessions.slice(0, sessionLimit);
  const sharedDate = useMemo(() => {
    const first = visibleSessions[0]?.session_date?.slice(0, 10);
    if (!first) return "";
    return visibleSessions.every((s) => s.session_date?.slice(0, 10) === first)
      ? first
      : "";
  }, [visibleSessions]);
  const hasFilter =
    (!isLocationPage && Boolean(selectedLocation || locationQuery)) ||
    Boolean(selectedDate);

  // Sampul kecil tiap baris sesi (foto pertama sesi), diminta hanya untuk baris yang tampil.
  const [sessionCovers, setSessionCovers] = useState<
    Record<number, { coverFileId: string | null; photoCount: number }>
  >({});
  const requestedCoverIdsRef = useRef<Set<number>>(new Set());
  const shownSessionIdsKey = shownSessions.map((s) => s.id).join(",");
  useEffect(() => {
    const ids = shownSessionIdsKey
      .split(",")
      .map(Number)
      .filter((id) => id > 0 && !requestedCoverIdsRef.current.has(id));
    if (ids.length === 0) return;
    for (let start = 0; start < ids.length; start += 48) {
      const chunk = ids.slice(start, start + 48);
      chunk.forEach((id) => requestedCoverIdsRef.current.add(id));
      fetch(`/api/session-covers?ids=${chunk.join(",")}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((json: { covers?: Record<number, { coverFileId: string | null; photoCount: number }> } | null) => {
          if (json?.covers) setSessionCovers((prev) => ({ ...prev, ...json.covers }));
        })
        .catch(() => {
          // Coba lagi saat daftar berubah; baris tetap tampil dengan foto profil.
          chunk.forEach((id) => requestedCoverIdsRef.current.delete(id));
        });
    }
  }, [shownSessionIdsKey]);
  const criteriaSummary = scanResult ? describeCriteria(scanResult) : "";

  function requestWhatsAppForScanPhoto(item: GlobalScanRankedPhoto) {
    const waNum = normalizeWhatsAppNumber(item.session.whatsapp_number);
    if (!waNum) return;
    const handle = item.session.instagram_link?.replace(/^@/, "").trim();
    const msg = buildWhatsAppMessage({
      sessionLocation: item.session.location,
      sessionDate: item.session.session_date,
      instagramLink: item.session.instagram_link,
      // Hasil cari motor tidak tahu folder jamnya: pakai jam EXIF foto.
      currentSubfolder: resolveOrderHourLabel({
        photoTimes: [item.metadata.exif_time, item.photo.imageMediaMetadata?.time],
      }),
      photos: [
        {
          id: item.photo.id,
          webViewLink: item.photo.webViewLink,
          name: item.photo.name,
        },
      ],
    });
    setPendingWhatsApp({
      url: `https://wa.me/${waNum}?text=${encodeURIComponent(msg)}`,
      title: `Pesan 1 foto dari ${handle ? `@${handle}` : "fotografer"}?`,
      description: `WhatsApp ${handle ? `@${handle}` : "fotografer"} akan terbuka dengan pesan berisi 1 foto dari sesi ${item.session.location}${
        item.session.session_date ? `, ${formatSessionShortDate(item.session.session_date)}` : ""
      }. Pesan baru terkirim setelah kamu menekan kirim di WhatsApp.`,
    });
  }

  const locationPicker = (
    <PickerField
      id="pilih-lokasi"
      icon={<PinIcon className="h-7 w-7" />}
      label="Lokasi"
      value={locationLabel}
      placeholder="Pilih lokasi"
      open={openPicker === "location"}
      onOpenChange={(open) => setOpenPicker(open ? "location" : null)}
      popoverClassName="md:right-auto md:w-[min(420px,90vw)]"
    >
      <div className="p-1.5">
        <label htmlFor="cari-lokasi" className="sr-only">
          Ketik nama lokasi
        </label>
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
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
            onKeyDown={(e) => {
              if (e.key === "Enter" && matchingLocations.length > 0) {
                e.preventDefault();
                chooseLocation(matchingLocations[0]);
              }
            }}
            placeholder="Ketik lokasi, misalnya Lembang"
            autoComplete="off"
            className="min-h-12 w-full rounded-[10px] border-[1.5px] border-field bg-white pl-10 pr-3 text-base font-medium text-ink placeholder:text-muted"
          />
        </div>
      </div>
      {availableLocations.length === 0 ? (
        <p className="px-3 py-3 text-[15px] text-muted">Belum ada data lokasi sesi.</p>
      ) : matchingLocations.length === 0 ? (
        <p className="px-3 py-3 text-[15px] text-muted">
          Lokasi “{locationQuery.trim()}” belum ada. Coba kata lain.
        </p>
      ) : (
        <ul className="mt-1 space-y-0.5">
          {!locationQuery && (
            <li>
              <PickerOption
                selected={!selectedLocation}
                onSelect={() => chooseLocation("")}
              >
                Semua lokasi
              </PickerOption>
            </li>
          )}
          {matchingLocations.map((loc) => (
            <li key={loc}>
              <PickerOption
                selected={selectedLocation.toLowerCase() === loc.toLowerCase()}
                onSelect={() => chooseLocation(loc)}
                meta={`${sessionCountByLocation.get(loc.toLowerCase()) ?? 0} sesi`}
              >
                {loc}
              </PickerOption>
            </li>
          ))}
        </ul>
      )}
    </PickerField>
  );

  const datePicker = (
    <PickerField
      id="pilih-tanggal"
      icon={<CalendarIcon className="h-7 w-7" />}
      label="Tanggal"
      value={
        selectedDate
          ? formatSessionShortDate(selectedDate)
          : selectedLocation && isSearchTriggered
            ? "Semua tanggal"
            : ""
      }
      placeholder="Pilih tanggal"
      open={openPicker === "date"}
      onOpenChange={(open) => setOpenPicker(open ? "date" : null)}
      popoverClassName="md:left-auto md:w-[min(380px,90vw)]"
    >
      {dateOptions.length === 0 ? (
        <p className="px-3 py-3 text-[15px] text-muted">
          {selectedLocation
            ? "Belum ada tanggal sesi di lokasi ini."
            : "Belum ada tanggal sesi."}
        </p>
      ) : (
        <>
          <p className="px-3 pb-1 pt-2 text-sm font-medium text-muted">
            {selectedLocation
              ? `Tanggal yang punya sesi di ${selectedLocation}`
              : "Tanggal yang punya sesi"}
          </p>
          <ul className="space-y-0.5">
            <li>
              <PickerOption selected={!selectedDate} onSelect={() => chooseDate("")}>
                Semua tanggal
              </PickerOption>
            </li>
            {dateOptions.map((date) => (
              <li key={date}>
                <PickerOption
                  selected={selectedDate === date}
                  onSelect={() => chooseDate(date)}
                >
                  {formatSessionShortDate(date) || date}
                </PickerOption>
              </li>
            ))}
          </ul>
        </>
      )}
    </PickerField>
  );

  const searchBar = (
    <div
      ref={searchBarRef}
      className={`relative ${openPicker ? "z-50" : "z-20"} rounded-2xl border border-line bg-white p-2 shadow-[0_18px_44px_rgba(8,30,54,0.16)] ${
        isLocationPage
          ? "grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
          : "grid grid-cols-1 gap-1 md:grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)_auto] md:items-center"
      }`}
    >
      {!isLocationPage && (
        <>
          {locationPicker}
          <span aria-hidden="true" className="mx-3 h-px bg-line md:mx-0 md:h-12 md:w-px" />
        </>
      )}
      {datePicker}
      <button
        type="button"
        onClick={showSessions}
        className="flex min-h-14 items-center justify-center gap-3 rounded-[10px] bg-accent px-7 text-lg font-bold text-ink transition-colors hover:bg-accent-strong md:min-w-[220px]"
      >
        <SearchIcon className="h-6 w-6" />
        Lihat sesi
      </button>
    </div>
  );

  const showCriteriaSummary =
    isCriteriaCollapsed && Boolean(scanResult) && scanScopeMode !== "idle";

  function editCriteria() {
    setIsCriteriaCollapsed(false);
    window.setTimeout(() => {
      motorPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }

  const motorPanel = isMotorSearchOpen && (
    <div ref={motorPanelRef} className="scroll-mt-6">
      {showCriteriaSummary ? (
        <div className="ui-rise flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-line bg-white p-4 sm:p-5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-ink text-accent">
            <ScanIcon className="h-7 w-7" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-muted">Ciri motor</p>
            <p className="truncate text-lg font-extrabold tracking-tight text-ink">
              {criteriaSummary || "Dari foto motormu"}
            </p>
            <p className="truncate text-sm text-muted">
              {selectedLocation} · {formatSessionShortDate(selectedDate)} · semua fotografer
            </p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={editCriteria}
              className="flex min-h-12 flex-1 items-center justify-center rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-base font-bold text-ink transition-colors hover:bg-ink hover:text-white sm:flex-none"
            >
              Ubah ciri motor
            </button>
            <button
              type="button"
              onClick={() => {
                setIsMotorSearchOpen(false);
                resetMotorSearch();
              }}
              aria-label="Tutup pencarian motor"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-ink hover:bg-paper"
            >
              <CloseIcon className="h-6 w-6" />
            </button>
          </div>
        </div>
      ) : (
      <MotorSearchCard className="ui-rise mx-auto max-w-xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-xl font-extrabold tracking-tight text-ink">Cari motor saya</h3>
          <button
            type="button"
            onClick={() => {
              setIsMotorSearchOpen(false);
              resetMotorSearch();
            }}
            aria-label="Tutup pencarian motor"
            className="flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-paper"
          >
            <CloseIcon className="h-6 w-6" />
          </button>
        </div>
        <MotorSearchScope
          title={selectedLocation || "Lokasi belum dipilih"}
          subtitle={
            selectedDate
              ? `${formatSessionShortDate(selectedDate)} · semua fotografer`
              : "Tanggal belum dipilih"
          }
          onChange={openFilterPicker}
        />
        <div className="mt-2">
          <MotorSearchTabs mode={motorSearchMode} onChange={changeMotorSearchMode} />
        </div>
        <div id="cari-motor-panel" role="tabpanel" className="pt-5">
          {motorSearchMode === "scan" ? (
            <VehicleScanPanel
              idPrefix="beranda-scan"
              scanResult={scanResult}
              matchedCount={globalScanResults.length}
              isMatchingResults={isLoadingMetadata}
              isScopePending={scanScopeMode === "idle"}
              disabledReason={scopeMissingReason}
              matchedEvents={
                scanScopeMode === "global" ? matchedEventSummaries : undefined
              }
              onScanComplete={(result) => {
                setScanResult(result);
                setSelectedScanPhoto(null);
                setMetadataError(null);
                scrollToMotorResults();
              }}
              onScanEdit={(result) => {
                // A hand correction keeps the chosen event and date; only the match is redone.
                setScanResult(result);
                setSelectedScanPhoto(null);
                setMetadataError(null);
              }}
              onClearScan={resetMotorSearch}
            />
          ) : (
            <ManualPhotoSearch
              key={manualFormKey}
              initial={scanResult}
              disabledReason={scopeMissingReason}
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
                scrollToMotorResults();
              }}
            />
          )}
        </div>
      </MotorSearchCard>
      )}
    </div>
  );

  const motorResults = scanResult && scanScopeMode !== "idle" && (
    <section
      ref={motorResultsRef}
      aria-labelledby="hasil-cari-motor"
      className="ui-rise min-w-0 scroll-mt-4"
    >
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div className="min-w-0">
          <h3 id="hasil-cari-motor" className="text-2xl font-extrabold tracking-tight text-ink">
            Hasil pencarian
          </h3>
          {criteriaSummary && !showCriteriaSummary && (
            <p className="mt-1 text-base text-muted">{criteriaSummary}</p>
          )}
          {scanResult.plate_number &&
            visibleScanResults.some((item) => item.metadata.plate_match && !item.metadata.plate_number) && (
              <p className="mt-1 text-sm text-muted">Ketik plat lebih lengkap untuk melihat nomor platnya.</p>
            )}
        </div>
        {!isLoadingMetadata && !effectiveMetadataError && globalScanResults.length > 0 && (
          <p className="text-[15px] font-semibold text-ink">
            {visibleScanResults.length.toLocaleString("id-ID")} foto cocok
          </p>
        )}
      </div>

      {isLoadingMetadata ? (
        <div role="status" className="flex flex-col items-center gap-4 py-16 text-center">
          <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
          <p className="text-lg font-bold text-ink">Sedang mencocokkan foto…</p>
          <p className="text-[15px] text-muted">{scanScopeLabel}</p>
        </div>
      ) : effectiveMetadataError ? (
        <div role="alert" className="py-12 text-center">
          <p className="text-xl font-extrabold text-ink">Foto belum bisa dimuat.</p>
          <p className="mt-1 text-base text-muted">Pilihanmu masih tersimpan.</p>
          <button
            type="button"
            onClick={() => {
              setMetadataError(null);
              setScanMetadataState({ key: "", rows: [] });
            }}
            className="mt-5 inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent px-6 text-base font-bold text-ink hover:bg-accent-strong"
          >
            Coba lagi
          </button>
        </div>
      ) : globalScanResults.length === 0 ? (
        <div className="mx-auto max-w-md py-10 text-center">
          <EmptyScooterIllustration className="mx-auto h-40 w-auto text-ink" />
          <p className="mt-4 text-[1.75rem] font-extrabold leading-tight tracking-tight text-ink">
            Belum ada foto yang cocok
          </p>
          <p className="mt-2 text-base text-muted">
            {scanResult.jacket_color
              ? "Coba hapus warna jaket atau periksa lagi tanggalnya."
              : scanResult.plate_number
                ? "Coba hapus plat nomor atau periksa lagi tanggalnya."
                : "Coba ubah ciri motor atau periksa lagi tanggalnya."}
          </p>
          <div className="mt-6 space-y-2">
            <button
              type="button"
              onClick={() => {
                setMotorSearchMode("manual");
                setManualFormKey((k) => k + 1);
                editCriteria();
              }}
              className="flex min-h-14 w-full items-center justify-center rounded-[10px] bg-accent px-5 text-lg font-bold text-ink hover:bg-accent-strong"
            >
              Ubah ciri motor
            </button>
            {selectedLocation && selectedDate && (
              <button
                type="button"
                onClick={() => setAlertOpen(true)}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-base font-bold text-ink hover:bg-paper"
              >
                <BellIcon className="h-5 w-5" />
                Kabari saya kalau ada foto baru
              </button>
            )}
            <button
              type="button"
              onClick={showSessions}
              className="min-h-12 w-full rounded-[10px] text-base font-bold text-ink underline decoration-2 underline-offset-4"
            >
              Lihat semua sesi di {selectedLocation}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-8">
          {resultPhotographers.length > 1 && (
            <div
              role="group"
              aria-label="Saring per fotografer"
              className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0"
            >
              {[{ key: "", label: "Semua fotografer", count: globalScanResults.length }, ...resultPhotographers].map(
                (p) => {
                  const active = resultView.handle === p.key;
                  return (
                    <button
                      key={p.key || "semua"}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setResultViewState({ key: resultViewKey, limit: RESULT_PAGE_SIZE, handle: p.key })
                      }
                      className={`flex min-h-11 shrink-0 items-center gap-2 rounded-full border-[1.5px] px-4 text-[15px] font-bold transition-colors ${
                        active
                          ? "border-ink bg-ink text-white"
                          : "border-line bg-white text-ink hover:border-ink"
                      }`}
                    >
                      {p.label}
                      <span className={active ? "text-white/70" : "text-muted"}>
                        {p.count.toLocaleString("id-ID")}
                      </span>
                    </button>
                  );
                },
              )}
            </div>
          )}

          {(() => {
            const shown = visibleScanResults.slice(0, resultView.limit);
            const exact = shown.filter((item) => item.matchPercent === 100);
            const partial = shown.filter((item) => item.matchPercent < 100);
            const exactTotal = visibleScanResults.filter((item) => item.matchPercent === 100).length;
            const groups: Array<{ title: string; note?: string; items: GlobalScanRankedPhoto[]; percent: boolean }> = [];
            if (exact.length) {
              groups.push({
                title: "Cocok dengan semua ciri",
                note:
                  exactTotal > RESULT_PAGE_SIZE
                    ? "Banyak yang mirip. Tambahkan plat nomor atau warna supaya hasilnya lebih sedikit."
                    : undefined,
                items: exact,
                percent: false,
              });
            }
            if (partial.length) {
              groups.push({
                title: "Cocok sebagian",
                note: "Sebagian ciri berbeda. Angka di foto menunjukkan seberapa mirip.",
                items: partial,
                percent: true,
              });
            }
            return groups.map((group) => (
              <section key={group.title} aria-label={group.title}>
                {groups.length > 1 || group.note ? (
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <h4 className="text-lg font-extrabold tracking-tight text-ink">{group.title}</h4>
                      {group.note && <p className="text-[15px] text-muted">{group.note}</p>}
                    </div>
                    {group.note && !group.percent && (
                      <button
                        type="button"
                        onClick={editCriteria}
                        className="min-h-11 rounded-md px-1 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4"
                      >
                        Ubah ciri motor
                      </button>
                    )}
                  </div>
                ) : null}
                <ul className="flex flex-wrap gap-2 [--row-h:220px] after:flex-[999_1_0%] after:content-[''] sm:gap-3 sm:[--row-h:250px] lg:[--row-h:300px]">
                  {group.items.map((item) => {
                    const igHandle = item.session.instagram_link?.replace(/^@/, "").trim();
                    const ratio = resultRatios[item.photo.id] ?? 0.75;
                    return (
                      <li
                        key={`${item.session.id}-${item.metadata.id}`}
                        className="group relative min-w-0"
                        style={{ flexGrow: ratio, flexBasis: `calc(${ratio} * var(--row-h))` }}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedScanPhoto(item)}
                          aria-label={`Lihat foto ${item.photo.name || ""}${igHandle ? ` dari @${igHandle}` : ""}`}
                          className="relative block w-full overflow-hidden rounded-xl bg-ink/10 transition-[transform,box-shadow] duration-200 motion-safe:group-hover:scale-[1.02] group-hover:shadow-[0_0_0_3px_var(--color-accent),0_0_0_5px_var(--color-ink)]"
                          style={{ aspectRatio: ratio }}
                        >
                          <ViewportPhoto
                            src={getPhotoImageUrl(item.photo, 800)}
                            fallbackSrc={`https://drive.google.com/thumbnail?id=${item.photo.id}&sz=w800`}
                            alt={item.photo.name || "Foto"}
                            className="h-full w-full object-cover"
                            onDimensions={(width, height) => {
                              const measured = clampRatio(width / height);
                              if (Math.abs(measured - ratio) > 0.04) {
                                setResultRatios((prev) => ({ ...prev, [item.photo.id]: measured }));
                              }
                            }}
                          />
                          <span className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center justify-end bg-gradient-to-t from-ink/85 via-ink/45 to-transparent px-2 pb-3 pt-10 text-white opacity-0 transition-opacity [@media(hover:hover)]:group-hover:opacity-100 group-has-[:focus-visible]:opacity-100">
                            <span className="flex items-center gap-2 text-base font-bold">
                              <ExpandIcon className="h-5 w-5" />
                              Lihat foto
                            </span>
                            {igHandle && (
                              <span className="mt-0.5 max-w-full truncate text-sm text-white/85">@{igHandle}</span>
                            )}
                          </span>
                        </button>
                        {group.percent && (
                          <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-white px-2 py-0.5 text-sm font-bold text-ink">
                            {item.matchPercent}%
                          </span>
                        )}
                        {scanResult.plate_number && item.metadata.plate_match && (
                          <span className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-ink/85 px-2 py-0.5 text-sm font-bold text-white [@media(hover:hover)]:group-hover:opacity-0">
                            {item.metadata.plate_number || "Plat cocok"}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ));
          })()}

          {visibleScanResults.length > resultView.limit && (
            <div className="flex flex-col items-center gap-2 border-t border-line pt-6">
              <p className="text-[15px] text-muted">
                {resultView.limit.toLocaleString("id-ID")} dari{" "}
                {visibleScanResults.length.toLocaleString("id-ID")} foto
              </p>
              <button
                type="button"
                onClick={() =>
                  setResultViewState({
                    key: resultViewKey,
                    handle: resultView.handle,
                    limit: resultView.limit + RESULT_PAGE_SIZE,
                  })
                }
                className="min-h-12 rounded-[10px] border-[1.5px] border-ink px-6 text-base font-bold text-ink transition-colors hover:bg-ink hover:text-white"
              >
                Tampilkan {Math.min(RESULT_PAGE_SIZE, visibleScanResults.length - resultView.limit)} foto lagi
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );

  // On a location page this sits inside that page's <main>.
  const Root = isLocationPage ? "div" : "main";
  const selectedScanHandle = selectedScanPhoto?.session.instagram_link
    ?.replace(/^@/, "")
    .trim();

  return (
    <Root className={isLocationPage ? "w-full text-ink" : "min-h-screen w-full bg-paper pb-28 text-ink md:pb-12"}>
      {!isLocationPage && (
        <section className="relative overflow-hidden bg-ink text-white">
          {/* Layar lebar: tepi kiri foto menyatu ke navy + lapisan atas untuk menu putih.
              Di HP foto ada di bawah judul, jadi lapisan ini tidak perlu. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1] hidden md:block md:bg-[linear-gradient(90deg,#081E36_0%,#081E36_44%,rgba(8,30,54,0.6)_49%,rgba(8,30,54,0.12)_58%,rgba(8,30,54,0)_66%)] lg:bg-[linear-gradient(90deg,#081E36_0%,#081E36_48%,rgba(8,30,54,0.6)_53%,rgba(8,30,54,0.12)_62%,rgba(8,30,54,0)_70%)] xl:bg-[linear-gradient(90deg,#081E36_0%,#081E36_52%,rgba(8,30,54,0.6)_57%,rgba(8,30,54,0.12)_65%,rgba(8,30,54,0)_73%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-[1] hidden h-40 bg-[linear-gradient(180deg,rgba(8,30,54,0.92)_0%,rgba(8,30,54,0.55)_55%,rgba(8,30,54,0)_100%)] md:block"
          />
          <SiteHeader variant="overlay" active="home" />
          <div className="relative z-[2] mx-auto max-w-[1400px] px-4 pb-20 pt-6 sm:px-[5%] sm:pt-10 md:static md:pb-32 md:pt-16">
            <h1 className="relative z-[2] max-w-[12ch] text-[3.1rem] font-extrabold leading-[0.95] tracking-[-0.045em] [text-shadow:0_2px_24px_rgba(8,30,54,0.45)] sm:text-[4.5rem] lg:text-[5.75rem]">
              Tadi <em className="font-serif font-semibold tracking-[-0.02em]">riding</em>
              <br />
              di mana?
            </h1>
            <p className="relative z-[2] mt-4 max-w-md text-base font-medium text-white/90 sm:text-lg">
              Pilih lokasi dan tanggal untuk menemukan fotomu.
            </p>
            {/* Dua foto potret, Beat lalu Aerox. HP: deretan di bawah judul.
                Layar lebar: dua kolom di sisi kanan hero, menyatu ke navy. */}
            <div className="relative mt-5 grid h-[220px] grid-cols-2 gap-2 sm:h-[300px] md:absolute md:inset-y-0 md:right-0 md:z-0 md:mt-0 md:flex md:h-auto md:w-[56%] md:gap-1.5 lg:w-[52%] xl:w-[48%]">
              {(
                [
                  {
                    src: "/images/hero-rider-kebun-teh.jpg",
                    alt: "Pengendara motor merah melambaikan tangan di jalan berkelok kebun teh",
                    position: "object-[57%_50%] md:object-[56%_56%]",
                  },
                  {
                    src: "/images/hero-rider-aerox.jpg",
                    alt: "Pengendara skuter biru melambaikan tangan di jalan berkelok",
                    position: "object-[50%_45%] md:object-[50%_52%]",
                  },
                ] as const
              ).map((photo) => (
                <div
                  key={photo.src}
                  className="relative h-full overflow-hidden rounded-2xl md:flex-1 md:rounded-none"
                >
                  <Image
                    src={photo.src}
                    alt={photo.alt}
                    fill
                    loading="eager"
                    fetchPriority="high"
                    sizes="(min-width: 1280px) 24vw, (min-width: 1024px) 26vw, (min-width: 768px) 28vw, 48vw"
                    className={`object-cover ${photo.position}`}
                  />
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <div
        className={
          isLocationPage
            ? "w-full"
            : "relative mx-auto -mt-14 w-full max-w-[1400px] px-4 sm:px-[5%] md:-mt-16"
        }
      >
        {searchBar}

        <div className="mt-4">
          <InAppBrowserBanner compact />
        </div>

        {shouldShowSessions && (
          <section
            ref={sessionListRef}
            id="daftar-sesi"
            aria-labelledby="judul-daftar-sesi"
            className="mt-8 scroll-mt-4 sm:mt-10"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <h2
                  id="judul-daftar-sesi"
                  className="text-[2rem] font-extrabold leading-tight tracking-[-0.03em] text-ink sm:text-[2.6rem]"
                >
                  {sessionHeading}
                </h2>
                <p className="mt-1 text-base text-muted">
                  {[
                    sharedDate ? formatSessionDayDate(sharedDate) : "",
                    !loadError ? `${visibleSessions.length} sesi` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  {hasFilter && (
                    <>
                      {" · "}
                      <button
                        type="button"
                        onClick={() => {
                          setLocationQuery("");
                          setSelectedLocation(lockedLocation ?? "");
                          setSelectedDate("");
                          rememberFilter("", "");
                        }}
                        className="font-bold text-ink underline decoration-2 underline-offset-4"
                      >
                        Hapus pilihan
                      </button>
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  isMotorSearchOpen
                    ? motorPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                    : openMotorSearch()
                }
                aria-expanded={isMotorSearchOpen}
                className="flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] border-[1.5px] border-ink bg-white px-6 text-lg font-bold text-ink transition-colors hover:bg-ink hover:text-white sm:w-auto"
              >
                <ScanIcon className="h-7 w-7" />
                Cari motor saya
              </button>
            </div>

            {(motorPanel || motorResults) && (
              <div className="mt-6 space-y-8">
                {motorPanel}
                {motorResults}
              </div>
            )}

            <div className="mt-6 border-t border-line">
              {loadError ? (
                <div role="alert" className="py-12 text-center">
                  <p className="text-xl font-extrabold text-ink">Daftar sesi belum bisa dimuat.</p>
                  <p className="mt-1 text-[15px] text-muted">{loadError}</p>
                  <button
                    type="button"
                    onClick={refreshSessions}
                    disabled={isRefreshing}
                    className="mt-5 inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent px-6 text-base font-bold text-ink hover:bg-accent-strong disabled:opacity-60"
                  >
                    {isRefreshing ? "Memuat…" : "Coba lagi"}
                  </button>
                </div>
              ) : visibleSessions.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-xl font-extrabold text-ink">Belum ada sesi di sini</p>
                  <p className="mt-1 text-[15px] text-muted">
                    Coba tanggal lain atau lihat semua tanggal.
                  </p>
                  {selectedDate && (
                    <button
                      type="button"
                      onClick={() => chooseDate("")}
                      className="mt-5 inline-flex min-h-12 items-center justify-center rounded-[10px] border-[1.5px] border-ink px-6 text-base font-bold text-ink hover:bg-ink hover:text-white"
                    >
                      Lihat semua tanggal
                    </button>
                  )}
                </div>
              ) : (
                <ul className="ui-stagger divide-y divide-line">
                  {shownSessions.map((session) => {
                    const rawIg = session.instagram_link?.replace(/^@/, "").trim();
                    const slug = photographerSlug(session.instagram_link);
                    const avatarUrl = (slug && avatarsByHandle[slug]) || null;
                    const cover = sessionCovers[session.id];
                    const photoTotal =
                      (session.total_photos ?? 0) > 0
                        ? (session.total_photos ?? 0)
                        : (cover?.photoCount ?? 0);
                    // Lokasi & tanggal selalu tampil di kartu, walau sudah ada di judul daftar.
                    const secondary = [
                      rawIg ? session.location : "",
                      formatSessionShortDate(session.session_date),
                      photoTotal > 0 ? `${photoTotal.toLocaleString("id-ID")} foto` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    // Tanpa sampul: foto profil Gmail sebagai latar buram + lingkaran foto di tengah.
                    const avatarTile = (
                      <span className="relative flex h-full w-full items-center justify-center overflow-hidden bg-ink">
                        {avatarUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={avatarUrl}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="absolute inset-0 h-full w-full scale-125 object-cover opacity-70 blur-xl"
                          />
                        )}
                        <span className="absolute inset-0 bg-ink/25" />
                        {rawIg ? (
                          <PhotographerAvatar
                            handle={rawIg}
                            avatarUrl={avatarUrl}
                            className="relative h-14 w-14 border-[3px] border-white text-lg shadow-[0_6px_18px_rgba(8,30,54,0.35)] sm:h-[76px] sm:w-[76px] sm:text-xl"
                          />
                        ) : (
                          <PinIcon className="relative h-8 w-8 text-accent" />
                        )}
                      </span>
                    );
                    return (
                      <li key={session.id}>
                        <Link
                          href={`/session/${session.id}`}
                          // Long list: viewport prefetch rendered every visible session
                          // on the server, burning Fast Origin Transfer.
                          prefetch={false}
                          className="group -mx-2 flex items-center gap-3.5 rounded-2xl px-2 py-3 transition-colors hover:bg-white sm:gap-6 sm:py-4"
                        >
                          <span
                            aria-hidden="true"
                            className="relative h-[76px] w-[108px] shrink-0 overflow-hidden rounded-xl bg-ink sm:h-[100px] sm:w-[176px] lg:h-[112px] lg:w-[212px]"
                          >
                            {cover === undefined ? (
                              <span className="block h-full w-full animate-pulse bg-ink/15" />
                            ) : cover.coverFileId ? (
                              <DriveThumb
                                fileId={cover.coverFileId}
                                alt=""
                                size={480}
                                className="h-full w-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-105"
                                fallback={avatarTile}
                              />
                            ) : (
                              avatarTile
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-center gap-2">
                              {rawIg && cover?.coverFileId && (
                                <PhotographerAvatar
                                  handle={rawIg}
                                  avatarUrl={avatarUrl}
                                  className="h-7 w-7 text-[10px] sm:h-8 sm:w-8 sm:text-xs"
                                />
                              )}
                              <span className="truncate text-lg font-extrabold tracking-tight text-ink sm:text-[1.35rem]">
                                {rawIg ? `@${rawIg}` : session.location}
                              </span>
                            </span>
                            {secondary && (
                              <span className="mt-0.5 block truncate text-[15px] text-muted sm:text-base">
                                {secondary}
                              </span>
                            )}
                          </span>
                          <span className="flex shrink-0 items-center gap-1 text-base font-bold text-ink group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">
                            <span className="hidden sm:inline">Buka sesi</span>
                            <ChevronRightIcon className="h-6 w-6" />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}

              {!loadError && visibleSessions.length > sessionLimit && (
                <div className="flex justify-center border-t border-line pt-6">
                  <button
                    type="button"
                    onClick={() =>
                      setSessionLimitState({
                        key: sessionFilterKey,
                        limit: sessionLimit + SESSION_PAGE_SIZE,
                      })
                    }
                    className="min-h-12 rounded-[10px] border-[1.5px] border-ink px-6 text-base font-bold text-ink transition-colors hover:bg-ink hover:text-white"
                  >
                    Tampilkan {Math.min(SESSION_PAGE_SIZE, visibleSessions.length - sessionLimit)} sesi lagi
                  </button>
                </div>
              )}
            </div>

            <p className="mt-6 text-[15px] text-muted">
              Ingat nama fotografernya?{" "}
              <Link
                href="/fotografer"
                prefetch={false}
                className="font-bold text-ink underline decoration-2 underline-offset-4"
              >
                Lihat daftar fotografer
              </Link>
            </p>
          </section>
        )}

        <PhotographerAppCta className="mt-10" />

        {!isLocationPage && <HomeSeoText locations={popularLocations} />}
      </div>

      {!isLocationPage && <BottomNav active="home" />}

      <StatusToast alert={downloadAlert} onClose={() => setDownloadAlert(null)} />

      {selectedScanPhoto && (
        <PhotoPreviewModal
          src={getPhotoImageUrl(selectedScanPhoto.photo, 1200)}
          fallbackSrc={`https://drive.google.com/thumbnail?id=${selectedScanPhoto.photo.id}&sz=w1200`}
          alt={selectedScanPhoto.photo.name || "Foto"}
          position={
            selectedScanIndex >= 0
              ? { index: selectedScanIndex, total: visibleScanResults.length }
              : undefined
          }
          onPrev={goToPreviousScanPhoto}
          onNext={goToNextScanPhoto}
          onClose={() => setSelectedScanPhoto(null)}
          onShare={() => setShareScanPhoto(selectedScanPhoto)}
          onReport={() => setReportScanPhoto(selectedScanPhoto)}
          title={selectedScanHandle ? `@${selectedScanHandle}` : selectedScanPhoto.session.location}
          subtitle={[
            selectedScanPhoto.session.location,
            formatSessionShortDate(selectedScanPhoto.session.session_date),
          ]
            .filter(Boolean)
            .join(" · ")}
          badges={[
            `${selectedScanPhoto.matchPercent}% cocok`,
            ...[formatExifClock(selectedScanPhoto.metadata.exif_time)]
              .filter(Boolean)
              .map((clock) => `Jam ${clock}`),
          ]}
          details={[
            ...(scanResult?.plate_number && selectedScanPhoto.metadata.plate_match
              ? [{ label: "Plat nomor", value: selectedScanPhoto.metadata.plate_number || "Cocok dengan pencarianmu" }]
              : []),
            { label: "Model motor", value: selectedScanPhoto.metadata.bike_model || "-" },
            { label: "Warna motor", value: selectedScanPhoto.metadata.bike_color || "-" },
            { label: "Warna jaket", value: selectedScanPhoto.metadata.jacket_color || "-" },
          ]}
          primaryAction={
            normalizeWhatsAppNumber(selectedScanPhoto.session.whatsapp_number)
              ? {
                  label: "Pesan via WhatsApp",
                  icon: <WhatsAppIcon className="h-7 w-7" />,
                  onClick: () => requestWhatsAppForScanPhoto(selectedScanPhoto),
                }
              : undefined
          }
          secondaryActions={[
            {
              label:
                downloadingScanPhotoId === selectedScanPhoto.photo.id ? "Mengunduh…" : "Unduh",
              icon: <DownloadIcon className="h-5 w-5" />,
              disabled: downloadingScanPhotoId === selectedScanPhoto.photo.id,
              onClick: () => handleDownloadScanPhoto(selectedScanPhoto),
            },
            {
              label: "Live Chat",
              icon: <ChatIcon className="h-5 w-5" />,
              onClick: () => {
                const targetPhoto = selectedScanPhoto;
                setSelectedScanPhoto(null);
                const signal = buildLiveChatSignalForPhotos([targetPhoto.photo], {
                  sessionId: targetPhoto.session.id,
                  sessionLocation: targetPhoto.session.location,
                  sessionDate: targetPhoto.session.session_date,
                  instagramLink: targetPhoto.session.instagram_link,
                });
                if (signal) setChatOpenSignal(signal);
              },
            },
          ]}
          footerLink={{
            href: `/session/${selectedScanPhoto.session.id}`,
            label: "Buka sesi fotografer ini",
          }}
        />
      )}

      <InAppDownloadFallbackModal
        fallback={inAppFallback}
        onClose={() => setInAppFallback(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingWhatsApp)}
        title={pendingWhatsApp?.title ?? ""}
        description={pendingWhatsApp?.description ?? ""}
        confirmLabel="Buka WhatsApp"
        confirmVariant="whatsapp"
        onConfirm={() => {
          if (pendingWhatsApp) {
            window.open(pendingWhatsApp.url, "_blank", "noopener,noreferrer");
          }
        }}
        onClose={() => setPendingWhatsApp(null)}
      />

      {shareScanPhoto && (
        <SharePhotoDialog
          key={shareScanPhoto.photo.id}
          sessionId={shareScanPhoto.session.id}
          driveFileId={shareScanPhoto.photo.id}
          location={shareScanPhoto.session.location}
          onClose={() => setShareScanPhoto(null)}
        />
      )}
      {alertOpen && selectedLocation && selectedDate && (
        <AlertDialog
          locationSlug={locationSlug(selectedLocation)}
          locationLabel={selectedLocation}
          date={selectedDate}
          criteria={{
            bikeModel: scanResult?.bike_model ?? null,
            bikeColor: scanResult?.bike_color ?? null,
            jacketColor: scanResult?.jacket_color ?? null,
            plate: scanResult?.plate_number ?? null,
          }}
          onClose={() => setAlertOpen(false)}
        />
      )}
      {reportScanPhoto && (
        <ReportPhotoDialog
          key={reportScanPhoto.photo.id}
          sessionId={reportScanPhoto.session.id}
          driveFileId={reportScanPhoto.photo.id}
          fileName={reportScanPhoto.photo.name}
          onClose={() => setReportScanPhoto(null)}
        />
      )}

      <LiveChatWidget
        sessions={sessions}
        hasBottomNav={!isLocationPage}
        externalOpenSignal={chatOpenSignal}
      />
    </Root>
  );
}
