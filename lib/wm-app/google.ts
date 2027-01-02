// Login Google (Google Identity Services) untuk halaman fotografer /app.
// - ID token: bukti login, ditukar ke token aplikasi lewat fungsi server app-session.
// - Token akses Drive (izin drive.file, sama dengan aplikasi HP): berlaku ~1 jam, diminta lewat klik.

// Client ID Google dibaca server saat halaman dibuka (app/app/page.tsx), lalu dikirim ke sini.
export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const GIS_SRC = "https://accounts.google.com/gsi/client";

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrides?: { prompt?: string; hint?: string }) => void;
}

interface GoogleAccounts {
  id: {
    initialize: (config: Record<string, unknown>) => void;
    renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
    disableAutoSelect: () => void;
  };
  oauth2: {
    initTokenClient: (config: Record<string, unknown>) => GoogleTokenClient;
    revoke: (token: string, done?: () => void) => void;
  };
}

declare global {
  interface Window {
    google?: { accounts?: GoogleAccounts };
  }
}

let gisPromise: Promise<GoogleAccounts> | null = null;

/** Memuat skrip login Google sekali saja. */
export function loadGoogleIdentity(): Promise<GoogleAccounts> {
  if (typeof window === "undefined") return Promise.reject(new Error("Hanya di browser"));
  if (window.google?.accounts) return Promise.resolve(window.google.accounts);
  if (gisPromise) return gisPromise;
  gisPromise = new Promise<GoogleAccounts>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GIS_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts) resolve(window.google.accounts);
      else reject(new Error("Login Google tidak termuat."));
    };
    script.onerror = () => {
      gisPromise = null;
      reject(new Error("Login Google tidak bisa dimuat. Cek koneksi internet, lalu muat ulang halaman."));
    };
    document.head.appendChild(script);
  });
  return gisPromise;
}

/** Menampilkan tombol "Login dengan Google". onCredential menerima ID token. */
export async function renderGoogleSignInButton(
  parent: HTMLElement,
  clientId: string,
  onCredential: (idToken: string) => void,
): Promise<void> {
  const accounts = await loadGoogleIdentity();
  accounts.id.initialize({
    client_id: clientId,
    callback: (response: GoogleCredentialResponse) => {
      if (response.credential) onCredential(response.credential);
    },
    auto_select: false,
    cancel_on_tap_outside: true,
    ux_mode: "popup",
    use_fedcm_for_button: true,
  });
  parent.replaceChildren();
  accounts.id.renderButton(parent, {
    type: "standard",
    theme: "filled_blue",
    size: "large",
    text: "signin_with",
    shape: "rectangular",
    locale: "id",
    width: Math.min(320, Math.max(200, parent.clientWidth || 280)),
  });
}

export function signOutGoogle() {
  window.google?.accounts?.id.disableAutoSelect();
}

export class DriveAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DriveAuthError";
  }
}

const TOKEN_STORAGE_KEY = "wmpro_web_drive_token_v1";

/** Dipanggil saat keluar: token Drive di tab ini dilupakan (izin di akun Google tetap ada). */
export function forgetStoredDriveToken() {
  try {
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // sessionStorage tidak tersedia: tidak ada yang perlu dihapus.
  }
}

/**
 * Token akses Google Drive. Google mewajibkan jendela izin dibuka dari klik pengguna, jadi
 * saat token habis (setelah ~1 jam) ekspor berhenti sebentar dan menunggu klik "Perpanjang izin".
 * Token disimpan di sessionStorage selama masih berlaku, supaya memuat ulang halaman tidak
 * memutus koneksi Drive (hilang sendiri saat tab ditutup).
 */
export class DriveTokenManager {
  private token = "";
  private expiresAt = 0;
  private pending: { resolve: (t: string) => void; reject: (e: Error) => void } | null = null;
  private waiters: Array<(token: string) => void> = [];

