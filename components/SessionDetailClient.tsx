"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { trackEvent } from "@/lib/analytics";
import { useRouter } from "next/navigation";
import ConfirmDialog from "@/components/ConfirmDialog";
import InAppBrowserBanner from "@/components/InAppBrowserBanner";
import InAppDownloadFallbackModal, {
  type InAppFallbackPhoto,
} from "@/components/InAppDownloadFallbackModal";
import LiveChatWidget, {
  type LiveChatOpenSignal,
} from "@/components/LiveChatWidget";
import VehicleScanPanel from "@/components/VehicleScanPanel";
import ViewportPhoto from "@/components/ViewportPhoto";
import PhotoPreviewModal from "@/components/PhotoPreviewModal";
import ReportPhotoDialog from "@/components/ReportPhotoDialog";
import AlertDialog from "@/components/AlertDialog";
import SharePhotoDialog from "@/components/SharePhotoDialog";
import StatusToast from "@/components/ui/StatusToast";
import { PickerField, PickerOption } from "@/components/ui/Picker";
import {
  MotorSearchCard,
  MotorSearchScope,
  MotorSearchTabs,
  colorSwatch,
  describeCriteria,
  type MotorSearchMode,
} from "@/components/MotorSearch";
import {
  BellIcon,
  CameraIcon,
  ChatIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  CloseIcon,
  DownloadIcon,
  ExpandIcon,
  ScanIcon,
  SelectManyIcon,
  VideoIcon,
  WhatsAppIcon,
} from "@/components/ui/Icons";
import {
  SessionVideoGrid,
  VideoPlayerModal,
  videoDisplayName,
} from "@/components/SessionVideos";
import { buildLiveChatSignalForPhotos } from "@/lib/chat";
import {
  detectInAppBrowser,
  downloadPhotoCrossPlatform,
} from "@/lib/client-download";
import {
  collectUniqueFilterOptions,
  extractFolderId,
  filterAndRankPhotos,
  getPhotoAspectRatio,
  getPhotoImageUrl,
  plateQueryKey,
  resolveCanonicalSelectValue,
  isVideoFolderName,
  splitSessionRoot,
  withActiveSelectOption,
} from "@/lib/drive";
import { attachPlateMatches, BROWSER_PHOTO_COLUMNS } from "@/lib/plate-privacy";
import { fetchPlateMatches } from "@/lib/plate-search-client";
import { photoIdFromSearch } from "@/lib/photo-share";
import { todayWib } from "@/lib/alerts";
import { findLocalAlert } from "@/lib/alerts-client";
import { locationSlug } from "@/lib/locations";
import { supabase } from "@/lib/supabase";
import type {
  DriveItem,
  PhotoFilters,
  PhotoMetadata,
  Session,
} from "@/lib/types";
import {
  rankPhotosByScan,
  type ScannedVehicleJson,
} from "@/lib/vehicle-scan";
import {
  buildWhatsAppMessage,
  formatSessionShortDate,
  normalizeWhatsAppNumber,
} from "@/lib/whatsapp";
import { formatExifClock, resolveOrderHourLabel } from "@/lib/shooting-hours";

const EMPTY_FILTERS: PhotoFilters = {
  plateNumber: "",
  bikeModel: "",
  bikeColor: "",
  jacketColor: "",
  exifTimeFrom: "",
  exifTimeTo: "",
};

async function fetchDriveFolderItems(folderId: string): Promise<{
  folders: DriveItem[];
  photos: DriveItem[];
  videos: DriveItem[];
  error: string | null;
}> {
  try {
    const res = await fetch(
      `/api/drive-files?folderId=${encodeURIComponent(folderId)}`,
      { cache: "no-store" },
    );
    const json = (await res.json().catch(() => ({}))) as {
      folders?: DriveItem[];
      photos?: DriveItem[];
      videos?: DriveItem[];
      error?: string;
    };

    if (!res.ok) {
      return {
        folders: [],
        photos: [],
        videos: [],
        error: json.error || "Gagal membaca folder Google Drive.",
      };
    }

    const sortNatural = (a: DriveItem, b: DriveItem) =>
      a.name.localeCompare(b.name, "id", {
        numeric: true,
        sensitivity: "base",
      });

    return {
      folders: (json.folders || []).sort(sortNatural),
      photos: (json.photos || []).sort(sortNatural),
      videos: (json.videos || []).sort(sortNatural),
      error: null,
    };
  } catch (err) {
    console.error("Gagal membaca Google Drive API:", err);
    return {
      folders: [],
      photos: [],
      videos: [],
      error: "Terjadi gangguan jaringan saat memuat Google Drive.",
    };
  }
}

interface SessionDetailClientProps {
  initialSession: Session;
  /** Judul sesi yang dirender server (h1 untuk SEO), ditaruh di samping tombol Pilih banyak. */
  header?: ReactNode;
}

const FIELD_SELECT =
  "min-h-12 w-full cursor-pointer appearance-none rounded-[10px] border-[1.5px] border-ink/80 bg-white py-2.5 pl-3.5 pr-10 text-base font-semibold text-ink";

