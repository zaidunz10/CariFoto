"use client";

import { useState } from "react";
import type { ScannedVehicleJson } from "@/lib/vehicle-scan";
import { ColorSelect } from "@/components/MotorSearch";
import { SearchIcon } from "@/components/ui/Icons";

// Search every photo by what the rider types (plate, model, colours) instead of uploading a
// photo for the AI. The answer goes through the same matching and results as Scan Motor.
export default function ManualPhotoSearch({
  onSearch,
  disabledReason,
  initial,
}: {
  onSearch: (criteria: ScannedVehicleJson) => void;
  /** Tombol Cari dinonaktifkan dengan pesan ini, mis. saat lokasi & tanggal belum dipilih. */
  disabledReason?: string;
  /** Isian sebelumnya, supaya "Ubah ciri motor" membuka form yang sudah terisi. */
  initial?: ScannedVehicleJson | null;
}) {
  const initialPlate = (initial?.plate_number ?? "").split(/\s+/);
  const [plateArea, setPlateArea] = useState(
    /^[a-z]{1,2}$/i.test(initialPlate[0] ?? "") ? initialPlate[0] : "",
  );
  const [plateNumber, setPlateNumber] = useState(
    initialPlate.find((part) => /^\d+$/.test(part)) ?? "",
  );
  const [plateSuffix, setPlateSuffix] = useState(
    initialPlate.length > 2 && /^[a-z]{1,3}$/i.test(initialPlate[initialPlate.length - 1])
      ? initialPlate[initialPlate.length - 1]
      : "",
  );
  const [bikeModel, setBikeModel] = useState(initial?.bike_model ?? "");
  const [bikeColor, setBikeColor] = useState(initial?.bike_color ?? "");
  const [jacketColor, setJacketColor] = useState(initial?.jacket_color ?? "");

  const plate = [plateArea, plateNumber, plateSuffix]
    .map((part) => part.trim().toUpperCase())
    .filter(Boolean)
    .join(" ");
  const hasCriteria = Boolean(
    plate || bikeModel.trim() || bikeColor || jacketColor,
  );

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!hasCriteria || disabledReason) return;
    onSearch({
      plate_number: plate || null,
      bike_model: bikeModel.trim() || null,
      bike_color: bikeColor || null,
      jacket_color: jacketColor || null,
    });
  }

  function handleReset() {
    setPlateArea("");
    setPlateNumber("");
    setPlateSuffix("");
    setBikeModel("");
    setBikeColor("");
    setJacketColor("");
  }

  const inputClass =
    "min-h-12 w-full rounded-[10px] border-[1.5px] border-field bg-white px-3 py-2.5 text-lg font-semibold text-ink placeholder:font-medium placeholder:text-muted";

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div>
        <h3 className="text-[1.6rem] font-extrabold leading-tight tracking-tight text-ink">
          Ciri motor kamu
        </h3>
        <p className="mt-1 text-base text-muted">Isi yang kamu ingat saja.</p>
      </div>

      <fieldset>
        <legend className="text-[15px] font-bold text-ink">Plat nomor</legend>
        <div className="mt-1.5 grid grid-cols-[1fr_1.4fr_1.15fr] gap-2.5">
          <input
            value={plateArea}
            onChange={(e) =>
              setPlateArea(e.target.value.replace(/[^a-z]/gi, "").slice(0, 2))
            }
            placeholder="D"
            aria-label="Kode wilayah plat"
            autoCapitalize="characters"
            className={`${inputClass} uppercase`}
          />
          <input
            value={plateNumber}
            onChange={(e) =>
              setPlateNumber(e.target.value.replace(/\D/g, "").slice(0, 4))
            }
            placeholder="1234"
            inputMode="numeric"
            aria-label="Nomor plat"
            className={inputClass}
          />
          <input
            value={plateSuffix}
            onChange={(e) =>
              setPlateSuffix(e.target.value.replace(/[^a-z]/gi, "").slice(0, 3))
            }
            placeholder="ABC"
            aria-label="Huruf belakang plat"
            autoCapitalize="characters"
            className={`${inputClass} uppercase`}
          />
        </div>
      </fieldset>

      <div>
        <label htmlFor="manual-model" className="block text-[15px] font-bold text-ink">
          Model motor
        </label>
        <input
          id="manual-model"
          value={bikeModel}
          onChange={(e) => setBikeModel(e.target.value)}
          placeholder="Misalnya NMAX, Vespa"
          className={`${inputClass} mt-1.5 border-ink/80`}
        />
      </div>

      <ColorSelect
        id="manual-warna-motor"
        label="Warna motor"
        value={bikeColor}
        emptyLabel="Semua warna"
        onChange={setBikeColor}
      />
      <ColorSelect
        id="manual-warna-jaket"
        label="Warna jaket"
        value={jacketColor}
        emptyLabel="Semua warna"
        onChange={setJacketColor}
      />

      {disabledReason && (
        <p className="rounded-xl bg-accent-soft px-4 py-3 text-[15px] font-medium text-ink">
          {disabledReason}
        </p>
      )}

      <div className="space-y-2">
        <button
          type="submit"
          disabled={!hasCriteria || Boolean(disabledReason)}
          className="flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] bg-accent px-5 text-lg font-bold text-ink transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
        >
          <SearchIcon className="h-6 w-6" />
          Cari foto
        </button>
        {hasCriteria && (
          <button
            type="button"
            onClick={handleReset}
            className="min-h-11 w-full rounded-[10px] text-base font-bold text-muted underline decoration-2 underline-offset-4 hover:text-ink"
          >
            Kosongkan isian
          </button>
        )}
      </div>
    </form>
  );
}