  constructor(
    private readonly clientId: string,
    private readonly loginHint: string,
    private readonly onNeedsAuth: (needed: boolean) => void,
  ) {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? "null");
      if (saved?.email === loginHint && typeof saved.token === "string" && Number(saved.expiresAt) > Date.now()) {
        this.token = saved.token;
        this.expiresAt = Number(saved.expiresAt);
      }
    } catch {
      // Tanpa token tersimpan: minta izin saat dibutuhkan.
    }
  }

  private persist() {
    try {
      if (this.token) {
        window.sessionStorage.setItem(
          TOKEN_STORAGE_KEY,
          JSON.stringify({ email: this.loginHint, token: this.token, expiresAt: this.expiresAt }),
        );
      } else {
        window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    } catch {
      // sessionStorage penuh/ditolak: token tetap dipakai selama halaman terbuka.
    }
  }

  /** Token masih berlaku minimal `minRemainingMs`. */
  hasValidToken(minRemainingMs = 90_000): boolean {
    return Boolean(this.token) && this.expiresAt - Date.now() > minRemainingMs;
  }

  /** Dipanggil dari klik tombol: membuka jendela izin Google. */
  async requestFromClick(): Promise<string> {
    const accounts = await loadGoogleIdentity();
    const token = await new Promise<string>((resolve, reject) => {
      this.pending = { resolve, reject };
      const client = accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope: DRIVE_FILE_SCOPE,
        hint: this.loginHint,
        callback: (response: GoogleTokenResponse) => {
          const pending = this.pending;
          this.pending = null;
          if (!pending) return;
          const granted = (response.scope ?? "").split(" ").includes(DRIVE_FILE_SCOPE);
          if (response.error || !response.access_token) {
            pending.reject(new DriveAuthError("Izin Google Drive tidak diberikan."));
          } else if (!granted) {
            pending.reject(
              new DriveAuthError("Centang izin Google Drive di jendela Google supaya foto bisa diunggah."),
            );
          } else {
            const seconds = Number(response.expires_in) || 3600;
            this.token = response.access_token;
            this.expiresAt = Date.now() + seconds * 1000;
            this.persist();
            pending.resolve(response.access_token);
          }
        },
        error_callback: (error: { type?: string }) => {
          const pending = this.pending;
          this.pending = null;
          pending?.reject(
            new DriveAuthError(
              error?.type === "popup_closed"
                ? "Jendela izin Google ditutup sebelum selesai."
                : "Jendela izin Google tidak bisa dibuka. Izinkan pop-up untuk carifotoku.com lalu coba lagi.",
            ),
          );
        },
      });
      client.requestAccessToken({ prompt: "" });
    });
    this.onNeedsAuth(false);
    const waiters = this.waiters;
    this.waiters = [];
    waiters.forEach((resolve) => resolve(token));
    return token;
  }

  /**
   * Dipakai mesin ekspor. Kalau token hampir habis, atau token yang sedang dipakai baru saja ditolak
   * Drive (`rejectedToken`), menunggu sampai pengguna mengklik "Perpanjang izin Google Drive".
   */
  getToken = async (rejectedToken?: string): Promise<string> => {
    if (rejectedToken && rejectedToken === this.token) this.expiresAt = 0;
    if (this.hasValidToken()) return this.token;
    this.onNeedsAuth(true);
    return new Promise<string>((resolve) => this.waiters.push(resolve));
  };

  /** Membatalkan semua yang sedang menunggu izin (misalnya ekspor dihentikan). */
  cancelWaiting() {
    this.waiters = [];
    this.onNeedsAuth(false);
  }

  /** Lupakan token di browser ini (misalnya saat keluar) tanpa mencabut izin di akun Google. */
  forget() {
    this.token = "";
    this.expiresAt = 0;
    this.persist();
  }

  /** Cabut izin di akun Google (dipakai kalau akun Drive yang dipilih salah). */
  revoke() {
    if (this.token) window.google?.accounts?.oauth2.revoke(this.token);
    this.forget();
  }
}
