"use client";

import AdBanner from "@/components/AdBanner";
import { ADSENSE_CLIENT, ADSENSE_SLOT_SESSION_PAGE } from "@/lib/adsense";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { trackEvent } from "@/lib/analytics";
import Link from "next/link";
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
import { SessionVideoGrid, VideoPlayerModal } from "@/components/SessionVideos";
import { buildLiveChatSignalForPhotos } from "@/lib/chat";
import {
  detectInAppBrowser,
  downloadPhotoCrossPlatform,
} from "@/lib/client-download";
import {
  collectUniqueFilterOptions,
  extractFolderId,
  filterAndRankPhotos,
  getPhotoImageUrl,
  resolveCanonicalSelectValue,
  isVideoFolderName,
  splitSessionRoot,
  withActiveSelectOption,
} from "@/lib/drive";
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
import { buildWhatsAppMessage, normalizeWhatsAppNumber } from "@/lib/whatsapp";
import { photographerPath } from "@/lib/photographers";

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
}

export default function SessionDetailClient({
  initialSession,
}: SessionDetailClientProps) {
  const router = useRouter();
  const session = initialSession;
  const studioPath = photographerPath(session.instagram_link);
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

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [showSearchBanner, setShowSearchBanner] = useState(true);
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
  const [multiSelectMode, setMultiSelectMode] = useState<boolean>(false);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [whatsappSending, setWhatsappSending] = useState<boolean>(false);

  const [dialogState, setDialogState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel?: string;
    confirmVariant?: "primary" | "whatsapp" | "danger";
    hideCancel?: boolean;
    pendingUrl?: string;
  }>({
    open: false,
    title: "",
    description: "",
  });

  const selectionTimerRef = useRef<number | null>(null);
  const longPressTriggeredPhotoIdRef = useRef<string | null>(null);
  const swipeStartXRef = useRef<number | null>(null);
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
            .select(
              "id,session_id,drive_file_id,file_name,exif_time,plate_number,bike_model,bike_color,jacket_color",
            )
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

  const metadataByDriveId = useMemo(
    () => new Map(photoMetadata.map((photo) => [photo.drive_file_id, photo])),
    [photoMetadata],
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
      photoMetadata,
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
    photoMetadata,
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
      photoMetadata,
      appliedFilters,
      metadataByDriveId,
    );
  }, [
    isScanMode,
    scanResult,
    scanRankedEntries,
    drivePhotos,
    photoMetadata,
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
        setSelectedPhoto(null);
      } else if (event.key === "ArrowLeft") {
        goToPreviousPhoto();
      } else if (event.key === "ArrowRight") {
        goToNextPhoto();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedPhoto, goToPreviousPhoto, goToNextPhoto]);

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
    setIsSearchOpen(false);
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

    const currentSubfolder = folderStack[folderStack.length - 1]?.name || "";
    const message = buildWhatsAppMessage({
      sessionLocation: session.location,
      sessionDate: session.session_date,
      instagramLink: session.instagram_link,
      currentSubfolder,
      photos: photos.map((photo) => ({
        id: photo.id,
        webViewLink: photo.webViewLink,
        name: photo.name,
      })),
      videos: videos.map((video) => ({ id: video.id, name: video.name })),
    });

    const url = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
    setDialogState({
      open: true,
      title: "Lanjut ke WhatsApp Fotografer?",
      description: `Akan membuka WhatsApp untuk memesan ${[
        photos.length ? `${photos.length} foto` : "",
        videos.length ? `${videos.length} video` : "",
      ]
        .filter(Boolean)
        .join(" dan ")} terpilih.`,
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
    event: React.PointerEvent<HTMLDivElement>,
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
    setFolderStack((prev) => [...prev, { id: folder.id, name: folder.name }]);
    loadDriveFolderContent(folder.id);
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
  // Folder utama sesi "foto + video": folder Video tidak ikut daftar jam foto.
  const visibleFolders =
    showMediaTabs && folderStack.length === 0 && videoRootId
      ? driveFolders.filter((folder) => folder.id !== videoRootId)
      : driveFolders;

  function openPhotoTab() {
    if (!inVideoTab || !initialRootFolderId) return;
    setFolderStack([]);
    loadDriveFolderContent(initialRootFolderId);
  }

  function openVideoTab() {
    const video = rootSplit.videoFolder;
    if (inVideoTab || !video) return;
    setFolderStack([{ id: video.id, name: video.name }]);
    loadDriveFolderContent(video.id);
  }

  // Pencarian/filter AI (plat, motor, warna) hanya untuk foto.
  const hasSearchData = !inVideoTab && !isLoadingMetadata && photoMetadata.length > 0;
  const selectableItems = [...displayedPhotos, ...driveVideos];
  const isAllSelected =
    selectableItems.length > 0 &&
    selectableItems.every((item) => selectedPhotoIds.includes(item.id));
  const selectedPhotos = displayedPhotos.filter((photo) => selectedPhotoIds.includes(photo.id));
  const selectedVideos = driveVideos.filter((video) => selectedPhotoIds.includes(video.id));

  return (
    <div className="min-h-screen w-full bg-[#100E17] px-3 py-3 pb-28 text-white sm:px-6 lg:px-8">
      {/* Floating Alert Status Download */}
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
            <div className="flex items-center gap-2.5">
              {downloadAlert.type === "loading" && (
                <span className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[#D9CBFF] border-t-transparent" />
              )}
              {downloadAlert.type === "success" && (
                <span className="shrink-0">✅</span>
              )}
              {downloadAlert.type === "error" && (
                <span className="shrink-0">⚠️</span>
              )}
              <span>{downloadAlert.message}</span>
            </div>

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

      {/* Top Bar Navigation */}
      <header
        className={
          multiSelectMode
            ? "sticky top-0 z-50 mb-4 border-b border-[#302A3A] bg-[#100E17]/95 shadow-[0_8px_24px_rgba(0,0,0,0.22)] backdrop-blur-xl"
            : "sticky top-0 z-40 mb-4 border-b border-[#302A3A] bg-[#100E17]/95 shadow-[0_8px_24px_rgba(0,0,0,0.22)] backdrop-blur-xl"
        }
      >
        <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleBackFolder}
              className="flex items-center gap-1 text-sm font-bold text-[#7B4FE0] transition hover:opacity-90 sm:text-base"
            >
              ‹ Kembali
            </button>

            {!multiSelectMode && (
              <button
                type="button"
                onClick={() => {
                  setMultiSelectMode(true);
                  setSelectedPhotoIds([]);
                }}
                className="rounded-lg border border-[#7B4FE0]/40 bg-[#181520] px-2 py-1.5 text-[9px] font-bold text-[#D9CBFF] shadow-lg shadow-[#7B4FE0]/10 transition hover:border-[#7B4FE0] hover:text-white sm:text-[10px]"
              >
                Pilih Banyak
              </button>
            )}

            {/* Tombol Dropdown Cari Foto & Scan Motor AI */}
            {!multiSelectMode && hasSearchData && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsSearchOpen((prev) => !prev)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[9px] font-bold shadow-lg transition sm:text-[10px] ${
                    isSearchOpen || isFilteringOrScanning
                      ? "border-[#7B4FE0] bg-[#7B4FE0] text-white shadow-[#7B4FE0]/25"
                      : "border-[#7B4FE0]/40 bg-[#181520] text-[#D9CBFF] shadow-[#7B4FE0]/10 hover:border-[#7B4FE0] hover:text-white"
                  }`}
                >
                  <span>🔎 Cari / Scan Motor</span>
                  {activeFilterCount > 0 && (
                    <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[9px]">
                      {activeFilterCount}
                    </span>
                  )}
                  <span className="text-[8px]">{isSearchOpen ? "▲" : "▼"}</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5 overflow-hidden text-center text-xs font-bold text-[#AAA1B8] sm:text-sm">
            <span className="shrink-0 text-[#7B4FE0]" aria-hidden="true">📁</span>
            <span className="shrink-0">
              Sesi<span className="sr-only"> foto {session.location}</span>
            </span>
            <span className="hidden truncate text-white sm:inline" aria-hidden="true">
              / {session.location}
            </span>
            {folderStack.map((f) => (
              <span key={f.id} className="truncate text-[#7B4FE0]">
                / {f.name}
              </span>
            ))}
          </div>

          {multiSelectMode && (
            <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
              <span className="rounded-full border border-[#7B4FE0]/40 bg-[#7B4FE0]/10 px-2 py-1 text-[9px] font-bold text-[#D9CBFF] sm:text-[10px]">
                {selectedPhotoIds.length} dipilih
              </span>

              {selectableItems.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="rounded-lg border border-[#7B4FE0]/40 bg-[#181520] px-2 py-1.5 text-[9px] font-bold text-[#D9CBFF] transition hover:border-[#7B4FE0] hover:text-white sm:text-[10px]"
                >
                  {isAllSelected ? "Batal Semua" : "Pilih Semua"}
                </button>
              )}

              {selectedPhotoIds.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => openWhatsAppChat(selectedPhotos, selectedVideos)}
                    className="rounded-lg bg-[#25D366] px-2 py-1.5 text-[9px] font-bold text-white shadow-lg shadow-[#25D366]/30 transition hover:bg-[#1ebc5c] sm:text-[10px]"
                    disabled={
                      whatsappSending ||
                      !normalizeWhatsAppNumber(session.whatsapp_number)
                    }
                  >
                    {whatsappSending ? "Mengirim..." : "Kirim WA"}
                  </button>

                  {selectedPhotos.length > 0 && (
                  <>
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = selectedPhotos;
                      const signal = buildLiveChatSignalForPhotos(chosen, {
                        sessionId: session.id,
                        sessionLocation: session.location,
                        sessionDate: session.session_date,
                        instagramLink: session.instagram_link,
                        currentSubfolder:
                          folderStack[folderStack.length - 1]?.name || "",
                      });
                      if (signal) setChatOpenSignal(signal);
                    }}
                    className="rounded-lg border border-[#7B4FE0]/60 bg-[#7B4FE0]/20 px-2 py-1.5 text-[9px] font-bold text-[#E6DDFF] transition hover:border-[#7B4FE0] hover:bg-[#7B4FE0] hover:text-white sm:text-[10px]"
                  >
                    Live Chat
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadSelectedPhotos}
                    className="rounded-lg bg-[#7B4FE0] px-2 py-1.5 text-[9px] font-bold text-white shadow-lg shadow-[#7B4FE0]/30 transition hover:bg-[#683ec9] sm:text-[10px]"
                    disabled={downloadProgress.active}
                  >
                    {downloadProgress.active
                      ? `${downloadProgress.current}/${downloadProgress.total}`
                      : "Download"}
                  </button>
                  </>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setMultiSelectMode(false);
                  setSelectedPhotoIds([]);
                }}
                className="rounded-lg border border-[#302A3A] bg-[#181520] px-2 py-1.5 text-[9px] font-bold text-[#AAA1B8] transition hover:border-[#7B4FE0] hover:text-white sm:text-[10px]"
              >
                Batal
              </button>
            </div>
          )}
        </div>

        {/* Dropdown Panel Filter + Scan Foto Motor AI */}
        {hasSearchData && isSearchOpen && (
          <div className="border-t border-[#302A3A] bg-[#181520]/98 shadow-2xl backdrop-blur-xl">
            <form
              onSubmit={handleApplySearch}
              className="mx-auto max-w-[1800px] px-3 py-4 sm:px-6 lg:px-8"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="text-[11px] text-[#AAA1B8]">
                  Scan foto motor kamu atau isi kolom filter secara manual, lalu
                  tekan <strong className="text-white">Cari Foto</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(false)}
                  className="text-xs font-bold text-[#AAA1B8] hover:text-white"
                >
                  Tutup ✕
                </button>
              </div>

              <VehicleScanPanel
                scanResult={scanResult}
                matchedCount={displayedPhotos.length}
                onScanComplete={handleScanComplete}
                onClearScan={handleClearScan}
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <label className="text-[11px] font-bold text-[#AAA1B8]">
                  Plat / Nomor Kendaraan
                  <input
                    value={draftFilters.plateNumber}
                    onChange={(event) => {
                      const plateNumber = event.target.value;
                      setIsScanMode(false);
                      setDraftFilters((prev) => ({
                        ...prev,
                        plateNumber,
                      }));
                      setAppliedFilters((prev) => ({
                        ...prev,
                        plateNumber,
                      }));
                      setSelectedPhotoIds([]);
                    }}
                    placeholder="Contoh: D 5421, 437, atau D 437"
                    className="mt-1.5 w-full rounded-lg border border-[#302A3A] bg-[#100E17] px-3 py-2 text-xs text-white outline-none placeholder:text-[#675F73] focus:border-[#7B4FE0]"
                  />
                </label>

                <label className="text-[11px] font-bold text-[#AAA1B8]">
                  Model Motor
                  <select
                    value={draftFilters.bikeModel}
                    onChange={(event) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        bikeModel: event.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-[#302A3A] bg-[#100E17] px-3 py-2 text-xs text-white outline-none focus:border-[#7B4FE0]"
                  >
                    <option value="">Semua Model Motor</option>
                    {withActiveSelectOption(
                      uniqueFilterOptions.bikeModels,
                      draftFilters.bikeModel,
                    ).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[11px] font-bold text-[#AAA1B8]">
                  Warna Motor
                  <select
                    value={draftFilters.bikeColor}
                    onChange={(event) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        bikeColor: event.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-[#302A3A] bg-[#100E17] px-3 py-2 text-xs text-white outline-none focus:border-[#7B4FE0]"
                  >
                    <option value="">Semua Warna Motor</option>
                    {withActiveSelectOption(
                      uniqueFilterOptions.bikeColors,
                      draftFilters.bikeColor,
                    ).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[11px] font-bold text-[#AAA1B8]">
                  Warna Jaket
                  <select
                    value={draftFilters.jacketColor}
                    onChange={(event) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        jacketColor: event.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-[#302A3A] bg-[#100E17] px-3 py-2 text-xs text-white outline-none focus:border-[#7B4FE0]"
                  >
                    <option value="">Semua Warna Jaket</option>
                    {withActiveSelectOption(
                      uniqueFilterOptions.jacketColors,
                      draftFilters.jacketColor,
                    ).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[11px] font-bold text-[#AAA1B8]">
                  Dari Jam EXIF
                  <input
                    type="time"
                    value={draftFilters.exifTimeFrom}
                    onChange={(event) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        exifTimeFrom: event.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-[#302A3A] bg-[#100E17] px-3 py-2 text-xs text-white outline-none focus:border-[#7B4FE0] [color-scheme:dark]"
                  />
                </label>

                <label className="text-[11px] font-bold text-[#AAA1B8]">
                  Sampai Jam EXIF
                  <input
                    type="time"
                    value={draftFilters.exifTimeTo}
                    onChange={(event) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        exifTimeTo: event.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-[#302A3A] bg-[#100E17] px-3 py-2 text-xs text-white outline-none focus:border-[#7B4FE0] [color-scheme:dark]"
                  />
                </label>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="rounded-lg border border-[#302A3A] bg-[#100E17] px-4 py-2 text-xs font-bold text-[#AAA1B8] transition hover:border-[#7B4FE0] hover:text-white"
                >
                  Reset
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#7B4FE0] px-5 py-2 text-xs font-bold text-white shadow-lg shadow-[#7B4FE0]/30 transition hover:bg-[#683ec9]"
                >
                  🔎 Cari Foto
                </button>
              </div>
            </form>
          </div>
        )}
      </header>

      {studioPath && studioHandle && folderStack.length === 0 && (
        <div className="mx-auto -mt-2 mb-3 flex max-w-[1800px] items-center justify-between gap-3 px-3 text-xs sm:px-6 lg:px-8">
          <span className="truncate text-[#AAA1B8]">
            📸 Foto oleh <span className="font-bold text-white">@{studioHandle}</span>
          </span>
          <Link
            href={studioPath}
            prefetch={false}
            className="shrink-0 font-bold text-[#B79CFF] transition hover:text-white"
          >
            Lihat semua sesinya ›
          </Link>
        </div>
      )}

      <InAppBrowserBanner />

      {/* Banner Info jika sesi punya metadata motor */}
      {hasSearchData &&
        showSearchBanner &&
        !isFilteringOrScanning &&
        !isSearchOpen && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[#7B4FE0]/40 bg-[#7B4FE0]/10 px-3.5 py-2.5 text-xs shadow-md">
            <div className="flex items-center gap-2 text-[#D9CBFF]">
              <span className="text-base">🏍️</span>
              <span>
                <strong className="text-white">
                  Kamu bisa scan atau cari motor kamu di sini!
                </strong>{" "}
                <span className="hidden text-[#AAA1B8] sm:inline">
                  Unggah foto motor untuk scan AI otomatis atau cari manual
                  berdasarkan plat nomor, jenis motor, warna, atau jam lewat.
                </span>
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setIsSearchOpen(true)}
                className="rounded-lg bg-[#7B4FE0] px-3 py-1.5 text-[11px] font-bold text-white shadow-md shadow-[#7B4FE0]/25 transition hover:bg-[#683ec9]"
              >
                📷 Scan / Cari
              </button>
              <button
                type="button"
                onClick={() => setShowSearchBanner(false)}
                className="p-1 text-[#AAA1B8] hover:text-white"
                aria-label="Tutup pemberitahuan"
              >
                ✕
              </button>
            </div>
          </div>
        )}

      {/* Bar Info Ringkas saat filter/scan aktif */}
      {hasSearchData && isFilteringOrScanning && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#7B4FE0]/40 bg-[#181520] px-3.5 py-2.5 text-xs">
          <span className="font-bold text-[#D9CBFF]">
            {isScanMode && scanResult
              ? `Hasil Scan AI: ${displayedPhotos.length} foto cocok (diurutkan 100% → menurun)`
              : drivePhotos.length > 0
                ? `Menampilkan ${displayedPhotos.length} dari ${drivePhotos.length} foto di folder ini`
                : `Ditemukan ${displayedPhotos.length} foto di seluruh sesi ini`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              className="font-bold text-[#7B4FE0] hover:underline"
            >
              {isScanMode ? "Ubah scan / filter" : "Ubah filter"}
            </button>
            <span className="text-[#302A3A]">|</span>
            <button
              type="button"
              onClick={handleResetFilters}
              className="font-bold text-[#FFB4A2] hover:underline"
            >
              Reset
            </button>
          </div>
        </div>
      )}

      {downloadProgress.total > 0 && (
        <div className="mb-4 rounded-xl border border-[#302A3A] bg-[#181520] p-3">
          <div className="mb-2 flex items-center justify-between gap-2 text-[11px] sm:text-xs">
            <span className="font-bold text-[#D9CBFF]">
              {downloadProgress.active
                ? "Sedang mengunduh foto..."
                : "Proses download selesai"}
            </span>
            <span className="font-bold text-white">
              {downloadProgress.current}/{downloadProgress.total}
            </span>
          </div>

          <div className="h-2 overflow-hidden rounded-full bg-[#100E17]">
            <div
              className="h-full rounded-full bg-[#7B4FE0] transition-all duration-300"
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
            <div className="mt-2 text-[10px] font-medium text-[#FFB4A2]">
              {downloadProgress.failed} foto gagal diunduh.
            </div>
          )}
        </div>
      )}

      {/* Pilihan Foto / Video: hanya untuk sesi yang punya keduanya */}
      {showMediaTabs && (
        <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-[#302A3A] bg-[#181520] p-1" role="tablist">
          {([
            ["photo", "📷 Foto", !inVideoTab, openPhotoTab],
            ["video", "🎬 Video", inVideoTab, openVideoTab],
          ] as const).map(([key, label, active, onClick]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={onClick}
              className={`ui-tap rounded-lg py-2.5 text-sm font-bold transition ${
                active
                  ? "bg-[#7B4FE0] text-white shadow-md shadow-[#7B4FE0]/25"
                  : "text-[#AAA1B8] hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Subfolders Jam EXIF */}
      {visibleFolders.length > 0 && (
        <section className="mb-6 space-y-2">
          <h2 className="text-xs font-bold text-[#AAA1B8] sm:text-sm">
            {inVideoTab ? "PILIH FOLDER JAM VIDEO:" : "PILIH SUB-FOLDER JAM EXIF:"}
          </h2>
          <div className="ui-stagger grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {visibleFolders.map((folder) => (
              <div
                key={folder.id}
                onClick={() => handleOpenFolder(folder)}
                className="ui-tap flex min-w-45 cursor-pointer items-center justify-between rounded-xl border border-[#302A3A] bg-[#181520] p-3.5 shadow-md transition-all hover:border-[#7B4FE0]"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="shrink-0 text-xl">
                    {inVideoTab || isVideoFolderName(folder.name) ? "🎬" : "📁"}
                  </span>
                  <span className="overflow-hidden text-ellipsis whitespace-nowrap text-xs font-bold text-white sm:text-sm">
                    {folder.name}
                  </span>
                </div>
                <span className="ml-2 shrink-0 text-xs font-bold text-[#7B4FE0]">
                  BUKA ›
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Banner iklan di bawah daftar folder jam; tersembunyi selama belum ada iklan */}
      {visibleFolders.length > 0 && (
        <AdBanner
          client={ADSENSE_CLIENT}
          slot={ADSENSE_SLOT_SESSION_PAGE}
          className="mb-6"
        />
      )}

      {/* Video (folder "Video/<jam>"): tonton & pesan via WA, tanpa unduh */}
      {!isLoading && !driveError && (
        <SessionVideoGrid
          videos={driveVideos}
          selectedIds={selectedPhotoIds}
          multiSelectMode={multiSelectMode}
          onToggleSelect={togglePhotoSelection}
          onOpen={setSelectedVideo}
        />
      )}

      {/* Grid Foto / Status Loading / Error */}
      {isLoading ? (
        <div className="py-16 text-center text-xs text-[#AAA1B8]">
          Memuat isi folder Google Drive...
        </div>
      ) : driveError ? (
        <div className="rounded-2xl border border-rose-500/40 bg-[#181520] p-6 text-center">
          <span className="mb-3 block text-4xl">⚠️</span>
          <p className="mb-1 text-sm font-bold text-rose-200">
            Gagal Memuat Folder Google Drive
          </p>
          <p className="mx-auto max-w-md text-xs text-[#AAA1B8]">{driveError}</p>
          {currentFolderId && (
            <button
              type="button"
              onClick={() => loadDriveFolderContent(currentFolderId)}
              className="mt-4 rounded-xl bg-[#7B4FE0] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#683ec9]"
            >
              Muat Ulang Folder
            </button>
          )}
        </div>
      ) : visibleFolders.length === 0 &&
        displayedPhotos.length === 0 &&
        driveVideos.length === 0 &&
        !isFilteringOrScanning ? (
        <div className="rounded-2xl border border-[#302A3A] bg-[#181520] p-6 py-16 text-center">
          <span className="mb-3 block text-4xl">📂</span>
          <p className="mb-1 text-sm font-bold text-white">
            Folder Masih Kosong
          </p>
          <p className="text-xs text-[#AAA1B8]">
            Belum ada file foto di folder ini.
          </p>
        </div>
      ) : isFilteringOrScanning && displayedPhotos.length === 0 && driveVideos.length === 0 ? (
        <div className="rounded-2xl border border-[#302A3A] bg-[#181520] p-6 py-16 text-center">
          <span className="mb-3 block text-4xl">🔎</span>
          <p className="mb-1 text-sm font-bold text-white">
            Foto tidak ditemukan
          </p>
          <p className="text-xs text-[#AAA1B8]">
            Coba kurangi filter atau scan ulang dengan foto yang lebih jelas.
          </p>
        </div>
      ) : (
        <div className="ui-stagger grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
          {displayedPhotos.map((photo) => {
            const isSelected = selectedPhotoIds.includes(photo.id);
            const scanMatchPercent = isScanMode
              ? scanMatchPercentById.get(photo.id)
              : undefined;
            const matchedPlate =
              appliedFilters.plateNumber.trim() || isScanMode
                ? metadataByDriveId.get(photo.id)?.plate_number
                : null;

            return (
              <div
                key={photo.id}
                onPointerDown={(event) => handlePhotoPointerDown(event, photo)}
                onPointerUp={handlePhotoPointerEnd}
                onPointerLeave={handlePhotoPointerEnd}
                onPointerCancel={handlePhotoPointerEnd}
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
                className={`group ui-tap relative cursor-pointer overflow-hidden rounded-xl border bg-[#181520] shadow-md transition-all ${
                  isSelected
                    ? "border-[#7B4FE0] ring-2 ring-[#7B4FE0]/40"
                    : "border-[#302A3A] hover:border-[#7B4FE0]"
                }`}
              >
                <div className="relative aspect-square w-full bg-[#0F172A] p-1">
                  <ViewportPhoto
                    src={getPhotoImageUrl(photo, 800)}
                    fallbackSrc={`https://drive.google.com/thumbnail?id=${photo.id}&sz=w800`}
                    alt={photo.name || "Foto"}
                    className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-105"
                  />
                </div>

                {typeof scanMatchPercent === "number" && (
                  <div
                    className={`pointer-events-none absolute left-1.5 top-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-bold backdrop-blur-sm ${
                      scanMatchPercent === 100
                        ? "border-emerald-400/50 bg-emerald-950/85 text-emerald-200"
                        : "border-[#7B4FE0]/50 bg-[#181520]/85 text-[#D9CBFF]"
                    }`}
                  >
                    {scanMatchPercent}%
                  </div>
                )}

                {matchedPlate && (
                  <div className="pointer-events-none absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded-md border border-white/15 bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-[#D9CBFF] backdrop-blur-sm">
                    {matchedPlate}
                  </div>
                )}

                {isSelected && (
                  <div className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#7B4FE0] text-xs font-bold text-white shadow-lg shadow-[#7B4FE0]/30">
                    ✓
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {selectedVideo && (
        <VideoPlayerModal
          video={selectedVideo}
          canOrder={Boolean(normalizeWhatsAppNumber(session.whatsapp_number))}
          onClose={() => setSelectedVideo(null)}
          onOrder={(video) => {
            setSelectedVideo(null);
            openWhatsAppChat([], [video]);
          }}
        />
      )}

      {/* Full Screen Photo Viewer Modal + Detail Kendaraan & Navigasi Prev/Next */}
      {selectedPhoto && (
        <div
          onClick={() => setSelectedPhoto(null)}
          className="fixed inset-0 z-50 overflow-y-auto bg-black/95 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="mx-auto flex min-h-full max-w-xl flex-col justify-center gap-3 py-2"
          >
            <div className="flex w-full items-center justify-between gap-3 text-white">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-xs font-bold sm:text-sm">
                  {selectedPhoto.name}
                </span>
                {selectedPhotoIndex >= 0 && displayedPhotos.length > 0 && (
                  <span className="shrink-0 rounded-full border border-[#302A3A] bg-[#181520] px-2 py-0.5 text-[10px] font-bold text-[#AAA1B8]">
                    {selectedPhotoIndex + 1} / {displayedPhotos.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedPhoto(null)}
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
                if (diff > 50) {
                  goToPreviousPhoto();
                } else if (diff < -50) {
                  goToNextPhoto();
                }
              }}
            >
              {selectedPhotoIndex > 0 && (
                <button
                  type="button"
                  onClick={goToPreviousPhoto}
                  aria-label="Foto sebelumnya"
                  className="absolute left-2 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-xl font-bold text-white backdrop-blur-sm transition hover:border-[#7B4FE0] hover:bg-[#7B4FE0]"
                >
                  ‹
                </button>
              )}

              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={selectedPhoto.id}
                src={getPhotoImageUrl(selectedPhoto, 1200)}
                alt={selectedPhoto.name}
                referrerPolicy="no-referrer"
                className="max-h-[65vh] w-full object-contain"
                onError={(e) => {
                  if (e.currentTarget.dataset.fallbackApplied === "1") return;
                  e.currentTarget.dataset.fallbackApplied = "1";
                  e.currentTarget.src = `https://drive.google.com/thumbnail?id=${selectedPhoto.id}&sz=w1200`;
                }}
              />

              {selectedPhotoIndex >= 0 &&
                selectedPhotoIndex < displayedPhotos.length - 1 && (
                  <button
                    type="button"
                    onClick={goToNextPhoto}
                    aria-label="Foto berikutnya"
                    className="absolute right-2 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-xl font-bold text-white backdrop-blur-sm transition hover:border-[#7B4FE0] hover:bg-[#7B4FE0]"
                  >
                    ›
                  </button>
                )}
            </div>

            {/* Detail Kendaraan, Plat Nomor, Jaket & EXIF */}
            <div className="w-full rounded-2xl border border-[#302A3A] bg-[#181520] p-4 shadow-2xl">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-white sm:text-sm">
                  Detail Foto &amp; Kendaraan
                </p>
                <div className="flex items-center gap-1.5">
                  {isScanMode && scanMatchPercentById.has(selectedPhoto.id) && (
                    <span className="rounded-full border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200">
                      Cocok {scanMatchPercentById.get(selectedPhoto.id)}%
                    </span>
                  )}
                  {selectedPhotoMetadata?.exif_time && (
                    <span className="rounded-full border border-[#7B4FE0]/40 bg-[#7B4FE0]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#D9CBFF]">
                      ⏰ EXIF {selectedPhotoMetadata.exif_time}
                    </span>
                  )}
                </div>
              </div>

              {isLoadingMetadata && !selectedPhotoMetadata ? (
                <p className="mb-3 text-xs text-[#AAA1B8]">
                  Memuat detail motor, plat nomor, dan jaket...
                </p>
              ) : (
                <div className="mb-4 grid grid-cols-2 gap-2.5 text-left">
                  <div className="rounded-xl border border-[#302A3A] bg-[#100E17] p-2.5">
                    <span className="block text-[10px] font-medium text-[#AAA1B8]">
                      🪪 Plat Nomor
                    </span>
                    <span className="mt-0.5 block text-xs font-bold text-white sm:text-sm">
                      {selectedPhotoMetadata?.plate_number || "Belum terdeteksi"}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#302A3A] bg-[#100E17] p-2.5">
                    <span className="block text-[10px] font-medium text-[#AAA1B8]">
                      🏍️ Motor / Kendaraan
                    </span>
                    <span className="mt-0.5 block text-xs font-bold text-white sm:text-sm">
                      {selectedPhotoMetadata?.bike_model || "-"}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#302A3A] bg-[#100E17] p-2.5">
                    <span className="block text-[10px] font-medium text-[#AAA1B8]">
                      🎨 Warna Motor
                    </span>
                    <span className="mt-0.5 block text-xs font-bold text-white sm:text-sm">
                      {selectedPhotoMetadata?.bike_color || "-"}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#302A3A] bg-[#100E17] p-2.5">
                    <span className="block text-[10px] font-medium text-[#AAA1B8]">
                      🧥 Baju / Jaket
                    </span>
                    <span className="mt-0.5 block text-xs font-bold text-white sm:text-sm">
                      {selectedPhotoMetadata?.jacket_color || "-"}
                    </span>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {normalizeWhatsAppNumber(session.whatsapp_number) ? (
                  <button
                    type="button"
                    onClick={() => openWhatsAppChat([selectedPhoto])}
                    className="block w-full rounded-xl bg-[#25D366] py-3 text-sm font-bold text-white shadow-lg shadow-[#25D366]/30 transition-all hover:bg-[#1ebc5c] disabled:cursor-not-allowed disabled:opacity-70 sm:text-base"
                    disabled={whatsappSending}
                  >
                    {whatsappSending
                      ? "Mengirim foto..."
                      : "Kirim ke WhatsApp 💬"}
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => handleDownloadPhoto(selectedPhoto.id)}
                  disabled={downloadingSingleId === selectedPhoto.id}
                  className="block w-full rounded-xl bg-[#7B4FE0] py-3 text-sm font-bold text-white shadow-lg shadow-[#7B4FE0]/30 transition-all hover:bg-[#683ec9] disabled:cursor-not-allowed disabled:opacity-70 sm:text-base"
                >
                  {downloadingSingleId === selectedPhoto.id
                    ? "Sedang mengunduh... ⏳"
                    : "Unduh Foto HD ⬇️"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const targetPhoto = selectedPhoto;
                    setSelectedPhoto(null);
                    const signal = buildLiveChatSignalForPhotos([targetPhoto], {
                      sessionId: session.id,
                      sessionLocation: session.location,
                      sessionDate: session.session_date,
                      instagramLink: session.instagram_link,
                      currentSubfolder:
                        folderStack[folderStack.length - 1]?.name || "",
                    });
                    if (signal) setChatOpenSignal(signal);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#7B4FE0]/50 bg-[#7B4FE0]/15 py-2.5 text-xs font-bold text-[#E6DDFF] transition hover:border-[#7B4FE0] hover:bg-[#7B4FE0]/25 sm:text-sm"
                >
                  <span>💬</span>
                  <span>Tanya di Live Chat</span>
                </button>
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
        open={dialogState.open}
        title={dialogState.title}
        description={dialogState.description}
        confirmLabel={dialogState.confirmLabel}
        confirmVariant={dialogState.confirmVariant}
        hideCancel={dialogState.hideCancel}
        onConfirm={() => {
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
          }))
        }
      />

      <LiveChatWidget
        sessions={[session]}
        activeSessionId={session.id}
        hasBottomNav={false}
        externalOpenSignal={chatOpenSignal}
      />
    </div>
  );
}
