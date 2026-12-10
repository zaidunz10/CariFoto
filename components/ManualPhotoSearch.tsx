"use client";

import { useState } from "react";
import {
  ALLOWED_VEHICLE_COLORS,
  type ScannedVehicleJson,
} from "@/lib/vehicle-scan";

// Search every photo by what the rider types (plate, model, colours) instead of uploading a
// photo for the AI. The answer goes through the same matching and results as Scan Motor.
export default function ManualPhotoSearch({
  scopeLabel,
  onSearch,
}: {
  /** Where the search looks, e.g. "Semua lokasi & tanggal" or "📍 Ciwidey". */
  scopeLabel: string;
  onSearch: (criteria: ScannedVehicleJson) => void;
}) {
  const [plateArea, setPlateArea] = useState("");
  const [plateNumber, setPlateNumber] = useState("");
  const [plateSuffix, setPlateSuffix] = useState("");
  const [bikeModel, setBikeModel] = useState("");
  const [bikeColor, setBikeColor] = useState("");
  const [jacketColor, setJacketColor] = useState("");

  const plate = [plateArea, plateNumber, plateSuffix]
    .map((part) => part.trim().toUpperCase())
    .filter(Boolean)
    .join(" ");
  const hasCriteria = Boolean(
    plate || bikeModel.trim() || bikeColor || jacketColor,
  );

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!hasCriteria) return;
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
    "w-full rounded-xl border border-[#302A3A] bg-[#100E17] px-3 py-2.5 text-sm text-white placeholder:text-[#6F6680] focus:border-[#7B4FE0] focus:outline-none";

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-[#7B4FE0]/40 bg-[#100E17]/60 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-white">🔎 Cari Foto Langsung</p>
        <span className="rounded-full border border-[#302A3A] px-2.5 py-0.5 text-[11px] font-bold text-[#D9CBFF]">
          {scopeLabel}
        </span>
      </div>
      <p className="mt-1 text-xs text-[#AAA1B8]">
        Isi yang kamu ingat saja, tidak harus semua. Foto yang paling cocok
        muncul paling atas.
      </p>

      <label className="mt-3 block text-xs font-bold text-white">
        Plat nomor
      </label>
      <div className="mt-1 grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
        <input
          value={plateArea}
          onChange={(e) =>
            setPlateArea(e.target.value.replace(/[^a-z]/gi, "").slice(0, 2))
          }
          placeholder="D"
          aria-label="Kode wilayah plat"
          className={`${inputClass} text-center uppercase`}
        />
        <input
          value={plateNumber}
          onChange={(e) =>
            setPlateNumber(e.target.value.replace(/\D/g, "").slice(0, 4))
          }
          placeholder="1234"
          inputMode="numeric"
          aria-label="Nomor plat"
          className={`${inputClass} text-center`}
        />
        <input
          value={plateSuffix}
          onChange={(e) =>
            setPlateSuffix(e.target.value.replace(/[^a-z]/gi, "").slice(0, 3))
          }
          placeholder="ABC"
          aria-label="Huruf belakang plat"
          className={`${inputClass} text-center uppercase`}
        />
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block text-xs font-bold text-white">
          Model motor
          <input
            value={bikeModel}
            onChange={(e) => setBikeModel(e.target.value)}
            placeholder="misal NMAX, Vespa"
            className={`${inputClass} mt-1 font-normal`}
          />
        </label>
        <label className="block text-xs font-bold text-white">
          Warna motor
          <select
            value={bikeColor}
            onChange={(e) => setBikeColor(e.target.value)}
            className={`${inputClass} mt-1 font-normal`}
          >
            <option value="">Semua warna</option>
            {ALLOWED_VEHICLE_COLORS.map((color) => (
              <option key={color} value={color}>
                {color}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-bold text-white">
          Warna jaket
          <select
            value={jacketColor}
            onChange={(e) => setJacketColor(e.target.value)}
            className={`${inputClass} mt-1 font-normal`}
          >
            <option value="">Semua warna</option>
            {ALLOWED_VEHICLE_COLORS.map((color) => (
              <option key={color} value={color}>
                {color}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-4 flex gap-2">
        <button
          type="submit"
          disabled={!hasCriteria}
          className="flex-1 rounded-xl bg-[#7B4FE0] py-2.5 text-sm font-bold text-white shadow-lg shadow-[#7B4FE0]/25 transition hover:bg-[#683ec9] disabled:cursor-not-allowed disabled:opacity-50"
        >
          🔎 Cari Foto Saya
        </button>
        <button
          type="button"
          onClick={handleReset}
          className="rounded-xl border border-[#302A3A] px-4 text-xs font-bold text-[#AAA1B8] hover:border-[#7B4FE0] hover:text-white"
        >
          Reset
        </button>
      </div>
    </form>
  );
}
