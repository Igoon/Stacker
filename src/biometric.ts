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
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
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
          // "discouraged": jangan buat kredensial discoverable. Tanpa ini, OS
          // bisa menawarkan kredensial di konteks/browser lain (data berbeda),
          // sehingga verifikasi bisa membuka konteks yang salah.
          residentKey: "discouraged",
          requireResidentKey: false,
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
