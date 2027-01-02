"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LogoMark } from "@/components/ui/Logo";
import {
  clearAppSession,
  exchangeGoogleIdToken,
  fetchProfile,
  isAppTokenError,
  loadAppSession,
  saveAppSession,
  type AppSession,
  type PhotographerProfile,
} from "@/lib/wm-app/api";
import { DriveTokenManager, forgetStoredDriveToken, renderGoogleSignInButton, signOutGoogle } from "@/lib/wm-app/google";
import { loadDriveAccount } from "@/lib/wm-app/export-prefs";
import { loadGeminiKeys, saveGeminiKeys, type GeminiKey } from "@/lib/wm-app/gemini-keys";
import { deleteLogoBlob, loadLogoBlob, saveLogoBlob } from "@/lib/wm-app/logo-store";
import { loadSettings, normalizeSettings, saveSettings, type WmSettings } from "@/lib/wm-app/settings";
import CreditPanel from "./CreditPanel";
import DashboardPanel from "./DashboardPanel";
import ExportPanel from "./ExportPanel";
import { Notice } from "./fields";
import FolderPanel from "./FolderPanel";
import WatermarkPanel from "./WatermarkPanel";

type Tab = "dashboard" | "export" | "watermark" | "ai" | "folder";
const TABS: Array<{ key: Tab; label: string }> = [
  { key: "dashboard", label: "Dashboard" },
  { key: "export", label: "Ekspor" },
  { key: "watermark", label: "Watermark" },
  { key: "ai", label: "Kredit AI" },
  { key: "folder", label: "Folder dan sesi" },
];
const MAX_LOGO_BYTES = 15 * 1024 * 1024;