export default function SessionDetailClient({
  initialSession,
  header,
}: SessionDetailClientProps) {
  const router = useRouter();
  const session = initialSession;
  const studioHandle = session.instagram_link?.trim().replace(/^@+/, "").trim() || "";

  const [downloadProgress, setDownloadProgress] = useState({
    current: 0,
    total: 0,
    active: false,
    failed: 0,
  });
  const [downloadingSingleId, setDownloadingSingleId] = useState<string | null>(
    null,
  );
  const [downloadAlert, setDownloadAlert] = useState<{
    type: "loading" | "success" | "error";
    message: string;
  } | null>(null);
  const [inAppFallback, setInAppFallback] =
    useState<InAppFallbackPhoto | null>(null);
  const [chatOpenSignal, setChatOpenSignal] =
    useState<LiveChatOpenSignal | null>(null);

  const initialRootFolderId = useMemo(
    () => extractFolderId(initialSession.drive_folder_id),
    [initialSession.drive_folder_id],
  );

  const [driveFolders, setDriveFolders] = useState<DriveItem[]>([]);
  const [drivePhotos, setDrivePhotos] = useState<DriveItem[]>([]);
  const [driveVideos, setDriveVideos] = useState<DriveItem[]>([]);
  const [selectedVideo, setSelectedVideo] = useState<DriveItem | null>(null);
  const [driveError, setDriveError] = useState<string | null>(() =>
    initialRootFolderId
      ? null
      : "Link/ID folder Google Drive pada sesi ini tidak valid.",
  );
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(
    initialRootFolderId,
  );
  const [photoMetadata, setPhotoMetadata] = useState<PhotoMetadata[]>([]);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState<boolean>(() =>
    Boolean(supabase),
  );

  // Kotak "Cari motor saya" langsung terbuka saat sesi dibuka; bisa disembunyikan.
  const [isSearchOpen, setIsSearchOpen] = useState(true);
  // Bilah cari di atas layar (muncul setelah kotak cari tergulir ke atas) dan isiannya.
  const [pastSearch, setPastSearch] = useState(false);
  const [topSearchOpen, setTopSearchOpen] = useState(false);
  const searchEndRef = useRef<HTMLDivElement | null>(null);
  const pageEndRef = useRef<HTMLDivElement | null>(null);
  const resultsTopRef = useRef<HTMLDivElement | null>(null);
  const [searchMode, setSearchMode] = useState<MotorSearchMode>("manual");
  // Daftar jam (subfolder) di akar tab Foto / Video, untuk pemilih jam saat sudah di dalam satu jam.
  const [hourFolders, setHourFolders] = useState<DriveItem[]>([]);
  const [hourPickerOpen, setHourPickerOpen] = useState(false);
  // Rasio foto yang terukur setelah termuat, bila metadata Drive tidak ada / tidak tepat.
  const [measuredRatios, setMeasuredRatios] = useState<Record<string, number>>({});
  const [scanResult, setScanResult] = useState<ScannedVehicleJson | null>(null);
  const [isScanMode, setIsScanMode] = useState(false);
  const [draftFilters, setDraftFilters] = useState<PhotoFilters>(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] =
    useState<PhotoFilters>(EMPTY_FILTERS);

  const [folderStack, setFolderStack] = useState<
    { id: string; name: string }[]
  >([]);
  // Pembagian isi folder utama sesi: pilihan Foto / Video (lihat splitSessionRoot).
  const [rootSplit, setRootSplit] = useState<{
    videoFolder: DriveItem | null;
    mode: "photos" | "videos" | "both";
  }>({ videoFolder: null, mode: "photos" });

  const [isLoading, setIsLoading] = useState<boolean>(() =>
    Boolean(initialRootFolderId),
  );
  const [selectedPhoto, setSelectedPhoto] = useState<DriveItem | null>(null);
  const [shareTarget, setShareTarget] = useState<DriveItem | null>(null);
  const [reportTarget, setReportTarget] = useState<DriveItem | null>(null);
  const [alertOpen, setAlertOpen] = useState(false);
  const [multiSelectMode, setMultiSelectMode] = useState<boolean>(false);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [whatsappSending, setWhatsappSending] = useState<boolean>(false);

  const [dialogState, setDialogState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel?: string;
    confirmVariant?: "primary" | "whatsapp" | "danger";
    cancelLabel?: string;
    hideCancel?: boolean;
    pendingUrl?: string;
    action?: () => void;
  }>({
    open: false,
    title: "",
    description: "",
  });

  const selectionTimerRef = useRef<number | null>(null);
  const longPressTriggeredPhotoIdRef = useRef<string | null>(null);
  const folderRequestIdRef = useRef(0);
  const downloadAlertTimerRef = useRef<number | null>(null);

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
      if (selectionTimerRef.current) {
        window.clearTimeout(selectionTimerRef.current);
      }
    };
  }, []);

  const loadDriveFolderContent = useCallback(async (folderId: string) => {
    const requestId = ++folderRequestIdRef.current;
    setMultiSelectMode(false);
    setSelectedPhotoIds([]);
    setSelectedPhoto(null);
    setSelectedVideo(null);
    setScanResult(null);
    setIsScanMode(false);
    setDraftFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
    setCurrentFolderId(folderId);
    setIsLoading(true);
    setDriveError(null);

    const result = await fetchDriveFolderItems(folderId);
    if (requestId !== folderRequestIdRef.current) return;
    setDriveFolders(result.folders);
    setDrivePhotos(result.photos);
    setDriveVideos(result.videos);
    setDriveError(result.error);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    if (!initialRootFolderId) return;

    const requestId = ++folderRequestIdRef.current;

    fetchDriveFolderItems(initialRootFolderId).then((result) => {
      if (requestId !== folderRequestIdRef.current) return;
      const split = splitSessionRoot(result.folders, result.photos.length);
      setRootSplit({ videoFolder: split.videoFolder, mode: split.mode });
      if (split.mode === "videos" && split.videoFolder) {
        // Sesi yang isinya hanya video: langsung tampilkan video.
        const video = split.videoFolder;
        setFolderStack([{ id: video.id, name: video.name }]);
        loadDriveFolderContent(video.id);
        return;
      }
      setDriveFolders(result.folders);
      setDrivePhotos(result.photos);
      setDriveVideos(result.videos);
      setDriveError(result.error);
      setIsLoading(false);
    });

    return () => {
      folderRequestIdRef.current += 1;
    };
  }, [initialRootFolderId, loadDriveFolderContent]);

  useEffect(() => {
    const client = supabase;
    if (!client) return;

    let isMounted = true;

    async function fetchPhotoMetadata() {
      try {
        const allRows: PhotoMetadata[] = [];
        const pageSize = 1000;

        for (let from = 0; ; from += pageSize) {
          const { data, error } = await client!
            .from("photos")
            .select(BROWSER_PHOTO_COLUMNS)
            .eq("session_id", session.id)
            .range(from, from + pageSize - 1)
            .order("id", { ascending: true });

          if (error) throw error;

          const rows = (data || []) as PhotoMetadata[];
          allRows.push(...rows);

          if (rows.length < pageSize) break;
        }

        if (isMounted) setPhotoMetadata(allRows);
      } catch (err) {
        console.error("Gagal memuat metadata foto sesi:", err);
        if (isMounted) setPhotoMetadata([]);
      } finally {
        if (isMounted) setIsLoadingMetadata(false);
      }
    }

    fetchPhotoMetadata();

    return () => {
      isMounted = false;
    };
  }, [session.id]);

  // Plat dicocokkan di server: browser tidak menerima teks plat, hanya foto yang cocok.
  const activePlateKey = plateQueryKey(
    isScanMode && scanResult ? scanResult.plate_number || "" : appliedFilters.plateNumber,
  );
  const [plateState, setPlateState] = useState<{
    key: string;
    rows: PhotoMetadata[];
    error: string | null;
  }>({ key: "", rows: [], error: null });
  const [plateRetry, setPlateRetry] = useState(0);

  useEffect(() => {
    if (!activePlateKey) return;
    const controller = new AbortController();
    // Plat diketik huruf demi huruf: tunggu sebentar sebelum bertanya ke server.
    const timer = window.setTimeout(() => {
      fetchPlateMatches(activePlateKey, { sessionIds: [session.id] }, controller.signal)
        .then((rows) => setPlateState({ key: activePlateKey, rows, error: null }))
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setPlateState({
            key: activePlateKey,
            rows: [],
            error:
              error instanceof Error
                ? error.message
                : "Pencarian plat sedang bermasalah. Coba lagi sebentar.",
          });
        });
    }, 350);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activePlateKey, session.id, plateRetry]);

  const plateStatus: "idle" | "loading" | "ready" | "error" = !activePlateKey
    ? "idle"
    : plateState.key !== activePlateKey
      ? "loading"
      : plateState.error
        ? "error"
        : "ready";

  function retryPlateSearch() {
    setPlateState({ key: "", rows: [], error: null });
    setPlateRetry((count) => count + 1);
  }

  const searchMetadata = useMemo(
    () =>
      activePlateKey && plateStatus === "ready"
        ? attachPlateMatches(photoMetadata, plateState.rows, activePlateKey)
        : photoMetadata,
    [photoMetadata, activePlateKey, plateStatus, plateState.rows],
  );

  const metadataByDriveId = useMemo(
    () => new Map(searchMetadata.map((photo) => [photo.drive_file_id, photo])),
    [searchMetadata],
  );

  const uniqueFilterOptions = useMemo(() => {
    return {
      bikeModels: collectUniqueFilterOptions(
        photoMetadata.map((photo) => photo.bike_model),
      ),
      bikeColors: collectUniqueFilterOptions(
        photoMetadata.map((photo) => photo.bike_color),
      ),
      jacketColors: collectUniqueFilterOptions(
        photoMetadata.map((photo) => photo.jacket_color),
      ),
    };
  }, [photoMetadata]);

  const activeFilterCount = Object.values(appliedFilters).filter((value) =>
    value.trim(),
  ).length;

  const isFilteringOrScanning =
    activeFilterCount > 0 || (isScanMode && Boolean(scanResult));

  const scanRankedEntries = useMemo(() => {
    if (!isScanMode || !scanResult) return [];
    return rankPhotosByScan(
      drivePhotos,
      searchMetadata,
      scanResult,
      {
        exifTimeFrom: appliedFilters.exifTimeFrom,
        exifTimeTo: appliedFilters.exifTimeTo,
      },
      metadataByDriveId,
    );
  }, [
    isScanMode,
    scanResult,
    drivePhotos,
    searchMetadata,
    appliedFilters.exifTimeFrom,
    appliedFilters.exifTimeTo,
    metadataByDriveId,
  ]);

  const scanMatchPercentById = useMemo(
    () =>
      new Map(
        scanRankedEntries.map((entry) => [entry.photo.id, entry.matchPercent]),
      ),
    [scanRankedEntries],
  );

  const displayedPhotos = useMemo(() => {
    if (isScanMode && scanResult) {
      return scanRankedEntries.map((entry) => entry.photo);
    }
    if (activeFilterCount === 0) return drivePhotos;
    return filterAndRankPhotos(
      drivePhotos,
      searchMetadata,
      appliedFilters,
      metadataByDriveId,
    );
  }, [
    isScanMode,
    scanResult,
    scanRankedEntries,
    drivePhotos,
    searchMetadata,
    metadataByDriveId,
    appliedFilters,
    activeFilterCount,
  ]);

  const selectedPhotoIndex = useMemo(() => {
    if (!selectedPhoto) return -1;
    return displayedPhotos.findIndex((item) => item.id === selectedPhoto.id);
  }, [selectedPhoto, displayedPhotos]);

  const selectedPhotoMetadata = useMemo(() => {
    if (!selectedPhoto) return null;
    return metadataByDriveId.get(selectedPhoto.id) ?? null;
  }, [selectedPhoto, metadataByDriveId]);

  // Menutup pratinjau juga menghapus ?foto= dari alamat, supaya foto tidak terbuka lagi saat dimuat ulang.
  const closePreview = useCallback(() => {
    setSelectedPhoto(null);
    if (typeof window !== "undefined" && photoIdFromSearch(window.location.search)) {
      const url = new URL(window.location.href);
      url.searchParams.delete("foto");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  // Tautan "Tandai teman" (/session/12?foto=<id>): langsung buka foto itu.
  useEffect(() => {
    const photoId = photoIdFromSearch(window.location.search);
    if (!photoId) return;
    let cancelled = false;
    fetch(`/api/drive-files?fileId=${encodeURIComponent(photoId)}`)
      .then(async (response) => {
        const json = (await response.json().catch(() => ({}))) as { file?: DriveItem; error?: string };
        if (cancelled) return;
        if (response.ok && json.file) {
          setSelectedPhoto(json.file);
        } else {
          setDownloadAlert({ type: "error", message: json.error || "Foto dari tautan ini tidak ditemukan." });
          scheduleClearDownloadAlert(5000);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setDownloadAlert({ type: "error", message: "Foto dari tautan ini belum bisa dibuka. Cek koneksi internet." });
        scheduleClearDownloadAlert(5000);
      });
    return () => {
      cancelled = true;
    };
  }, [scheduleClearDownloadAlert]);

  // Notifikasi "Kabari saya" diketuk (/session/12?kabar=<id>): isi pencarian dengan ciri motor
  // yang didaftarkan di perangkat ini. Dijalankan setelah halaman siap.
  useEffect(() => {
    const alertId = new URLSearchParams(window.location.search).get("kabar");
    if (!alertId) return;
    const timer = window.setTimeout(() => {
      const saved = findLocalAlert(alertId);
      const url = new URL(window.location.href);
      url.searchParams.delete("kabar");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      if (!saved) return;
      const filters: PhotoFilters = {
        ...EMPTY_FILTERS,
        plateNumber: saved.plate || "",
        bikeModel: saved.bikeModel || "",
        bikeColor: saved.bikeColor || "",
        jacketColor: saved.jacketColor || "",
      };
      if (!Object.values(filters).some((value) => value.trim())) return;
      setSearchMode("manual");
      setIsScanMode(false);
      setScanResult(null);
      setDraftFilters(filters);
      setAppliedFilters(filters);
      setIsSearchOpen(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Bilah cari di atas layar muncul setelah bagian cari tergulir di balik bilah judul (64px).
  // Dicek dari posisi penanda setiap kali halaman digulir (sekali per frame), jadi tidak
  // terlewat walaupun guliran melompat jauh.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const node = searchEndRef.current;
      if (!node) return;
      // Sudah sampai bagian bawah halaman (teks sesi & footer): bilah cari tidak perlu lagi.
      const endTop = pageEndRef.current?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY;
      const past = node.getBoundingClientRect().top < 64 && endTop > 160;
      setPastSearch(past);
      if (!past) setTopSearchOpen(false);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // Isian di bilah atas terbuka: halaman di belakangnya tidak ikut tergulir, Escape menutup.
  // Yang dikunci <html>, bukan <body>: mengunci body membuat bilah judul HP (sticky) lepas.
  useEffect(() => {
    if (!topSearchOpen) return;
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTopSearchOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      root.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [topSearchOpen]);

  const goToPreviousPhoto = useCallback(() => {
    if (selectedPhotoIndex <= 0) return;
    setSelectedPhoto(displayedPhotos[selectedPhotoIndex - 1]);
  }, [selectedPhotoIndex, displayedPhotos]);

  const goToNextPhoto = useCallback(() => {
    if (
      selectedPhotoIndex < 0 ||
      selectedPhotoIndex >= displayedPhotos.length - 1
    ) {
      return;
    }
    setSelectedPhoto(displayedPhotos[selectedPhotoIndex + 1]);
  }, [selectedPhotoIndex, displayedPhotos]);

  useEffect(() => {
    if (!selectedPhoto) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closePreview();
      } else if (event.key === "ArrowLeft") {
        goToPreviousPhoto();
      } else if (event.key === "ArrowRight") {
        goToNextPhoto();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedPhoto, goToPreviousPhoto, goToNextPhoto, closePreview]);

  function handleScanComplete(result: ScannedVehicleJson) {
    setSelectedPhotoIds([]);
    setScanResult(result);
    setIsScanMode(true);

    const nextFilters: PhotoFilters = {
      plateNumber: result.plate_number || "",
      bikeModel: resolveCanonicalSelectValue(
        uniqueFilterOptions.bikeModels,
        result.bike_model,
      ),
      bikeColor: resolveCanonicalSelectValue(
        uniqueFilterOptions.bikeColors,
        result.bike_color,
      ),
      jacketColor: resolveCanonicalSelectValue(
        uniqueFilterOptions.jacketColors,
        result.jacket_color,
      ),
      exifTimeFrom: draftFilters.exifTimeFrom,
      exifTimeTo: draftFilters.exifTimeTo,
    };

    setDraftFilters(nextFilters);
    setAppliedFilters(nextFilters);
  }

  function handleClearScan() {
    setScanResult(null);
    setIsScanMode(false);
    handleResetFilters();
  }

  function handleApplySearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setSelectedPhotoIds([]);
    setIsScanMode(false);
    setAppliedFilters({ ...draftFilters });
    trackEvent("cari_foto", {
      plat: Boolean(draftFilters.plateNumber),
      model: Boolean(draftFilters.bikeModel),
      warna_motor: Boolean(draftFilters.bikeColor),
      warna_jaket: Boolean(draftFilters.jacketColor),
      jam: Boolean(draftFilters.exifTimeFrom || draftFilters.exifTimeTo),
    });
  }

  function handleResetFilters() {
    setScanResult(null);
    setIsScanMode(false);
    setDraftFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
    setSelectedPhotoIds([]);
  }

  async function handleDownloadPhoto(fileId: string) {
    if (downloadingSingleId) return;

    const photo =
      displayedPhotos.find((item) => item.id === fileId) ||
      (selectedPhoto?.id === fileId ? selectedPhoto : null);

    if (!photo) return;

    try {
      if (downloadAlertTimerRef.current) {
        window.clearTimeout(downloadAlertTimerRef.current);
        downloadAlertTimerRef.current = null;
      }

      setDownloadingSingleId(fileId);
      setDownloadAlert({
        type: "loading",
        message: `Sedang mengunduh ${photo.name || "foto HD"}... Mohon tunggu sebentar.`,
      });

      const outcome = await downloadPhotoCrossPlatform(photo, {
        allowShareSheet: true,
      });

      if (outcome.status === "cancelled") {
        setDownloadAlert(null);
        return;
      }

      if (outcome.status === "inapp-fallback") {
        setDownloadAlert(null);
        setInAppFallback({
          name: photo.name || "photo.jpg",
          inlineUrl: outcome.inlineUrl,
          downloadUrl: outcome.downloadUrl,
        });
        return;
      }

      setDownloadAlert({
        type: "success",
        message:
          outcome.status === "shared"
            ? `Silakan pilih "Simpan Gambar" di menu bagikan untuk ${photo.name || "foto HD"}!`
            : `Berhasil mengunduh ${photo.name || "foto HD"}!`,
      });
      scheduleClearDownloadAlert(3000);
    } catch (error) {
      console.error(error);
      setDownloadAlert({
        type: "error",
        message: "Gagal mengunduh foto. Silakan coba kembali.",
      });
      scheduleClearDownloadAlert(4000);
    } finally {
      setDownloadingSingleId(null);
    }
  }

  async function handleDownloadSelectedPhotos() {
    if (!selectedPhotoIds.length || downloadProgress.active) return;

    const queue = displayedPhotos.filter((photo) =>
      selectedPhotoIds.includes(photo.id),
    );

    if (!queue.length) return;

    if (queue.length === 1) {
      await handleDownloadPhoto(queue[0].id);
      return;
    }

    const inApp = detectInAppBrowser(
      typeof navigator !== "undefined" ? navigator.userAgent : "",
    );
    if (inApp.isInApp) {
      setDownloadAlert({
        type: "error",
        message: `Browser ${inApp.appName || "Instagram"} membatasi unduh banyak foto sekaligus. Buka di ${inApp.isAndroid ? "Chrome" : "Safari"} lewat panduan di atas, atau unduh satu per satu.`,
      });
      scheduleClearDownloadAlert(6000);
      return;
    }

    if (downloadAlertTimerRef.current) {
      window.clearTimeout(downloadAlertTimerRef.current);
      downloadAlertTimerRef.current = null;
    }

    setDownloadProgress({
      current: 0,
      total: queue.length,
      active: true,
      failed: 0,
    });

    setDownloadAlert({
      type: "loading",
      message: `Sedang mengunduh 1 dari ${queue.length} foto... Mohon jangan tutup halaman.`,
    });

    let failed = 0;

    for (let index = 0; index < queue.length; index += 1) {
      const photo = queue[index];

      setDownloadAlert({
        type: "loading",
        message: `Sedang mengunduh ${index + 1} dari ${queue.length} foto (${photo.name})...`,
      });

      try {
        await downloadPhotoCrossPlatform(photo, { allowShareSheet: false });
        setDownloadProgress((prev) => ({
          ...prev,
          current: index + 1,
        }));
      } catch (error) {
        console.error(error);
        failed += 1;
        setDownloadProgress((prev) => ({
          ...prev,
          failed,
          current: index + 1,
        }));
      }
    }

    setDownloadProgress((prev) => ({
      ...prev,
      active: false,
      current: prev.total,
    }));

    if (failed === 0) {
      setDownloadAlert({
        type: "success",
        message: `Selesai! ${queue.length} foto berhasil diunduh.`,
      });
    } else {
      setDownloadAlert({
        type: "error",
        message: `Selesai mengunduh, namun ${failed} dari ${queue.length} foto gagal.`,
      });
    }

    scheduleClearDownloadAlert(4000);
  }

  function openWhatsAppChat(photos: DriveItem[], videos: DriveItem[] = []) {
    const whatsappNumber = normalizeWhatsAppNumber(session.whatsapp_number);

    if (!whatsappNumber) {
      setDialogState({
        open: true,
        title: "Nomor WhatsApp Belum Tersedia",
        description: "Fotografer sesi ini belum mencantumkan nomor WhatsApp.",
        confirmLabel: "Tutup",
        hideCancel: true,
      });
      return;
    }

    if (!photos.length && !videos.length) return;

    const message = buildWhatsAppMessage({
      sessionLocation: session.location,
      sessionDate: session.session_date,
      instagramLink: session.instagram_link,
      currentSubfolder: orderHourLabel(photos),
      photos: photos.map((photo) => ({
        id: photo.id,
        webViewLink: photo.webViewLink,
        name: photo.name,
      })),
      videos: videos.map((video) => ({ id: video.id, name: video.name })),
    });

    const url = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
    const what = [
      photos.length ? `${photos.length} foto` : "",
      videos.length ? `${videos.length} video` : "",
    ]
      .filter(Boolean)
      .join(" dan ");
    const who = studioHandle ? `@${studioHandle}` : "fotografer";
    const when = formatSessionShortDate(session.session_date);
    setDialogState({
      open: true,
      title: `Pesan ${what} dari ${who}?`,
      description: `WhatsApp ${who} akan terbuka dengan pesan berisi ${what} dari sesi ${session.location}${
        when ? `, ${when}` : ""
      }. Pesan baru terkirim setelah kamu menekan kirim di WhatsApp.`,
      confirmLabel: "Buka WhatsApp",
      confirmVariant: "whatsapp",
      pendingUrl: url,
    });
  }

  function clearSelectionTimer() {
    if (selectionTimerRef.current) {
      window.clearTimeout(selectionTimerRef.current);
      selectionTimerRef.current = null;
    }
  }

  function togglePhotoSelection(photo: DriveItem) {
    setMultiSelectMode(true);
    setSelectedPhotoIds((prev) => {
      if (prev.includes(photo.id)) {
        return prev.filter((id) => id !== photo.id);
      }
      return [...prev, photo.id];
    });
  }

  function toggleSelectAll() {
    if (displayedPhotos.length === 0 && driveVideos.length === 0) return;

    const allIds = [...displayedPhotos, ...driveVideos].map((item) => item.id);
    const allSelected =
      allIds.length > 0 && allIds.every((id) => selectedPhotoIds.includes(id));

    if (allSelected) {
      setSelectedPhotoIds([]);
    } else {
      setSelectedPhotoIds(allIds);
    }
  }

  function handlePhotoPointerDown(
    event: React.PointerEvent<HTMLElement>,
    photo: DriveItem,
  ) {
    if (event.pointerType === "mouse" && event.button !== 0) return;

    clearSelectionTimer();
    longPressTriggeredPhotoIdRef.current = null;
    selectionTimerRef.current = window.setTimeout(() => {
      longPressTriggeredPhotoIdRef.current = photo.id;
      togglePhotoSelection(photo);
    }, 800);
  }

  function handlePhotoPointerEnd() {
    clearSelectionTimer();
  }

  function handleOpenFolder(folder: DriveItem) {
    if (folderStack.length === tabRootDepth) setHourFolders(visibleFolders);
    setFolderStack((prev) => [...prev, { id: folder.id, name: folder.name }]);
    loadDriveFolderContent(folder.id);
  }

  /** Minta konfirmasi bila pindah tab/jam akan melepas pilihan yang sudah dibuat. */
  function confirmLeavingSelection(
    target: string,
    stayLabel: string,
    goLabel: string,
    go: () => void,
  ) {
    const count = selectedPhotoIds.length;
    if (count === 0) {
      go();
      return;
    }
    const photosCount = selectedPhotos.length;
    const videosCount = selectedVideos.length;
    const what = [
      photosCount ? `${photosCount} foto` : "",
      videosCount ? `${videosCount} video` : "",
    ]
      .filter(Boolean)
      .join(" dan ") || `${count} pilihan`;
    setDialogState({
      open: true,
      title: `Pindah ke ${target}?`,
      description: `${what} yang kamu pilih akan dilepas.`,
      confirmLabel: goLabel,
      cancelLabel: stayLabel,
      confirmVariant: "primary",
      action: go,
    });
  }

  function switchHour(folder: DriveItem) {
    setHourPickerOpen(false);
    const current = folderStack[tabRootDepth];
    if (current?.id === folder.id) return;
    confirmLeavingSelection(`jam ${folder.name}`, "Tetap di sini", "Pindah", () => {
      setFolderStack((prev) => [
        ...prev.slice(0, tabRootDepth),
        { id: folder.id, name: folder.name },
      ]);
      loadDriveFolderContent(folder.id);
    });
  }

  function backToHourList() {
    setHourPickerOpen(false);
    const targetId =
      tabRootDepth === 0 ? initialRootFolderId : folderStack[0]?.id ?? null;
    if (!targetId) return;
    confirmLeavingSelection("daftar jam", "Tetap di sini", "Pindah", () => {
      setFolderStack((prev) => prev.slice(0, tabRootDepth));
      loadDriveFolderContent(targetId);
    });
  }

  function handleBackFolder() {
    if (folderStack.length === 0) {
      router.push("/");
    } else {
      const newStack = [...folderStack];
      newStack.pop();
      if (newStack.length === 0 && rootSplit.mode === "videos") {
        router.push("/");
        return;
      }
      setFolderStack(newStack);

      const targetFolderId =
        newStack.length > 0
          ? newStack[newStack.length - 1].id
          : extractFolderId(session.drive_folder_id);

      if (targetFolderId) {
        loadDriveFolderContent(targetFolderId);
      }
    }
  }

  const videoRootId = rootSplit.videoFolder?.id ?? null;
  const inVideoTab = videoRootId !== null && folderStack[0]?.id === videoRootId;
  const showMediaTabs = rootSplit.mode === "both";
  // Kedalaman akar tab: 0 = folder utama sesi (Foto), 1 = folder "Video".
  const tabRootDepth = inVideoTab ? 1 : 0;
  // Folder utama sesi "foto + video": folder Video tidak ikut daftar jam foto.
  const visibleFolders =
    showMediaTabs && folderStack.length === 0 && videoRootId
      ? driveFolders.filter((folder) => folder.id !== videoRootId)
      : driveFolders;

  /** Waktu EXIF satu foto: dari data AI bila ada, kalau tidak dari Google Drive. */
  function photoExifTime(photo: DriveItem): string | null {
    return metadataByDriveId.get(photo.id)?.exif_time || photo.imageMediaMetadata?.time || null;
  }

  /**
   * Jam EXIF di pesan pesanan: folder jam di jalur yang dibuka (juga saat foto ada di
   * subfolder "part 1" di dalam folder jam), atau jam EXIF foto yang dipesan.
   */
  function orderHourLabel(photos: DriveItem[]): string {
    return resolveOrderHourLabel({
      folderNames: folderStack.slice(tabRootDepth).map((folder) => folder.name),
      photoTimes: photos.map(photoExifTime),
    });
  }

  function openPhotoTab() {
    if (!inVideoTab || !initialRootFolderId) return;
    const rootId = initialRootFolderId;
    confirmLeavingSelection("Foto", "Tetap di Video", "Pindah ke Foto", () => {
      setHourFolders([]);
      setFolderStack([]);
      loadDriveFolderContent(rootId);
    });
  }

  function openVideoTab() {
    const video = rootSplit.videoFolder;
    if (inVideoTab || !video) return;
    confirmLeavingSelection("Video", "Tetap di Foto", "Pindah ke Video", () => {
      setHourFolders([]);
      setFolderStack([{ id: video.id, name: video.name }]);
      loadDriveFolderContent(video.id);
    });
  }

  // Pencarian/filter AI (plat, motor, warna) hanya untuk foto.
  const hasSearchData = !inVideoTab && !isLoadingMetadata && photoMetadata.length > 0;
  const selectableItems = [...displayedPhotos, ...driveVideos];
  const isAllSelected =
    selectableItems.length > 0 &&
    selectableItems.every((item) => selectedPhotoIds.includes(item.id));
  const selectedPhotos = displayedPhotos.filter((photo) => selectedPhotoIds.includes(photo.id));
  const selectedVideos = driveVideos.filter((video) => selectedPhotoIds.includes(video.id));

  const atTabRoot = folderStack.length === tabRootDepth;
  const currentHour = folderStack[tabRootDepth] ?? null;
  const hourList = atTabRoot ? visibleFolders : hourFolders;
  const sessionDateShort = formatSessionShortDate(session.session_date);
  const ownerLabel = studioHandle ? `@${studioHandle}` : session.location;
  const criteriaSummary = scanResult
    ? describeCriteria(scanResult)
    : describeCriteria({
        plate_number: appliedFilters.plateNumber || null,
        bike_model: appliedFilters.bikeModel || null,
        bike_color: appliedFilters.bikeColor || null,
        jacket_color: appliedFilters.jacketColor || null,
      });
  const hasSelection = selectedPhotoIds.length > 0;
  // Pencarian plat terlalu umum: fotonya tetap ketemu, tapi server tidak mengirim nomor platnya.
  const plateTextHidden =
    plateStatus === "ready" &&
    displayedPhotos.some((photo) => {
      const meta = metadataByDriveId.get(photo.id);
      return Boolean(meta?.plate_match) && !meta?.plate_number;
    });
  const selectionLabel =
    [
      selectedPhotos.length ? `${selectedPhotos.length} foto` : "",
      selectedVideos.length ? `${selectedVideos.length} video` : "",
    ]
      .filter(Boolean)
      .join(" + ") + " dipilih";
  const orderLabel =
    selectedPhotos.length > 1 && selectedVideos.length === 0
      ? `Pesan ${selectedPhotos.length} foto`
      : "Pesan via WhatsApp";
  const canOrderWhatsApp = Boolean(normalizeWhatsAppNumber(session.whatsapp_number));
  const selectedPhotoClock = selectedPhoto ? formatExifClock(photoExifTime(selectedPhoto)) : "";

  function startSelectMode() {
    setMultiSelectMode(true);
    setSelectedPhotoIds([]);
  }

  function stopSelectMode() {
    setMultiSelectMode(false);
    setSelectedPhotoIds([]);
  }

  function openLiveChatFor(photos: DriveItem[]) {
    const signal = buildLiveChatSignalForPhotos(photos, {
      sessionId: session.id,
      sessionLocation: session.location,
      sessionDate: session.session_date,
      instagramLink: session.instagram_link,
      currentSubfolder: orderHourLabel(photos),
    });
    if (signal) setChatOpenSignal(signal);
  }

  const selectToggleButton = !multiSelectMode ? (
    <button
      type="button"
      onClick={startSelectMode}
      className="flex min-h-12 items-center gap-2.5 rounded-[10px] border-[1.5px] border-ink bg-white px-4 text-base font-bold text-ink transition-colors hover:bg-ink hover:text-white"
    >
      <SelectManyIcon className="h-6 w-6" />
      Pilih banyak
    </button>
  ) : (
    <button
      type="button"
      onClick={stopSelectMode}
      className="flex min-h-12 items-center gap-2 rounded-[10px] border-[1.5px] border-ink bg-ink px-4 text-base font-bold text-white"
    >
      <CloseIcon className="h-5 w-5" />
      Selesai memilih
    </button>
  );

  const hourPicker = !atTabRoot && hourList.length > 0 && currentHour && (
    <PickerField
      id="pilih-jam"
      variant="compact"
      icon={<ClockIcon className="h-6 w-6" />}
      label={inVideoTab ? "Jam video" : "Jam foto"}
      value={currentHour.name}
      placeholder={inVideoTab ? "Pilih jam video" : "Pilih jam foto"}
      open={hourPickerOpen}
      onOpenChange={setHourPickerOpen}
      className="w-full sm:w-auto sm:min-w-[240px]"
      popoverClassName="sm:left-auto sm:w-[300px]"
    >
      <ul className="space-y-0.5">
        <li>
          <button
            type="button"
            onClick={backToHourList}
            className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-base font-semibold text-muted hover:bg-paper hover:text-ink"
          >
            <ChevronLeftIcon className="h-5 w-5" />
            Semua jam
          </button>
        </li>
        {hourList.map((folder) => (
          <li key={folder.id}>
            <PickerOption
              selected={folder.id === currentHour.id}
              onSelect={() => switchHour(folder)}
            >
              {folder.name}
            </PickerOption>
          </li>
        ))}
      </ul>
    </PickerField>
  );

  function scrollToResults() {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.requestAnimationFrame(() =>
      resultsTopRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" }),
    );
  }

  // Cari dari bilah atas: tutup isian supaya hasilnya terlihat; bilahnya tetap ada.
  function submitTopSearch(e?: React.FormEvent) {
    handleApplySearch(e);
    setTopSearchOpen(false);
    scrollToResults();
  }

  function completeTopScan(result: ScannedVehicleJson) {
    handleScanComplete(result);
    setTopSearchOpen(false);
    scrollToResults();
  }

  /** Ubah ciri motor: di bilah atas kalau kotak cari sudah tergulir, kalau tidak di kotak cari. */
  function openSearchEditor() {
    if (pastSearch) {
      setTopSearchOpen(true);
      return;
    }
    setIsSearchOpen(true);
  }

  /** Isi pencarian (tab + isian). Dipakai di kotak cari dan di bilah atas, dengan id berbeda. */
  function renderSearchBody(prefix: string, fromTop: boolean) {
    return (
      <>
          <div className="mt-2">
            <MotorSearchTabs idPrefix={`${prefix}-motor`} mode={searchMode} onChange={setSearchMode} />
          </div>
          <div id={`${prefix}-motor-panel`} role="tabpanel" className="pt-5">
            {searchMode === "scan" ? (
              <VehicleScanPanel
                idPrefix={`${prefix}-scan`}
                scanResult={scanResult}
                matchedCount={displayedPhotos.length}
                onScanComplete={fromTop ? completeTopScan : handleScanComplete}
                onClearScan={handleClearScan}
              />
            ) : (
              <form onSubmit={fromTop ? submitTopSearch : handleApplySearch} className="space-y-5">
                <div>
                  <h3 className="text-[1.6rem] font-extrabold leading-tight tracking-tight text-ink">
                    Ciri motor kamu
                  </h3>
                  <p className="mt-1 text-base text-muted">
                    Isi yang kamu ingat saja. Dicari di sesi ini saja.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`${prefix}-plat`} className="block text-[15px] font-bold text-ink">
                      Plat nomor
                    </label>
                    <input
                      id={`${prefix}-plat`}
                      value={draftFilters.plateNumber}
                      onChange={(event) => {
                        const plateNumber = event.target.value;
                        setIsScanMode(false);
                        setDraftFilters((prev) => ({ ...prev, plateNumber }));
                        setAppliedFilters((prev) => ({ ...prev, plateNumber }));
                        setSelectedPhotoIds([]);
                      }}
                      placeholder="Misalnya D 5421 atau 437"
                      autoCapitalize="characters"
                      className="mt-1.5 min-h-12 w-full rounded-[10px] border-[1.5px] border-ink/80 bg-white px-3.5 text-base font-semibold text-ink placeholder:font-medium placeholder:text-muted"
                    />
                  </div>
                  {(
                    [
                      ["bikeModel", "Model motor", "Semua model", uniqueFilterOptions.bikeModels],
                      ["bikeColor", "Warna motor", "Semua warna", uniqueFilterOptions.bikeColors],
                      ["jacketColor", "Warna jaket", "Semua warna", uniqueFilterOptions.jacketColors],
                    ] as const
                  ).map(([key, label, emptyLabel, options]) => {
                    const swatch = key === "bikeModel" ? null : colorSwatch(draftFilters[key]);
                    return (
                      <div key={key}>
                        <label htmlFor={`${prefix}-${key}`} className="block text-[15px] font-bold text-ink">
                          {label}
                        </label>
                        <div className="relative mt-1.5">
                          {swatch && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute left-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-md border border-field"
                              style={{ backgroundColor: swatch }}
                            />
                          )}
                          <select
                            id={`${prefix}-${key}`}
                            value={draftFilters[key]}
                            onChange={(event) =>
                              setDraftFilters((prev) => ({ ...prev, [key]: event.target.value }))
                            }
                            className={`${FIELD_SELECT} ${swatch ? "pl-12" : ""}`}
                          >
                            <option value="">{emptyLabel}</option>
                            {withActiveSelectOption(options, draftFilters[key]).map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                          <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink" />
                        </div>
                      </div>
                    );
                  })}
                  <div>
                    <label htmlFor={`${prefix}-jam-dari`} className="block text-[15px] font-bold text-ink">
                      Jam foto dari
                    </label>
                    <input
                      id={`${prefix}-jam-dari`}
                      type="time"
                      value={draftFilters.exifTimeFrom}
                      onChange={(event) =>
                        setDraftFilters((prev) => ({ ...prev, exifTimeFrom: event.target.value }))
                      }
                      className="mt-1.5 min-h-12 w-full rounded-[10px] border-[1.5px] border-ink/80 bg-white px-3.5 text-base font-semibold text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor={`${prefix}-jam-sampai`} className="block text-[15px] font-bold text-ink">
                      Sampai jam
                    </label>
                    <input
                      id={`${prefix}-jam-sampai`}
                      type="time"
                      value={draftFilters.exifTimeTo}
                      onChange={(event) =>
                        setDraftFilters((prev) => ({ ...prev, exifTimeTo: event.target.value }))
                      }
                      className="mt-1.5 min-h-12 w-full rounded-[10px] border-[1.5px] border-ink/80 bg-white px-3.5 text-base font-semibold text-ink"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="submit"
                    className="flex min-h-14 flex-1 items-center justify-center rounded-[10px] bg-accent px-5 text-lg font-bold text-ink transition-colors hover:bg-accent-strong"
                  >
                    Cari foto
                  </button>
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="min-h-12 rounded-[10px] px-4 text-base font-bold text-muted underline decoration-2 underline-offset-4 hover:text-ink"
                  >
                    Kosongkan isian
                  </button>
                </div>
              </form>
            )}
          </div>
      </>
    );
  }

  const searchPanel = hasSearchData && isSearchOpen && (
    <MotorSearchCard className="ui-rise mt-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold tracking-tight text-ink">Cari motor saya</h2>
        <button
          type="button"
          onClick={() => setIsSearchOpen(false)}
          aria-label="Sembunyikan pencarian motor"
          className="flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-paper"
        >
          <CloseIcon className="h-6 w-6" />
        </button>
      </div>
      <MotorSearchScope
        title={session.location}
        subtitle={[ownerLabel !== session.location ? ownerLabel : "", sessionDateShort]
          .filter(Boolean)
          .join(" · ")}
      />
      {renderSearchBody("sesi", false)}
      <div className="mt-5 border-t border-line pt-4">
        <button
          type="button"
          onClick={() => setAlertOpen(true)}
          className="flex min-h-11 items-center gap-2 rounded-md text-[15px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
        >
          <BellIcon className="h-5 w-5" />
          Belum ketemu? Kabari saya kalau ada foto baru
        </button>
      </div>
    </MotorSearchCard>
  );

  return (
    <div className={`min-h-screen w-full bg-paper text-ink ${hasSelection ? "pb-44 md:pb-32" : "pb-24"}`}>
      <StatusToast alert={downloadAlert} onClose={() => setDownloadAlert(null)} />

      {/* Bilah atas HP: kembali, judul sesi, Pilih / Batal */}
      <div className="sticky top-0 z-40 border-b border-line bg-paper/95 backdrop-blur-md md:hidden">
        <div className="flex h-14 items-center gap-1 px-1.5">
          <button
            type="button"
            onClick={handleBackFolder}
            aria-label={folderStack.length > tabRootDepth ? "Kembali ke daftar jam" : "Kembali"}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-ink/5"
          >
            <ChevronLeftIcon className="h-7 w-7" />
          </button>
          <p className="min-w-0 flex-1 truncate text-center text-lg font-bold text-ink">
            Sesi {session.location}
          </p>
          <button
            type="button"
            onClick={multiSelectMode ? stopSelectMode : startSelectMode}
            className="min-h-11 shrink-0 rounded-md px-3 text-base font-bold text-ink"
          >
            {multiSelectMode ? "Batal" : "Pilih"}
          </button>
        </div>
      </div>

      {/* Bilah cari di atas layar: tidak perlu menggulir ke atas lagi untuk mengubah pencarian. */}
      {hasSearchData && pastSearch && (
        <div className={`fixed inset-x-0 top-14 md:top-0 ${topSearchOpen ? "z-[46]" : "z-30"}`}>
          {topSearchOpen && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Tutup isian pencarian"
              onClick={() => setTopSearchOpen(false)}
              className="fixed inset-0 cursor-default bg-ink/40"
            />
          )}
          <div className="relative border-b border-line bg-white/95 shadow-[0_6px_20px_rgba(8,30,54,0.08)] backdrop-blur-md">
            <div className="mx-auto flex h-14 w-full max-w-[1400px] items-center gap-2 px-4 sm:px-[5%]">
              <ScanIcon className="h-6 w-6 shrink-0 text-ink" />
              <p className="min-w-0 flex-1 truncate text-[15px] text-ink">
                {isFilteringOrScanning ? (
                  <>
                    <span className="font-extrabold">{criteriaSummary || "Hasil pencarian"}</span>
                    <span className="text-muted">
                      {plateStatus === "loading" ? " · mencocokkan…" : ` · ${displayedPhotos.length} foto`}
                    </span>
                  </>
                ) : (
                  <span className="font-bold">Cari motor saya</span>
                )}
              </p>
              {isFilteringOrScanning && !topSearchOpen && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="min-h-11 shrink-0 rounded-md px-2 text-[15px] font-bold text-muted underline decoration-2 underline-offset-4 hover:text-ink"
                >
                  Hapus
                </button>
              )}
              <button
                type="button"
                aria-expanded={topSearchOpen}
                aria-controls="atas-cari"
                onClick={() => setTopSearchOpen((open) => !open)}
                className="min-h-11 shrink-0 rounded-[10px] bg-accent px-4 text-base font-bold text-ink transition-colors hover:bg-accent-strong"
              >
                {topSearchOpen ? "Tutup" : isFilteringOrScanning ? "Ubah" : "Cari"}
              </button>
            </div>
          </div>
          {topSearchOpen && (
            <div
              id="atas-cari"
              className="relative max-h-[calc(100dvh-7rem)] overflow-y-auto overscroll-contain border-b border-line bg-white shadow-[0_18px_40px_rgba(8,30,54,0.18)] md:max-h-[calc(100dvh-3.5rem)]"
            >
              <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-2 sm:px-6 md:pb-8">{renderSearchBody("atas", true)}</div>
            </div>
          )}
        </div>
      )}

      <div className="mx-auto w-full max-w-[1400px] px-4 sm:px-[5%]">
        <div className="flex items-start justify-between gap-4 pt-5 md:pt-8">
          <div className="min-w-0 flex-1">{header}</div>
          <div className="hidden shrink-0 pt-10 md:block">{selectToggleButton}</div>
        </div>

        {hasSearchData && !isSearchOpen && (
          <button
            type="button"
            onClick={() => setIsSearchOpen(true)}
            aria-expanded={false}
            className="mt-5 flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] border-[1.5px] border-ink bg-white px-6 text-lg font-bold text-ink transition-colors hover:bg-ink hover:text-white md:w-auto"
          >
            <ScanIcon className="h-7 w-7" />
            Cari motor saya
          </button>
        )}

        {/* Sesi tanpa tanda AI: tetap bisa minta dikabari foto baru di spot ini. */}
        {!hasSearchData && !isLoadingMetadata && !inVideoTab && (
          <button
            type="button"
            onClick={() => setAlertOpen(true)}
            className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-base font-bold text-ink transition-colors hover:bg-paper md:w-auto"
          >
            <BellIcon className="h-5 w-5" />
            Kabari saya kalau ada foto baru di {session.location}
          </button>
        )}

        <div className="mt-4">
          <InAppBrowserBanner />
        </div>

        {searchPanel}

        {/* Ringkasan saat pencarian motor aktif */}
        {hasSearchData && isFilteringOrScanning && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent-soft px-4 py-3">
            <p className="min-w-0 text-[15px] text-ink">
              <span className="font-extrabold">Hasil pencarian</span>
              {criteriaSummary ? ` · ${criteriaSummary}` : ""}
              <span className="block text-sm text-muted sm:inline">
                {plateStatus === "loading"
                  ? " · mencocokkan plat nomor…"
                  : isScanMode && scanResult
                  ? ` · ${displayedPhotos.length} foto cocok, paling mirip di atas`
                  : drivePhotos.length > 0
                    ? ` · ${displayedPhotos.length} dari ${drivePhotos.length} foto di jam ini`
                    : ` · ${displayedPhotos.length} foto di seluruh sesi ini`}
              </span>
              {plateTextHidden && (
                <span className="block text-sm text-muted">Ketik plat lebih lengkap untuk melihat nomor platnya.</span>
              )}
            </p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={openSearchEditor}
                className="min-h-11 rounded-md px-2 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4"
              >
                Ubah ciri motor
              </button>
              <button
                type="button"
                onClick={handleResetFilters}
                className="min-h-11 rounded-md px-2 text-[15px] font-bold text-muted underline decoration-2 underline-offset-4 hover:text-ink"
              >
                Hapus
              </button>
            </div>
          </div>
        )}

        {/* Penanda akhir bagian cari: setelah tergulir ke atas, bilah cari muncul di atas layar. */}
        <div ref={searchEndRef} aria-hidden="true" className="h-px" />

        {downloadProgress.total > 0 && (
          <div className="mt-6 rounded-2xl border border-line bg-white p-4" role="status">
            <div className="mb-2 flex items-center justify-between gap-2 text-[15px]">
              <span className="font-bold text-ink">
                {downloadProgress.active ? "Mengunduh foto…" : "Unduhan selesai"}
              </span>
              <span className="font-bold text-ink">
                {downloadProgress.current}/{downloadProgress.total}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-ink transition-all duration-300"
                style={{
                  width: `${
                    downloadProgress.total > 0
                      ? (downloadProgress.current / downloadProgress.total) * 100
                      : 0
                  }%`,
                }}
              />
            </div>
            {downloadProgress.failed > 0 && (
              <p className="mt-2 text-sm font-medium text-danger">
                {downloadProgress.failed} foto gagal diunduh.
              </p>
            )}
          </div>
        )}

        {/* Tab Foto / Video + pemilih jam */}
        <div ref={resultsTopRef} className="scroll-mt-32 md:scroll-mt-20" />
        <div className="mt-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b border-line">
          {showMediaTabs ? (
            <div role="tablist" aria-label="Jenis media" className="flex gap-2 sm:gap-6">
              {(
                [
                  ["photo", "Foto", CameraIcon, !inVideoTab, openPhotoTab],
                  ["video", "Video", VideoIcon, inVideoTab, openVideoTab],
                ] as const
              ).map(([key, label, Icon, active, onClick]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={onClick}
                  className={`relative flex min-h-14 items-center gap-2.5 px-3 text-xl transition-colors sm:px-4 ${
                    active ? "font-extrabold text-ink" : "font-semibold text-muted hover:text-ink"
                  }`}
                >
                  <Icon className="h-7 w-7" />
                  {label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-px h-1 rounded-full bg-ink" />
                  )}
                </button>
              ))}
            </div>
          ) : (
            <h2 className="flex min-h-14 items-center gap-2.5 text-xl font-extrabold text-ink">
              {inVideoTab ? <VideoIcon className="h-7 w-7" /> : <CameraIcon className="h-7 w-7" />}
              {inVideoTab ? "Video" : "Foto"}
            </h2>
          )}
          {!inVideoTab && (hourPicker || (multiSelectMode && displayedPhotos.length > 0)) && (
            <div className="mb-3 flex w-full items-center gap-3 sm:w-auto">
              {hourPicker}
              {multiSelectMode && selectableItems.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="min-h-12 shrink-0 rounded-md px-2 text-base font-bold text-ink underline decoration-2 underline-offset-4"
                >
                  {isAllSelected ? "Batal semua" : "Pilih semua"}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Isi tab */}
        {isLoading ? (
          <div role="status" className="flex flex-col items-center gap-4 py-20 text-center">
            <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
            <p className="text-base font-semibold text-muted">Memuat foto…</p>
          </div>
        ) : driveError ? (
          <div role="alert" className="py-16 text-center">
            <p className="text-xl font-extrabold text-ink">Foto belum bisa dimuat.</p>
            <p className="mx-auto mt-1 max-w-md text-[15px] text-muted">{driveError}</p>
            {currentFolderId && (
              <button
                type="button"
                onClick={() => loadDriveFolderContent(currentFolderId)}
                className="mt-5 inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent px-6 text-base font-bold text-ink hover:bg-accent-strong"
              >
                Coba lagi
              </button>
            )}
          </div>
        ) : inVideoTab ? (
          <div className="mt-6 grid grid-cols-1 items-start gap-8 md:grid-cols-[minmax(240px,320px)_minmax(0,1fr)]">
            {hourList.length > 0 && (
              <div>
                <h3 className="text-xl font-extrabold tracking-tight text-ink">Pilih jam video</h3>
                <ul className="mt-3 space-y-2.5">
                  {hourList.map((folder) => {
                    const active = currentHour?.id === folder.id;
                    return (
                      <li key={folder.id}>
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => (atTabRoot ? handleOpenFolder(folder) : switchHour(folder))}
                          className={`flex min-h-14 w-full items-center gap-3 rounded-[10px] border-[1.5px] px-4 text-left text-lg font-bold transition-colors ${
                            active
                              ? "border-ink bg-ink text-white"
                              : "border-ink bg-white text-ink hover:bg-paper"
                          }`}
                        >
                          <ClockIcon className="h-6 w-6 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                          <ChevronRightIcon className="h-5 w-5 shrink-0" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            <div className={hourList.length > 0 ? "" : "md:col-span-2"}>
              {driveVideos.length > 0 ? (
                <SessionVideoGrid
                  videos={driveVideos}
                  selectedIds={selectedPhotoIds}
                  multiSelectMode={multiSelectMode}
                  onToggleSelect={togglePhotoSelection}
                  onOpen={setSelectedVideo}
                />
              ) : atTabRoot && hourList.length > 0 ? (
                <div className="flex min-h-[240px] flex-col items-center justify-center rounded-2xl border border-dashed border-field px-6 text-center">
                  <VideoIcon className="h-10 w-10 text-muted" />
                  <p className="mt-3 text-lg font-bold text-ink">Pilih jam videonya dulu</p>
                  <p className="text-[15px] text-muted">Video tampil di sini setelah kamu memilih jam.</p>
                </div>
              ) : (
                <div className="py-12 text-center">
                  <p className="text-xl font-extrabold text-ink">Belum ada video di jam ini</p>
                  {hourList.length > 1 && (
                    <p className="mt-1 text-[15px] text-muted">Pilih jam lain.</p>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {visibleFolders.length > 0 && (
              <section aria-labelledby="judul-pilih-jam" className="mt-6">
                <h3 id="judul-pilih-jam" className="text-xl font-extrabold tracking-tight text-ink">
                  {atTabRoot ? "Pilih jam foto" : "Pilih folder"}
                </h3>
                <p className="mt-1 text-[15px] text-muted">
                  Kira-kira jam berapa kamu lewat di depan fotografer?
                </p>
                <ul className="ui-stagger mt-4 grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                  {visibleFolders.map((folder) => (
                    <li key={folder.id}>
                      <button
                        type="button"
                        onClick={() => handleOpenFolder(folder)}
                        className="flex min-h-14 w-full items-center gap-3 rounded-[10px] border-[1.5px] border-ink bg-white px-4 text-left text-lg font-bold text-ink transition-colors hover:bg-ink hover:text-white"
                      >
                        {isVideoFolderName(folder.name) ? (
                          <VideoIcon className="h-6 w-6 shrink-0" />
                        ) : (
                          <ClockIcon className="h-6 w-6 shrink-0" />
                        )}
                        <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                        <ChevronRightIcon className="h-5 w-5 shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {driveVideos.length > 0 && (
              <div className="mt-6">
                <SessionVideoGrid
                  videos={driveVideos}
                  selectedIds={selectedPhotoIds}
                  multiSelectMode={multiSelectMode}
                  onToggleSelect={togglePhotoSelection}
                  onOpen={setSelectedVideo}
                />
              </div>
            )}

            {visibleFolders.length === 0 &&
            displayedPhotos.length === 0 &&
            driveVideos.length === 0 &&
            !isFilteringOrScanning ? (
              <div className="py-16 text-center">
                <p className="text-xl font-extrabold text-ink">Belum ada foto di sini</p>
                <p className="mt-1 text-[15px] text-muted">
                  {hourList.length > 1 ? "Pilih jam lain." : "Fotografer belum mengunggah foto ke folder ini."}
                </p>
              </div>
            ) : isFilteringOrScanning && plateStatus === "loading" ? (
              <div role="status" className="flex flex-col items-center gap-3 py-16 text-center">
                <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
                <p className="text-lg font-bold text-ink">Mencocokkan plat nomor…</p>
              </div>
            ) : isFilteringOrScanning && plateStatus === "error" ? (
              <div role="alert" className="py-16 text-center">
                <p className="text-xl font-extrabold text-ink">Pencarian plat belum berhasil</p>
                <p className="mt-1 text-[15px] text-muted">{plateState.error}</p>
                <button
                  type="button"
                  onClick={retryPlateSearch}
                  className="mt-5 inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent px-6 text-base font-bold text-ink hover:bg-accent-strong"
                >
                  Coba lagi
                </button>
              </div>
            ) : isFilteringOrScanning && displayedPhotos.length === 0 && driveVideos.length === 0 ? (
              <div className="py-16 text-center">
                <p className="text-xl font-extrabold text-ink">Belum ada foto yang cocok</p>
                <p className="mt-1 text-[15px] text-muted">
                  Coba kurangi ciri motornya atau pakai foto yang lebih jelas.
                </p>
                <div className="mt-5 flex flex-col items-center gap-2 sm:flex-row sm:justify-center">
                  <button
                    type="button"
                    onClick={openSearchEditor}
                    className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent px-6 text-base font-bold text-ink hover:bg-accent-strong"
                  >
                    Ubah ciri motor
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlertOpen(true)}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-ink bg-white px-6 text-base font-bold text-ink hover:bg-paper"
                  >
                    <BellIcon className="h-5 w-5" />
                    Kabari saya kalau ada foto baru
                  </button>
                </div>
              </div>
            ) : displayedPhotos.length > 0 ? (
              <ul
                aria-label="Foto"
                className="mt-6 flex flex-wrap gap-2 [--row-h:205px] after:flex-[999_1_0%] after:content-[''] sm:gap-3 sm:[--row-h:220px] lg:[--row-h:250px]"
              >
                {displayedPhotos.map((photo) => {
                  const isSelected = selectedPhotoIds.includes(photo.id);
                  const scanMatchPercent = isScanMode
                    ? scanMatchPercentById.get(photo.id)
                    : undefined;
                  const plateMeta = plateStatus === "ready" ? metadataByDriveId.get(photo.id) : undefined;
                  const plateLabel = plateMeta?.plate_match ? plateMeta.plate_number || "Plat cocok" : null;
                  const ratio = measuredRatios[photo.id] ?? getPhotoAspectRatio(photo);
                  const actionLabel = multiSelectMode
                    ? isSelected
                      ? "Batal pilih"
                      : "Pilih"
                    : "Lihat foto";

                  return (
                    <li
                      key={photo.id}
                      className="group relative min-w-0"
                      style={{ flexGrow: ratio, flexBasis: `calc(${ratio} * var(--row-h))` }}
                    >
                      <button
                        type="button"
                        aria-label={`${actionLabel}: ${photo.name || "foto"}`}
                        onPointerDown={(event) =>
                          handlePhotoPointerDown(event, photo)
                        }
                        onPointerUp={handlePhotoPointerEnd}
                        onPointerLeave={handlePhotoPointerEnd}
                        onPointerCancel={handlePhotoPointerEnd}
                        onContextMenu={(event) => {
                          if (event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType !== "mouse") {
                            event.preventDefault();
                          }
                        }}
                        onClick={() => {
                          if (longPressTriggeredPhotoIdRef.current === photo.id) {
                            longPressTriggeredPhotoIdRef.current = null;
                            return;
                          }
                          if (multiSelectMode) {
                            togglePhotoSelection(photo);
                            return;
                          }
                          setSelectedPhoto(photo);
                        }}
                        className={`relative block w-full overflow-hidden rounded-xl bg-ink/10 transition-[transform,box-shadow] duration-200 motion-safe:group-hover:scale-[1.02] ${
                          isSelected
                            ? "shadow-[0_0_0_3px_var(--color-accent),0_0_0_5px_var(--color-ink)]"
                            : "group-hover:shadow-[0_0_0_3px_var(--color-accent),0_0_0_5px_var(--color-ink)]"
                        }`}
                        style={{ aspectRatio: ratio }}
                      >
                        <ViewportPhoto
                          src={getPhotoImageUrl(photo, 800)}
                          fallbackSrc={`https://drive.google.com/thumbnail?id=${photo.id}&sz=w800`}
                          alt={photo.name || "Foto"}
                          className="h-full w-full object-cover"
                          onDimensions={(width, height) => {
                            const measured = Math.min(2.2, Math.max(0.55, width / height));
                            if (Math.abs(measured - ratio) > 0.08) {
                              setMeasuredRatios((prev) => ({ ...prev, [photo.id]: measured }));
                            }
                          }}
                        />
                        <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-gradient-to-t from-ink/85 via-ink/50 to-transparent pb-3 pt-8 text-base font-bold text-white opacity-0 transition-opacity [@media(hover:hover)]:group-hover:opacity-100 group-has-[:focus-visible]:opacity-100">
                          {multiSelectMode ? (
                            <CheckIcon className="h-5 w-5" />
                          ) : (
                            <ExpandIcon className="h-5 w-5" />
                          )}
                          {actionLabel}
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`${isSelected ? "Batal pilih" : "Pilih"} ${photo.name || "foto"}`}
                        onClick={() => togglePhotoSelection(photo)}
                        className={`absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full transition-opacity ${
                          isSelected || multiSelectMode
                            ? "opacity-100"
                            : "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100"
                        }`}
                      >
                        <span
                          className={`flex h-8 w-8 items-center justify-center rounded-full ${
                            isSelected
                              ? "bg-accent text-ink shadow-[0_0_0_2px_var(--color-ink)]"
                              : "border-[2.5px] border-white bg-ink/25 shadow-[0_0_0_1.5px_rgba(8,30,54,0.75)]"
                          }`}
                        >
                          {isSelected && <CheckIcon className="h-5 w-5" />}
                        </span>
                      </button>

                      {typeof scanMatchPercent === "number" && (
                        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-white px-2 py-0.5 text-sm font-bold text-ink">
                          {scanMatchPercent}%
                        </span>
                      )}
                      {plateLabel && (
                        <span className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-ink/85 px-2 py-0.5 text-sm font-bold text-white [@media(hover:hover)]:group-hover:opacity-0">
                          {plateLabel}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </>
        )}
      </div>

      {/* Bilah tindakan saat ada pilihan */}
      {hasSelection && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
          <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-3 px-4 py-3 sm:px-[5%] md:flex-row md:items-center">
            <div className="flex items-center gap-2 md:flex-1">
              <p className="min-w-0 flex-1 truncate text-lg font-extrabold text-ink" aria-live="polite">
                {selectionLabel}
              </p>
              {selectedPhotos.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadSelectedPhotos}
                    disabled={downloadProgress.active}
                    className="flex min-h-11 items-center gap-1.5 rounded-[10px] border-[1.5px] border-ink bg-white px-3 text-[15px] font-bold text-ink hover:bg-ink hover:text-white disabled:opacity-60"
                  >
                    <DownloadIcon className="h-5 w-5" />
                    {downloadProgress.active
                      ? `${downloadProgress.current}/${downloadProgress.total}`
                      : "Unduh"}
                  </button>
                  <button
                    type="button"
                    onClick={() => openLiveChatFor(selectedPhotos)}
                    className="flex min-h-11 items-center gap-1.5 rounded-[10px] border-[1.5px] border-ink bg-white px-3 text-[15px] font-bold text-ink hover:bg-ink hover:text-white"
                  >
                    <ChatIcon className="h-5 w-5" />
                    Live Chat
                  </button>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => openWhatsAppChat(selectedPhotos, selectedVideos)}
              disabled={whatsappSending || !canOrderWhatsApp}
              className="flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] bg-accent px-6 text-lg font-bold text-ink transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60 md:w-auto md:min-w-[280px]"
            >
              <WhatsAppIcon className="h-7 w-7" />
              {!canOrderWhatsApp
                ? "WhatsApp belum tersedia"
                : whatsappSending
                  ? "Membuka WhatsApp…"
                  : orderLabel}
            </button>
          </div>
        </div>
      )}

      {selectedVideo && (
        <VideoPlayerModal
          video={selectedVideo}
          label={videoDisplayName(Math.max(0, driveVideos.findIndex((v) => v.id === selectedVideo.id)))}
          title={ownerLabel}
          subtitle={[session.location, sessionDateShort].filter(Boolean).join(" · ")}
          hour={currentHour?.name}
          canOrder={canOrderWhatsApp}
          onClose={() => setSelectedVideo(null)}
          onOrder={(video) => {
            setSelectedVideo(null);
            openWhatsAppChat([], [video]);
          }}
        />
      )}

      {selectedPhoto && (
        <PhotoPreviewModal
          src={getPhotoImageUrl(selectedPhoto, 1200)}
          fallbackSrc={`https://drive.google.com/thumbnail?id=${selectedPhoto.id}&sz=w1200`}
          alt={selectedPhoto.name || "Foto"}
          position={
            selectedPhotoIndex >= 0
              ? { index: selectedPhotoIndex, total: displayedPhotos.length }
              : undefined
          }
          // Foto dari tautan "Tandai teman" belum tentu ada di daftar yang tampil: tanpa panah.
          onPrev={selectedPhotoIndex >= 0 ? goToPreviousPhoto : undefined}
          onNext={selectedPhotoIndex >= 0 ? goToNextPhoto : undefined}
          onClose={closePreview}
          onShare={() => setShareTarget(selectedPhoto)}
          onReport={() => setReportTarget(selectedPhoto)}
          title={ownerLabel}
          subtitle={[session.location, sessionDateShort].filter(Boolean).join(" · ")}
          selection={{
            selected: selectedPhotoIds.includes(selectedPhoto.id),
            onToggle: () => togglePhotoSelection(selectedPhoto),
          }}
          badges={[
            ...(isScanMode && scanMatchPercentById.has(selectedPhoto.id)
              ? [`${scanMatchPercentById.get(selectedPhoto.id)}% cocok`]
              : []),
            ...(selectedPhotoClock
              ? [`Jam ${selectedPhotoClock}`]
              : currentHour
                ? [currentHour.name]
                : []),
          ]}
          details={
            isLoadingMetadata && !selectedPhotoMetadata
              ? undefined
              : selectedPhotoMetadata
                ? [
                    ...(plateStatus === "ready" && selectedPhotoMetadata.plate_match
                      ? [{ label: "Plat nomor", value: selectedPhotoMetadata.plate_number || "Cocok dengan pencarianmu" }]
                      : []),
                    { label: "Model motor", value: selectedPhotoMetadata.bike_model || "-" },
                    { label: "Warna motor", value: selectedPhotoMetadata.bike_color || "-" },
                    { label: "Warna jaket", value: selectedPhotoMetadata.jacket_color || "-" },
                  ]
                : undefined
          }
          note={isLoadingMetadata && !selectedPhotoMetadata ? "Memuat ciri motor…" : undefined}
          primaryAction={
            canOrderWhatsApp
              ? {
                  label:
                    selectedPhotos.length > 1 ? "Pesan foto ini" : "Pesan via WhatsApp",
                  icon: <WhatsAppIcon className="h-7 w-7" />,
                  disabled: whatsappSending,
                  onClick: () => openWhatsAppChat([selectedPhoto]),
                }
              : undefined
          }
          secondaryActions={[
            {
              label: downloadingSingleId === selectedPhoto.id ? "Mengunduh…" : "Unduh",
              icon: <DownloadIcon className="h-5 w-5" />,
              disabled: downloadingSingleId === selectedPhoto.id,
              onClick: () => handleDownloadPhoto(selectedPhoto.id),
            },
            {
              label: "Live Chat",
              icon: <ChatIcon className="h-5 w-5" />,
              onClick: () => {
                const targetPhoto = selectedPhoto;
                setSelectedPhoto(null);
                openLiveChatFor([targetPhoto]);
              },
            },
          ]}
        />
      )}

      <InAppDownloadFallbackModal
        fallback={inAppFallback}
        onClose={() => setInAppFallback(null)}
      />

      <ConfirmDialog
        open={dialogState.open}
        title={dialogState.title}
        description={dialogState.description}
        confirmLabel={dialogState.confirmLabel}
        cancelLabel={dialogState.cancelLabel}
        confirmVariant={dialogState.confirmVariant}
        hideCancel={dialogState.hideCancel}
        onConfirm={() => {
          if (dialogState.action) {
            dialogState.action();
            return;
          }
          if (dialogState.pendingUrl) {
            setWhatsappSending(true);
            window.open(dialogState.pendingUrl, "_blank", "noopener,noreferrer");
            window.setTimeout(() => {
              setWhatsappSending(false);
            }, 700);
          }
        }}
        onClose={() =>
          setDialogState((prev) => ({
            ...prev,
            open: false,
            pendingUrl: undefined,
            action: undefined,
          }))
        }
      />

      {/* Penanda akhir isi halaman sesi (sebelum teks sesi & footer). */}
      <div ref={pageEndRef} aria-hidden="true" className="h-px" />

      {shareTarget && (
        <SharePhotoDialog
          key={shareTarget.id}
          sessionId={session.id}
          driveFileId={shareTarget.id}
          location={session.location}
          onClose={() => setShareTarget(null)}
        />
      )}
      {alertOpen && (
        <AlertDialog
          locationSlug={locationSlug(session.location)}
          locationLabel={session.location}
          date={session.session_date?.slice(0, 10) || todayWib()}
          criteria={{
            bikeModel: (isScanMode && scanResult ? scanResult.bike_model : appliedFilters.bikeModel) || null,
            bikeColor: (isScanMode && scanResult ? scanResult.bike_color : appliedFilters.bikeColor) || null,
            jacketColor: (isScanMode && scanResult ? scanResult.jacket_color : appliedFilters.jacketColor) || null,
            plate: (isScanMode && scanResult ? scanResult.plate_number : appliedFilters.plateNumber) || null,
          }}
          onClose={() => setAlertOpen(false)}
        />
      )}
      {reportTarget && (
        <ReportPhotoDialog
          key={reportTarget.id}
          sessionId={session.id}
          driveFileId={reportTarget.id}
          fileName={reportTarget.name}
          onClose={() => setReportTarget(null)}
        />
      )}

      <LiveChatWidget
        sessions={[session]}
        activeSessionId={session.id}
        aboveActionBar={hasSelection}
        externalOpenSignal={chatOpenSignal}
      />
    </div>
  );
}
