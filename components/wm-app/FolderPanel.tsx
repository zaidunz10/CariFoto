"use client";

import { localDateString } from "@/lib/wm-app/rules";
import { activeRootFolder, activeSubFolders, type WmSettings } from "@/lib/wm-app/settings";
import { FieldGroup, NumberField, SecondaryButton, SwitchField, TextField } from "./fields";

export default function FolderPanel({
  settings,
  onChange,
}: {
  settings: WmSettings;
  onChange: (patch: Partial<WmSettings>) => void;
}) {
  const updateSubFolder = (index: number, value: string) =>
    onChange({ subFolders: settings.subFolders.map((name, i) => (i === index ? value : name)) });
  const drivePath = [activeRootFolder(settings), ...activeSubFolders(settings), `${localDateString()} Lokasi`].join(" / ");

  return (
    <div className="grid gap-x-12 lg:grid-cols-2">
      <div>
        <FieldGroup
          title="Folder di Google Drive"
          note="Samakan dengan pengaturan di HP, supaya foto dari komputer masuk ke folder yang sama."
        >
          <TextField
            label="Folder induk"
            value={settings.rootFolder}
            maxLength={80}
            onChange={(v) => onChange({ rootFolder: v })}
          />
          <div className="space-y-3">
            <p className="text-[15px] font-semibold text-ink">Sub folder</p>
            {settings.subFolders.length === 0 && (
              <p className="text-[14px] text-muted">Belum ada sub folder. Folder sesi langsung dibuat di folder induk.</p>
            )}
            {settings.subFolders.map((name, index) => (
              <div key={index} className="flex items-end gap-2">
                <div className="flex-1">
                  <TextField
                    label={`Sub folder ${index + 1}`}
                    value={name}
                    maxLength={80}
                    onChange={(v) => updateSubFolder(index, v)}
                  />
                </div>
                <button
                  type="button"
                  aria-label={`Hapus sub folder ${index + 1}`}
                  onClick={() => onChange({ subFolders: settings.subFolders.filter((_, i) => i !== index) })}
                  className="min-h-12 rounded-md px-3 text-[15px] font-bold text-danger underline decoration-2 underline-offset-4"
                >
                  Hapus
                </button>
              </div>
            ))}
            {settings.subFolders.length < 6 && (
              <SecondaryButton onClick={() => onChange({ subFolders: [...settings.subFolders, ""] })}>
                Tambah sub folder
              </SecondaryButton>
            )}
          </div>
          <p className="rounded-xl bg-white px-4 py-3 text-[14px] leading-relaxed text-ink-3 ring-1 ring-line">
            Contoh tujuan: <span className="font-semibold break-words">{drivePath}</span>
          </p>
        </FieldGroup>

        <FieldGroup title="Part dan nama file">
          <SwitchField
            label="Pisahkan per part"
            hint="Folder jam dipecah jadi part 1, part 2, dan seterusnya."
            checked={settings.showPart}
            onChange={(v) => onChange({ showPart: v })}
          />
          <NumberField
            label="Maksimal foto per part"
            value={settings.maxPhotosPerFolder}
            min={1}
            max={5000}
            onChange={(v) => onChange({ maxPhotosPerFolder: v ?? 200 })}
          />
          <NumberField
            label="Mulai dari part"
            value={settings.startPartNumber}
            min={1}
            max={999}
            onChange={(v) => onChange({ startPartNumber: v ?? 1 })}
          />
          <TextField
            label="Akhiran nama file"
            hint="Contoh ZLF menjadi IMG_0001_ZLF.jpg. Kosongkan kalau tidak dipakai."
            value={settings.fileSuffix}
            maxLength={30}
            onChange={(v) => onChange({ fileSuffix: v.replace(/[\\/:*?"<>|]/g, "") })}
          />
        </FieldGroup>
      </div>

      <div>
        <FieldGroup title="Harga di sesi baru" note="Dipakai saat sesi CariFoto baru dibuat. Sesi yang sudah ada tidak berubah.">
          <NumberField
            label="Harga satuan"
            value={settings.priceSingle}
            min={0}
            max={10_000_000}
            suffix="rupiah"
            onChange={(v) => onChange({ priceSingle: v ?? 0 })}
          />
          <NumberField
            label="Diskon mulai dari"
            value={settings.minQtyDiscount}
            min={1}
            max={1000}
            allowEmpty
            suffix="foto"
            onChange={(v) => onChange({ minQtyDiscount: v })}
          />
          <NumberField
            label="Harga satuan saat diskon"
            hint="Kosongkan kalau tidak ada diskon."
            value={settings.priceDiscount}
            min={0}
            max={10_000_000}
            allowEmpty
            suffix="rupiah"
            onChange={(v) => onChange({ priceDiscount: v })}
          />
        </FieldGroup>

        <FieldGroup title="Kontak di sesi baru">
          <TextField
            label="Nomor WhatsApp"
            type="tel"
            inputMode="tel"
            placeholder="08xxxxxxxxxx"
            value={settings.whatsapp}
            maxLength={30}
            onChange={(v) => onChange({ whatsapp: v })}
          />
          <TextField
            label="Link Instagram"
            type="url"
            inputMode="url"
            placeholder="https://instagram.com/namamu"
            value={settings.instagram}
            maxLength={120}
            onChange={(v) => onChange({ instagram: v })}
          />
        </FieldGroup>
      </div>
    </div>
  );
}