export default function WmApp({ watermarkFont, googleClientId }: { watermarkFont: string; googleClientId: string }) {
  // Dirender hanya di browser (WmAppLoader), jadi penyimpanan browser boleh dibaca langsung.
  const [session, setSession] = useState<AppSession | null>(() => loadAppSession());
  const [loginNotice, setLoginNotice] = useState("");

  const logout = useCallback((notice = "") => {
    clearAppSession();
    signOutGoogle();
    forgetStoredDriveToken();
    setSession(null);
    setLoginNotice(notice);
  }, []);

  const handleLoggedIn = useCallback((next: AppSession) => {
    saveAppSession(next);
    setLoginNotice("");
    setSession(next);
  }, []);

  return (
    <div className="wm-app min-h-screen bg-paper">
      <header className="on-dark bg-ink text-white">
        <div className="mx-auto flex min-h-16 max-w-[1280px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" aria-label="CariFotoku, ke beranda" className="inline-flex min-h-11 items-center rounded-md">
              <LogoMark className="text-[1.5rem]" />
            </Link>
            <span className="border-l border-white/30 pl-3 text-[15px] font-bold text-white">Watermark Pro</span>
          </div>
          {session && (
            <div className="flex items-center gap-3 text-[14px]">
              <span className="hidden max-w-[240px] truncate text-white/85 sm:block">{session.email}</span>
              <button
                type="button"
                onClick={() => logout()}
                className="min-h-11 rounded-md px-2 font-bold text-white underline decoration-2 underline-offset-4 hover:text-accent"
              >
                Keluar
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        {session ? (
          <Workspace session={session} googleClientId={googleClientId} watermarkFont={watermarkFont} onLoginExpired={logout} />
        ) : (
          <LoginScreen clientId={googleClientId} notice={loginNotice} onLoggedIn={handleLoggedIn} />
        )}
      </main>
    </div>
  );
}

const MISSING_CLIENT_ID =
  "Login Google belum disetel di website: isi NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID di environment Hostinger, lalu deploy ulang.";

function LoginScreen({
  clientId,
  notice,
  onLoggedIn,
}: {
  clientId: string;
  notice: string;
  onLoggedIn: (session: AppSession) => void;
}) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ status: "loading" | "ready" | "working" | "error"; message: string }>(() =>
    clientId ? { status: "loading", message: "" } : { status: "error", message: MISSING_CLIENT_ID },
  );

  useEffect(() => {
    const target = buttonRef.current;
    if (!clientId || !target) return;
    renderGoogleSignInButton(target, clientId, async (idToken) => {
      setState({ status: "working", message: "" });
      try {
        onLoggedIn(await exchangeGoogleIdToken(idToken));
      } catch (error) {
        setState({ status: "error", message: error instanceof Error ? error.message : "Login gagal, coba lagi." });
      }
    })
      .then(() => setState((prev) => (prev.status === "loading" ? { status: "ready", message: "" } : prev)))
      .catch((error: Error) => setState({ status: "error", message: error.message }));
  }, [clientId, onLoggedIn]);

  return (
    <div className="mx-auto max-w-[560px] py-8 sm:py-14">
      <h1 className="text-[2rem] font-extrabold leading-tight tracking-tight text-ink sm:text-[2.5rem]">
        Watermark Pro di{" "}
        <span className="font-serif font-semibold italic text-ink-3">komputer</span>
      </h1>
      <p className="mt-4 text-[17px] leading-relaxed text-ink">
        Khusus fotografer Watermark Pro. Pasang watermark, unggah ke Google Drive, dan buat sesi CariFoto langsung dari
        folder kamera di komputer.
      </p>
      <p className="mt-3 text-[15px] leading-relaxed text-muted">
        Login dengan akun Google yang sama dengan di aplikasi HP, supaya kredit AI dan sesimu sama.
      </p>

      <div className="mt-8 min-h-[52px]" aria-busy={state.status === "loading" || state.status === "working"}>
        <div ref={buttonRef} className={state.status === "working" ? "hidden" : ""} />
        {state.status === "loading" && <p className="text-[15px] text-muted">Menyiapkan login Google...</p>}
        {state.status === "working" && <p className="text-[15px] font-semibold text-ink">Memeriksa akun...</p>}
      </div>
      {notice && (
        <div className="mt-5">
          <Notice tone="warn">{notice}</Notice>
        </div>
      )}
      {state.status === "error" && (
        <div className="mt-5">
          <Notice tone="error">{state.message}</Notice>
        </div>
      )}

      <div className="mt-10 border-t border-line pt-6 text-[15px] leading-relaxed text-muted">
        <p>
          Paling lancar di <span className="font-semibold text-ink">Chrome atau Edge</span> di komputer: hasil bisa disimpan
          ke folder dan langsung diunggah.
        </p>
        <p className="mt-3">
          Rider yang mencari foto?{" "}
          <Link href="/" className="font-bold text-ink underline decoration-2 underline-offset-4">
            Cari fotomu di beranda CariFotoku
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

function Workspace({
  session,
  googleClientId,
  watermarkFont,
  onLoginExpired,
}: {
  session: AppSession;
  googleClientId: string;
  watermarkFont: string;
  onLoginExpired: (notice?: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [exportsFinished, setExportsFinished] = useState(0);
  const [settings, setSettings] = useState<WmSettings>(() => loadSettings());
  const [profile, setProfile] = useState<PhotographerProfile | null>(null);
  const [profileError, setProfileError] = useState("");
  const [logo, setLogo] = useState<ImageBitmap | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoError, setLogoError] = useState("");
  const [driveNeedsAuth, setDriveNeedsAuth] = useState(false);
  const [geminiKeys, setGeminiKeys] = useState<GeminiKey[]>(() => loadGeminiKeys());
  const updateGeminiKeys = useCallback((keys: GeminiKey[]) => {
    saveGeminiKeys(keys);
    setGeminiKeys(keys);
  }, []);
  const driveTokens = useMemo(
    () => new DriveTokenManager(googleClientId, session.email, setDriveNeedsAuth),
    [googleClientId, session.email],
  );

  const applyProfileResult = useCallback(
    (result: PhotographerProfile | Error) => {
      if (!(result instanceof Error)) {
        setProfile(result);
        setProfileError("");
      } else if (isAppTokenError(result)) {
        onLoginExpired("Login sudah kedaluwarsa. Login lagi untuk melanjutkan.");
      } else {
        setProfileError(result.message || "Data akun belum terbaca.");
      }
    },
    [onLoginExpired],
  );

  const refreshProfile = useCallback(() => {
    void loadProfile(session).then(applyProfileResult);
  }, [session, applyProfileResult]);

  useEffect(() => {
    let cancelled = false;
    void loadProfile(session).then((result) => {
      if (!cancelled) applyProfileResult(result);
    });
    return () => {
      cancelled = true;
    };
  }, [session, applyProfileResult]);


  // Logo dari penyimpanan browser.
  const showLogo = useCallback(async (blob: Blob | null) => {
    if (!blob) {
      setLogo((old) => {
        old?.close();
        return null;
      });
      setLogoUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return null;
      });
      return;
    }
    const bitmap = await createImageBitmap(blob);
    setLogo((old) => {
      old?.close();
      return bitmap;
    });
    setLogoUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(blob);
    });
  }, []);

  useEffect(() => {
    loadLogoBlob()
      .then(showLogo)
      .catch(() => setLogoError("Logo tersimpan tidak bisa dibaca. Pilih logo lagi."));
  }, [showLogo]);

  const updateSettings = useCallback((patch: Partial<WmSettings>) => {
    setSettings((prev) => {
      const next = normalizeSettings({ ...prev, ...patch });
      saveSettings(next);
      return next;
    });
  }, []);

  async function pickLogo(file: File) {
    setLogoError("");
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError("Logo terlalu besar (maksimal 15 MB).");
      return;
    }
    try {
      await showLogo(file);
      await saveLogoBlob(file);
    } catch {
      setLogoError("File ini tidak bisa dipakai sebagai logo. Pilih PNG atau JPG lain.");
    }
  }

  async function removeLogo() {
    setLogoError("");
    await deleteLogoBlob().catch(() => undefined);
    await showLogo(null);
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[1.7rem] font-extrabold tracking-tight text-ink sm:text-[2rem]">
            {profile?.name ? `Halo, ${profile.name}` : "Ekspor dari komputer"}
          </h1>
          <p className="mt-1 text-[15px] text-muted">
            {profile
              ? settings.aiMode === "free"
                ? `Mode AI: Gratis (API key sendiri) · sisa kredit ${new Intl.NumberFormat("id-ID").format(profile.credits)}`
                : `Mode AI: API Berbayar · sisa kredit ${new Intl.NumberFormat("id-ID").format(profile.credits)}`
              : profileError
                ? "Sisa kredit belum terbaca."
                : "Membaca data akun..."}
          </p>
        </div>
        {!logo && tab === "export" && (
          <button
            type="button"
            onClick={() => setTab("watermark")}
            className="min-h-11 rounded-md px-1 text-[15px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
          >
            Belum ada logo, atur watermark dulu
          </button>
        )}
      </div>
      {profileError && (
        <div className="mt-4">
          <Notice tone="warn">
            {profileError}{" "}
            <button type="button" onClick={refreshProfile} className="font-bold underline decoration-2 underline-offset-4">
              Coba lagi
            </button>
          </Notice>
        </div>
      )}

      <div role="tablist" aria-label="Menu Watermark Pro" className="mt-6 flex gap-1 overflow-x-auto border-b border-line no-scrollbar">
        {TABS.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              id={`tab-${item.key}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`panel-${item.key}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(item.key)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                const index = TABS.findIndex((t) => t.key === tab);
                const next = TABS[(index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
                setTab(next.key);
                document.getElementById(`tab-${next.key}`)?.focus();
              }}
              className={`relative min-h-12 shrink-0 px-4 text-[16px] font-bold transition-colors ${
                active ? "text-ink" : "text-muted hover:text-ink"
              }`}
            >
              {item.label}
              {active && <span aria-hidden="true" className="absolute inset-x-3 -bottom-px h-1 rounded-full bg-ink" />}
            </button>
          );
        })}
      </div>

      {tab === "dashboard" && (
        <div id="panel-dashboard" role="tabpanel" aria-labelledby="tab-dashboard" className="pt-8">
          <DashboardPanel
            session={session}
            credits={profile ? profile.credits : null}
            instagram={settings.instagram}
            driveAccount={loadDriveAccount(session.email)}
            refreshKey={exportsFinished}
            onStartExport={() => setTab("export")}
            onLoginExpired={(message) => onLoginExpired(message)}
          />
        </div>
      )}
      {/* Panel Ekspor tetap terpasang saat pindah tab, supaya ekspor yang berjalan tidak terputus. */}
      <div id="panel-export" role="tabpanel" aria-labelledby="tab-export" hidden={tab !== "export"} className="pt-8">
        <ExportPanel
          session={session}
          credits={profile ? profile.credits : null}
          settings={settings}
          logo={logo}
          watermarkFont={watermarkFont}
          driveTokens={driveTokens}
          driveNeedsAuth={driveNeedsAuth}
          geminiKeys={geminiKeys}
          onGeminiKeysChange={updateGeminiKeys}
          onOpenAiTab={() => setTab("ai")}
          onExportFinished={() => {
            refreshProfile();
            setExportsFinished((n) => n + 1);
          }}
          onLoginExpired={(message) => onLoginExpired(message)}
        />
      </div>
      {tab === "watermark" && (
        <div id="panel-watermark" role="tabpanel" aria-labelledby="tab-watermark" className="pt-8">
          <WatermarkPanel
            settings={settings}
            onChange={updateSettings}
            logo={logo}
            logoUrl={logoUrl}
            logoError={logoError}
            onPickLogo={pickLogo}
            onRemoveLogo={removeLogo}
            watermarkFont={watermarkFont}
          />
        </div>
      )}
      {tab === "ai" && (
        <div id="panel-ai" role="tabpanel" aria-labelledby="tab-ai" className="pt-8">
          <CreditPanel
            email={session.email}
            credits={profile ? profile.credits : null}
            aiMode={settings.aiMode}
            onAiModeChange={(aiMode) => updateSettings({ aiMode })}
            keys={geminiKeys}
            onKeysChange={updateGeminiKeys}
          />
        </div>
      )}
      {tab === "folder" && (
        <div id="panel-folder" role="tabpanel" aria-labelledby="tab-folder" className="pt-8">
          <FolderPanel settings={settings} onChange={updateSettings} />
        </div>
      )}
      {(tab === "watermark" || tab === "ai" || tab === "folder") && (
        <p className="mt-8 border-t border-line pt-4 text-[14px] text-muted">
          Pengaturan tersimpan otomatis di browser ini. Pengaturan di HP tidak ikut berubah.
        </p>
      )}
    </div>
  );
}

async function loadProfile(session: AppSession): Promise<PhotographerProfile | Error> {
  try {
    return await fetchProfile(session);
  } catch (error) {
    return error instanceof Error ? error : new Error("Data akun belum terbaca.");
  }
}
