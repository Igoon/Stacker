// biometric.ts — buka cepat via WebAuthn platform authenticator (sidik jari/Face ID).
// Catatan keamanan: ini HANYA gerbang UI (data tetap plaintext di OPFS), sama
// seperti PIN. Tidak mengenkripsi apa pun; PIN tetap wajib sebagai cadangan.
const CRED_KEY = "stacker-bio-cred";
const ENABLED_KEY = "stacker-bio-on";

function b64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function unb64(s: string): ArrayBuffer {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}

function random(n: number): ArrayBuffer {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out.buffer;
}

export async function bioAvailable(): Promise<boolean> {
  if (typeof window === "undefined" || !window.PublicKeyCredential) return false;
  // iOS/iPadOS mode terpasang (standalone): WebAuthn bisa "melompat" ke konteks
  // Safari yang punya penyimpanan berbeda (data tampak kosong). Nonaktifkan di
  // sana; PIN tetap jadi jalur utama.
  if (isIosStandalone()) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

function isIosStandalone(): boolean {
  try {
    const ua = navigator.userAgent || "";
    const ios = /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1);
    const standalone =
      (navigator as unknown as { standalone?: boolean }).standalone === true ||
      window.matchMedia?.("(display-mode: standalone)").matches === true;
    return ios && standalone;
  } catch {
    return false;
  }
}

export function bioEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) === "1" && !!localStorage.getItem(CRED_KEY);
  } catch {
    return false;
  }
}

export async function bioEnroll(): Promise<{ ok: boolean; error?: string }> {
  if (isIosStandalone()) {
    return {
      ok: false,
      error: "Di iPhone/iPad mode terpasang, sidik jari membuka konteks Safari yang datanya terpisah. Gunakan PIN.",
    };
  }
  if (!(await bioAvailable())) {
    return { ok: false, error: "Perangkat/browser ini tidak mendukung sidik jari." };
  }
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: random(32),
        rp: { name: "Stacker", id: location.hostname || "localhost" },
        user: {
          id: random(16),
          name: "stacker-local",
          displayName: "Stacker",
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        timeout: 60_000,
        attestation: "none",
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
          // "preferred": izinkan kredensial discoverable (resident key). Pada
          // Android/iOS, kredensial non-resident ("discouraged") bisa dirutekan
          // ke konteks browser lain sehingga data terlihat kosong. "preferred"
          // menjaga kredensial tetap di authenticator platform aplikasi.
          residentKey: "preferred",
        },
      },
    })) as PublicKeyCredential | null;
    if (!cred) return { ok: false, error: "Pendaftaran dibatalkan." };
    localStorage.setItem(CRED_KEY, b64(cred.rawId));
    localStorage.setItem(ENABLED_KEY, "1");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message || "Gagal mendaftarkan sidik jari." };
  }
}

export async function bioVerify(): Promise<boolean> {
  let id = "";
  try {
    id = localStorage.getItem(CRED_KEY) ?? "";
  } catch {
    return false;
  }
  if (!id) return false;
  try {
    const res = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        timeout: 60_000,
        userVerification: "required",
        allowCredentials: [{ type: "public-key", id: unb64(id) }],
      },
    });
    return !!res;
  } catch {
    return false;
  }
}

export function bioDisable(): void {
  try {
    localStorage.removeItem(CRED_KEY);
    localStorage.removeItem(ENABLED_KEY);
  } catch {
    // localStorage bisa diblokir; abaikan.
  }
}
