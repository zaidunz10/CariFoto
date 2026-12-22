"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import DriveThumb from "@/components/DriveThumb";
import PhotographerAvatar from "@/components/PhotographerAvatar";
import {
  CameraIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  FilterIcon,
  HeartIcon,
  PinIcon,
  SearchIcon,
} from "@/components/ui/Icons";
import type { LocationSummary } from "@/lib/locations";
import type { PhotographerSummary } from "@/lib/photographers";
import {
  formatHourMinutes,
  formatHourRange,
  hourRangesOverlap,
  mainHourCluster,
  type HourRange,
} from "@/lib/shooting-hours";

type SortKey = "recent" | "active" | "earliest" | "name";

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: "recent", label: "Terakhir upload" },
  { key: "active", label: "Paling aktif" },
  { key: "earliest", label: "Motret paling pagi" },
  { key: "name", label: "Nama A–Z" },
];

const FAVORITES_KEY = "cf_fotografer_favorit_v1";
const POPULAR_LOCATION_COUNT = 6;
const META_CHUNK = 48;
const numberFormat = new Intl.NumberFormat("id-ID");

type Cover = { coverFileId: string | null; photoCount: number };

function readFavorites(): string[] {
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Daftar fotografer dengan filter vertikal: cari nama, lokasi, jam motret (dari nama folder jam
 * di Drive), urutan, dan favorit (tersimpan di perangkat ini saja).
 */
export default function PhotographerDirectory({
  photographers,
  locations,
}: {
  photographers: PhotographerSummary[];
  locations: LocationSummary[];
}) {
  const [query, setQuery] = useState("");
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);
  const [showAllLocations, setShowAllLocations] = useState(false);
  const [hourFrom, setHourFrom] = useState<string>("");
  const [hourTo, setHourTo] = useState<string>("");
  const [sort, setSort] = useState<SortKey>("recent");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [covers, setCovers] = useState<Record<number, Cover>>({});
  const [hours, setHours] = useState<Record<number, HourRange | null>>({});
  const [hoursPending, setHoursPending] = useState(true);

  // Favorit dibaca setelah hidrasi (tersimpan di localStorage perangkat ini).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- dibaca sekali dari localStorage setelah hidrasi
    setFavorites(readFavorites());
  }, []);

  // Sampul & jam motret untuk 3 sesi terakhir tiap fotografer, diminta bertahap.
  const allSessionIds = useMemo(
    () => Array.from(new Set(photographers.flatMap((p) => p.recentSessionIds))),
    [photographers],
  );
  useEffect(() => {
    let cancelled = false;
    const chunks: string[] = [];
    for (let start = 0; start < allSessionIds.length; start += META_CHUNK) {
      chunks.push(allSessionIds.slice(start, start + META_CHUNK).join(","));
    }
    // Sampul cepat (Supabase), jam motret lebih lambat (Drive): dimuat terpisah.
    async function loadCovers() {
      await Promise.all(
        chunks.map(async (chunk) => {
          const json = await fetch(`/api/session-covers?ids=${chunk}`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);
          if (!cancelled && json?.covers) setCovers((prev) => ({ ...prev, ...json.covers }));
        }),
      );
    }
    async function loadHours() {
      for (const chunk of chunks) {
        const json = await fetch(`/api/session-hours?ids=${chunk}`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        if (cancelled) return;
        if (json?.hours) setHours((prev) => ({ ...prev, ...json.hours }));
      }
      if (!cancelled) setHoursPending(false);
    }
    loadCovers();
    loadHours();
    return () => {
      cancelled = true;
    };
  }, [allSessionIds]);

  function toggleFavorite(slug: string) {
    setFavorites((prev) => {
      const next = prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug];
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {
        // penyimpanan tidak tersedia: favorit hanya berlaku selama halaman terbuka
      }
      return next;
    });
  }

  const hoursBySlug = useMemo(() => {
    const map = new Map<string, HourRange | null>();
    for (const p of photographers) {
      // Rentang yang paling sering dipakai di sesi-sesi terakhir (sesi siang/malam yang
      // berbeda sendiri tidak melebarkan rentang pagi, dan sebaliknya).
      map.set(p.slug, mainHourCluster(p.recentSessionIds.map((id) => hours[id]), -1));
    }
    return map;
  }, [photographers, hours]);

  const fromMinutes = hourFrom === "" ? null : Number(hourFrom) * 60;
  const toMinutes = hourTo === "" ? null : Number(hourTo) * 60;
  const hourFilterActive = fromMinutes !== null || toMinutes !== null;

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase().replace(/^@+/, "");
    const list = photographers.filter((p) => {
      if (needle && !p.handle.toLowerCase().includes(needle) && !p.slug.includes(needle)) return false;
      if (selectedLocations.length > 0 && !selectedLocations.some((slug) => p.locationSlugs.includes(slug))) {
        return false;
      }
      if (favoritesOnly && !favorites.includes(p.slug)) return false;
      if (hourFilterActive) {
        const range = hoursBySlug.get(p.slug);
        if (!range) return false;
        if (!hourRangesOverlap(range, fromMinutes ?? 0, toMinutes ?? 1440)) return false;
      }
      return true;
    });
    if (sort === "active") list.sort((a, b) => b.sessionCount - a.sessionCount || b.photoCount - a.photoCount);
    if (sort === "name") list.sort((a, b) => a.handle.localeCompare(b.handle, "id", { sensitivity: "base" }));
    if (sort === "earliest") {
      list.sort((a, b) => {
        const ra = hoursBySlug.get(a.slug);
        const rb = hoursBySlug.get(b.slug);
        if (!ra && !rb) return 0;
        if (!ra) return 1;
        if (!rb) return -1;
        return ra.start - rb.start || ra.end - rb.end;
      });
    }
    return list;
  }, [
    photographers,
    query,
    selectedLocations,
    favoritesOnly,
    favorites,
    hourFilterActive,
    hoursBySlug,
    fromMinutes,
    toMinutes,
    sort,
  ]);

  const activeFilterCount =
    (query.trim() ? 1 : 0) +
    selectedLocations.length +
    (hourFilterActive ? 1 : 0) +
    (favoritesOnly ? 1 : 0);

  function resetFilters() {
    setQuery("");
    setSelectedLocations([]);
    setHourFrom("");
    setHourTo("");
    setFavoritesOnly(false);
    setSort("recent");
  }

  const shownLocations = showAllLocations ? locations : locations.slice(0, POPULAR_LOCATION_COUNT);
  const hourOptions = Array.from({ length: 25 }, (_, h) => h);

  const filterCard = (
    <div className="rounded-2xl border border-line bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-ink">
          <FilterIcon className="h-6 w-6" />
          Filter
        </h2>
        {(activeFilterCount > 0 || sort !== "recent") && (
          <button
            type="button"
            onClick={resetFilters}
            className="min-h-11 rounded-md px-1 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4"
          >
            Reset
          </button>
        )}
      </div>

      <label htmlFor="cari-fotografer" className="sr-only">
        Cari fotografer
      </label>
      <div className="relative mt-4">
        <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
        <input
          id="cari-fotografer"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari fotografer"
          autoComplete="off"
          className="min-h-12 w-full rounded-[10px] border-[1.5px] border-field bg-white pl-10 pr-3 text-base font-medium text-ink placeholder:text-muted"
        />
      </div>

      <fieldset className="mt-6 border-t border-line pt-5">
        <legend className="float-left mb-3 w-full text-lg font-extrabold text-ink">Lokasi populer</legend>
        <ul className="clear-both space-y-1">
          {shownLocations.map((loc) => {
            const checked = selectedLocations.includes(loc.slug);
            return (
              <li key={loc.slug}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base text-ink">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedLocations((prev) =>
                        checked ? prev.filter((s) => s !== loc.slug) : [...prev, loc.slug],
                      )
                    }
                    className="h-5 w-5 shrink-0 cursor-pointer accent-ink"
                  />
                  <span className="min-w-0 flex-1 truncate">{loc.name}</span>
                  <span className="shrink-0 text-sm text-muted">{loc.sessionCount}</span>
                </label>
              </li>
            );
          })}
        </ul>
        {locations.length > POPULAR_LOCATION_COUNT && (
          <button
            type="button"
            onClick={() => setShowAllLocations((v) => !v)}
            aria-expanded={showAllLocations}
            className="mt-2 min-h-11 rounded-md text-[15px] font-bold text-ink underline decoration-2 underline-offset-4"
          >
            {showAllLocations ? "Tampilkan lebih sedikit" : `Lihat semua lokasi (${locations.length})`}
          </button>
        )}
      </fieldset>

      <fieldset className="mt-5 border-t border-line pt-5">
        <legend className="float-left w-full text-lg font-extrabold text-ink">Jam motret</legend>
        <p className="clear-both pt-1 text-sm text-muted">Fotografer yang motret di rentang jam ini.</p>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          {(
            [
              ["jam-dari", "Dari", hourFrom, setHourFrom, hourOptions.slice(0, 24)],
              ["jam-sampai", "Sampai", hourTo, setHourTo, hourOptions.slice(1)],
            ] as const
          ).map(([id, label, value, setValue, options]) => (
            <div key={id}>
              <label htmlFor={id} className="block text-sm font-bold text-ink">
                {label}
              </label>
              <div className="relative mt-1">
                <select
                  id={id}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  className="min-h-12 w-full cursor-pointer appearance-none rounded-[10px] border-[1.5px] border-ink/80 bg-white pl-3 pr-8 text-base font-semibold text-ink"
                >
                  <option value="">Semua</option>
                  {options.map((h) => (
                    <option key={h} value={h}>
                      {formatHourMinutes(h * 60)}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink" />
              </div>
            </div>
          ))}
        </div>
        {hourFilterActive && hoursPending && (
          <p role="status" className="mt-2 text-sm text-muted">
            Memuat jam motret…
          </p>
        )}
      </fieldset>

      <fieldset className="mt-5 border-t border-line pt-5">
        <legend className="float-left mb-2 w-full text-lg font-extrabold text-ink">Urutkan</legend>
        <div className="clear-both space-y-1">
          {SORT_OPTIONS.map((option) => (
            <label key={option.key} className="flex min-h-11 cursor-pointer items-center gap-3 text-base text-ink">
              <input
                type="radio"
                name="urutkan-fotografer"
                checked={sort === option.key}
                onChange={() => setSort(option.key)}
                className="h-5 w-5 shrink-0 cursor-pointer accent-ink"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-5 flex items-center justify-between gap-3 border-t border-line pt-5">
        <span id="label-favorit" className="flex items-center gap-2.5 text-base font-semibold text-ink">
          <HeartIcon className="h-6 w-6" />
          Favorit saya
          {favorites.length > 0 && <span className="text-sm font-medium text-muted">({favorites.length})</span>}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={favoritesOnly}
          aria-labelledby="label-favorit"
          onClick={() => setFavoritesOnly((v) => !v)}
          className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${favoritesOnly ? "bg-ink" : "bg-line"}`}
        >
          <span
            className={`absolute left-0 top-1 h-6 w-6 rounded-full bg-white shadow transition-transform ${
              favoritesOnly ? "translate-x-7" : "translate-x-1"
            }`}
          />
        </button>
      </div>
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[264px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:rounded-2xl">
        <button
          type="button"
          onClick={() => setFilterOpen((v) => !v)}
          aria-expanded={filterOpen}
          className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-[10px] border-[1.5px] border-ink bg-white px-5 text-base font-bold text-ink lg:hidden"
        >
          <FilterIcon className="h-5 w-5" />
          Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          <ChevronDownIcon className={`h-5 w-5 transition-transform ${filterOpen ? "rotate-180" : ""}`} />
        </button>
        <div className={`${filterOpen ? "mt-3 block" : "hidden"} lg:mt-0 lg:block`}>{filterCard}</div>
      </aside>

      <section aria-labelledby="judul-daftar-fotografer" className="min-w-0">
        <p id="judul-daftar-fotografer" className="text-[15px] text-muted" aria-live="polite">
          {visible.length === photographers.length
            ? `${photographers.length} fotografer`
            : `${visible.length} dari ${photographers.length} fotografer`}
        </p>

        {visible.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-line bg-white px-6 py-12 text-center">
            <p className="text-xl font-extrabold text-ink">
              {favoritesOnly && favorites.length === 0
                ? "Belum ada fotografer favorit"
                : "Belum ada fotografer yang cocok"}
            </p>
            <p className="mt-1 text-[15px] text-muted">
              {favoritesOnly && favorites.length === 0
                ? "Ketuk ikon hati di kartu fotografer untuk menyimpannya di sini."
                : "Coba ubah lokasi atau jam motretnya."}
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-5 inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent px-6 text-base font-bold text-ink hover:bg-accent-strong"
              >
                Reset filter
              </button>
            )}
          </div>
        ) : (
          <ul className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {visible.map((p) => {
              const range = hoursBySlug.get(p.slug);
              const isFavorite = favorites.includes(p.slug);
              const href = `/fotografer/${p.slug}`;
              const thumbs = [0, 1, 2].map((i) => p.recentSessionIds[i]);
              return (
                <li
                  key={p.slug}
                  className="flex flex-col overflow-hidden rounded-2xl border border-line bg-white transition-colors hover:border-ink"
                >
                  <div className="flex items-center gap-3 p-3.5 pb-3">
                    <PhotographerAvatar handle={p.handle} avatarUrl={p.avatarUrl} className="h-12 w-12 text-sm" />
                    <Link href={href} prefetch={false} className="min-w-0 flex-1">
                      <span className="block truncate text-[17px] font-extrabold tracking-tight text-ink">
                        @{p.handle}
                      </span>
                      <span className="block truncate text-sm text-muted">
                        {p.sessionCount} sesi
                        {p.photoCount > 0 ? ` · ${numberFormat.format(p.photoCount)} foto` : ""}
                      </span>
                    </Link>
                    <button
                      type="button"
                      aria-pressed={isFavorite}
                      aria-label={isFavorite ? `Hapus @${p.handle} dari favorit` : `Simpan @${p.handle} ke favorit`}
                      onClick={() => toggleFavorite(p.slug)}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-paper"
                    >
                      <HeartIcon filled={isFavorite} className="h-6 w-6" />
                    </button>
                  </div>

                  <Link href={href} prefetch={false} tabIndex={-1} aria-hidden="true" className="grid grid-cols-3 gap-1 px-3.5">
                    {thumbs.map((sessionId, i) => {
                      const cover = sessionId ? covers[sessionId] : undefined;
                      return (
                        <span key={i} className="relative block aspect-square overflow-hidden rounded-lg bg-paper">
                          {sessionId && cover === undefined ? (
                            <span className="block h-full w-full animate-pulse bg-ink/10" />
                          ) : cover?.coverFileId ? (
                            <DriveThumb
                              fileId={cover.coverFileId}
                              alt=""
                              size={360}
                              className="h-full w-full object-cover"
                              fallback={<span className="block h-full w-full bg-ink/10" />}
                            />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center text-line">
                              <CameraIcon className="h-7 w-7" />
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </Link>

                  <div className="mt-auto flex items-center gap-3 px-3.5 py-3">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm text-muted">
                      {p.topLocation && (
                        <span className="flex min-w-0 items-center gap-1.5">
                          <PinIcon className="h-[18px] w-[18px] shrink-0 text-ink" />
                          <span className="truncate">{p.topLocation}</span>
                        </span>
                      )}
                      {range && (
                        <span className="flex items-center gap-1.5 whitespace-nowrap">
                          <ClockIcon className="h-[18px] w-[18px] shrink-0 text-ink" />
                          <span className="sr-only">Jam motret </span>
                          {formatHourRange(range)}
                        </span>
                      )}
                    </span>
                    <Link
                      href={href}
                      prefetch={false}
                      className="flex min-h-11 shrink-0 items-center gap-1 text-[15px] font-bold text-ink hover:underline hover:decoration-2 hover:underline-offset-4"
                    >
                      Lihat studio
                      <ChevronRightIcon className="h-5 w-5" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
