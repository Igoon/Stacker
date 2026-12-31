// main.ts — UI chat di main thread. Semua logika + DB berjalan di worker.
import "./style.css";
import { startsWithCommand } from "./commands";
import { shortRp } from "./chart";
import { catIconSvg, ICON_OPTIONS } from "./ui/icons";
import {
  daysSince,
  fmtDate,
  fmtRp,
  fmtShortRp,
  isNewer,
  saveFile,
  timeStr,
  todayStr,
  txMetaText,
  txTitle,
} from "./ui/format";
import {
  haptic,
  initAudioUnlock,
  isHapticOn,
  isSoundOn,
  playTing,
  setHapticOn,
  setSoundOn,
  unlockAudio,
} from "./ui/sound";
import { createDialogController } from "./ui/dialogs";
import {
  addHistoryEntry,
  HISTORY_LIMIT,
  normalizeHistoryEntry,
  shouldRememberCommand,
} from "./history";
import {
  DEFAULT_THEME,
  isThemeId,
  THEMES,
  themeById,
  themeVars,
  type ThemeId,
} from "./themes";
import type { Tx } from "./db";
import {
  folderAction,
  folderButtonLabel,
  folderPermission,
  forgetFolder,
  getFolder,
  pickFolder,
  pruneBackups,
  supportsFolderBackup,
  writeBackupFile,
  type FolderHandle,
} from "./folder";

interface Reply {
  id: number;
  ok: boolean;
  text?: string;
  txs?: Tx[];
  removedIds?: number[];
  file?: { name: string; content: string };
  pre?: boolean;
  svg?: string;
  help?: boolean;
  error?: string;
}

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });

// True saat user menekan "Muat ulang": SW baru diaktifkan lalu halaman reload.
let swReloading = false;
// Cegah banner update tampil sebelum versi app yang berjalan diketahui
// (menghindari "update" palsu saat app sudah di versi terbaru).
let pendingUpdateCheck = false;
let checkUpdateWhenReady: (() => void) | null = null;
let latestVersion = "";
let activeBuild = "";
let latestBuild = "";

function getActiveBuild(): Promise<string> {
  if (activeBuild) return Promise.resolve(activeBuild);
  const ctrl = navigator.serviceWorker?.controller;
  if (!ctrl) return Promise.resolve("");
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const timer = window.setTimeout(() => resolve(""), 800);
    ch.port1.onmessage = (ev: MessageEvent<{ build?: string }>) => {
      window.clearTimeout(timer);
      activeBuild = String(ev.data?.build ?? "");
      resolve(activeBuild);
    };
    try {
      ctrl.postMessage({ type: "GET_CACHE" }, [ch.port2]);
    } catch {
      window.clearTimeout(timer);
      resolve("");
    }
  });
}

async function fetchRemoteVersion(): Promise<{ version: string; build: string; notes: string[] } | null> {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const v = (await res.json()) as { version?: string; build?: string; notes?: string[] };
    const version = String(v.version ?? "");
    const build = String(v.build ?? "");
    const notes = Array.isArray(v.notes) ? v.notes.map(String) : [];
    if (version) latestVersion = version;
    if (build) latestBuild = build;
    return { version, build, notes };
  } catch {
    return null;
  }
}

// Service worker: cache app shell. Kalau SW baru mengambil alih, tampilkan bar
// "Muat ulang" — jangan reload otomatis supaya input user tak hilang.
if ("serviceWorker" in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  // Tampilkan versi baru + catatan rilis (dari version.json hasil build) supaya
  // user tahu apa yang di-update, bukan sekadar "versi baru".
  const showUpdateBar = async (): Promise<void> => {
    // Tunggu sampai versi app yang berjalan diketahui; kalau dipanggil lebih
    // awal, tandai pending dan ulangi setelah worker "ready".
    if (!appVersion) {
      pendingUpdateCheck = true;
      return;
    }
    const bar = document.getElementById("update");
    if (!bar) return;
    const title = document.getElementById("updateTitle");
    const list = document.getElementById("updateNotes");
    const curBuild = await getActiveBuild();
    const remote = await fetchRemoteVersion();
    const ver = remote?.version ?? "";
    const build = remote?.build ?? "";
    const newerVer = !!(ver && appVersion && isNewer(ver, appVersion));
    const newerBuild = !!(build && curBuild && build !== curBuild);

    if (remote && ver && appVersion && !newerVer && !newerBuild) {
      bar.hidden = true;
      return;
    }
    if (list && remote && remote.notes.length > 0) {
      list.replaceChildren();
      for (const n of remote.notes.slice(0, 5)) {
        const li = document.createElement("li");
        li.textContent = n;
        list.appendChild(li);
      }
      list.hidden = false;
    }
    if (title) {
      if (newerVer) {
        title.textContent = `Versi baru ${ver}${appVersion ? ` — kamu di v${appVersion}` : ""}`;
      } else if (newerBuild && ver) {
        title.textContent = `Pembaruan tersedia (build baru v${ver})`;
      } else {
        title.textContent = ver
          ? `Versi baru ${ver}${appVersion ? ` — kamu di v${appVersion}` : ""}`
          : `Versi baru tersedia${appVersion ? ` (kamu di v${appVersion})` : ""}`;
      }
    }
    bar.hidden = false;
  };
  // Dipanggil setelah worker siap (appVersion diketahui) untuk memutuskan
  // apakah banner update perlu ditampilkan.
  checkUpdateWhenReady = () => {
    if (pendingUpdateCheck) {
      pendingUpdateCheck = false;
      void showUpdateBar();
    }
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (swReloading) {
      window.location.reload();
      return;
    }
    if (!hadController) return;
    void showUpdateBar();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(new URL(/* @vite-ignore */ "../sw.js", import.meta.url), {
        scope: "./",
        // Selalu ambil sw.js dari jaringan, bukan cache HTTP (GitHub Pages
        // meng-cache sw.js 10 menit) -> update terdeteksi tiap app dibuka.
        updateViaCache: "none",
      })
      .then((reg) => {
        // Cek update segera, lalu berkala; juga saat kembali ke foreground.
        const check = () => {
          void reg.update().catch(() => undefined);
          if (reg.waiting && navigator.serviceWorker.controller) void showUpdateBar();
        };
        check();
        window.setInterval(check, 30 * 60 * 1000);
        document.addEventListener("visibilitychange", () => {
          if (!document.hidden) check();
        });
        // SW baru sudah menunggu (belum aktif) → tawarkan Muat ulang.
        if (reg.waiting && navigator.serviceWorker.controller) void showUpdateBar();
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", () => {
            if (nw.state === "installed" && navigator.serviceWorker.controller) {
              void showUpdateBar();
            }
          });
        });
      })
      .catch((e) => console.warn("[sw] gagal registrasi:", e));
  });
}

// Perbarui paksa (tombol "Periksa pembaruan"): cek SW baru, bila ada aktifkan +
// muat ulang. Berguna saat banner update tak muncul pada PWA yang terinstall.
function waitInstalled(reg: ServiceWorkerRegistration, timeoutMs = 8000): Promise<ServiceWorker | null> {
  return new Promise((resolve) => {
    if (reg.waiting) return resolve(reg.waiting);
    const watch = (w: ServiceWorker | null): void => {
      if (!w) {
        resolve(null);
        return;
      }
      w.addEventListener("statechange", function h() {
        if (w.state === "installed") {
          w.removeEventListener("statechange", h);
          resolve(w);
        } else if (w.state === "redundant") {
          w.removeEventListener("statechange", h);
          resolve(null);
        }
      });
    };
    if (reg.installing) {
      watch(reg.installing);
      return;
    }
    const onFound = () => {
      reg.removeEventListener("updatefound", onFound);
      watch(reg.installing);
    };
    reg.addEventListener("updatefound", onFound);
    window.setTimeout(() => {
      reg.removeEventListener("updatefound", onFound);
      resolve(reg.waiting ?? null);
    }, timeoutMs);
  });
}

async function forceUpdate(silent = false, target = ""): Promise<void> {
  if (!("serviceWorker" in navigator)) {
    if (!silent) window.location.reload();
    return;
  }
  if (!silent) showToast("Memeriksa pembaruan…");
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) {
    if (!silent) window.location.reload();
    return;
  }
  try {
    await reg.update();
  } catch {
    if (!silent) showToast("Tak bisa memeriksa (offline?).");
    return;
  }
  const w = await waitInstalled(reg, silent ? 5000 : 8000);
  if (w) {
    swReloading = true;
    showToast(target ? `Memperbarui ke v${target}…` : "Memperbarui…");
    w.postMessage({ type: "SKIP_WAITING" });
    window.setTimeout(() => window.location.reload(), 1200);
    return;
  }
  const curBuild = await getActiveBuild();
  const remote = await fetchRemoteVersion();
  const newerVer = !!(remote?.version && appVersion && isNewer(remote.version, appVersion));
  const newerBuild = !!(remote?.build && curBuild && remote.build !== curBuild);
  if (newerVer || newerBuild) {
    showToast(
      remote?.version ? `Menyegarkan cache ke v${remote.version}…` : "Menyegarkan cache aplikasi…"
    );
    try {
      for (const k of await caches.keys()) {
        if (k.startsWith("stacker-")) await caches.delete(k);
      }
      await reg.unregister();
    } catch {
      // abaikan; tetap muat ulang
    }
    window.location.reload();
    return;
  }
  if (!silent) {
    showToast("Sudah versi & build terbaru.");
  }
}

// Saat app dibuka: kalau server sudah punya versi lebih baru, terapkan otomatis
// (aktifkan SW baru + reload) sekali per versi. Mencegah PWA "terjebak" lama.
let autoUpdateTried = false;
async function maybeAutoUpdate(): Promise<void> {
  if (autoUpdateTried) return;
  autoUpdateTried = true;
  const curBuild = await getActiveBuild();
  const remote = await fetchRemoteVersion();
  if (!remote || !remote.version || !appVersion) return;
  const newerVer = isNewer(remote.version, appVersion);
  const newerBuild = !!(remote.build && curBuild && remote.build !== curBuild);
  if (!newerVer && !newerBuild) return;
  const updateKey = remote.build ? `${remote.version}-${remote.build}` : remote.version;
  try {
    if (sessionStorage.getItem("stacker-auto-updated") === updateKey) return;
    sessionStorage.setItem("stacker-auto-updated", updateKey);
  } catch {
    // sessionStorage bisa diblokir; tetap coba.
  }
  await forceUpdate(true, remote.version);
}

// Ambil versi terbaru dari server untuk ditampilkan di Info/Tentang.
async function refreshLatestVersion(): Promise<void> {
  await Promise.all([getActiveBuild(), fetchRemoteVersion()]);
}

let ready = false;
let reqId = 0;
const pending = new Map<number, (r: Reply & Record<string, unknown>) => void>();

function call(msg: Record<string, unknown>): Promise<Reply & Record<string, unknown>> {
  const id = ++reqId;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    worker.postMessage({ id, ...msg });
  });
}

worker.onmessage = (ev: MessageEvent<{ id: number } & Record<string, unknown>>) => {
  const m = ev.data;
  if (m.id === -1) {
    if (m.type === "ready") {
      ready = true;
      appVersion = String(m.version ?? "");
      setSub(`v${m.version}`);
      checkUpdateWhenReady?.();
      void maybeAutoUpdate();
      void nowReady();
    } else if (m.type === "error") {
      setSub("gagal inisialisasi DB");
      addBubble(
        "Gagal buka database: " + (m.message ?? "tidak diketahui") +
          "\n\nKemungkinan penyebab:\n" +
          "• iOS/iPadOS < 16.4 — OPFS belum didukung (update iOS).\n" +
          "• Tab/app lain masih terbuka — tutup dulu (hanya 1 tab).\n" +
          "• Mode incognito/private — storage dibatasi, pakai tab normal.",
        "bot"
      );
    }
    return;
  }
  const resolve = pending.get(m.id);
  if (resolve) {
    pending.delete(m.id);
    resolve(m as Reply & Record<string, unknown>);
  }
};

const chat = document.getElementById("chat")!;
const input = document.getElementById("input") as HTMLInputElement;
const saldoEl = document.getElementById("saldo")!;
const saldoTotEl = document.getElementById("saldoTot")!;
const saldoIoEl = document.getElementById("saldoIo")!;
const saldoEyeEl = document.getElementById("saldoEye")!;
const subEl = document.getElementById("sub")!;
const busyEl = document.getElementById("busy")!;
const chipsEl = document.getElementById("chips")!;
const suggestEl = document.getElementById("suggest")!;
const previewEl = document.getElementById("parsePreview")!;
let previewTimer: number | undefined;
let previewSeq = 0;

function hideParsePreview(): void {
  if (previewTimer) window.clearTimeout(previewTimer);
  previewTimer = undefined;
  previewSeq++;
  previewEl.hidden = true;
  previewEl.textContent = "";
}

function renderParsePreview(r: Record<string, unknown>): void {
  const kind = String(r.kind ?? "none");
  if (kind === "none") {
    hideParsePreview();
    return;
  }
  type PreviewItem = {
    jumlah?: number;
    tipe?: string;
    kategori?: string;
    akun?: string | null;
  };
  const items = Array.isArray(r.items) ? (r.items as PreviewItem[]) : [];
  const fmtItem = (it: PreviewItem): string =>
    `${it.tipe === "masuk" ? "+" : "−"}${fmtRp(Number(it.jumlah ?? 0))} ${it.kategori ?? ""}${
      it.akun ? ` · ${it.akun}` : ""
    }`;
  let line = "";
  let warn = kind === "risky";
  if (kind === "risky" && r.label) {
    line = `${String(r.label)}: ${String(r.warning ?? "periksa sebelum Enter.")}`;
  } else if (items.length > 1) {
    const shown = items.slice(0, 2).map(fmtItem).join(" · ");
    line = `Pratinjau ${items.length} transaksi: ${shown}${items.length > 2 ? " …" : ""}${
      r.warning ? ` — ${String(r.warning)}` : ""
    }`;
    warn = true;
  } else if (items.length === 1) {
    const it = items[0];
    const dir = it.tipe === "masuk" ? "masuk" : "keluar";
    line = `Pratinjau: ${fmtItem(it)} (${dir})${
      r.warning ? ` — ${String(r.warning)}` : ""
    }`;
    if (r.lowConfidence) warn = true;
  } else if (r.warning) {
    line = String(r.warning);
  }
  previewEl.textContent = line;
  previewEl.classList.toggle("warn", warn);
  previewEl.hidden = !line;
}

// Pratinjau lokal (worker, tanpa AI/simpan) dengan debounce singkat.
function scheduleParsePreview(): void {
  const text = input.value.trim();
  if (!text) {
    hideParsePreview();
    return;
  }
  if (previewTimer) window.clearTimeout(previewTimer);
  const seq = ++previewSeq;
  previewTimer = window.setTimeout(async () => {
    previewTimer = undefined;
    if (seq !== previewSeq || !ready) return;
    try {
      const r = await call({ type: "preview", text });
      if (seq !== previewSeq) return;
      if (!r.ok) {
        previewEl.hidden = true;
        return;
      }
      renderParsePreview(r);
    } catch {
      if (seq === previewSeq) previewEl.hidden = true;
    }
  }, 160);
}
const quickEl = document.getElementById("quick");
const quickMoreRow = document.getElementById("quickMoreRow");
const quickMoreBtn = document.getElementById("quickMoreBtn") as HTMLButtonElement | null;
function setQuickMore(open: boolean): void {
  if (!quickMoreBtn || !quickMoreRow) return;
  quickMoreRow.hidden = !open;
  quickMoreBtn.setAttribute("aria-expanded", String(open));
  quickMoreBtn.textContent = open ? "× Tutup" : "⋯ Lainnya";
  if (chatAtBottom) scrollChatToBottom();
}
if (quickMoreBtn && quickMoreRow) {
  quickMoreBtn.onclick = () => setQuickMore(quickMoreRow.hidden);
  quickMoreRow.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("button")) setQuickMore(false);
  });
}
for (const row of [quickEl, quickMoreRow]) {
  if (!row) continue;
  for (const b of row.querySelectorAll<HTMLButtonElement>("button[data-cmd]")) {
    b.onclick = () => {
      input.value = b.dataset.cmd ?? "";
      void send();
    };
  }
  for (const b of row.querySelectorAll<HTMLButtonElement>("button[data-fill]")) {
    b.onclick = () => {
      input.value = b.dataset.fill ?? "";
      input.focus();
      updateSuggest();
    };
  }
}
const undoBar = document.getElementById("undoBar");
const undoBtn = document.getElementById("undo") as HTMLButtonElement;
const redoBtn = document.getElementById("redo") as HTMLButtonElement;
const persistBtn = document.getElementById("persistStorage") as HTMLButtonElement;
const historyBtn = document.getElementById("history") as HTMLButtonElement;
const histModal = document.getElementById("histModal")!;
const histList = document.getElementById("histList")!;

// App shortcut (manifest ?action=catat|ringkasan|cari).
let launchAction: string | null = null;
try {
  launchAction = new URLSearchParams(location.search).get("action");
} catch {
  launchAction = null;
}
if (launchAction) {
  try {
    history.replaceState({}, "", location.pathname + location.hash);
  } catch {
    // abaikan
  }
}
function runLaunchAction(): void {
  const a = launchAction;
  launchAction = null;
  if (!a) return;
  if (a === "ringkasan") {
    infoBackToChat = true;
    showInfoPane(dashModal);
    void renderDash();
  } else if (a === "cari") {
    input.value = "cari ";
    input.focus();
  } else {
    input.focus();
  }
}

// Riwayat perintah (localStorage) — muncul lewat panah ↑/↓ & saran saat mengetik.
const RECENT_KEY = "stacker-cmd-history";
function readRecent(): string[] {
  try {
    const arr = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(arr)
      ? arr
          .filter((x): x is string => typeof x === "string")
          .map(normalizeHistoryEntry)
          .filter((x) => x !== "")
          .slice(0, HISTORY_LIMIT)
      : [];
  } catch {
    return [];
  }
}
let recentCommands = readRecent();
function rememberCommand(text: string): void {
  if (!shouldRememberCommand(text)) return;
  recentCommands = addHistoryEntry(recentCommands, text);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentCommands));
  } catch {
    // abaikan
  }
}

// Tanggal pasang/dipakai pertama — disimpan di DB settings (first_use_at).
// Nilai lama (localStorage) dimigrasikan sekali saat app siap.
const LEGACY_FIRST_USE_KEY = "stacker-first-use";
let firstUseAt = "";
function legacyFirstUse(): string | null {
  try {
    return localStorage.getItem(LEGACY_FIRST_USE_KEY);
  } catch {
    return null;
  }
}
const isStandalone =
  (typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches) ||
  (navigator as unknown as { standalone?: boolean }).standalone === true;

// Onboarding: chip contoh perintah saat belum ada transaksi.
for (const c of ["makan siang 50rb", "gaji 5jt", "kopi 18rb", "ringkasan"]) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = c;
  b.onclick = () => {
    input.value = c;
    input.focus();
  };
  chipsEl.appendChild(b);
}

// Scroll instan ke dasar: hindari animasi smooth yang bisa belum selesai saat
// layout berubah (mis. bar Undo muncul), sehingga posisi akhir tetap pas.
function jumpChatToBottom(): void {
  const prev = chat.style.scrollBehavior;
  chat.style.scrollBehavior = "auto";
  chat.scrollTop = chat.scrollHeight;
  chat.style.scrollBehavior = prev;
}

function scrollChatToBottom(): void {
  const prev = chat.style.scrollBehavior;
  chat.style.scrollBehavior = "auto";
  chat.scrollTop = chat.scrollHeight;
  requestAnimationFrame(() => {
    chat.scrollTop = chat.scrollHeight;
    requestAnimationFrame(() => {
      chat.scrollTop = chat.scrollHeight;
      chat.style.scrollBehavior = prev;
    });
  });
  // Menimpa pemulihan posisi scroll bawaan browser setelah reload.
  window.setTimeout(() => {
    const p = chat.style.scrollBehavior;
    chat.style.scrollBehavior = "auto";
    chat.scrollTop = chat.scrollHeight;
    chat.style.scrollBehavior = p;
  }, 60);
}

let chatAtBottom = true;
function updateChatAtBottom(): void {
  chatAtBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight <= 48;
}
chat.addEventListener("scroll", updateChatAtBottom, { passive: true });
let chatResizeTimer: number | undefined;
function handleChatResize(): void {
  if (chatResizeTimer) window.clearTimeout(chatResizeTimer);
  chatResizeTimer = window.setTimeout(() => {
    if (chatAtBottom) scrollChatToBottom();
  }, 80);
}
window.addEventListener("resize", handleChatResize);
window.visualViewport?.addEventListener("resize", handleChatResize);

const toastEl = document.getElementById("toast")!;
let toastTimer: number | undefined;
function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  // Tempatkan di atas baris pintasan + footer (tinggi bisa 1-2 baris).
  const quick = document.getElementById("quick");
  const quickMore = document.getElementById("quickMoreRow");
  const foot = document.querySelector("footer");
  const navH =
    (quick?.getBoundingClientRect().height ?? 0) +
    (quickMore && !quickMore.hidden ? quickMore.getBoundingClientRect().height : 0) +
    (foot?.getBoundingClientRect().height ?? 0);
  if (navH > 0) toastEl.style.bottom = `calc(${Math.ceil(navH) + 14}px + env(safe-area-inset-bottom))`;
  // Beri ruang di dasar chat supaya toast tidak menumpuk bubble terakhir.
  const tH = toastEl.offsetHeight;
  const nearBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight <= 40;
  chat.style.paddingBottom = `${16 + tH + 18}px`;
  if (nearBottom) scrollChatToBottom();
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.hidden = true;
    chat.style.paddingBottom = "";
  }, 3600);
}

// Tunda pengingat backup juga dicerminkan ke localStorage (tulis sinkron) agar
// tahan reload walau pesan snooze ke worker belum sempat menulis ke DB.
const BACKUP_SNOOZE_KEY = "stacker-backup-snooze";
function snoozeValueActive(v: string): boolean {
  if (!v) return false;
  // Nilai lama berupa tanggal (YYYY-MM-DD) kedaluwarsa saat hari itu mulai.
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    return new Date(v + "T00:00:00").getTime() > Date.now();
  }
  const t = Date.parse(v);
  return Number.isFinite(t) && t > Date.now();
}
function backupSnoozed(): boolean {
  try {
    return snoozeValueActive(localStorage.getItem(BACKUP_SNOOZE_KEY) ?? "");
  } catch {
    return false;
  }
}
function setBackupSnooze(days: number): void {
  try {
    // Simpan timestamp presisi agar tunda 3 hari benar-benar kedaluwarsa
    // setelah 72 jam (bukan tergantung tanggal kalender).
    const until = new Date(Date.now() + days * 86_400_000);
    localStorage.setItem(BACKUP_SNOOZE_KEY, until.toISOString());
  } catch {
    // localStorage bisa diblokir; worker tetap menyimpan setting DB.
  }
}

let cachedAccountNames: string[] = [];
let cachedTagNames: string[] = [];
let tagRefreshPending = false;
let tagResuggested = false;
let tagSyncAttempts = 0;

/** Tambahkan #tag dari teks ke cache agar autocomplete langsung tersedia. */
function rememberTagsFrom(text: string): void {
  for (const raw of text.match(/#[a-zA-Z0-9_-]{2,30}/g) ?? []) {
    const tag = raw.toLowerCase();
    if (!cachedTagNames.includes(tag)) cachedTagNames.unshift(tag);
  }
}

// Saran perintah dari riwayat + autocomplete @akun & #tag saat mengetik.
function updateSuggest(): void {
  const raw = input.value;
  suggestEl.replaceChildren();
  const atMatch = raw.match(/(?:^|\s)@([^\s]*)$/);
  if (atMatch && cachedAccountNames.length > 0) {
    const prefix = atMatch[1].toLowerCase();
    const accMatches = cachedAccountNames
      .filter((a) => !prefix || a.toLowerCase().includes(prefix))
      .slice(0, 8);
    if (accMatches.length > 0) {
      for (const acc of accMatches) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = "@" + acc;
        b.onclick = () => {
          const cut = raw.slice(0, raw.length - atMatch[1].length - 1);
          input.value = `${cut}@${acc} `;
          input.focus();
          suggestEl.hidden = true;
        };
        suggestEl.appendChild(b);
      }
      suggestEl.hidden = false;
      return;
    }
  }
  const tagMatch = raw.match(/(?:^|\s)#([a-zA-Z0-9_-]*)$/);
  if (tagMatch && !tagRefreshPending && !tagResuggested) {
    // Sinkronkan daftar tag, lalu render ulang saran. Bila worker belum
    // selesai menyimpan transaksi terakhir, ulangi beberapa kali (bounded).
    tagRefreshPending = true;
    void refresh().then(() => {
      tagRefreshPending = false;
      tagResuggested = true;
      updateSuggest();
      tagResuggested = false;
      if (cachedTagNames.length === 0 && tagSyncAttempts < 4) {
        tagSyncAttempts += 1;
        setTimeout(() => {
          if (/(?:^|\s)#[a-zA-Z0-9_-]*$/.test(input.value)) updateSuggest();
        }, 250 * tagSyncAttempts);
      }
    });
  }
  if (tagMatch && cachedTagNames.length > 0) {
    const prefix = tagMatch[1].toLowerCase();
    const tagMatches = cachedTagNames
      .filter((t) => !prefix || t.slice(1).toLowerCase().includes(prefix))
      .slice(0, 8);
    if (tagMatches.length > 0) {
      for (const tg of tagMatches) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = tg;
        b.onclick = () => {
          const cut = raw.slice(0, raw.length - tagMatch[1].length - 1);
          input.value = `${cut}${tg} `;
          input.focus();
          suggestEl.hidden = true;
        };
        suggestEl.appendChild(b);
      }
      suggestEl.hidden = false;
      return;
    }
  }
  const q = raw.trim().toLowerCase();
  if (!q) {
    suggestEl.hidden = true;
    return;
  }
  const matches = recentCommands
    .filter((c) => c.toLowerCase() !== q && c.toLowerCase().includes(q))
    .slice(0, 6);
  if (!matches.length) {
    suggestEl.hidden = true;
    return;
  }
  for (const c of matches) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = c;
    b.onclick = () => {
      input.value = c;
      input.focus();
      suggestEl.hidden = true;
    };
    suggestEl.appendChild(b);
  }
  suggestEl.hidden = false;
}

// Riwayat perintah untuk layar sentuh (tanpa tombol panah).
function renderHistory(): void {
  histList.replaceChildren();
  const clearBtn = document.getElementById("histClear") as HTMLButtonElement | null;
  if (clearBtn) clearBtn.disabled = recentCommands.length === 0;
  if (!recentCommands.length) {
    const p = document.createElement("p");
    p.className = "info-note";
    p.textContent = "Belum ada riwayat perintah.";
    histList.appendChild(p);
    return;
  }
  for (const c of recentCommands) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hist-item";
    b.textContent = c;
    b.title = c;
    b.onclick = () => {
      input.value = c;
      histModal.hidden = true;
      input.focus();
      suggestEl.hidden = true;
    };
    histList.appendChild(b);
  }
}
historyBtn.onclick = () => {
  renderHistory();
  histModal.hidden = false;
};
document.getElementById("histClose")!.onclick = () => {
  histModal.hidden = true;
};

document.getElementById("histClear")!.onclick = async () => {
  if (!(await askConfirm("Hapus semua riwayat perintah?", { title: "Hapus riwayat", okText: "Hapus" }))) return;
  recentCommands = [];
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // abaikan
  }
  renderHistory();
};

// Ajakan pasang app (Android/desktop). Muncul hanya bila browser menawarkan.
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<unknown>;
};
let deferredInstall: InstallPromptEvent | null = null;
const installAppBtn = document.getElementById("installApp") as HTMLButtonElement;
// Bila sudah terpasang (standalone), menu "Pasang aplikasi" tidak ditampilkan.
if (isStandalone) installAppBtn.hidden = true;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  if (isStandalone) return;
  deferredInstall = e as InstallPromptEvent;
  installAppBtn.hidden = false;
});
// Jika kelak menjadi standalone, sembunyikan lagi.
window.matchMedia?.("(display-mode: standalone)").addEventListener?.("change", (ev) => {
  if (ev.matches) {
    deferredInstall = null;
    installAppBtn.hidden = true;
  }
});
installAppBtn.onclick = async () => {
  const ev = deferredInstall;
  deferredInstall = null;
  installAppBtn.hidden = true;
  if (!ev) return;
  try {
    await ev.prompt();
    await ev.userChoice;
  } catch {
    // abaikan
  }
};
window.addEventListener("appinstalled", () => {
  deferredInstall = null;
  installAppBtn.hidden = true;
  showToast("App terpasang.");
});

// Privasi saldo: default TERSAMAR. Ketuk pil saldo untuk lihat; auto-samar
// lagi saat app ditinggalkan.
const HIDE_SALDO_KEY = "stacker-hide-saldo";
function readHideSaldo(): boolean {
  try {
    const v = localStorage.getItem(HIDE_SALDO_KEY);
    return v === null ? true : v === "1";
  } catch {
    return true;
  }
}
let hideSaldo = readHideSaldo();
let saldoRevealed = false;
let lastSaldoNum = NaN;
let lastMasuk = 0;
let lastKeluar = 0;
let saldoRaf = 0;
let saldoWasHidden = true;
let saldoInitialized = false;
let shownSaldoNum: number | null = null;

function stopSaldoAnim(): void {
  if (saldoRaf) {
    cancelAnimationFrame(saldoRaf);
    saldoRaf = 0;
  }
  saldoTotEl.removeAttribute("aria-hidden");
}

function setSaldoNumText(n: number): void {
  saldoTotEl.textContent = "Saldo " + fmtShortRp(n);
  shownSaldoNum = n;
}

function animateSaldo(from: number, to: number): void {
  const reduce =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || !Number.isFinite(from) || !Number.isFinite(to) || from === to) {
    stopSaldoAnim();
    setSaldoNumText(to);
    return;
  }
  stopSaldoAnim();
  const start = performance.now();
  const duration = 320;
  saldoTotEl.setAttribute("aria-hidden", "true");
  setSaldoNumText(from);
  const tick = (now: number): void => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    setSaldoNumText(t < 1 ? Math.round(from + (to - from) * eased) : to);
    if (t < 1) {
      saldoRaf = requestAnimationFrame(tick);
    } else {
      saldoRaf = 0;
      shownSaldoNum = to;
      saldoTotEl.removeAttribute("aria-hidden");
    }
  };
  saldoRaf = requestAnimationFrame(tick);
}

function toggleSaldo(): void {
  if (!hideSaldo) return;
  saldoRevealed = !saldoRevealed;
  renderSaldo();
}
function renderSaldo(): void {
  const hidden = hideSaldo && !saldoRevealed;
  const delta = lastMasuk - lastKeluar;
  const target = Number.isFinite(lastSaldoNum) ? lastSaldoNum : 0;
  if (hidden) {
    stopSaldoAnim();
    shownSaldoNum = null;
    saldoTotEl.textContent = "Saldo ••••";
  } else if (!saldoInitialized) {
    stopSaldoAnim();
    setSaldoNumText(target);
  } else if (saldoWasHidden) {
    animateSaldo(0, target);
  } else {
    animateSaldo(shownSaldoNum ?? target, target);
  }
  saldoInitialized = true;
  saldoWasHidden = hidden;
  saldoIoEl.classList.remove("up", "down", "saldo-delta");
  if (hidden) {
    saldoIoEl.textContent = "•••• bulan ini";
  } else {
    const sign = delta < 0 ? "↓" : "↑";
    saldoIoEl.textContent = `${sign} ${shortRp(Math.abs(delta))} bulan ini`;
    saldoIoEl.classList.add("saldo-delta", delta < 0 ? "down" : "up");
  }
  saldoEyeEl.classList.toggle("masked", hidden);
  saldoEyeEl.innerHTML = hidden
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.9 17.9A10.7 10.7 0 0112 19.5C5.5 19.5 2 12 2 12a19 19 0 015.1-6M9.9 4.2A10.7 10.7 0 0112 4.5C18.5 4.5 22 12 22 12a19 19 0 01-3.2 4.2M3 3l18 18"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>';
  saldoEl.setAttribute("aria-pressed", hideSaldo && saldoRevealed ? "true" : "false");
  saldoEl.title = hideSaldo
    ? saldoRevealed
      ? "Ketuk untuk samarkan"
      : "Ketuk untuk lihat saldo"
    : `Masuk ${shortRp(lastMasuk)} · keluar ${shortRp(lastKeluar)} bulan ini`;
  saldoEl.setAttribute(
    "aria-label",
    !hideSaldo
      ? `Saldo ${fmtShortRp(lastSaldoNum)}, masuk ${shortRp(lastMasuk)}, keluar ${shortRp(lastKeluar)} bulan ini`
      : saldoRevealed
        ? "Saldo terlihat, ketuk untuk samarkan"
        : "Saldo tersamar, ketuk untuk lihat"
  );
}
saldoEl.addEventListener("click", toggleSaldo);
saldoEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    toggleSaldo();
  }
});

// Opsi "samarkan nominal di chat" DIHAPUS: nominal transaksi selalu ditampilkan.
const hideChat = false;
const RUPIAH_RE = /Rp[\d.,]+/g;
function maskRp(s: string): string {
  return s.replace(RUPIAH_RE, "Rp••••");
}
function applyChatMask(): void {
  chat.querySelectorAll<HTMLElement>(".bubble").forEach((b) => {
    const orig = b.dataset.text;
    const node = b.firstChild;
    if (orig != null && node && node.nodeType === Node.TEXT_NODE) {
      node.nodeValue = hideChat ? maskRp(orig) : orig;
    }
  });
  chat.querySelectorAll<HTMLElement>(".tx b[data-full]").forEach((el) => {
    const full = el.dataset.full ?? "";
    el.textContent = hideChat ? maskRp(full) : full;
  });
}

// Panic blur: samarkan seluruh layar saat app ditinggal (pindah app/tab, minimize)
// ATAU saat menganggur beberapa lama (mengatasi OS yang menangkap snapshot lebih
// dulu dari visibilitychange).
const PANIC_KEY = "stacker-panic";
const PANIC_IDLE_KEY = "stacker-panic-idle";
function readPanic(): boolean {
  try {
    const v = localStorage.getItem(PANIC_KEY);
    return v === null ? true : v === "1";
  } catch {
    return true;
  }
}
function readPanicIdle(): number {
  try {
    const raw = localStorage.getItem(PANIC_IDLE_KEY);
    if (raw === null) return 120;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 120;
  } catch {
    return 120;
  }
}
let panicOn = readPanic();
let panicIdle = readPanicIdle();
let lastActivity = Date.now();
let idleBlurred = false;
const panicEl = document.getElementById("panic")!;
function applyPanic(): void {
  panicEl.hidden = !(panicOn && (document.hidden || idleBlurred));
}
function noteActivity(): void {
  lastActivity = Date.now();
  if (idleBlurred) {
    idleBlurred = false;
    applyPanic();
  }
}
for (const ev of ["pointerdown", "keydown", "touchstart", "scroll", "input"] as const) {
  window.addEventListener(ev, noteActivity, { passive: true });
}
panicEl.addEventListener("pointerdown", (e) => {
  e.stopPropagation();
  noteActivity();
});
window.setInterval(() => {
  if (!panicOn || panicIdle <= 0 || document.hidden) return;
  if (!idleBlurred && Date.now() - lastActivity >= panicIdle * 1000) {
    idleBlurred = true;
    applyPanic();
  }
}, 2000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) lastActivity = Date.now();
  applyPanic();
});
applyPanic();

initAudioUnlock();

function setSub(text: string): void {
  subEl.textContent = text;
}

function applyTxToCard(el: HTMLElement, tx: Tx): void {
  const sign = tx.tipe === "masuk" ? "+" : "-";
  const full = sign + fmtRp(tx.jumlah);
  (el as HTMLElement & { _tx?: Tx })._tx = tx;
  const catEl = el.querySelector(".tx-cat");
  const amtEl = el.querySelector<HTMLElement>(".tx-amt");
  const metaEl = el.querySelector(".tx-meta");
  const iconEl = el.querySelector(".tx-icon");
  if (catEl) {
    const t = txTitle(tx);
    catEl.textContent = t;
    catEl.setAttribute("title", t);
  }
  if (amtEl) {
    amtEl.textContent = full;
    amtEl.dataset.full = full;
  }
  if (metaEl) {
    const mt = txMetaText(tx);
    metaEl.textContent = mt;
    metaEl.setAttribute("title", mt);
  }
  if (iconEl) iconEl.innerHTML = catIconSvg(tx.kategori, tx.ikon ?? undefined);
}

// Perbarui kartu transaksi yang sudah ada (undo/redo edit) tanpa bubble baru.
function syncTxCards(rows: Tx[]): void {
  for (const row of rows) {
    chat.querySelectorAll<HTMLElement>(`.tx[data-tx-id="${row.id}"]`).forEach((el) => {
      const ref = (el as HTMLElement & { _tx?: Tx })._tx;
      if (ref) Object.assign(ref, row);
      applyTxToCard(el, ref ?? row);
    });
  }
}

function removeTxRows(ids: number[]): void {
  for (const id of ids) {
    chat.querySelectorAll(`.tx[data-tx-id="${id}"]`).forEach((el) => {
      const host = el.closest(".bubble") as HTMLElement | null;
      el.remove();
      if (host && !host.querySelector(".tx")) {
        removeChatEntry(host.dataset.msgId);
        host.remove();
      }
    });
  }
}

function clearTxRows(): void {
  chat.querySelectorAll(".tx").forEach((el) => {
    const host = el.closest(".bubble") as HTMLElement | null;
    el.remove();
    if (host && !host.querySelector(".tx")) {
      removeChatEntry(host.dataset.msgId);
      host.remove();
    }
  });
}

// Undo yang menghapus aturan berulang juga menghapus bubble konfirmasinya
// ("Berulang #id ...") dari layar dan riwayat.
function removeRecurringBubbles(ids: number[]): void {
  const set = new Set(ids.filter((n) => Number.isInteger(n)));
  if (!set.size) return;
  for (const b of Array.from(chat.querySelectorAll<HTMLElement>(".bubble"))) {
    const m = (b.dataset.text ?? "").match(/^Berulang #(\d+)\b/);
    if (!m || !set.has(Number(m[1]))) continue;
    removeChatEntry(b.dataset.msgId);
    b.closest(".row")?.remove();
  }
}

function addBubble(
  text: string,
  side: "me" | "bot",
  txs?: Tx[],
  file?: { name: string; content: string },
  svg?: string,
  pre?: boolean,
  persist = true,
  msgId?: string
) {
  const row = document.createElement("div");
  row.className = "row " + side;
  const b = document.createElement("div");
  b.className = "bubble" + (pre ? " pre" : "") + (svg ? " has-chart" : "");
  const mid = msgId ?? crypto.randomUUID();
  b.dataset.msgId = mid;
  b.textContent = hideChat ? maskRp(text) : text;
  b.dataset.text = text;
  if (svg) {
    // SVG dibuat lokal dari angka (tanpa lib, tanpa request keluar).
    const wrap = document.createElement("div");
    wrap.className = "chart";
    wrap.innerHTML = svg;
    b.appendChild(wrap);
  }
  // Transfer = dua baris dengan transfer_id sama. Tampilkan satu baris + satu
  // tombol; keduanya tetap terhapus bersama.
  const doneTransfers = new Set<string>();
  for (const tx of txs || []) {
    if (tx.transfer_id) {
      if (doneTransfers.has(tx.transfer_id)) continue;
      doneTransfers.add(tx.transfer_id);
    }
    const d = document.createElement("div") as HTMLElement & { _tx?: Tx };
    d.className = "tx " + (tx.tipe === "masuk" ? "in" : "out");
    d.dataset.txId = String(tx.id);
    d._tx = tx;
    const sign = tx.tipe === "masuk" ? "+" : "-";
    const full = sign + tx.rupiah;
    const head = document.createElement("div");
    head.className = "tx-head";
    const icon = document.createElement("span");
    icon.className = "tx-icon";
    icon.innerHTML = catIconSvg(tx.kategori, tx.ikon ?? undefined);
    const cat = document.createElement("span");
    cat.className = "tx-cat";
    const titleTxt = txTitle(tx);
    cat.textContent = titleTxt;
    cat.title = titleTxt;
    const strong = document.createElement("b");
    strong.className = "tx-amt";
    strong.textContent = hideChat ? maskRp(full) : full;
    strong.dataset.full = full;
    head.append(icon, cat, strong);
    const foot = document.createElement("div");
    foot.className = "tx-foot";
    const meta = document.createElement("div");
    meta.className = "tx-meta";
    const metaTxt = txMetaText(tx);
    meta.textContent = metaTxt;
    meta.title = metaTxt;
    const txActions = document.createElement("div");
    txActions.className = "tx-actions";
    const editBtn = document.createElement("button");
    editBtn.className = "tx-edit";
    editBtn.type = "button";
    editBtn.textContent = "✎";
    editBtn.title = `Ubah #${tx.id}`;
    editBtn.setAttribute("aria-label", `Ubah transaksi #${tx.id}`);
    editBtn.onclick = () => void openEditTxModal(tx, d);
    const btn = document.createElement("button");
    btn.className = "tx-del";
    btn.type = "button";
    btn.textContent = "✕";
    btn.title = tx.transfer_id ? "Hapus transfer (2 baris)" : `Hapus #${tx.id}`;
    btn.setAttribute(
      "aria-label",
      tx.transfer_id ? `Hapus transfer #${tx.id} (2 baris)` : `Hapus transaksi #${tx.id}`
    );
    btn.onclick = async () => {
      const res = await call({ type: "delete", txId: tx.id });
      // Transfer = dua baris; hapus semua bubble dengan id yang benar-benar
      // terhapus supaya tampilan tak menyisakan pasangan basi.
      const ids = Array.isArray(res.ids) ? (res.ids as number[]) : [tx.id];
      removeTxRows(ids);
      const removed = Number(res.removed ?? 0);
      if (removed > 0) {
        addBubble(
          removed > 1
            ? `${removed} baris dihapus. Ketik \`undo\` untuk batalkan.`
            : "Transaksi dihapus. Ketik `undo` untuk batalkan.",
          "bot"
        );
      }
      void refresh();
    };
    txActions.append(editBtn, btn);
    foot.append(meta, txActions);
    d.append(head, foot);
    b.appendChild(d);
  }
  if (file) {
    const a = document.createElement("a");
    a.className = "dl";
    a.href = "#";
    a.download = file.name;
    a.textContent = "⬇ " + file.name;
    a.onclick = (ev) => {
      ev.preventDefault();
      saveFile(file.name, file.content);
      if (/^(stacker-backup-|backup-pre-reset-)/.test(file.name)) {
        lastBackupAt = todayStr();
        void call({ type: "markbackup", tanggal: lastBackupAt });
      }
    };
    b.appendChild(document.createElement("br"));
    b.appendChild(a);
  }
  row.appendChild(b);
  chat.appendChild(row);
  jumpChatToBottom();
  if (persist && !file) {
    if (!suppressChatSave) chatDirty = true;
    recordChat({ id: mid, side, text, pre: !!pre, svg });
  }
}

// Bubble pengingat dengan aksi cepat (mis. backup sekarang / nanti).
function addActionBubble(
  text: string,
  actions: { label: string; primary?: boolean; onClick: () => void }[]
): void {
  const row = document.createElement("div");
  row.className = "row bot";
  const b = document.createElement("div");
  b.className = "bubble";
  const p = document.createElement("div");
  p.textContent = text;
  b.appendChild(p);
  const bar = document.createElement("div");
  bar.className = "bubble-actions";
  for (const a of actions) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bubble-action" + (a.primary ? " primary" : "");
    btn.textContent = a.label;
    btn.onclick = () => {
      a.onClick();
      bar.remove();
    };
    bar.appendChild(btn);
  }
  b.appendChild(bar);
  row.appendChild(b);
  chat.appendChild(row);
  jumpChatToBottom();
}

async function backupNow(): Promise<void> {
  const r = await call({ type: "export" });
  saveFile(`stacker-backup-${todayStr()}.json`, r.json as string);
  lastBackupAt = todayStr();
  void call({ type: "markbackup", tanggal: lastBackupAt });
  showToast("Backup JSON siap disimpan.");
  void refresh();
}

// Chat disimpan lokal (tanpa kartu transaksi/file) supaya tidak hilang saat
// reload. Dipulihkan hanya setelah app siap / PIN dibuka.
const CHAT_KEY = "stacker-chat-v1";
const CHAT_MAX = 60;
const CHAT_MAX_CHARS = 240_000;
interface ChatEntry {
  side: "me" | "bot";
  text: string;
  pre?: boolean;
  svg?: string;
  id?: string;
}
let chatHistory: ChatEntry[] = [];
let chatRestored = false;
let chatDirty = false;
let suppressChatSave = false;
let hintShown = false;
let chatGeneration = 0;

// Notis otomatis (jatuh tempo/target/anggaran/berulang) bersifat sementara:
// jangan disimpan ke riwayat chat supaya tidak menumpuk tiap buka app/unlock.
function isTransientNotice(text: string): boolean {
  return /(Transaksi berulang otomatis dicatat|Anggaran (?:tembus|hampir):|Tagihan segera jatuh tempo:|Target mendekati tempo:)/.test(
    text
  );
}

function hasChatText(text: string): boolean {
  return Array.from(chat.querySelectorAll<HTMLElement>(".bubble")).some(
    (b) => b.dataset.text === text
  );
}

function loadChatHistory(): void {
  if (chatHistory.length) return;
  try {
    const raw = localStorage.getItem(CHAT_KEY);
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return;
    const valid = arr.filter(
      (e): e is ChatEntry =>
        !!e && (e.side === "me" || e.side === "bot") && typeof e.text === "string"
    );
    // Buang salinan notis lama (bug 2.52.9) sekaligus dari storage.
    const kept = valid.filter((e) => !(e.side === "bot" && isTransientNotice(e.text)));
    chatHistory = kept
      .slice(-CHAT_MAX)
      .map((e) => ({
        id: typeof e.id === "string" && e.id ? e.id : crypto.randomUUID(),
        side: e.side,
        text: e.text.slice(0, 4000),
        pre: !!e.pre,
        svg: typeof e.svg === "string" && e.svg.length < 80_000 ? e.svg : undefined,
      }));
    if (kept.length !== valid.length) saveChatHistory();
  } catch {
    // localStorage bisa diblokir/rusak; mulai kosong.
  }
}

function saveChatHistory(): void {
  try {
    while (chatHistory.length > CHAT_MAX) chatHistory.shift();
    while (chatHistory.length > 1 && JSON.stringify(chatHistory).length > CHAT_MAX_CHARS) {
      chatHistory.shift();
    }
    localStorage.setItem(CHAT_KEY, JSON.stringify(chatHistory));
  } catch {
    // Abaikan quota/privasi mode.
  }
}

function recordChat(entry: ChatEntry): void {
  if (suppressChatSave) return;
  loadChatHistory();
  chatHistory.push(entry);
  saveChatHistory();
}

// Hapus entri riwayat berdasarkan id bubble. Dipakai saat bubble transaksi
// dihapus dari layar (hapus kartu/undo/reset) supaya tidak muncul lagi setelah
// reload.
function removeChatEntry(msgId: string | undefined): void {
  if (!msgId) return;
  loadChatHistory();
  const idx = chatHistory.findIndex((e) => e.id === msgId);
  if (idx >= 0) {
    chatHistory.splice(idx, 1);
    saveChatHistory();
  }
}

function restoreChatHistory(): boolean {
  if (chatRestored) return chat.childElementCount > 0;
  chatRestored = true;
  // Sudah ada bubble dari sesi berjalan (mis. PIN baru diatur lalu app dikunci
  // dan dibuka lagi): jangan render ulang supaya tidak dobel. Notis non-chat
  // (mis. pengingat backup) tidak dihitung.
  if (chatDirty) {
    hintShown = true;
    return true;
  }
  loadChatHistory();
  if (!chatHistory.length) return false;
  suppressChatSave = true;
  const prevBehavior = chat.style.scrollBehavior;
  chat.style.scrollBehavior = "auto";
  for (const e of chatHistory)
    addBubble(e.text, e.side, undefined, undefined, e.svg, e.pre, true, e.id);
  chat.style.scrollBehavior = prevBehavior;
  suppressChatSave = false;
  scrollChatToBottom();
  hintShown = true;
  return true;
}

function clearChatHistory(): void {
  chatHistory = [];
  chatDirty = false;
  try {
    localStorage.removeItem(CHAT_KEY);
  } catch {
    // abaikan
  }
}

function showStartupHint(s: Record<string, unknown>): void {
  if (hintShown) return;
  hintShown = true;
  const n = Number(s.txCount ?? 0);
  if (n > 0) {
    const recent = Array.isArray(s.recentTxs) ? (s.recentTxs as Tx[]) : [];
    addBubble(
      recent.length
        ? `Transaksi terakhir (${recent.length}):`
        : "Transaksi tersimpan di perangkat ini.\nKetik `riwayat` untuk melihat, `help` untuk daftar perintah.",
      "bot",
      recent.length ? recent : undefined,
      undefined,
      undefined,
      false,
      false
    );
    return;
  }
  // Pengguna baru / belum ada transaksi: tampilkan sapaan & contoh.
  addBubble(
    "Halo! Catat transaksi tinggal ketik.\nContoh: `makan siang 50rb` / `gaji 5jt`\nKetik `help` buat perintah.",
    "bot",
    undefined,
    undefined,
    undefined,
    false,
    false
  );
}

async function refresh(): Promise<Record<string, unknown>> {
  const gen = chatGeneration;
  const r = await call({ type: "state" });
  // Catat dulu: perubahan tinggi layout setelah ini (mis. bar Undo muncul)
  // tidak boleh menyisakan bubble terakhir terpotong.
  const wasNearBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight <= 48;
  lastSaldoNum = Number(r.saldo ?? NaN);
  lastMasuk = Number(r.monthMasuk ?? 0);
  lastKeluar = Number(r.monthKeluar ?? 0);
  renderSaldo();
  pinSet = !!r.pinSet;
  // Gembok harus langsung muncul/hilang mengikuti status PIN tanpa perlu
  // membuka menu Keamanan lebih dulu.
  lockBtn.hidden = !pinSet;
  menuLock.hidden = !pinSet;
  txCount = Number(r.txCount ?? 0);
  if (Array.isArray(r.accounts)) {
    cachedAccountNames = (r.accounts as { nama?: string }[])
      .map((a) => String(a.nama ?? ""))
      .filter(Boolean);
  }
  if (Array.isArray(r.tagNames)) {
    cachedTagNames = (r.tagNames as string[]).map(String).filter(Boolean);
  }
  chipsEl.hidden = txCount > 0;
  const hasUndo = !!r.canUndo;
  const hasRedo = !!r.canRedo;
  undoBtn.disabled = !hasUndo;
  redoBtn.disabled = !hasRedo;
  undoBtn.hidden = !hasUndo;
  redoBtn.hidden = !hasRedo;
  if (undoBar) undoBar.hidden = !(hasUndo || hasRedo);
  const undoCount = Number(r.undoCount ?? 0);
  const redoCount = Number(r.redoCount ?? 0);
  const undoName = typeof r.undoLabel === "string" ? r.undoLabel : "";
  const redoName = typeof r.redoLabel === "string" ? r.redoLabel : "";
  undoBtn.title = undoCount
    ? `Batalkan: ${undoName} (${undoCount} langkah)`
    : "Tidak ada aksi untuk dibatalkan";
  redoBtn.title = redoCount
    ? `Ulangi: ${redoName} (${redoCount} langkah)`
    : "Tidak ada aksi untuk diulang";
  undoBtn.setAttribute("aria-label", undoBtn.title);
  redoBtn.setAttribute("aria-label", redoBtn.title);
  if (typeof r.firstUseAt === "string" && r.firstUseAt) firstUseAt = r.firstUseAt;
  const navBadge = navigator as Navigator & {
    setAppBadge?: (n: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    const alerts = Number(r.alerts ?? 0);
    if (alerts > 0) void navBadge.setAppBadge?.(alerts);
    else void navBadge.clearAppBadge?.();
  } catch {
    // Badging API tak didukung; abaikan.
  }
  lastBackupAt = typeof r.lastBackupAt === "string" ? r.lastBackupAt : null;
  txSinceBackup = Number(r.txSinceBackup ?? 0);
  // Notice dari worker (mis. transaksi berulang yang baru dicatat).
  // Jangan tambahkan bila layar sudah dibersihkan saat request masih berjalan.
  const notes = Array.isArray(r.notices) ? (r.notices as string[]) : [];
  if (gen === chatGeneration) {
    const isBackup = (s: string): boolean =>
      /belum pernah backup|pengingat backup|backup terakhir sudah/i.test(s);
    for (const n of notes) {
      if (isBackup(n)) {
        // Tunda lokal tetap berlaku walau penulisan setting ke DB terputus
        // oleh reload (mis. user langsung hard reload setelah "Nanti").
        if (backupSnoozed()) continue;
        addActionBubble(
          n.replace(/\s*Segera cadangkan[^.]*\.?|\s*Buka .*?supaya data aman\.?/i, " Cadangkan sekarang?"),
          [
            { label: "Backup sekarang", primary: true, onClick: () => void backupNow() },
            {
              label: "Nanti",
              onClick: () => {
                setBackupSnooze(3);
                void call({ type: "snoozebackup", days: 3 });
                showToast("Pengingat backup ditunda 3 hari.");
              },
            },
          ]
        );
      } else {
        if (!hasChatText(n)) addBubble(n, "bot", undefined, undefined, undefined, false, false);
      }
    }
    if (notes.length > 0) playTing();
  }
  if (gen === chatGeneration && wasNearBottom) scrollChatToBottom();
  return r;
}

async function send(): Promise<void> {
  const text = input.value.trim();
  if (!text || !ready) return;
  hideParsePreview();
  // Bersihkan layar chat (bukan hapus data).
  if (/^(cls|clear|bersihkan(?:\s+layar)?)$/i.test(text)) {
    rememberCommand(text);
    input.value = "";
    suggestEl.hidden = true;
    chatGeneration++;
    chat.replaceChildren();
    clearChatHistory();
    showToast("Layar dibersihkan.");
    return;
  }
  const isReset = /^reset\s+(transaksi|laporan|semua|kategori|akun)$/i.test(text);
  if (/^reset\s+semua$/i.test(text)) {
    if (
      !(await askConfirm(
        "Reset TOTAL: hapus semua data (transaksi, akun, kategori, anggaran, utang, " +
          "berulang, pengaturan). Backup JSON diunduh otomatis. Lanjut?",
        { title: "Reset total", okText: "Reset" }
      ))
    )
      return;
  } else if (isReset) {
    if (
      !(await askConfirm(
        "Lanjut hapus? Backup JSON diunduh otomatis (bisa dibatalkan dengan `undo`).",
        { title: "Reset data", okText: "Reset" }
      ))
    )
      return;
  }
  rememberCommand(text);
  addBubble(text, "me");
  input.value = "";
  suggestEl.hidden = true;
  busyEl.hidden = false;
  const gen = chatGeneration;
  const r = await call({ type: "chat", text });
  busyEl.hidden = true;
  if (gen !== chatGeneration) {
    // Layar dibersihkan saat perintah masih diproses: jangan munculkan bubble.
    void refresh();
    return;
  }
  if (r.ok) {
    if (r.help && typeof r.text === "string") {
      // Bantuan dipecah per seksi agar tidak menumpuk dalam satu bubble.
      for (const section of r.text.split("\n\n").map((s) => s.trim()).filter(Boolean)) {
        addBubble(section, "bot");
      }
    } else {
      addBubble(r.text ?? "", "bot", r.txs, r.file, r.svg, r.pre);
    }
    if (Array.isArray(r.recurringTexts)) {
      for (const t of r.recurringTexts) addBubble(String(t), "bot");
    }
    if (Array.isArray(r.txs) && r.txs.length > 0) {
      haptic(14);
      rememberTagsFrom(text);
    }
    if (typeof r.toast === "string" && r.toast) showToast(r.toast);
    if (/^Dibatalkan\b/.test(r.text ?? "")) haptic([10, 40, 10]);
    if (isReset && r.file) {
      const f = r.file as { name: string; content: string };
      saveFile(f.name, f.content);
    }
    if (r.autoSaveFile && r.file) {
      const f = r.file as { name: string; content: string };
      saveFile(f.name, f.content);
      lastBackupAt = todayStr();
      void call({ type: "markbackup", tanggal: lastBackupAt });
      showToast("Backup tutup buku otomatis diunduh.");
    }
    if (/^reset\s+(transaksi|laporan|semua|akun)$/i.test(text)) {
      clearTxRows();
    } else if (Array.isArray(r.removedIds)) {
      removeTxRows(r.removedIds as number[]);
    }
    if (Array.isArray(r.removedRecurringIds)) {
      removeRecurringBubbles(r.removedRecurringIds as number[]);
    }
    if (Array.isArray(r.updatedTxs)) {
      syncTxCards(r.updatedTxs as Tx[]);
    }
    if (r.lock) {
      pinSet = true;
      lockNow();
      return;
    }
  } else {
    addBubble("Error: " + (r.error ?? "tidak diketahui"), "bot");
  }
  void refresh();
}

document.getElementById("send")!.onclick = send;
let histIndex = -1;
let histDraft = "";
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    // Cegah Enter yang sama mengaktifkan tombol yang difokuskan modal.
    e.preventDefault();
    void send();
    return;
  }
  if (
    (e.ctrlKey || e.metaKey) &&
    (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))
  ) {
    e.preventDefault();
    input.value = "redo";
    void send();
    return;
  }
  if (e.key === "ArrowUp" && recentCommands.length > 0) {
    e.preventDefault();
    if (histIndex === -1) histDraft = input.value;
    histIndex = Math.min(histIndex + 1, recentCommands.length - 1);
    input.value = recentCommands[histIndex] ?? "";
    updateSuggest();
    return;
  }
  if (e.key === "ArrowDown" && histIndex !== -1) {
    e.preventDefault();
    histIndex -= 1;
    input.value = histIndex < 0 ? histDraft : recentCommands[histIndex] ?? "";
    updateSuggest();
  }
});
input.addEventListener("input", () => {
  histIndex = -1;
  tagSyncAttempts = 0;
  updateSuggest();
  scheduleParsePreview();
});

// Aksi backup/restore JSON ada di Info -> Backup & penyimpanan.
persistBtn.onclick = async () => {
  const st = navigator.storage;
  if (!st?.persist) {
    showToast("Browser ini tidak mendukung penyimpanan permanen. Gunakan Backup JSON manual.");
    return;
  }
  try {
    const ok = await st.persist();
    persisted = ok || ((await st.persisted?.()) ?? false);
    await refreshStorageText();
    renderInfo();
    showToast(
      ok
        ? "Penyimpanan permanen aktif. Data lokal lebih terlindungi."
        : "Browser belum memberi izin penyimpanan permanen. Gunakan backup berkala."
    );
  } catch {
    showToast("Penyimpanan permanen belum bisa diminta. Gunakan backup berkala.");
  }
};

document.getElementById("export")!.onclick = async () => {
  const r = await call({ type: "export" });
  saveFile(`stacker-backup-${todayStr()}.json`, r.json as string);
  lastBackupAt = todayStr();
  await call({ type: "markbackup", tanggal: lastBackupAt });
  await refreshStorageText();
  renderInfo();
  showToast("Backup JSON siap disimpan.");
};

document.getElementById("exportCsvAll")!.onclick = async () => {
  const r = await call({ type: "exportcsv" });
  if (!r.ok || !r.file) {
    showToast(String(r.error ?? "Tidak ada transaksi untuk diekspor."));
    return;
  }
  const f = r.file as { name: string; content: string };
  saveFile(f.name, f.content);
  const extraWarn = r.truncated ? " (maks 10.000 baris; persempit filter untuk sisanya)" : "";
  showToast(`CSV ${Number(r.count ?? 0)} transaksi siap diunduh${extraWarn}.`);
};

document.getElementById("exportEnc")!.onclick = () => {
  askPass("", "Kata sandi minimal 8 karakter untuk mengenkripsi backup.", "encrypt");
};

document.getElementById("undo")!.onclick = () => {
  input.value = "undo";
  void send();
};

document.getElementById("redo")!.onclick = () => {
  input.value = "redo";
  void send();
};

document.getElementById("import")!.onclick = () => {
  document.getElementById("importFile")!.click();
};

document.getElementById("verifyBackupBtn")!.onclick = () => {
  document.getElementById("verifyBackupFile")!.click();
};

document.getElementById("verifyBackupFile")!.addEventListener("change", async (e) => {
  const inputEl = e.target as HTMLInputElement;
  const file = inputEl.files?.[0];
  if (!file) return;
  if (file.size > 25 * 1024 * 1024) {
    showToast("File backup terlalu besar (maks 25 MB).");
    inputEl.value = "";
    return;
  }
  const text = await file.text();
  inputEl.value = "";
  await doVerifyBackup(text);
});

document.getElementById("importCsvBtn")!.onclick = () => {
  document.getElementById("importCsvFile")!.click();
};

document.getElementById("importCsvFile")!.addEventListener("change", async (e) => {
  const inputEl = e.target as HTMLInputElement;
  const file = inputEl.files?.[0];
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    showToast("File CSV terlalu besar (maks 10 MB).");
    inputEl.value = "";
    return;
  }
  const text = await file.text();
  inputEl.value = "";
  const ok = await askConfirm(
    `Import transaksi dari "${file.name}"?\n\nTransaksi baru akan ditambahkan ke data saat ini (bisa dibatalkan dengan \`undo\`).`,
    { title: "Import CSV", okText: "Import", danger: false }
  );
  if (!ok) return;
  const r = await call({ type: "importcsv", csv: text });
  if (r.ok) {
    const imp = Number(r.imported ?? 0);
    const skp = Number(r.skipped ?? 0);
    const dup = Number(r.duplicates ?? 0);
    const notes: string[] = [];
    if (dup > 0) notes.push(`${dup} duplikat dilewati`);
    if (skp > 0) notes.push(`${skp} baris lain dilewati`);
    const msg = `Berhasil import ${imp} transaksi dari CSV${notes.length ? ` (${notes.join(", ")})` : ""}. Ketik \`undo\` untuk batalkan.`;
    showToast(msg);
    addBubble(msg, "bot");
    void refresh();
    if (imp > 0) {
      const wantBkp = await askConfirm(
        `${imp} transaksi baru saja diimpor dari CSV. Buat backup JSON sekarang supaya data aman?`,
        { title: "Cadangkan setelah impor", okText: "Backup sekarang", danger: false }
      );
      if (wantBkp) {
        const b = await call({ type: "export" });
        saveFile(`stacker-backup-${todayStr()}.json`, b.json as string);
        lastBackupAt = todayStr();
        txSinceBackup = 0;
        void call({ type: "markbackup", tanggal: lastBackupAt });
        showToast("Backup JSON siap disimpan.");
      }
    }
  } else {
    showToast("Gagal import CSV: " + String(r.error ?? "format tidak dikenali"));
  }
});

document.getElementById("importFile")!.addEventListener("change", async (e) => {
  const inputEl = e.target as HTMLInputElement;
  const file = inputEl.files?.[0];
  if (!file) return;
  if (file.size > 25 * 1024 * 1024) {
    addBubble("File backup terlalu besar (maks 25 MB).", "bot");
    inputEl.value = "";
    return;
  }
  const text = await file.text();
  inputEl.value = "";
  await doImport(text);
});

// Modal pengaturan AI.
const aiModal = document.getElementById("aiModal")!;
const aiProvider = document.getElementById("aiProvider") as HTMLSelectElement;
const aiBase = document.getElementById("aiBase") as HTMLInputElement;
const aiModel = document.getElementById("aiModel") as HTMLInputElement;
const aiKey = document.getElementById("aiKey") as HTMLInputElement;

function toggleBaseRow(): void {
  const isOpenai = aiProvider.value === "openai";
  aiBase.closest("label")!.style.display = isOpenai ? "" : "none";
  if (!aiModel.value) aiModel.placeholder = isOpenai ? "llama3.2" : "gemini-2.0-flash";
}

aiProvider.addEventListener("change", toggleBaseRow);

document.getElementById("openAI")!.onclick = async () => {
  for (const m of INFO_PANES) m.hidden = true;
  const r = await call({ type: "getai" });
  const c = (r.config ?? {}) as {
    provider?: string;
    model?: string;
    baseUrl?: string;
    key?: string;
  };
  aiProvider.value = c.provider === "openai" ? "openai" : "gemini";
  aiBase.value = c.baseUrl ?? "";
  aiModel.value = c.model ?? "";
  aiKey.value = c.key ?? "";
  toggleBaseRow();
  aiModal.hidden = false;
};

document.getElementById("aiCancel")!.onclick = () => {
  aiModal.hidden = true;
};

document.getElementById("aiSave")!.onclick = async () => {
  const r = await call({
    type: "setai",
    provider: aiProvider.value,
    model: aiModel.value.trim(),
    baseUrl: aiBase.value.trim(),
    key: aiKey.value.trim(),
  });
  if (!r.ok) {
    showToast(String(r.error ?? "Pengaturan AI tidak valid."));
    return;
  }
  aiModal.hidden = true;
  void refresh();
};

// ---------- Wallpaper chat (preset + gambar sendiri, ala WA) ----------
// Disimpan di localStorage (kosmetik, bukan data keuangan) supaya tak
// memperbesar file backup dan tak menyentuh DB.
interface WallPreset {
  id: string;
  label: string;
  css: string;
}

const WALL_PRESETS: WallPreset[] = THEMES.map((theme) => ({
  id: theme.id,
  label: theme.label,
  css: theme.wallpaper === "none" ? "" : theme.wallpaper,
}));

const WALL_KEY = "stacker-wallpaper";
const THEME_KEY = "stacker-theme";

// "auto" = tema otomatis: Glass Light saat siang, Glass Dark saat malam.
type ThemePref = ThemeId | "auto";
const AUTO_LIGHT_THEME: ThemeId = "glass-light";
const AUTO_DARK_THEME: ThemeId = "glass-dark";
const AUTO_DAY_START = 6; // 06:00
const AUTO_DAY_END = 18; // 18:00

function resolveAutoTheme(now = new Date()): ThemeId {
  const h = now.getHours();
  return h >= AUTO_DAY_START && h < AUTO_DAY_END ? AUTO_LIGHT_THEME : AUTO_DARK_THEME;
}

function readTheme(): ThemePref {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "auto") return "auto";
    if (saved === "sky") return "glass-light";
    if (isThemeId(saved)) return saved;
  } catch {
    // localStorage diblokir; lanjut ke migrasi wallpaper.
  }
  try {
    const raw = localStorage.getItem(WALL_KEY);
    const w = JSON.parse(raw ?? "null") as { kind?: string; id?: string } | null;
    if (w?.kind === "preset" && isThemeId(w.id)) return w.id;
  } catch {
    // data rusak -> default
  }
  return DEFAULT_THEME;
}

let currentPref: ThemePref = readTheme();
let currentTheme: ThemeId = currentPref === "auto" ? resolveAutoTheme() : currentPref;

function applyTheme(pref: ThemePref, persist = true): void {
  const resolved: ThemeId = pref === "auto" ? resolveAutoTheme() : pref;
  const theme = themeById(resolved);
  const root = document.documentElement;
  for (const [name, value] of Object.entries(themeVars(theme))) {
    root.style.setProperty(name, value);
  }
  root.dataset.theme = theme.id;
  currentPref = pref;
  currentTheme = theme.id;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme.metaColor);
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, pref);
    } catch {
      // abaikan
    }
  }
}

function maybeAutoTheme(): void {
  if (currentPref !== "auto") return;
  if (resolveAutoTheme() !== currentTheme) applyTheme("auto", false);
}

type Wall =
  | { kind: "default" }
  | { kind: "preset"; id: string }
  | { kind: "image"; image: string; dim: number };

const wallModal = document.getElementById("wallModal")!;
const wallSwatches = document.getElementById("wallSwatches")!;
const wallFile = document.getElementById("wallFile") as HTMLInputElement;
const wallDim = document.getElementById("wallDim") as HTMLInputElement;
const wallDimVal = document.getElementById("wallDimVal")!;

function readWall(): Wall {
  try {
    const raw = localStorage.getItem(WALL_KEY);
    if (!raw) return { kind: "default" };
    const w = JSON.parse(raw) as Wall;
    if (w && w.kind === "image" && typeof w.image === "string") {
      const rawDim = Number(w.dim);
      const dim = Number.isFinite(rawDim) && w.dim !== undefined
        ? Math.min(0.75, Math.max(0.35, rawDim))
        : 0.45;
      return { kind: "image", image: w.image, dim };
    }
    if (w && w.kind === "preset" && WALL_PRESETS.some((p) => p.id === w.id)) {
      return { kind: "preset", id: w.id };
    }
  } catch {
    // localStorage diblokir / data rusak -> pakai default.
  }
  return { kind: "default" };
}

function saveWall(w: Wall): boolean {
  try {
    localStorage.setItem(WALL_KEY, JSON.stringify(w));
    return true;
  } catch {
    return false;
  }
}

function applyWall(w: Wall): void {
  const s = chat.style;
  s.backgroundRepeat = "no-repeat";
  s.backgroundPosition = "center";
  if (w.kind === "image") {
    s.backgroundColor = "var(--app-bg)";
    s.backgroundImage = `linear-gradient(rgba(0,0,0,${w.dim}), rgba(0,0,0,${w.dim})), url("${w.image}")`;
    s.backgroundSize = "cover, cover";
    return;
  }
  // Mode tema/default: biarkan CSS memakai --wallpaper dari tema aktif.
  s.backgroundColor = "";
  s.backgroundImage = "";
  s.backgroundSize = "";
}

let currentWall: Wall = readWall();

function syncWallControls(w: Wall): void {
  const activeId = currentPref;
  for (const btn of Array.from(wallSwatches.querySelectorAll<HTMLButtonElement>(".swatch"))) {
    btn.setAttribute("aria-pressed", String(btn.dataset.preset === activeId));
  }
  const dim = w.kind === "image" ? w.dim : 0.45;
  wallDim.value = String(Math.round(dim * 100));
  wallDimVal.textContent = `${Math.round(dim * 100)}%`;
  wallDim.disabled = w.kind !== "image";
  wallDim.title =
    w.kind === "image"
      ? "Atur kegelapan overlay wallpaper kustom (35–75%)"
      : "Pilih gambar sendiri untuk mengatur overlay";
  const themeLabel = document.getElementById("wallThemeLabel");
  if (themeLabel) {
    const visual = themeById(currentTheme).label;
    themeLabel.textContent = `Tema aktif: ${
      currentPref === "auto" ? `Otomatis (${visual})` : visual
    }${w.kind === "image" ? " - wallpaper kustom" : ""}`;
  }
}

// Tombol Otomatis: Glass Light saat siang, Glass Dark saat malam.
{
  const btn = document.createElement("button");
  btn.className = "swatch";
  btn.type = "button";
  btn.dataset.preset = "auto";
  btn.textContent = "Otomatis";
  btn.title = "Tema otomatis: Glass Light saat siang, Glass Dark saat malam";
  btn.setAttribute("aria-label", "Tema otomatis Glass Light & Glass Dark");
  btn.style.background = "linear-gradient(135deg,#eaf3fa 50%,#0a1b22 50%)";
  btn.onclick = () => {
    applyTheme("auto");
    if (currentWall.kind !== "image") {
      currentWall = { kind: "default" };
      applyWall(currentWall);
      saveWall(currentWall);
    }
    syncWallControls(currentWall);
  };
  wallSwatches.appendChild(btn);
}

for (const p of WALL_PRESETS) {
  const btn = document.createElement("button");
  btn.className = "swatch";
  btn.type = "button";
  btn.dataset.preset = p.id;
  btn.textContent = p.label;
  btn.title = `Tema ${p.label}`;
  btn.setAttribute("aria-label", `Tema ${p.label}`);
  btn.style.background = p.id === "default" ? "#0b141a" : p.css;
  btn.onclick = () => {
    if (isThemeId(p.id)) applyTheme(p.id);
    if (currentWall.kind !== "image") {
      currentWall = { kind: "default" };
      applyWall(currentWall);
      saveWall(currentWall);
    }
    syncWallControls(currentWall);
  };
  wallSwatches.appendChild(btn);
}

const hideSaldoEl = document.getElementById("hideSaldo") as HTMLInputElement;
const panicOnEl = document.getElementById("panicOn") as HTMLInputElement;
const panicIdleEl = document.getElementById("panicIdle") as HTMLSelectElement;
const soundNoticeEl = document.getElementById("soundNotice") as HTMLInputElement;
const hapticNoticeEl = document.getElementById("hapticNotice") as HTMLInputElement;

document.getElementById("openWall")!.onclick = () => {
  for (const m of INFO_PANES) m.hidden = true;
  currentWall = readWall();
  syncWallControls(currentWall);
  hideSaldoEl.checked = hideSaldo;
  panicOnEl.checked = panicOn;
  panicIdleEl.value = String(panicIdle);
  soundNoticeEl.checked = isSoundOn();
  hapticNoticeEl.checked = isHapticOn();
  wallModal.hidden = false;
};

hideSaldoEl.onchange = () => {
  hideSaldo = hideSaldoEl.checked;
  saldoRevealed = false;
  try {
    localStorage.setItem(HIDE_SALDO_KEY, hideSaldo ? "1" : "0");
  } catch {
    // localStorage bisa diblokir; abaikan.
  }
  renderSaldo();
  showToast(hideSaldo ? "Saldo disamarkan di header." : "Saldo ditampilkan di header.");
};

panicOnEl.onchange = () => {
  panicOn = panicOnEl.checked;
  idleBlurred = false;
  lastActivity = Date.now();
  try {
    localStorage.setItem(PANIC_KEY, panicOn ? "1" : "0");
  } catch {
    // abaikan
  }
  applyPanic();
  showToast(panicOn ? "Panic blur aktif saat app ditinggal." : "Panic blur dimatikan.");
};

panicIdleEl.onchange = () => {
  panicIdle = Number(panicIdleEl.value) || 0;
  idleBlurred = false;
  lastActivity = Date.now();
  try {
    localStorage.setItem(PANIC_IDLE_KEY, String(panicIdle));
  } catch {
    // abaikan
  }
  applyPanic();
  showToast(
    panicIdle > 0
      ? `Blur otomatis setelah ${panicIdle} dtk menganggur.`
      : "Blur otomatis saat menganggur dimatikan."
  );
};

soundNoticeEl.onchange = () => {
  const on = soundNoticeEl.checked;
  setSoundOn(on);
  if (on) {
    unlockAudio();
    playTing();
  }
  showToast(on ? 'Bunyi pengingat aktif ("ting").' : "Bunyi pengingat dimatikan.");
};

hapticNoticeEl.onchange = () => {
  const on = hapticNoticeEl.checked;
  setHapticOn(on);
  if (on) haptic(30);
  showToast(on ? "Getar aktif." : "Getar dimatikan.");
};

document.getElementById("wallClose")!.onclick = () => {
  wallModal.hidden = true;
};

document.getElementById("wallReset")!.onclick = () => {
  currentWall = { kind: "default" };
  applyWall(currentWall);
  saveWall(currentWall);
  wallFile.value = "";
  syncWallControls(currentWall);
};

wallDim.addEventListener("input", () => {
  const dim = Math.min(0.75, Math.max(0.35, Number(wallDim.value) / 100));
  wallDimVal.textContent = `${Math.round(dim * 100)}%`;
  if (currentWall.kind === "image") {
    currentWall = { kind: "image", image: currentWall.image, dim };
    applyWall(currentWall);
    saveWall(currentWall);
  }
});

// Resize + kompres gambar di perangkat: maks 1280 px sisi terpanjang, JPEG q0.8.
async function fileToWallImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("gagal muat gambar"));
      img.src = url;
    });
    const max = 1280;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext("2d");
    if (!ctx) throw new Error("canvas tidak tersedia");
    // Latar gelap supaya PNG transparan tak jadi putih menyala.
    ctx.fillStyle =
      getComputedStyle(document.documentElement).getPropertyValue("--app-bg").trim() || "#0b141a";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return cv.toDataURL("image/jpeg", 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

wallFile.addEventListener("change", async () => {
  const file = wallFile.files?.[0];
  if (!file) return;
  try {
    const image = await fileToWallImage(file);
    if (image.length > 3_000_000) {
      addBubble("Gambar terlalu besar setelah dikompres. Pilih gambar lain.", "bot");
      wallFile.value = "";
      return;
    }
    const dim = Math.min(0.75, Math.max(0.35, Number(wallDim.value) / 100));
    currentWall = { kind: "image", image, dim };
    applyWall(currentWall);
    if (!saveWall(currentWall)) {
      addBubble("Gagal menyimpan wallpaper (penyimpanan browser penuh).", "bot");
    }
    syncWallControls(currentWall);
  } catch {
    addBubble("Gagal membaca gambar. Coba file lain (JPG/PNG).", "bot");
  } finally {
    wallFile.value = "";
  }
});

applyTheme(currentPref, false);
setInterval(maybeAutoTheme, 60_000);
document.addEventListener("visibilitychange", maybeAutoTheme);
window.addEventListener("focus", maybeAutoTheme);
applyWall(currentWall);
syncWallControls(currentWall);

// ---------- PIN & auto-lock ----------
// PIN hanya mengunci tampilan (bukan enkripsi disk): hash PBKDF2 + salt
// disimpan di tabel settings dan tak ikut file backup.
let pinSet = false;
const LOCK_KEY = "stacker-lock";
function readLockState(): { fails: number; until: number } {
  try {
    const j = JSON.parse(localStorage.getItem(LOCK_KEY) ?? "null") as {
      fails?: number;
      until?: number;
    } | null;
    if (j && typeof j.until === "number" && j.until > Date.now()) {
      return { fails: Math.max(0, Number(j.fails) || 0), until: j.until };
    }
  } catch {
    // localStorage diblokir / data rusak -> mulai bersih.
  }
  return { fails: 0, until: 0 };
}
function saveLockState(): void {
  try {
    if (lockFails > 0 || lockCooldownUntil > Date.now()) {
      localStorage.setItem(LOCK_KEY, JSON.stringify({ fails: lockFails, until: lockCooldownUntil }));
    } else {
      localStorage.removeItem(LOCK_KEY);
    }
  } catch {
    // abaikan
  }
}
const savedLock = readLockState();
let lockFails = savedLock.fails;
let lockCooldownUntil = savedLock.until;
let idleTimer: number | undefined;
const IDLE_KEY = "stacker-idle";
const IDLE_OPTIONS: { ms: number; label: string }[] = [
  { ms: 30_000, label: "30 detik" },
  { ms: 60_000, label: "1 menit" },
  { ms: 2 * 60_000, label: "2 menit" },
  { ms: 5 * 60_000, label: "5 menit" },
  { ms: 15 * 60_000, label: "15 menit" },
  { ms: 0, label: "Nonaktif" },
];
function readIdleMs(): number {
  try {
    const n = Number(localStorage.getItem(IDLE_KEY));
    return IDLE_OPTIONS.some((o) => o.ms === n) ? n : 2 * 60 * 1000;
  } catch {
    return 2 * 60 * 1000;
  }
}
let idleMs = readIdleMs();

// Fitur buka dengan sidik jari DIHAPUS (WebAuthn tidak andal untuk PWA dengan
// penyimpanan lokal: OS bisa membuka konteks browser lain). Bersihkan sisa
// kredensial lama dari versi sebelumnya.
try {
  localStorage.removeItem("stacker-bio-cred");
  localStorage.removeItem("stacker-bio-on");
} catch {
  // localStorage bisa diblokir; abaikan.
}

const lockEl = document.getElementById("lock")!;
const lockDots = document.getElementById("lockDots")!;
const lockPad = document.getElementById("lockPad")!;
const lockMsg = document.getElementById("lockMsg")!;
const pinModal = document.getElementById("pinModal")!;
const pinTitle = document.getElementById("pinTitle")!;
const pinHint = document.getElementById("pinHint")!;
const pinDots = document.getElementById("pinDots")!;
const pinPad = document.getElementById("pinPad")!;
const pinMsg = document.getElementById("pinMsg")!;

let pinBuffer = "";
let pinModalBuffer = "";
let pinFlow: {
  mode: PinMode;
  step: number;
  oldPin?: string;
  newPin?: string;
} | null = null;
// Resolver untuk mode "verify" (dipakai sebelum hapus semua data).
let pinVerifyResolve: ((ok: boolean) => void) | null = null;
type PinMode = "set" | "change" | "delete" | "verify";

function renderDots(el: HTMLElement, value: string): void {
  el.replaceChildren();
  const n = Math.max(4, value.length);
  for (let i = 0; i < n; i++) {
    const d = document.createElement("span");
    d.className = "pin-dot" + (i < value.length ? " on" : "");
    el.appendChild(d);
  }
  el.setAttribute("aria-label", `${value.length} digit dimasukkan`);
}

function buildKeypad(el: HTMLElement, onKey: (k: string) => void): void {
  el.replaceChildren();
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "ok"];
  for (const k of keys) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.key = k;
    b.textContent = k === "back" ? "⌫" : k === "ok" ? "✓" : k;
    b.setAttribute(
      "aria-label",
      k === "back" ? "Hapus digit" : k === "ok" ? "Konfirmasi PIN" : `Angka ${k}`
    );
    b.onclick = () => onKey(k);
    el.appendChild(b);
  }
}

function lockKey(k: string): void {
  if (lockEl.hidden) return;
  if (Date.now() < lockCooldownUntil) {
    lockMsg.textContent = `Tunggu ${Math.ceil((lockCooldownUntil - Date.now()) / 1000)} detik.`;
    return;
  }
  if (k === "back") pinBuffer = pinBuffer.slice(0, -1);
  else if (k === "ok") return void tryUnlock();
  else if (/^\d$/.test(k) && pinBuffer.length < 8) pinBuffer += k;
  renderDots(lockDots, pinBuffer);
}

function pinModalKey(k: string): void {
  if (pinModal.hidden) return;
  if (k === "back") pinModalBuffer = pinModalBuffer.slice(0, -1);
  else if (k === "ok") return void submitPinModal();
  else if (/^\d$/.test(k) && pinModalBuffer.length < 8) pinModalBuffer += k;
  renderDots(pinDots, pinModalBuffer);
}

function pinHintText(flow: { mode: PinMode; step: number }): string {
  if (flow.mode === "set") {
    return flow.step === 0 ? "Masukkan PIN baru (4-8 digit)." : "Ulangi PIN baru.";
  }
  if (flow.mode === "change") {
    if (flow.step === 0) return "Masukkan PIN lama.";
    return flow.step === 1 ? "Masukkan PIN baru (4-8 digit)." : "Ulangi PIN baru.";
  }
  if (flow.mode === "verify") return "Masukkan PIN untuk menghapus semua data.";
  return "Masukkan PIN lama untuk menghapus kunci.";
}

function renderPinStep(): void {
  const flow = pinFlow;
  if (!flow) return;
  pinTitle.textContent =
    flow.mode === "set"
      ? "Atur PIN"
      : flow.mode === "change"
        ? "Ubah PIN"
        : flow.mode === "verify"
          ? "Hapus semua data"
          : "Hapus PIN";
  pinHint.textContent = pinHintText(flow);
  renderDots(pinDots, pinModalBuffer);
}

function openPinModal(mode: PinMode): void {
  pinFlow = { mode, step: 0 };
  pinModalBuffer = "";
  pinMsg.textContent = "";
  for (const m of INFO_PANES) m.hidden = true;
  pinModal.hidden = false;
  renderPinStep();
}

function closePinModal(backToSec: boolean): void {
  pinFlow = null;
  pinModalBuffer = "";
  pinModal.hidden = true;
  pinMsg.textContent = "";
  if (pinVerifyResolve) {
    const resolve = pinVerifyResolve;
    pinVerifyResolve = null;
    resolve(false);
  }
  if (backToSec) {
    secModal.hidden = false;
    renderInfo();
  }
}

async function submitPinModal(): Promise<void> {
  const flow = pinFlow;
  if (!flow) return;
  if (pinModalBuffer.length < 4) {
    pinMsg.textContent = "PIN harus 4-8 digit.";
    return;
  }
  const pin = pinModalBuffer;

  if (flow.mode === "verify") {
    const r = await call({ type: "pincheck", pin });
    if (!r.ok) {
      pinMsg.textContent = "PIN salah.";
      pinModalBuffer = "";
      renderDots(pinDots, "");
      return;
    }
    const resolve = pinVerifyResolve;
    pinVerifyResolve = null;
    closePinModal(false);
    resolve?.(true);
    return;
  }

  if (flow.mode === "delete") {
    const r = await call({ type: "pindel", pin });
    if (!r.ok) {
      pinMsg.textContent = String(r.error ?? "PIN salah.");
      pinModalBuffer = "";
      renderDots(pinDots, "");
      return;
    }
    pinSet = false;
    lockFails = 0;
    lockCooldownUntil = 0;
    saveLockState();
    closePinModal(true);
    showToast("PIN dihapus. App tak lagi terkunci.");
    renderInfo();
    return;
  }

  if (flow.mode === "set") {
    if (flow.step === 0) {
      flow.newPin = pin;
      flow.step = 1;
      pinModalBuffer = "";
      pinMsg.textContent = "";
      renderPinStep();
      return;
    }
    if (pin !== flow.newPin) {
      flow.step = 0;
      flow.newPin = undefined;
      pinModalBuffer = "";
      renderPinStep();
      pinMsg.textContent = "PIN tidak sama. Ulangi.";
      return;
    }
    const r = await call({ type: "pinset", pin });
    if (!r.ok) {
      pinMsg.textContent = String(r.error ?? "Gagal menyimpan PIN.");
      pinModalBuffer = "";
      renderDots(pinDots, "");
      return;
    }
    pinSet = true;
    lockFails = 0;
    lockCooldownUntil = 0;
    saveLockState();
    closePinModal(false);
    addBubble("PIN aktif. App mengunci sekarang.", "bot");
    renderInfo();
    lockNow();
    return;
  }

  // change
  if (flow.step === 0) {
    const r = await call({ type: "pincheck", pin });
    if (!r.ok) {
      pinMsg.textContent = "PIN lama salah.";
      pinModalBuffer = "";
      renderDots(pinDots, "");
      return;
    }
    flow.oldPin = pin;
    flow.step = 1;
    pinModalBuffer = "";
    pinMsg.textContent = "";
    renderPinStep();
    return;
  }
  if (flow.step === 1) {
    flow.newPin = pin;
    flow.step = 2;
    pinModalBuffer = "";
    pinMsg.textContent = "";
    renderPinStep();
    return;
  }
  if (pin !== flow.newPin) {
    flow.step = 1;
    flow.newPin = undefined;
    pinModalBuffer = "";
    renderPinStep();
    pinMsg.textContent = "PIN baru tidak sama. Ulangi.";
    return;
  }
  const r = await call({ type: "pinchange", oldPin: flow.oldPin, newPin: pin });
  if (!r.ok) {
    pinMsg.textContent = String(r.error ?? "Gagal mengganti PIN.");
    pinModalBuffer = "";
    renderDots(pinDots, "");
    return;
  }
  pinSet = true;
  lockFails = 0;
  lockCooldownUntil = 0;
  saveLockState();
  closePinModal(false);
  addBubble("PIN diganti. App mengunci sekarang.", "bot");
  renderInfo();
  lockNow();
}

function lockNow(): void {
  if (!pinSet) return;
  if (idleTimer) window.clearTimeout(idleTimer);
  // Jangan biarkan modal (AI/import/PIN) tetap terbuka di belakang lock.
  document.querySelectorAll<HTMLElement>(".modal").forEach((m) => (m.hidden = true));
  document
    .querySelectorAll<HTMLInputElement>('.modal input[type="password"]')
    .forEach((i) => (i.value = ""));
  pendingImport = null;
  pendingAction = "import";
  pinFlow = null;
  pinModalBuffer = "";
  pinBuffer = "";
  renderDots(lockDots, "");
  lockEl.hidden = false;
  lockMsg.textContent = "";
}


function unlockUi(): void {
  lockEl.hidden = true;
  pinBuffer = "";
  renderDots(lockDots, "");
  lockMsg.textContent = "";
  touchIdle();
  const hadHistory = restoreChatHistory();
  void refresh().then((s) => {
    if (!hadHistory) showStartupHint(s);
    handleSharedText();
    runLaunchAction();
    void autoBackup();
  });
}

function touchIdle(): void {
  if (idleTimer) window.clearTimeout(idleTimer);
  if (idleMs > 0 && lockEl.hidden && pinSet) idleTimer = window.setTimeout(lockNow, idleMs);
}

async function tryUnlock(): Promise<void> {
  const now = Date.now();
  if (now < lockCooldownUntil) {
    lockMsg.textContent = `Tunggu ${Math.ceil((lockCooldownUntil - now) / 1000)} detik.`;
    return;
  }
  if (pinBuffer.length < 4) {
    lockMsg.textContent = "PIN harus 4-8 digit.";
    return;
  }
  const pin = pinBuffer;
  pinBuffer = "";
  renderDots(lockDots, "");
  const r = await call({ type: "pincheck", pin });
  if (r.ok) {
    if (!r.pinSet) pinSet = false;
    lockFails = 0;
    lockCooldownUntil = 0;
    saveLockState();
    unlockUi();
    return;
  }
  lockFails++;
  if (lockFails >= 5) {
    lockFails = 0;
    lockCooldownUntil = Date.now() + 30_000;
    lockMsg.textContent = "Terlalu banyak salah. Tunggu 30 detik.";
  } else {
    lockMsg.textContent = `PIN salah (${lockFails}/5).`;
  }
  saveLockState();
}

buildKeypad(lockPad, lockKey);
buildKeypad(pinPad, pinModalKey);
renderDots(lockDots, "");
renderDots(pinDots, "");

document.getElementById("pinCancel")!.onclick = () => closePinModal(true);


window.addEventListener("keydown", (e) => {
  const modalOpen = !pinModal.hidden;
  if (lockEl.hidden && !modalOpen) return;
  const handler = lockEl.hidden ? pinModalKey : lockKey;
  let handled = true;
  if (e.key === "Backspace") handler("back");
  else if (e.key === "Enter") handler("ok");
  else if (/^\d$/.test(e.key)) handler(e.key);
  else handled = false;
  if (handled) e.preventDefault();
});
for (const ev of ["pointerdown", "keydown", "touchstart"] as const) {
  window.addEventListener(ev, touchIdle, { passive: true });
}
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    if (idleTimer) window.clearTimeout(idleTimer);
    saldoRevealed = false;
    renderSaldo();
    return;
  }
  if (pinSet && idleMs > 0 && hiddenAt > 0 && Date.now() - hiddenAt >= idleMs) {
    hiddenAt = 0;
    lockNow();
    return;
  }
  hiddenAt = 0;
  if (lockEl.hidden && ready) {
    touchIdle();
    void refresh();
  }
});
// App lama terbuka tetap mengejar transaksi berulang/notice.
window.setInterval(() => {
  if (!document.hidden && lockEl.hidden && ready) void refresh();
}, 5 * 60 * 1000);

// ---------- Backup terenkripsi: minta kata sandi ----------
const passModal = document.getElementById("passModal")!;
const passInput = document.getElementById("passInput") as HTMLInputElement;
const passMsg = document.getElementById("passMsg")!;
let pendingImport: string | null = null;
let pendingAction: "import" | "encrypt" | "verify" = "import";

function askPass(text: string, message?: string, action: "import" | "encrypt" | "verify" = "import"): void {
  pendingImport = text;
  pendingAction = action;
  passInput.value = "";
  passMsg.textContent = message ?? "";
  passMsg.hidden = !message;
  for (const m of INFO_PANES) m.hidden = true;
  passModal.hidden = false;
  passInput.focus();
}

function describeBackup(text: string): string {
  const raw = text.trim();
  if (/^\s*\{\s*"format"\s*:\s*"stacker-enc"/.test(raw)) {
    return "File terenkripsi — isi baru diketahui setelah kata sandi benar.";
  }
  try {
    const j = JSON.parse(raw) as {
      tables?: { transactions?: unknown[]; accounts?: unknown[] };
    };
    if (!j.tables) return "File tidak berisi tabel backup yang dikenali.";
    const tx = j.tables.transactions?.length ?? 0;
    const acc = j.tables.accounts?.length ?? 0;
    return `File berisi ${tx} transaksi & ${acc} akun. Saat ini: ${txCount} transaksi.`;
  } catch {
    return "File bukan JSON backup yang valid.";
  }
}

async function doEncryptedExport(pass: string): Promise<void> {
  if (pass.length < 8) {
    askPass("", "Kata sandi minimal 8 karakter.", "encrypt");
    return;
  }
  const r = await call({ type: "backupenc", pass });
  if (!r.ok) {
    askPass("", r.error ?? "Gagal membuat backup.", "encrypt");
    return;
  }
  addBubble(
    "Backup terenkripsi siap diunduh. Simpan kata sandinya.",
    "bot",
    undefined,
    r.file as { name: string; content: string }
  );
}

async function doVerifyBackup(text: string, pass?: string): Promise<void> {
  const r = await call({ type: "verifybackup", json: text, pass });
  if (r.needPass) {
    askPass(text, "Masukkan kata sandi untuk memverifikasi file backup terenkripsi.", "verify");
    return;
  }
  if (pass !== undefined && !r.ok && /kata sandi salah|file rusak/i.test(r.error ?? "")) {
    askPass(text, r.error ?? "Kata sandi salah. Coba lagi.", "verify");
    return;
  }
  const out = document.getElementById("verifyBackupResult");
  showInfoPane(storeModal);
  if (!r.ok || !r.info) {
    const errMsg = "Verifikasi gagal: " + String(r.error ?? "file backup tidak valid.");
    if (out) {
      out.textContent = errMsg;
      out.hidden = false;
    }
    showToast(errMsg);
    return;
  }
  const info = r.info as {
    version: number | string;
    transactions: number;
    accounts: number;
    categories: number;
    budgets: number;
    recurring: number;
    debts: number;
    goals: number;
    minDate: string | null;
    maxDate: string | null;
  };
  const range =
    info.minDate && info.maxDate ? ` · rentang ${info.minDate} s/d ${info.maxDate}` : "";
  const summary =
    `Backup valid ✓ (${r.encrypted ? "terenkripsi" : "JSON"} v${info.version}): ` +
    `${info.transactions} transaksi, ${info.accounts} akun, ${info.categories} kategori, ` +
    `${info.budgets} anggaran, ${info.goals} target${range}. Data perangkat tidak diubah.`;
  if (out) {
    out.textContent = summary;
    out.hidden = false;
  }
  showToast("File backup valid ✓");
}

async function doImport(text: string, pass?: string): Promise<void> {
  if (
    pass === undefined &&
    !(await askConfirm(
      `Restore akan MENGGANTI semua data di perangkat ini.\n\n${describeBackup(text)}\n\nData lama bisa dikembalikan dengan \`undo\`. Lanjut?`,
      { title: "Restore backup", okText: "Restore" }
    ))
  ) {
    return;
  }
  const r = await call({ type: "import", json: text, pass });
  if (r.needPass) {
    askPass(text);
    return;
  }
  if (pass !== undefined && !r.ok && /kata sandi salah|file rusak/i.test(r.error ?? "")) {
    askPass(text, r.error ?? "Kata sandi salah. Coba lagi.");
    return;
  }
  addBubble(
    r.ok
      ? "Backup dimuat. Data sebelum restore bisa dikembalikan dengan ketik `undo`."
      : "Gagal impor: " + (r.error ?? "format salah"),
    "bot"
  );
  void refresh();
}

document.getElementById("passCancel")!.onclick = () => {
  pendingImport = null;
  pendingAction = "import";
  passModal.hidden = true;
};

document.getElementById("passOk")!.onclick = () => {
  const text = pendingImport;
  const action = pendingAction;
  pendingImport = null;
  pendingAction = "import";
  passModal.hidden = true;
  if (action === "encrypt") void doEncryptedExport(passInput.value);
  else if (action === "verify" && text) void doVerifyBackup(text, passInput.value);
  else if (text) void doImport(text, passInput.value);
};

passInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("passOk")!.click();
});

// ---------- Info, storage permanen, auto-backup folder ----------
let appVersion = "";
let txCount = 0;
let lastBackupAt: string | null = null;
let txSinceBackup = 0;
let persisted = false;
let folder: FolderHandle | null = null;
let folderNeedsPermission = false;
let backupPermWarned = false;
let storageText = "";
let bundleHash = "";
let aiHosts = "tidak ada (AI mati)";

const RETAIN_KEY = "stacker-retain";
function readRetain(): number {
  const n = Number(localStorage.getItem(RETAIN_KEY));
  return [10, 30, 60, 100].includes(n) ? n : 30;
}
const retainSel = document.getElementById("retain") as HTMLSelectElement;
retainSel.value = String(readRetain());
retainSel.onchange = () => {
  try {
    localStorage.setItem(RETAIN_KEY, retainSel.value);
  } catch {
    // abaikan
  }
  showToast(`Retensi backup: ${retainSel.value} file terbaru.`);
};

const infoModal = document.getElementById("infoModal")!;
const infoSummary = document.getElementById("infoSummary")!;
const protectStatusEl = document.getElementById("protectStatus")!;
const secModal = document.getElementById("secModal")!;
const secLines = document.getElementById("secLines")!;
const storeModal = document.getElementById("storeModal")!;
const storeLines = document.getElementById("storeLines")!;
const aboutModal = document.getElementById("aboutModal")!;
const aboutLines = document.getElementById("aboutLines")!;
const resetModal = document.getElementById("resetModal")!;
const katModal = document.getElementById("katModal")!;
const catListEl = document.getElementById("catList")!;
const catNameEl = document.getElementById("catName") as HTMLInputElement;
const catTipeEl = document.getElementById("catTipe") as HTMLSelectElement;
const catKwEl = document.getElementById("catKw") as HTMLInputElement;
const catKelompokEl = document.getElementById("catKelompok") as HTMLSelectElement;
const catIkonEl = document.getElementById("catIkon") as HTMLSelectElement;
const catMsgEl = document.getElementById("catMsg")!;
const budgetModal = document.getElementById("budgetModal")!;
const budgetListEl = document.getElementById("budgetList")!;
const budgetCatEl = document.getElementById("budgetCat") as HTMLSelectElement;
const budgetJumlahEl = document.getElementById("budgetJumlah") as HTMLInputElement;
const budgetPeriodeEl = document.getElementById("budgetPeriode") as HTMLSelectElement;
const budgetRolloverEl = document.getElementById("budgetRollover") as HTMLInputElement;
const budgetMsgEl = document.getElementById("budgetMsg")!;
const dashModal = document.getElementById("dashModal")!;
const annualModal = document.getElementById("annualModal")!;
const annualYearLabel = document.getElementById("annualYearLabel")!;
const annualPrintArea = document.getElementById("annualPrintArea")!;
const annualPrevBtn = document.getElementById("annualPrev") as HTMLButtonElement;
const annualNextBtn = document.getElementById("annualNext") as HTMLButtonElement;
const dashBodyEl = document.getElementById("dashBody")!;
const accModal = document.getElementById("accModal")!;
const accListEl = document.getElementById("accList")!;
const accNameEl = document.getElementById("accName") as HTMLInputElement;
const accTipeEl = document.getElementById("accTipe") as HTMLSelectElement;
const accSaldoEl = document.getElementById("accSaldo") as HTMLInputElement;
const accMsgEl = document.getElementById("accMsg")!;
const recModal = document.getElementById("recModal")!;
const recListEl = document.getElementById("recList")!;
const recNoteEl = document.getElementById("recNote") as HTMLInputElement;
const recJumlahEl = document.getElementById("recJumlah") as HTMLInputElement;
const recAccEl = document.getElementById("recAcc") as HTMLSelectElement;
const recHariEl = document.getElementById("recHari") as HTMLInputElement;
const recMsgEl = document.getElementById("recMsg")!;
const debtModal = document.getElementById("debtModal")!;
const debtTotalsEl = document.getElementById("debtTotals")!;
const debtListEl = document.getElementById("debtList")!;
const debtArahEl = document.getElementById("debtArah") as HTMLSelectElement;
const debtNamaEl = document.getElementById("debtNama") as HTMLInputElement;
const debtJumlahEl = document.getElementById("debtJumlah") as HTMLInputElement;
const debtMsgEl = document.getElementById("debtMsg")!;
const searchModal = document.getElementById("searchModal")!;
const searchQEl = document.getElementById("searchQ") as HTMLInputElement;
const searchAccEl = document.getElementById("searchAcc") as HTMLSelectElement;
const searchCatEl = document.getElementById("searchCat") as HTMLSelectElement;
const searchTagEl = document.getElementById("searchTag") as HTMLSelectElement;
const searchFromEl = document.getElementById("searchFrom") as HTMLInputElement;
const searchToEl = document.getElementById("searchTo") as HTMLInputElement;
const searchMinEl = document.getElementById("searchMin") as HTMLInputElement;
const searchMaxEl = document.getElementById("searchMax") as HTMLInputElement;
const searchSummaryEl = document.getElementById("searchSummary")!;
const searchListEl = document.getElementById("searchList")!;
const subsModal = document.getElementById("subsModal")!;
const subsListEl = document.getElementById("subsList")!;
const goalModal = document.getElementById("goalModal")!;
const goalListEl = document.getElementById("goalList")!;
const goalNamaEl = document.getElementById("goalNama") as HTMLInputElement;
const goalTargetEl = document.getElementById("goalTarget") as HTMLInputElement;
const goalTempoEl = document.getElementById("goalTempo") as HTMLInputElement;
const goalMsgEl = document.getElementById("goalMsg")!;
const zakatModal = document.getElementById("zakatModal")!;
const zakatPrevBtn = document.getElementById("zakatPrev") as HTMLButtonElement;
const zakatNextBtn = document.getElementById("zakatNext") as HTMLButtonElement;
const zakatYearLabel = document.getElementById("zakatYearLabel")!;
const zakatSummaryEl = document.getElementById("zakatSummary")!;
const zakatListEl = document.getElementById("zakatList")!;
const zakatBaseEl = document.getElementById("zakatBase") as HTMLInputElement;
const zakatCalcResultEl = document.getElementById("zakatCalcResult")!;
const zakatCalcBtn = document.getElementById("zakatCalcBtn") as HTMLButtonElement;
const INFO_PANES = [
  infoModal,
  secModal,
  storeModal,
  aboutModal,
  resetModal,
  katModal,
  budgetModal,
  dashModal,
  accModal,
  recModal,
  debtModal,
  searchModal,
  subsModal,
  goalModal,
  zakatModal,
  annualModal,
];
// Semantik dialog + tutup dengan Esc.
for (const m of document.querySelectorAll<HTMLElement>(".modal")) {
  m.setAttribute("role", "dialog");
  m.setAttribute("aria-modal", "true");
  m.addEventListener("click", (e) => {
    if (e.target !== m) return;
    if (m.id === "pinModal") closePinModal(true);
    else if (m.id === "confirmModal") closeConfirmModal(false);
    else if (m.id === "promptModal") closePromptModal(null);
    else m.hidden = true;
  });
}
window.addEventListener("keydown", (e) => {
  // Kunci cepat: Shift+L (abaikan saat mengetik di input/textarea).
  const tag = (e.target && (e.target as HTMLElement).tagName) || "";
  if (e.shiftKey && e.key.toLowerCase() === "l" && tag !== "INPUT" && tag !== "TEXTAREA") {
    e.preventDefault();
    lockNow();
    return;
  }
  if (e.key !== "Escape") return;
  const open = Array.from(document.querySelectorAll<HTMLElement>(".modal")).filter((m) => !m.hidden);
  const top = open[open.length - 1];
  if (!top) return;
  if (top.id === "pinModal") closePinModal(true);
  else if (top.id === "confirmModal") closeConfirmModal(false);
  else if (top.id === "promptModal") closePromptModal(null);
  else top.hidden = true;
});
const pickDirBtn = document.getElementById("pickDir") as HTMLButtonElement;
const backupNowBtn = document.getElementById("backupNow") as HTMLButtonElement;
const clearDirBtn = document.getElementById("clearDir") as HTMLButtonElement;
const pinSetBtn = document.getElementById("pinSetBtn") as HTMLButtonElement;
const pinChangeBtn = document.getElementById("pinChangeBtn") as HTMLButtonElement;
const pinDeleteBtn = document.getElementById("pinDeleteBtn") as HTMLButtonElement;
const wipeDataBtn = document.getElementById("wipeData") as HTMLButtonElement;
const idleRow = document.getElementById("idleRow")!;
const idleSel = document.getElementById("idleSel") as HTMLSelectElement;
const lockBtn = document.getElementById("quickLock") as HTMLButtonElement;
const menuLock = document.getElementById("menuLock") as HTMLButtonElement;

lockBtn.onclick = () => lockNow();
menuLock.onclick = () => {
  infoModal.hidden = true;
  lockNow();
};



function renderPinButtons(): void {
  pinSetBtn.hidden = pinSet;
  pinChangeBtn.hidden = !pinSet;
  pinDeleteBtn.hidden = !pinSet;
  idleRow.hidden = !pinSet;
  lockBtn.hidden = !pinSet;
  menuLock.hidden = !pinSet;
  idleSel.value = String(idleMs);
}
pinSetBtn.onclick = () => openPinModal("set");
pinChangeBtn.onclick = () => openPinModal("change");
pinDeleteBtn.onclick = () => openPinModal("delete");
idleSel.onchange = () => {
  idleMs = IDLE_OPTIONS.some((o) => o.ms === Number(idleSel.value)) ? Number(idleSel.value) : 2 * 60 * 1000;
  try {
    localStorage.setItem(IDLE_KEY, String(idleMs));
  } catch {
    // localStorage bisa diblokir; abaikan.
  }
  touchIdle();
  const label = IDLE_OPTIONS.find((o) => o.ms === idleMs)?.label ?? "";
  showToast(idleMs === 0 ? "Kunci otomatis dimatikan." : `Kunci otomatis: ${label} tanpa aktivitas.`);
};

function verifyPinForWipe(): Promise<boolean> {
  return new Promise((resolve) => {
    pinVerifyResolve = resolve;
    openPinModal("verify");
  });
}

async function wipeAllData(): Promise<void> {
  try {
    for (const m of INFO_PANES) m.hidden = true;
    const r = await call({ type: "wipe" });
    if (!r.ok) throw new Error(String(r.error ?? "gagal menghapus database"));
    if (window.caches) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if (navigator.serviceWorker?.getRegistrations) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister()));
    }
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("stacker-fs");
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
    for (const k of [
      "stacker-wallpaper",
      "stacker-theme",
      "stacker-lock",
      "stacker-retain",
      "stacker-idle",
      "stacker-hide-saldo",
      "stacker-sound",
      "stacker-haptic",
      "stacker-first-use",
      "stacker-cmd-history",
      "stacker-chat-v1",
      "stacker-backup-snooze",
      "stacker-panic",
      "stacker-panic-idle",
      "stacker-bio-cred",
      "stacker-bio-on",
    ]) {
      try {
        localStorage.removeItem(k);
      } catch {
        // localStorage bisa diblokir; abaikan.
      }
    }
  } catch (e) {
    addBubble("Gagal menghapus data: " + (e as Error).message, "bot");
    return;
  }
  location.reload();
}

wipeDataBtn.onclick = async () => {
  if (!ready) return;
  const sure = await askConfirm(
    "Hapus SEMUA data di perangkat ini?\n\n" +
      "Meliputi transaksi, akun, kategori, anggaran, utang, pengaturan, PIN, " +
      "cache, dan izin folder auto-backup. Tidak bisa dibatalkan.\n\n" +
      "Disarankan backup dulu lewat tombol ⬇ Backup.",
    { title: "Hapus semua data", okText: "Lanjut" }
  );
  if (!sure) return;
  if (pinSet && !(await verifyPinForWipe())) return;
  if (
    !(await askConfirm(
      "Konfirmasi terakhir: semua data lokal akan dihapus permanen. " +
        "Setelah ini kamu bisa hapus ikon dari home screen untuk uninstall total. Lanjut?",
      { title: "Konfirmasi terakhir", okText: "Hapus permanen" }
    ))
  ) {
    return;
  }
  await wipeAllData();
};

async function nowReady(): Promise<void> {
  // Migrasi tanggal pasang lama (localStorage) → DB (sekali). Bila belum ada,
  // isi dengan waktu sekarang. Worker hanya menyimpan bila belum ada.
  const legacy = legacyFirstUse();
  await call({ type: "setfirstuse", at: legacy || new Date().toISOString() });
  if (legacy) {
    try {
      localStorage.removeItem(LEGACY_FIRST_USE_KEY);
    } catch {
      // abaikan
    }
  }
  const s = await refresh();
  if (s.pinSet) {
    lockNow();
  } else {
    if (!restoreChatHistory()) showStartupHint(s);
    handleSharedText();
    runLaunchAction();
  }
  await initStorage();
}

async function initStorage(): Promise<void> {
  try {
    const st = navigator.storage;
    if (st) {
      persisted = (await st.persisted?.()) ?? false;
      // Minta storage permanen supaya OPFS tak dibersihkan browser saat
      // penyimpanan menipis. Bisa ditolak (mis. mode privat) — abaikan.
      if (!persisted && st.persist) persisted = await st.persist();
    }
  } catch {
    // Storage API dibatasi; lanjut tanpa status permanen.
  }
  folder = await getFolder();
  if (!lockEl.hidden) return; // tunggu dibuka dulu kalau PIN aktif
  await autoBackup();
}

async function autoBackup(force = false): Promise<void> {
  if (!folder) return;
  if (!force && lastBackupAt === todayStr()) return;
  if (!(await folderPermission(folder, false))) {
    folderNeedsPermission = true;
    if (!backupPermWarned) {
      backupPermWarned = true;
      addBubble(
        "Auto-backup butuh izin folder lagi (browser meminta ulang). Buka ☰ → Backup & penyimpanan → Izinkan folder tersimpan.",
        "bot"
      );
    }
    return;
  }
  folderNeedsPermission = false;
  try {
    const dir = folder;
    const r = await call({ type: "export" });
    const name = force
      ? `stacker-backup-${todayStr()}-${timeStr()}.json`
      : `stacker-auto-${todayStr()}.json`;
    await writeBackupFile(dir, name, r.json as string);
    void pruneBackups(dir, readRetain()).catch(() => 0); // rotasi sesuai retensi
    lastBackupAt = todayStr();
    await call({ type: "markbackup", tanggal: lastBackupAt });
    const msg = `${force ? "Backup disimpan" : "Auto-backup disimpan"}: ${name} (folder ${dir.name}).`;
    addBubble(msg, "bot");
    showToast(msg);
    renderInfo();
  } catch (e) {
    addBubble("Auto-backup gagal: " + (e as Error).message, "bot");
    showToast("Auto-backup gagal: " + (e as Error).message);
  }
}

async function refreshStorageText(): Promise<void> {
  try {
    const est = await navigator.storage?.estimate?.();
    const mb = (n?: number) => (n && n > 0 ? (n / 1048576).toFixed(1) + " MB" : "?");
    storageText =
      `Pemakaian storage: ${mb(est?.usage)} / ${mb(est?.quota)}\n` +
      `Penyimpanan permanen: ${persisted ? "ya" : "belum"}`;
  } catch {
    storageText = "";
  }
  const supported = typeof navigator.storage?.persist === "function";
  persistBtn.disabled = !supported || persisted;
  persistBtn.textContent = persisted
    ? "Penyimpanan permanen: aktif"
    : "Minta penyimpanan permanen";
  persistBtn.title = supported
    ? "Minta browser menyimpan data lokal secara permanen (mengurangi risiko dihapus saat storage penuh)."
    : "Browser ini tidak mendukung penyimpanan permanen. Gunakan Backup JSON manual.";
}

// SHA-256 dari bundle utama. Pengguna bisa mencocokkan nilainya dengan release
// notes sehingga kode yang berjalan bisa diverifikasi.
async function bundleSha256(): Promise<string> {
  try {
    const res = await fetch(import.meta.url, { cache: "no-store" });
    if (!res.ok) return "";
    const buf = await res.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return "";
  }
}

async function refreshAiHosts(): Promise<void> {
  try {
    const r = await call({ type: "getai" });
    const c = (r.config ?? {}) as { provider?: string; baseUrl?: string; key?: string };
    if (c.provider === "openai") {
      const base = (c.baseUrl ?? "").trim();
      if (!base) {
        aiHosts = "belum diatur";
      } else {
        try {
          aiHosts = new URL(base).host;
        } catch {
          aiHosts = base;
        }
      }
    } else {
      aiHosts = (c.key ?? "").trim()
        ? "generativelanguage.googleapis.com"
        : "tidak ada (AI mati)";
    }
  } catch {
    aiHosts = "?";
  }
}

function renderInfo(): void {
  infoSummary.textContent =
    `v${appVersion || "-"} · ${txCount} transaksi · backup: ${lastBackupAt ?? "belum"}`;
  const status: { text: string; cls: "ok" | "warn" | ""; title: string }[] = [
    {
      text: pinSet ? "PIN aktif" : "PIN nonaktif",
      cls: pinSet ? "ok" : "",
      title: pinSet
        ? "PIN mengunci tampilan. Data lokal tidak dienkripsi."
        : "PIN hanya mengunci tampilan; data tetap tersimpan lokal.",
    },
    {
      text: folder
        ? folderNeedsPermission
          ? "Auto-backup perlu izin"
          : "Auto-backup aktif"
        : "Auto-backup nonaktif",
      cls: folder ? (folderNeedsPermission ? "warn" : "ok") : "",
      title: folder
        ? `Folder: ${folder.name}`
        : "Pilih folder di Backup & penyimpanan untuk auto-backup.",
    },
    {
      text: lastBackupAt ? `Backup ${lastBackupAt}` : "Belum pernah backup",
      cls: lastBackupAt ? "ok" : txCount > 0 ? "warn" : "",
      title: lastBackupAt
        ? "Tanggal backup terakhir yang tercatat di perangkat ini."
        : "Belum ada backup JSON/folder tercatat.",
    },
    {
      text: persisted ? "Penyimpanan permanen" : "Penyimpanan belum permanen",
      cls: persisted ? "ok" : "warn",
      title: persisted
        ? "Browser memberi penyimpanan permanen untuk data lokal."
        : "Minta penyimpanan permanen di Backup & penyimpanan.",
    },
  ];
  protectStatusEl.replaceChildren(
    ...status.map((s) => {
      const span = document.createElement("span");
      span.className = "protect-chip" + (s.cls ? " " + s.cls : "");
      span.textContent = s.text;
      span.title = s.title;
      return span;
    })
  );
  secLines.textContent = pinSet
    ? "PIN: aktif."
    : "PIN: nonaktif. PIN hanya mengunci tampilan — data tetap tersimpan di perangkat.";
  storeLines.textContent = [
    `Backup terakhir: ${lastBackupAt ?? "belum pernah"}${txSinceBackup > 0 ? ` (${txSinceBackup} transaksi baru)` : ""}`,
    `Auto-backup: ${
      folder
        ? folder.name + (folderNeedsPermission ? " - izin perlu diperbarui" : " - aktif")
        : "nonaktif"
    }`,
    folder
      ? "Izin folder bisa diminta ulang browser setelah app ditutup; folder tidak perlu dipilih ulang."
      : "Auto-backup folder: pilih folder sekali (Chrome/Edge/Android).",
    `Retensi backup: ${readRetain()} file terbaru`,
    storageText ? "\n" + storageText : "",
  ]
    .filter((x) => x !== "")
    .join("\n");
  const buildDiff = !!(latestBuild && activeBuild && latestBuild !== activeBuild);
  aboutLines.textContent = [
    `Versi: v${appVersion || "-"}${activeBuild ? ` (${activeBuild})` : ""}`,
    `Server: v${latestVersion || "-"}${latestBuild ? ` (${latestBuild})` : ""}${
      latestVersion && appVersion
        ? isNewer(latestVersion, appVersion) || buildDiff
          ? " (update tersedia — ketuk Periksa pembaruan)"
          : " (terbaru)"
        : ""
    }`,
    `Build: ${__BUILD_SHA__ || "lokal"} (${__BUILD_TIME__.slice(0, 10)})`,
    `Hash bundle SHA-256: ${bundleHash || "menghitung…"}`,
    `Host AI: ${aiHosts}`,
    `Data: lokal di perangkat (OPFS), tanpa server`,
    `Dipakai sejak: ${firstUseAt ? `${fmtDate(firstUseAt)} (${daysSince(firstUseAt)} hari)` : "-"}`,
    `Mode: ${isStandalone ? "terinstall (standalone)" : "browser"}`,
  ].join("\n");
  pickDirBtn.disabled = !supportsFolderBackup();
  backupNowBtn.disabled = !folder;
  clearDirBtn.disabled = !folder;
  pickDirBtn.textContent = folderButtonLabel(!!folder, folderNeedsPermission);
  pickDirBtn.title =
    folderAction(!!folder, folderNeedsPermission) === "pick"
      ? "Pilih folder untuk auto-backup"
      : folderAction(!!folder, folderNeedsPermission) === "grant"
        ? "Minta izin akses folder (folder tetap sama)"
        : "Ganti folder auto-backup";
  const storageWarn = document.getElementById("storageWarn");
  if (storageWarn) storageWarn.hidden = !(folder && folderNeedsPermission);
  renderPinButtons();
}

let infoBackToChat = false;

function showInfoPane(pane: HTMLElement): void {
  for (const m of INFO_PANES) m.hidden = true;
  pane.hidden = false;
  renderInfo();
}

document.getElementById("info")!.onclick = async () => {
  await Promise.all([refreshStorageText(), refresh(), refreshAiHosts(), refreshLatestVersion()]);
  infoBackToChat = false;
  showInfoPane(infoModal);
  if (!bundleHash) {
    bundleHash = await bundleSha256();
    renderInfo();
  }
};

document.getElementById("infoClose")!.onclick = () => {
  infoModal.hidden = true;
};
document.getElementById("openSecurity")!.onclick = () => {
  showInfoPane(secModal);
};
document.getElementById("openStorage")!.onclick = () => showInfoPane(storeModal);
document.getElementById("openAbout")!.onclick = () => showInfoPane(aboutModal);
document.getElementById("openReset")!.onclick = () => {
  showInfoPane(resetModal);
  const out = document.getElementById("checkResult");
  if (out) out.hidden = true;
};
document.getElementById("secBack")!.onclick = () => showInfoPane(infoModal);
document.getElementById("storeBack")!.onclick = () => showInfoPane(infoModal);
document.getElementById("aboutBack")!.onclick = () => showInfoPane(infoModal);
document.getElementById("resetBack")!.onclick = () => showInfoPane(storeModal);

const { askConfirm, closeConfirmModal, askModalPrompt, closePromptModal } =
  createDialogController(async () => {
    const r = await call({ type: "listacc" });
    return (Array.isArray(r.accounts) ? r.accounts : []) as { nama: string }[];
  });

// Reset data (jalur utama lewat menu; chat `reset ...` tetap ada sebagai pintasan).
async function runReset(kind: "transaksi" | "kategori" | "akun" | "semua"): Promise<void> {
  if (!ready) return;
  if (kind === "semua") {
    if (pinSet) {
      if (!(await verifyPinForWipe())) return;
    } else {
      const typed = await askModalPrompt({
        title: "Konfirmasi reset total",
        hint: "Semua transaksi, akun, kategori, anggaran, utang, dan target akan dikembalikan ke awal.",
        label: "Ketik RESET untuk melanjutkan",
        placeholder: "RESET",
      });
      if ((typed?.value ?? "").toUpperCase() !== "RESET") return;
    }
  } else if (
    !(await askConfirm(
      `Reset ${kind}? Backup JSON diunduh otomatis.` +
        (kind === "kategori" ? " Transaksi lama tetap tersimpan." : ""),
      { title: `Reset ${kind}`, okText: "Reset" }
    ))
  ) {
    return;
  }
  for (const m of INFO_PANES) m.hidden = true;
  addBubble(`reset ${kind}`, "me");
  busyEl.hidden = false;
  const r = await call({ type: "chat", text: `reset ${kind}` });
  busyEl.hidden = true;
  if (!r.ok) {
    addBubble("Error: " + (r.error ?? "tidak diketahui"), "bot");
    return;
  }
  addBubble(r.text ?? "", "bot");
  if (r.file) {
    const f = r.file as { name: string; content: string };
    saveFile(f.name, f.content);
  }
  if (kind !== "kategori") clearTxRows();
  void refresh();
}

document.getElementById("resetTxBtn")!.onclick = () => void runReset("transaksi");
document.getElementById("resetCatBtn")!.onclick = () => void runReset("kategori");
document.getElementById("resetAccBtn")!.onclick = () => void runReset("akun");
document.getElementById("resetAllBtn")!.onclick = () => void runReset("semua");
document.getElementById("checkData")!.onclick = async () => {
  const r = await call({ type: "checkdata" });
  const issues = (Array.isArray(r.issues) ? r.issues : []) as string[];
  const out = document.getElementById("checkResult")!;
  out.hidden = false;
  if (!issues.length) {
    out.textContent = "Periksa data selesai: tidak ada masalah ✓";
    showToast("Integritas data: sehat ✓");
  } else {
    out.textContent = `Ditemukan ${issues.length} masalah:\n- ${issues.join("\n- ")}`;
    showToast(`Periksa data: ${issues.length} masalah (lihat detail di sini)`);
  }
};

// ---------- Manajemen kategori (UI) ----------
interface CatRow {
  id: number;
  nama: string;
  tipe: string;
  keywords: string[];
  ikon?: string | null;
  kelompok?: string | null;
}
let catNames = new Set<string>();

async function runCmd(text: string): Promise<Reply & Record<string, unknown>> {
  const res = await call({ type: "chat", text });
  void refresh();
  return res;
}

function closeInfoSheets(): void {
  for (const m of INFO_PANES) m.hidden = true;
}

// Seperti runCmd, tapi menampilkan perintah + balasan di chat supaya aksi dari
// tombol (mis. isi dana darurat) punya jejak audit di riwayat.
async function runVisibleCmd(text: string): Promise<Reply & Record<string, unknown>> {
  addBubble(text, "me");
  const res = await call({ type: "chat", text });
  if (res.ok) {
    addBubble(res.text ?? "", "bot", res.txs, res.file, res.svg, res.pre);
  } else {
    addBubble("Error: " + (res.error ?? "tidak diketahui"), "bot");
  }
  void refresh();
  return res;
}

function populateCatIcons(): void {
  if (catIkonEl.options.length) return;
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "(otomatis dari nama)";
  catIkonEl.appendChild(none);
  for (const [id, label] of ICON_OPTIONS) {
    const o = document.createElement("option");
    o.value = id;
    o.textContent = label;
    catIkonEl.appendChild(o);
  }
}

async function refreshCatList(): Promise<void> {
  const r = await call({ type: "listcat" });
  const cats = (Array.isArray(r.categories) ? r.categories : []) as CatRow[];
  catNames = new Set(cats.map((c) => c.nama.toLowerCase()));
  catListEl.replaceChildren();
  if (!cats.length) {
    const empty = document.createElement("p");
    empty.className = "info-note";
    empty.textContent = "Belum ada kategori.";
    catListEl.appendChild(empty);
    return;
  }
  for (const c of cats) {
    const item = document.createElement("div");
    item.className = "cat-item";
    const head = document.createElement("div");
    head.className = "cat-head";
    const left = document.createElement("span");
    left.className = "cat-left";
    const ico = document.createElement("span");
    ico.className = "cat-ico";
    ico.innerHTML = catIconSvg(c.nama, c.ikon ?? undefined);
    const nm = document.createElement("span");
    nm.className = "cat-name";
    nm.textContent = c.nama;
    left.append(ico, nm);
    const badge = document.createElement("span");
    badge.className = "cat-badge";
    const grpLabel = c.kelompok === "tabungan" ? "masa depan" : c.kelompok;
    badge.textContent = grpLabel ? `${c.tipe} · ${grpLabel}` : c.tipe;
    head.append(left, badge);
    const kw = document.createElement("div");
    kw.className = "cat-kw";
    kw.textContent = c.keywords.length ? c.keywords.join(", ") : "(tanpa kata kunci)";
    const actions = document.createElement("div");
    actions.className = "cat-actions";
    const edit = document.createElement("button");
    edit.textContent = "Ubah";
    edit.onclick = () => {
      catNameEl.value = c.nama;
      catTipeEl.value = c.tipe === "masuk" || c.tipe === "keduanya" ? c.tipe : "keluar";
      catKwEl.value = c.keywords.join(", ");
      catKelompokEl.value = c.kelompok ?? "";
      catIkonEl.value = c.ikon ?? "";
      catMsgEl.hidden = true;
      catNameEl.focus();
    };
    const del = document.createElement("button");
    del.textContent = "Hapus";
    del.onclick = async () => {
      if (!(await askConfirm(`Hapus kategori "${c.nama}"? Anggarannya ikut terhapus.`, { title: "Hapus kategori", okText: "Hapus" }))) return;
      const res = await runCmd(`kategori hapus ${c.nama}`);
      showToast(res.text || `Kategori ${c.nama} dihapus.`);
      await refreshCatList();
    };
    const mergeBtn = document.createElement("button");
    mergeBtn.textContent = "Gabung";
    mergeBtn.onclick = async () => {
      const ans = await askModalPrompt({
        title: `Gabung kategori: ${c.nama}`,
        hint: `Semua transaksi, berulang, dan kata kunci dari "${c.nama}" akan dipindah ke kategori tujuan lalu "${c.nama}" dihapus (1 langkah undo).`,
        label: "Nama kategori tujuan",
        placeholder: "Makanan",
        validate: (v) => (!v.value ? "Nama kategori tujuan wajib diisi." : null),
      });
      if (!ans) return;
      const ok = await askConfirm(
        `Gabung kategori "${c.nama}" ke "${ans.value}"?

Seluruh transaksi terkait akan dipindahkan dalam 1 langkah (bisa di-undo).`,
        { title: "Konfirmasi gabung kategori", okText: "Gabung" }
      );
      if (!ok) return;
      const res = await runCmd(`kategori gabung ${c.nama} ke ${ans.value}`);
      showToast(res.text || "Kategori digabung.");
      await refreshCatList();
    };
    actions.append(edit, mergeBtn, del);
    item.append(head, kw, actions);
    catListEl.appendChild(item);
  }
}

document.getElementById("openCat")!.onclick = async () => {
  showInfoPane(katModal);
  catMsgEl.hidden = true;
  populateCatIcons();
  await refreshCatList();
};
document.getElementById("catBack")!.onclick = () => showInfoPane(infoModal);
document.getElementById("catReset")!.onclick = () => {
  catNameEl.value = "";
  catKwEl.value = "";
  catKelompokEl.value = "";
  catIkonEl.value = "";
  catMsgEl.hidden = true;
};
document.getElementById("catSave")!.onclick = async () => {
  const nama = catNameEl.value.trim();
  const tipe = catTipeEl.value;
  const kws = catKwEl.value.split(",").map((s) => s.trim()).filter(Boolean);
  if (!nama) {
    catMsgEl.hidden = false;
    catMsgEl.textContent = "Nama kategori wajib diisi.";
    return;
  }
  const list = kws.length ? kws.join(", ") : nama.toLowerCase();
  if (catNames.has(nama.toLowerCase())) {
    const r1 = await runCmd(`kategori ubah ${nama} | ${list}`);
    await runCmd(`kategori sisi ${nama} ${tipe}`);
    showToast(r1.text || `Kategori ${nama} diperbarui (${tipe}).`);
  } else {
    const r = await runCmd(`kategori tambah ${tipe} ${nama} | ${list}`);
    showToast(r.text || `Kategori ${nama} ditambah.`);
  }
  await runCmd(`kategori kelompok ${nama} ${catKelompokEl.value || "auto"}`);
  await runCmd(`kategori ikon ${nama} ${catIkonEl.value || "auto"}`);
  catNameEl.value = "";
  catKwEl.value = "";
  catKelompokEl.value = "";
  catIkonEl.value = "";
  catMsgEl.hidden = true;
  await refreshCatList();
};

// ---------- Manajemen anggaran (UI) ----------
async function refreshBudgetCats(): Promise<void> {
  const r = await call({ type: "listcat" });
  const cats = (Array.isArray(r.categories) ? r.categories : []) as CatRow[];
  const prev = budgetCatEl.value;
  budgetCatEl.replaceChildren();
  for (const c of cats) {
    const o = document.createElement("option");
    o.value = c.nama;
    o.textContent = c.nama;
    budgetCatEl.appendChild(o);
  }
  if (prev && cats.some((c) => c.nama === prev)) budgetCatEl.value = prev;
}

async function refreshBudgetList(): Promise<void> {
  const r = await call({ type: "listbudget" });
  const rows = (Array.isArray(r.budgets) ? r.budgets : []) as {
    kategori: string;
    jumlah: number;
    periode: string;
    rollover: boolean;
    spent: number;
    effective: number;
    pct: number;
  }[];
  budgetListEl.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "info-note";
    empty.textContent = "Belum ada anggaran. Isi form di bawah.";
    budgetListEl.appendChild(empty);
    return;
  }
  for (const b of rows) {
    const item = document.createElement("div");
    item.className = "cat-item";
    const head = document.createElement("div");
    head.className = "cat-head";
    const nm = document.createElement("span");
    nm.className = "cat-name";
    nm.textContent = b.kategori;
    const badge = document.createElement("span");
    badge.className = "cat-badge";
    badge.textContent = b.periode + (b.rollover ? " ↻" : "");
    head.append(nm, badge);
    const info = document.createElement("div");
    info.className = "cat-kw";
    const sisa = b.effective - b.spent;
    info.textContent =
      `${fmtRp(b.spent)} / ${fmtRp(b.effective)} (${b.pct}%) · ` +
      (sisa < 0 ? `tembus ${fmtRp(-sisa)}` : `sisa ${fmtRp(sisa)}`);
    const bar = document.createElement("div");
    const cls = b.pct >= 100 ? "over" : b.pct >= 80 ? "warn" : "";
    bar.className = "bar" + (cls ? " " + cls : "");
    const fill = document.createElement("span");
    fill.style.width = Math.min(100, Math.max(0, b.pct)) + "%";
    bar.appendChild(fill);
    const actions = document.createElement("div");
    actions.className = "cat-actions";
    const edit = document.createElement("button");
    edit.textContent = "Ubah";
    edit.onclick = () => {
      budgetCatEl.value = b.kategori;
      budgetJumlahEl.value = String(b.jumlah);
      budgetPeriodeEl.value = b.periode === "mingguan" ? "mingguan" : "bulanan";
      budgetRolloverEl.checked = b.rollover;
      budgetMsgEl.hidden = true;
      budgetJumlahEl.focus();
    };
    const del = document.createElement("button");
    del.textContent = "Hapus";
    del.onclick = async () => {
      if (!(await askConfirm(`Hapus anggaran "${b.kategori}"?`, { title: "Hapus anggaran", okText: "Hapus" }))) return;
      const res = await runCmd(`anggaran hapus ${b.kategori}`);
      showToast(res.text || `Anggaran ${b.kategori} dihapus.`);
      await refreshBudgetList();
    };
    actions.append(edit, del);
    item.append(head, info, bar, actions);
    budgetListEl.appendChild(item);
  }
}

document.getElementById("openBudget")!.onclick = async () => {
  showInfoPane(budgetModal);
  budgetMsgEl.hidden = true;
  await Promise.all([refreshBudgetCats(), refreshBudgetList()]);
};
document.getElementById("budgetBack")!.onclick = () => showInfoPane(infoModal);
document.getElementById("budgetSave")!.onclick = async () => {
  const kat = budgetCatEl.value;
  const jumlah = budgetJumlahEl.value.trim();
  if (!kat || !jumlah) {
    budgetMsgEl.hidden = false;
    budgetMsgEl.textContent = "Pilih kategori dan isi batas anggaran.";
    return;
  }
  const periodArg = budgetPeriodeEl.value === "mingguan" ? " mingguan" : "";
  const r = await runCmd(`anggaran ${kat} ${jumlah}${periodArg}`);
  await runCmd(`anggaran ${budgetRolloverEl.checked ? "rollover" : "no-rollover"} ${kat}`);
  showToast(r.text || `Anggaran ${kat} disimpan.`);
  budgetJumlahEl.value = "";
  budgetMsgEl.hidden = true;
  await refreshBudgetList();
};

// ---------- Dashboard / Ringkasan (UI) ----------
const dashPrevBtn = document.getElementById("dashPrev") as HTMLButtonElement;
const dashNextBtn = document.getElementById("dashNext") as HTMLButtonElement;
const dashPeriodLabel = document.getElementById("dashPeriodLabel")!;
const currentYm = (): string => todayStr().slice(0, 7);
let dashYm = currentYm();

function shiftYm(ym: string, delta: number): string {
  const [y, mo] = ym.split("-").map(Number);
  const d = new Date(y, (mo || 1) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

dashPrevBtn.onclick = () => {
  dashYm = shiftYm(dashYm, -1);
  void renderDash();
};
dashNextBtn.onclick = () => {
  if (dashYm >= currentYm()) return;
  dashYm = shiftYm(dashYm, 1);
  void renderDash();
};

async function renderDash(): Promise<void> {
  const r = await call({ type: "dashboard", period: dashYm });
  if (typeof r.ym === "string" && r.ym) dashYm = r.ym;
  dashPeriodLabel.textContent = String(r.label ?? dashYm);
  dashNextBtn.disabled = dashYm >= currentYm();
  dashBodyEl.replaceChildren();
  const card = (k: string, v: string, wide = false, sem = ""): HTMLElement => {
    const d = document.createElement("div");
    d.className = "dash-card" + (wide ? " wide" : "") + (sem ? " " + sem : "");
    const kk = document.createElement("div");
    kk.className = "k";
    kk.textContent = k;
    const vv = document.createElement("div");
    vv.className = "v";
    vv.textContent = v;
    d.append(kk, vv);
    return d;
  };
  const net = Number(r.net ?? 0);
  const cards = document.createElement("div");
  cards.className = "dash-cards";
  const makeMaskToggle = (el: HTMLElement, label: string): void => {
    el.classList.add("dash-card-toggle");
    el.setAttribute("role", "button");
    el.tabIndex = 0;
    const eye = document.createElement("span");
    eye.className = "dash-eye";
    eye.setAttribute("aria-hidden", "true");
    eye.innerHTML =
      hideSaldo && !saldoRevealed
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.9 17.9A10.7 10.7 0 0112 19.5C5.5 19.5 2 12 2 12a19 19 0 015.1-6M9.9 4.2A10.7 10.7 0 0112 4.5C18.5 4.5 22 12 22 12a19 19 0 01-3.2 4.2M3 3l18 18"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>';
    const keyEl = el.querySelector(".k");
    if (keyEl) keyEl.appendChild(eye);
    else el.appendChild(eye);
    const toggle = (): void => {
      saldoRevealed = !saldoRevealed;
      renderSaldo();
      void renderDash();
    };
    el.onclick = toggle;
    el.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    };
    el.title = saldoRevealed ? "Ketuk untuk samarkan" : `Ketuk untuk lihat ${label}`;
    el.setAttribute(
      "aria-label",
      saldoRevealed
        ? `${label} terlihat, aktifkan untuk samarkan`
        : `${label} tersamar, aktifkan untuk lihat`
    );
  };

  const saldoCard = card(
    "Saldo total",
    hideSaldo && !saldoRevealed ? "••••" : fmtRp(Number(r.totalSaldo ?? 0)),
    true
  );
  if (hideSaldo) makeMaskToggle(saldoCard, "Saldo total");
  const today = (r.today ?? {}) as { keluar?: number; masuk?: number; count?: number };
  const todayCount = Number(today.count ?? 0);
  const todayKeluar = Number(today.keluar ?? 0);
  const todayMasuk = Number(today.masuk ?? 0);
  const hidden = hideSaldo && !saldoRevealed;
  const mask = (v: string): string => (hidden ? "••••" : v);
  const signed = (n: number): string => (n < 0 ? "-" : "+") + fmtRp(Math.abs(n));
  const netWorth = Number(r.netWorth ?? 0);
  const utang = Number(r.utang ?? 0);
  const piutang = Number(r.piutang ?? 0);
  const projNet = Number(r.projNet ?? 0);
  const avg3Net = Number(r.avg3Net ?? 0);
  const netWorthCard = card(
    "Net worth",
    mask(signed(netWorth)),
    true,
    netWorth > 0 ? "sem-in" : netWorth < 0 ? "sem-out" : ""
  );
  if (hideSaldo) makeMaskToggle(netWorthCard, "Net worth");
  const windfall = Number(r.windfall ?? 0);
  const signSem = (n: number): string => (n > 0 ? "sem-in" : n < 0 ? "sem-out" : "");
  const cardNodes: HTMLElement[] = [
    saldoCard,
    netWorthCard,
    card(`Masuk · ${String(r.label ?? "")}`, fmtRp(Number(r.masuk ?? 0)), false, "sem-in"),
    ...(windfall > 0 ? [card("THR/Bonus", fmtRp(windfall), false, "sem-in")] : []),
    card("Keluar", fmtRp(Number(r.keluar ?? 0)), false, "sem-out"),
    card("Net", signed(net), true, signSem(net)),
    card("Utang", fmtRp(utang)),
    card("Piutang", fmtRp(piutang)),
    card("Proyeksi net rutin", signed(projNet), true, signSem(projNet)),
    card("Rata-rata net rutin 3 bln", signed(avg3Net), true, signSem(avg3Net)),
    card(
      `Hari ini · ${todayCount} transaksi`,
      "-" + fmtRp(todayKeluar) + (todayMasuk > 0 ? ` · +${fmtRp(todayMasuk)}` : ""),
      true
    ),
  ];
  cards.append(...cardNodes);
  dashBodyEl.appendChild(cards);

  const em = (r.emergency ?? {}) as {
    active?: boolean;
    name?: string;
    terkumpul?: number;
    target?: number;
    months?: number;
    avgMonthly?: number;
    coverage?: number | null;
    sampleMonths?: number;
    hasData?: boolean;
  };
  {
    const title = document.createElement("div");
    title.className = "dash-title";
    title.textContent = "Dana darurat";
    const box = document.createElement("div");
    box.className = "cat-item";
    const head = document.createElement("div");
    head.className = "cat-head";
    const nm = document.createElement("span");
    nm.className = "cat-name";
    const badge = document.createElement("span");
    badge.className = "cat-badge";
    head.append(nm, badge);
    const info = document.createElement("div");
    info.className = "cat-kw";
    const actions = document.createElement("div");
    actions.className = "cat-actions";
    if (!em.active) {
      nm.textContent = "Belum diatur";
      badge.textContent = "nonaktif";
      info.textContent =
        "Dihitung dari rata-rata pengeluaran hidup 3 bulan terakhir. Data tetap di perangkat.";
      const btn = document.createElement("button");
      btn.textContent = "Aktifkan";
      btn.onclick = async () => {
        await runVisibleCmd("darurat aktif");
        closeInfoSheets();
      };
      actions.appendChild(btn);
    } else {
      const cov =
        typeof em.coverage === "number"
          ? `${em.coverage.toFixed(1).replace(".", ",")} bulan`
          : "butuh data";
      nm.textContent = `Cakupan: ${cov}`;
      badge.textContent = `target ${Number(em.months ?? 6)} bln`;
      const emTarget = Number(em.target ?? 0);
      const targetTxt = emTarget > 0 ? mask(fmtRp(emTarget)) : "target belum dihitung";
      info.textContent =
        `Terkumpul ${mask(fmtRp(Number(em.terkumpul ?? 0)))} / ${targetTxt}\n` +
        `Rata-rata ${mask(fmtRp(Number(em.avgMonthly ?? 0)))}/bln · ${Number(
          em.sampleMonths ?? 0
        )} bulan data`;
      const fill = document.createElement("button");
      fill.textContent = "Isi";
      fill.onclick = async () => {
        const ans = await askModalPrompt({
          title: "Isi dana darurat",
          label: "Nominal",
          placeholder: "500rb",
          inputMode: "decimal",
          validate: (v) => (!v.value ? "Nominal wajib diisi." : null),
        });
        if (!ans) return;
        await runVisibleCmd(`target isi ${String(em.name ?? "Dana Darurat")} ${ans.value}`);
        closeInfoSheets();
      };
      const targetBtn = document.createElement("button");
      targetBtn.textContent = "Target";
      targetBtn.onclick = async () => {
        const ans = await askModalPrompt({
          title: "Target dana darurat",
          label: "Target berapa bulan?",
          defaultValue: String(Number(em.months ?? 6)),
          inputMode: "numeric",
          validate: (v) => {
            const n = Number(v.value);
            return Number.isFinite(n) && n >= 1 && n <= 24 ? null : "Isi 1-24 bulan.";
          },
        });
        if (!ans) return;
        await runVisibleCmd(`darurat target ${ans.value}`);
        closeInfoSheets();
      };
      actions.append(fill, targetBtn);
    }
    box.append(head, info, actions);
    dashBodyEl.append(title, box);
  }

  const health = (r.health ?? {}) as {
    score?: number | null;
    tier?: string;
    badge?: string;
    readiness?: "empty" | "early" | "mature";
    period?: string;
    tip?: string;
    tipAction?: string;
    summary?: string;
    activeWeight?: number;
    completedLivingMonths?: number;
    confidence?: number;
    checklist?: { label: string; done: boolean; hint?: string }[];
    factors?: {
      key?: string;
      label: string;
      score: number;
      weight: number;
      effectiveWeight?: number;
      active?: boolean;
      status?: string;
      detail: string;
      action?: string;
    }[];
  };
  if (Array.isArray(health.factors) && health.factors.length > 0) {
    const runHealthAction = (action: string | undefined): void => {
      if (!action) return;
      if (action === "budget") {
        (document.getElementById("openBudget") as HTMLButtonElement | null)?.click();
      } else if (action === "goal") {
        (document.getElementById("openGoal") as HTMLButtonElement | null)?.click();
      } else if (action === "record") {
        closeInfoSheets();
        input.focus();
      } else if (action === "pay") {
        closeInfoSheets();
        input.value = "bayar ";
        input.focus();
      }
    };
    const actionLabels: Record<string, string> = {
      budget: "Atur anggaran",
      goal: "Atur target",
      pay: "Catat pembayaran",
      record: "Catat transaksi",
    };

    const empty = health.readiness === "empty" || health.score == null;
    const score = empty ? 0 : Number(health.score);
    const activeWeight = Number(
      health.activeWeight ??
        health.factors.reduce((a, f) => a + (Number(f.weight) || 0), 0)
    );
    const color = empty
      ? "var(--border)"
      : score >= 80
        ? "var(--accent)"
        : score >= 60
          ? "var(--accent-2)"
          : score >= 40
            ? "var(--warning)"
            : "var(--danger)";

    const hHead = document.createElement("div");
    hHead.className = "health-head";
    const hTitle = document.createElement("div");
    hTitle.className = "dash-title";
    hTitle.id = "healthTitle";
    hTitle.textContent = "Kesehatan finansial" + (health.period ? " · " + health.period : "");
    const badge = document.createElement("span");
    badge.id = "healthBadge";
    badge.className = "health-badge " + String(health.readiness ?? (empty ? "empty" : ""));
    badge.textContent = String(health.badge ?? (empty ? "Belum Cukup Data" : ""));
    hHead.append(hTitle, badge);

    const box = document.createElement("div");
    box.className = "health" + (empty ? " health-empty" : "");
    box.id = "healthCard";
    const ring = document.createElement("div");
    ring.className = "health-ring";
    ring.id = "healthRing";
    ring.style.background = empty
      ? "var(--surface-3)"
      : `conic-gradient(${color} 0 ${score}%, var(--surface-3) ${score}% 100%)`;
    const hole = document.createElement("div");
    hole.className = "health-hole";
    const scoreEl = document.createElement("div");
    scoreEl.className = "health-score";
    scoreEl.id = "healthScore";
    scoreEl.textContent = empty ? "—" : String(score);
    const tierEl = document.createElement("div");
    tierEl.className = "health-tier";
    tierEl.id = "healthTier";
    tierEl.textContent = empty ? "Menunggu" : String(health.tier ?? "");
    hole.append(scoreEl, tierEl);
    ring.appendChild(hole);

    const meta = document.createElement("div");
    meta.className = "health-meta";
    if (empty) {
      const st = document.createElement("div");
      st.className = "health-status";
      st.id = "healthStatus";
      st.textContent = "Menunggu Data";
      meta.appendChild(st);
    } else if (health.readiness === "early") {
      const note = document.createElement("div");
      note.className = "health-note";
      note.id = "healthNote";
      note.textContent = "Skor awal (estimasi) · skor komponen ditarik 50% ke netral";
      meta.appendChild(note);
    }
    const summary = document.createElement("div");
    summary.className = "health-summary";
    summary.id = "healthSummary";
    summary.textContent = String(health.summary ?? "");
    meta.appendChild(summary);
    box.append(ring, meta);
    dashBodyEl.append(hHead, box);

    if (
      health.readiness !== "mature" &&
      Array.isArray(health.checklist) &&
      health.checklist.length > 0
    ) {
      const list = document.createElement("div");
      list.className = "health-checklist";
      list.id = "healthChecklist";
      for (const item of health.checklist) {
        const row = document.createElement("div");
        row.className = "health-check" + (item.done ? " done" : "");
        const mark = document.createElement("span");
        mark.className = "health-check-mark";
        mark.textContent = item.done ? "✓" : "○";
        mark.setAttribute("aria-hidden", "true");
        const label = document.createElement("span");
        label.textContent =
          item.label + (item.hint && !item.done ? ` (${item.hint})` : "");
        row.append(mark, label);
        list.appendChild(row);
      }
      dashBodyEl.appendChild(list);
    }

    const flist = document.createElement("div");
    flist.className = "health-pillars";
    flist.id = "healthPillars";
    for (const f of health.factors) {
      const active = f.active !== false && Number(f.weight ?? 0) > 0;
      const wrap = document.createElement("div");
      wrap.className = "health-pillar-wrap";
      wrap.dataset.key = String(f.key ?? "");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "health-pillar";
      btn.setAttribute("aria-expanded", "false");
      const head = document.createElement("div");
      head.className = "health-pillar-head";
      const name = document.createElement("span");
      name.className = "health-pillar-name";
      name.textContent = f.label;
      const st = document.createElement("span");
      st.className = "health-pillar-status";
      const statusText = f.status ?? (active ? `${Math.round(Number(f.score))}/100` : "Belum diatur");
      if (/^(Belum diatur|Butuh data bulan selesai)$/.test(statusText)) {
        st.classList.add("warn");
      }
      st.textContent = statusText;
      head.append(name, st);
      const bar = document.createElement("div");
      bar.className = "health-pillar-bar";
      const fill = document.createElement("span");
      fill.style.width =
        (active ? Math.max(0, Math.min(100, Number(f.score))) : 0) + "%";
      bar.appendChild(fill);
      btn.append(head, bar);

      const detail = document.createElement("div");
      detail.className = "health-pillar-detail";
      detail.hidden = true;
      const info = document.createElement("div");
      const eff =
        typeof f.effectiveWeight === "number"
          ? f.effectiveWeight
          : activeWeight > 0
            ? Math.round((Number(f.weight) / activeWeight) * 1000) / 10
            : 0;
      info.textContent = active
        ? `Bobot efektif ${String(eff).replace(".", ",")}% · skor ${Math.round(Number(f.score))}/100 · ${f.detail}`
        : `Tidak dinilai (bobot dialihkan) · ${f.detail}`;
      detail.appendChild(info);
      if (f.action) {
        const act = document.createElement("button");
        act.type = "button";
        act.className = "health-pillar-action";
        act.textContent = actionLabels[f.action] ?? "Buka";
        act.onclick = () => runHealthAction(f.action);
        detail.appendChild(act);
      }
      btn.onclick = () => {
        detail.hidden = !detail.hidden;
        btn.setAttribute("aria-expanded", String(!detail.hidden));
      };
      wrap.append(btn, detail);
      flist.appendChild(wrap);
    }
    dashBodyEl.appendChild(flist);

    if (health.tip) {
      const next = document.createElement("div");
      next.className = "health-next-box";
      const lab = document.createElement("div");
      lab.className = "health-next-label";
      lab.textContent = "Langkah berikutnya";
      next.appendChild(lab);
      if (health.tipAction) {
        const b = document.createElement("button");
        b.type = "button";
        b.id = "healthNextBtn";
        b.className = "health-next-btn";
        b.textContent = String(health.tip);
        b.onclick = () => runHealthAction(health.tipAction);
        next.appendChild(b);
      } else {
        const p = document.createElement("div");
        p.id = "healthNextBtn";
        p.className = "health-next-text";
        p.textContent = String(health.tip);
        next.appendChild(p);
      }
      dashBodyEl.appendChild(next);
    }

    const hNote = document.createElement("div");
    hNote.className = "hint";
    hNote.textContent =
      activeWeight > 0
        ? `Bobot efektif = bobot komponen ÷ total bobot aktif (${activeWeight}%) × 100. Komponen tanpa data tidak dinilai.`
        : "Komponen tanpa data tidak dinilai.";
    dashBodyEl.appendChild(hNote);
  }

  const alloc = (r.alloc ?? {}) as {
    income?: number;
    windfall?: number;
    routineIncome?: number;
    baseIncome?: number;
    usingWindfallBase?: boolean;
    needs?: number;
    wants?: number;
    savings?: number;
    unallocated?: number;
    targetNeeds?: number;
    targetWants?: number;
    targetSavings?: number;
  };
  const allocIncome = Number(alloc.baseIncome ?? alloc.income ?? 0);
  const allocRoutine = Number(alloc.routineIncome ?? alloc.income ?? 0);
  const allocWindfall = Number(alloc.windfall ?? 0);
  if (allocIncome > 0) {
    const title = document.createElement("div");
    title.className = "dash-title";
    title.textContent = "Alokasi 50/30/20";
    const note = document.createElement("div");
    note.className = "info-note";
    note.id = "allocNote";
    note.textContent =
      `Pemasukan rutin ${fmtRp(allocRoutine)}` +
      (allocWindfall > 0 ? ` · THR/Bonus di luar alokasi ${fmtRp(allocWindfall)}` : "") +
      (alloc.usingWindfallBase ? " · belum ada pemasukan rutin, memakai total" : "");
    const list = document.createElement("div");
    list.className = "dash-list";
    const rows3: [string, number, number, boolean][] = [
      ["Kebutuhan (50%)", Number(alloc.needs ?? 0), Number(alloc.targetNeeds ?? 0), true],
      ["Keinginan (30%)", Number(alloc.wants ?? 0), Number(alloc.targetWants ?? 0), true],
      ["Masa Depan (20%)", Number(alloc.savings ?? 0), Number(alloc.targetSavings ?? 0), false],
    ];
    for (const [label, v, t, isLimit] of rows3) {
      const row = document.createElement("div");
      row.className = "dr";
      const a = document.createElement("span");
      a.textContent = label;
      const b = document.createElement("span");
      const pctOf = allocIncome > 0 ? Math.round((v / allocIncome) * 100) : 0;
      b.textContent = `${fmtRp(v)} (${pctOf}%)`;
      row.append(a, b);
      const bar = document.createElement("div");
      bar.className =
        "bar" + (isLimit && t > 0 && v > t ? " over" : !isLimit && v >= t ? " done" : "");
      const fill = document.createElement("span");
      fill.style.width = (t > 0 ? Math.min(100, Math.max(0, (v / t) * 100)) : 0) + "%";
      bar.appendChild(fill);
      list.append(row, bar);
    }
    const unalloc = Number(alloc.unallocated ?? 0);
    const uRow = document.createElement("div");
    uRow.className = "dr";
    const uA = document.createElement("span");
    uA.textContent = "Belum dialokasikan";
    const uB = document.createElement("span");
    const uPct = allocIncome > 0 ? Math.round((unalloc / allocIncome) * 100) : 0;
    uB.textContent = `${signed(unalloc)} (${uPct}%)`;
    uRow.append(uA, uB);
    list.appendChild(uRow);
    dashBodyEl.append(title, note, list);
  }

  const top = (Array.isArray(r.top) ? r.top : []) as { kategori: string; total: number }[];
  if (top.length) {
    const t = document.createElement("div");
    t.className = "dash-title";
    t.textContent = "Top pengeluaran";
    const list = document.createElement("div");
    list.className = "dash-list";
    for (const c of top) {
      const row = document.createElement("div");
      row.className = "dr";
      const a = document.createElement("span");
      a.textContent = c.kategori;
      const b = document.createElement("span");
      b.textContent = fmtRp(c.total);
      row.append(a, b);
      list.appendChild(row);
    }
    dashBodyEl.append(t, list);
  }
  if (typeof r.svg === "string" && r.svg) {
    const wrap = document.createElement("div");
    wrap.className = "chart";
    wrap.innerHTML = r.svg;
    dashBodyEl.appendChild(wrap);
  }
  if (typeof r.trendSvg === "string" && r.trendSvg) {
    const t = document.createElement("div");
    t.className = "dash-title";
    t.textContent = "Tren 6 bulan";
    const wrap = document.createElement("div");
    wrap.className = "chart";
    wrap.innerHTML = r.trendSvg;
    dashBodyEl.append(t, wrap);
  }

  // Kalender heatmap pengeluaran hidup untuk bulan yang dipilih.
  {
    const dailyRaw = (Array.isArray(r.dailySpending) ? r.dailySpending : []) as {
      date?: string;
      total?: number;
      count?: number;
      topKategori?: string;
      topTotal?: number;
    }[];
    const [yy, mm] = dashYm.split("-").map(Number);
    const year = Number.isFinite(yy) && yy > 0 ? yy : new Date().getFullYear();
    const month = Number.isFinite(mm) && mm >= 1 && mm <= 12 ? mm : new Date().getMonth() + 1;
    const ym = `${year}-${String(month).padStart(2, "0")}`;
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstDow = new Date(year, month - 1, 1).getDay();
    const offset = (firstDow + 6) % 7;
    const dayMap = new Map<
      string,
      { total: number; count: number; topKategori: string; topTotal: number }
    >();
    for (const d of dailyRaw) {
      if (typeof d.date !== "string") continue;
      dayMap.set(d.date, {
        total: Number(d.total ?? 0),
        count: Number(d.count ?? 0),
        topKategori: String(d.topKategori ?? ""),
        topTotal: Number(d.topTotal ?? 0),
      });
    }
    const activeTotals = [...dayMap.values()].map((v) => v.total).filter((v) => v > 0);
    const totalSpend = activeTotals.reduce((a, b) => a + b, 0);
    const activeDays = activeTotals.length;
    const avg = activeDays > 0 ? totalSpend / activeDays : 0;
    const t1 = avg * 0.5;
    const t2 = avg;
    const t3 = avg * 1.5;
    const levelOf = (v: number): number =>
      v <= 0 ? 0 : v <= t1 ? 1 : v <= t2 ? 2 : v <= t3 ? 3 : 4;

    let highestDate = "";
    let highestTotal = 0;
    for (const [date, v] of dayMap) {
      if (v.total > highestTotal) {
        highestDate = date;
        highestTotal = v.total;
      }
    }

    const title = document.createElement("div");
    title.className = "dash-title";
    title.textContent = "Kalender pengeluaran" + (r.label ? " · " + String(r.label) : "");
    const card = document.createElement("div");
    card.className = "heat-card";
    card.id = "heatCard";
    const note = document.createElement("div");
    note.className = "heat-note";
    note.textContent = "Pengeluaran hidup · tanpa transfer & Masa Depan";
    const stats = document.createElement("div");
    stats.className = "heat-stats";
    stats.id = "heatSummary";
    const addStat = (label: string, value: string): void => {
      const box = document.createElement("div");
      box.className = "heat-stat";
      const l = document.createElement("span");
      l.textContent = label;
      const v = document.createElement("strong");
      v.textContent = value;
      box.append(l, v);
      stats.appendChild(box);
    };
    addStat("Total hidup", fmtRp(totalSpend));
    addStat("Hari aktif", `${activeDays}/${daysInMonth}`);
    addStat("Rata-rata/hari aktif", fmtRp(Math.round(avg)));
    if (highestTotal > 0) addStat("Hari tertinggi", `${fmtRp(highestTotal)} · ${fmtDate(highestDate)}`);
    card.appendChild(note);
    card.appendChild(stats);

    if (totalSpend <= 0) {
      const empty = document.createElement("div");
      empty.className = "heat-empty";
      empty.id = "heatEmpty";
      empty.textContent = "Belum ada pengeluaran hidup bulan ini.";
      card.appendChild(empty);
    }

    const weekdayShort = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
    const weekdayFull = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
    const grid = document.createElement("div");
    grid.className = "heat-grid";
    grid.id = "heatGrid";
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", `Kalender pengeluaran ${String(r.label ?? ym)}`);
    for (const w of weekdayShort) {
      const wd = document.createElement("div");
      wd.className = "heat-weekday";
      wd.textContent = w;
      wd.setAttribute("aria-hidden", "true");
      grid.appendChild(wd);
    }
    for (let i = 0; i < offset; i++) {
      const b = document.createElement("div");
      b.className = "heat-blank";
      b.setAttribute("aria-hidden", "true");
      grid.appendChild(b);
    }

    const detail = document.createElement("div");
    detail.className = "heat-detail";
    detail.id = "heatDetail";
    detail.setAttribute("aria-live", "polite");
    detail.textContent =
      totalSpend > 0
        ? "Ketuk tanggal untuk melihat detail pengeluaran harian."
        : "Belum ada pengeluaran hidup bulan ini.";
    const today = todayStr();
    let selectedBtn: HTMLButtonElement | null = null;
    for (let day = 1; day <= daysInMonth; day++) {
      const date = `${ym}-${String(day).padStart(2, "0")}`;
      const info = dayMap.get(date);
      const total = info?.total ?? 0;
      const count = info?.count ?? 0;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `heat-day level-${levelOf(total)}`;
      btn.dataset.date = date;
      btn.dataset.total = String(total);
      btn.dataset.count = String(count);
      if (date > today) {
        btn.disabled = true;
        btn.classList.add("future");
      }
      if (date === today) btn.classList.add("today");
      const wd = weekdayFull[(offset + day - 1) % 7];
      const desc =
        total > 0
          ? `${fmtRp(total)} pengeluaran hidup, ${count} transaksi${
              info?.topKategori
                ? `, terutama ${info.topKategori} (${fmtRp(info.topTotal ?? 0)})`
                : ""
            }`
          : "tidak ada pengeluaran hidup";
      btn.setAttribute("aria-label", `${wd}, ${fmtDate(date)}: ${desc}`);
      btn.title = `${fmtDate(date)}: ${desc}`;
      btn.setAttribute("aria-pressed", "false");
      btn.textContent = String(day);
      btn.onclick = () => {
        if (selectedBtn) {
          selectedBtn.classList.remove("selected");
          selectedBtn.setAttribute("aria-pressed", "false");
        }
        selectedBtn = btn;
        btn.classList.add("selected");
        btn.setAttribute("aria-pressed", "true");
        detail.textContent =
          total > 0
            ? `${wd}, ${fmtDate(date)} · ${fmtRp(total)} · ${count} transaksi${
                info?.topKategori
                  ? ` · terutama ${info.topKategori} (${fmtRp(info.topTotal ?? 0)})`
                  : ""
              }`
            : `${wd}, ${fmtDate(date)} · tidak ada pengeluaran hidup.`;
      };
      grid.appendChild(btn);
    }
    card.appendChild(grid);

    const legend = document.createElement("div");
    legend.className = "heat-legend";
    legend.id = "heatLegend";
    legend.setAttribute("aria-label", "Legenda warna pengeluaran hidup");
    const legendItems: [number, string][] =
      activeDays === 0
        ? [[0, "Rp0"]]
        : [
            [0, "Rp0"],
            [1, `≤ ${fmtRp(Math.round(t1))}`],
            [2, `≤ ${fmtRp(Math.round(t2))}`],
            [3, `≤ ${fmtRp(Math.round(t3))}`],
            [4, `> ${fmtRp(Math.round(t3))}`],
          ];
    for (const [level, label] of legendItems) {
      const item = document.createElement("span");
      item.className = "heat-legend-item";
      const sw = document.createElement("span");
      sw.className = `heat-swatch level-${level}`;
      sw.setAttribute("aria-hidden", "true");
      const txt = document.createElement("span");
      txt.textContent = label;
      item.append(sw, txt);
      legend.appendChild(item);
    }
    card.append(legend, detail);
    dashBodyEl.append(title, card);
  }

  const accounts = (Array.isArray(r.accounts) ? r.accounts : []) as { nama: string; saldo: number }[];
  if (accounts.length) {
    const t = document.createElement("div");
    t.className = "dash-title";
    t.textContent = "Saldo akun";
    const list = document.createElement("div");
    list.className = "dash-list";
    for (const a of accounts) {
      const row = document.createElement("div");
      row.className = "dr";
      const x = document.createElement("span");
      x.textContent = a.nama;
      const y = document.createElement("span");
      y.textContent = fmtRp(a.saldo);
      row.append(x, y);
      list.appendChild(row);
    }
    dashBodyEl.append(t, list);
  }
}

document.getElementById("openDash")!.onclick = async () => {
  dashYm = currentYm();
  infoBackToChat = false;
  showInfoPane(dashModal);
  await renderDash();
};
document.getElementById("quickDash")?.addEventListener("click", () => {
  dashYm = currentYm();
  infoBackToChat = true;
  showInfoPane(dashModal);
  void renderDash();
});
document.getElementById("quickSearch")?.addEventListener("click", async () => {
  infoBackToChat = true;
  showInfoPane(searchModal);
  searchSummaryEl.hidden = true;
  searchListEl.replaceChildren();
  await refreshSearchOptions();
  searchQEl.focus();
});
document.getElementById("dashBack")!.onclick = () => {
  if (infoBackToChat) closeInfoSheets();
  else showInfoPane(infoModal);
};

// ---------- Manajemen akun (UI) ----------
interface AccRow {
  id: number;
  nama: string;
  tipe: string;
  saldo: number;
  rupiah: string;
}
let accNames = new Set<string>();

async function refreshAccList(): Promise<void> {
  const r = await call({ type: "listacc" });
  const accs = (Array.isArray(r.accounts) ? r.accounts : []) as AccRow[];
  accNames = new Set(accs.map((a) => a.nama.toLowerCase()));
  accListEl.replaceChildren();
  if (!accs.length) {
    const empty = document.createElement("p");
    empty.className = "info-note";
    empty.textContent = "Belum ada akun.";
    accListEl.appendChild(empty);
    return;
  }
  for (const a of accs) {
    const item = document.createElement("div");
    item.className = "cat-item";
    const head = document.createElement("div");
    head.className = "cat-head";
    const nm = document.createElement("span");
    nm.className = "cat-name";
    nm.textContent = a.nama;
    const badge = document.createElement("span");
    badge.className = "cat-badge";
    badge.textContent = a.tipe;
    head.append(nm, badge);
    const saldo = document.createElement("div");
    saldo.className = "cat-kw";
    saldo.textContent = "Saldo: " + (a.rupiah ?? fmtRp(a.saldo ?? 0));
    const actions = document.createElement("div");
    actions.className = "cat-actions";
    const ren = document.createElement("button");
    ren.textContent = "Ubah nama";
    ren.onclick = async () => {
      const ans = await askModalPrompt({
        title: `Ubah nama akun`,
        label: `Nama baru untuk "${a.nama}"`,
        defaultValue: a.nama,
        validate: (v) => (!v.value ? "Nama akun tidak boleh kosong." : null),
      });
      if (!ans || ans.value === a.nama) return;
      const res = await runCmd(`akun ubah ${a.nama} jadi ${ans.value}`);
      showToast(res.text || `Akun ${a.nama} → ${ans.value}.`);
      await refreshAccList();
    };
    const adj = document.createElement("button");
    adj.textContent = "Sesuaikan";
    adj.onclick = async () => {
      const ans = await askModalPrompt({
        title: `Sesuaikan saldo ${a.nama}`,
        hint: "Saldo awal akun akan dihitung ulang agar saldo saat ini cocok dengan nominal nyata.",
        label: "Saldo nyata (mis. 100jt atau 250000)",
        placeholder: "500rb",
        inputMode: "decimal",
        validate: (v) => (!v.value ? "Nominal wajib diisi." : null),
      });
      if (!ans) return;
      const res = await runCmd(`sesuaikan ${a.nama} ${ans.value}`);
      showToast(res.text || `Saldo ${a.nama} disesuaikan.`);
      await refreshAccList();
    };
    const del = document.createElement("button");
    del.textContent = "Hapus";
    del.onclick = async () => {
      if (!(await askConfirm(`Hapus akun "${a.nama}"? Transaksinya dipindah ke akun lain.`, { title: "Hapus akun", okText: "Hapus" }))) return;
      const res = await runCmd(`akun hapus ${a.nama}`);
      showToast(res.text || `Akun ${a.nama} dihapus.`);
      await refreshAccList();
    };
    const mergeBtn = document.createElement("button");
    mergeBtn.textContent = "Gabung";
    mergeBtn.onclick = async () => {
      const ans = await askModalPrompt({
        title: `Gabung akun: ${a.nama}`,
        hint: `Saldo awal & transaksi dari "${a.nama}" akan dipindah ke akun tujuan, transfer internal dibersihkan, lalu "${a.nama}" dihapus (1 langkah undo).`,
        label: "Nama akun tujuan",
        placeholder: "BSI",
        validate: (v) => (!v.value ? "Nama akun tujuan wajib diisi." : null),
      });
      if (!ans) return;
      const ok = await askConfirm(
        `Gabung akun "${a.nama}" ke "${ans.value}"?

Saldo awal & transaksi akan digabung dalam 1 langkah (bisa di-undo).`,
        { title: "Konfirmasi gabung akun", okText: "Gabung" }
      );
      if (!ok) return;
      const res = await runCmd(`akun gabung ${a.nama} ke ${ans.value}`);
      showToast(res.text || "Akun digabung.");
      await refreshAccList();
    };
    actions.append(ren, adj, mergeBtn, del);
    item.append(head, saldo, actions);
    accListEl.appendChild(item);
  }
}

let annualYear = new Date().getFullYear();

async function renderAnnualReport(): Promise<void> {
  const curYear = new Date().getFullYear();
  annualYearLabel.textContent = String(annualYear);
  annualNextBtn.disabled = annualYear >= curYear;
  const r = await call({ type: "annualreport", year: annualYear });
  const rep = r.report as {
    year: number;
    masuk: number;
    windfall?: number;
    masukRutin?: number;
    keluar: number;
    net: number;
    masaDepan: number;
    prevYear: number;
    prevMasuk: number;
    prevKeluar: number;
    prevNet: number;
    masukPct: number | null;
    keluarPct: number | null;
    netWorth: number;
    totalSaldo: number;
    utang: number;
    piutang: number;
    months: { label: string; masuk: number; keluar: number; net: number }[];
    masukCats: { kategori: string; total: number }[];
    keluarCats: { kategori: string; total: number }[];
  } | undefined;
  annualPrintArea.replaceChildren();
  if (!rep) return;

  const signed = (n: number) => (n < 0 ? "-" : "+") + fmtRp(Math.abs(n));
  const pctBadge = (v: number | null) =>
    v === null ? "" : ` (${v >= 0 ? "+" : ""}${v}% vs ${rep.prevYear})`;

  const card = (k: string, v: string, wide = false): HTMLElement => {
    const d = document.createElement("div");
    d.className = "dash-card" + (wide ? " wide" : "");
    const kk = document.createElement("div");
    kk.className = "k";
    kk.textContent = k;
    const vv = document.createElement("div");
    vv.className = "v";
    vv.textContent = v;
    d.append(kk, vv);
    return d;
  };

  const note = document.createElement("p");
  note.className = "info-note";
  note.textContent = `Stacker · Ringkasan Keuangan Tahun ${rep.year} (dicetak ${todayStr()}, transfer dikecualikan)`;
  annualPrintArea.appendChild(note);

  const cards = document.createElement("div");
  cards.className = "dash-cards";
  cards.append(
    card(`Total Pemasukan${pctBadge(rep.masukPct)}`, fmtRp(rep.masuk), true),
    card("Pemasukan Rutin", fmtRp(Number(rep.masukRutin ?? rep.masuk))),
    card("THR/Bonus", fmtRp(Number(rep.windfall ?? 0))),
    card(`Total Pengeluaran${pctBadge(rep.keluarPct)}`, fmtRp(rep.keluar), true),
    card("Arus Bersih (Net)", signed(rep.net)),
    card("Masa Depan (Tabungan)", fmtRp(rep.masaDepan)),
    card(`Net ${rep.prevYear} (Pembanding)`, signed(rep.prevNet)),
    card("Net Worth Saat Ini", signed(rep.netWorth))
  );
  annualPrintArea.appendChild(cards);

  const mTitle = document.createElement("div");
  mTitle.className = "dash-title";
  mTitle.textContent = `Rekap Bulanan ${rep.year}`;
  const tbl = document.createElement("table");
  tbl.className = "annual-table";
  tbl.innerHTML =
    "<thead><tr><th>Bulan</th><th>Masuk</th><th>Keluar</th><th>Net</th></tr></thead>";
  const tbody = document.createElement("tbody");
  for (const mo of rep.months) {
    const tr = document.createElement("tr");
    const c1 = document.createElement("td");
    c1.textContent = mo.label;
    const c2 = document.createElement("td");
    c2.textContent = fmtRp(mo.masuk);
    const c3 = document.createElement("td");
    c3.textContent = fmtRp(mo.keluar);
    const c4 = document.createElement("td");
    c4.textContent = signed(mo.net);
    tr.append(c1, c2, c3, c4);
    tbody.appendChild(tr);
  }
  tbl.appendChild(tbody);
  annualPrintArea.append(mTitle, tbl);

  const addCatList = (title: string, items: { kategori: string; total: number }[]) => {
    if (!items.length) return;
    const t = document.createElement("div");
    t.className = "dash-title";
    t.textContent = title;
    const list = document.createElement("div");
    list.className = "dash-list";
    for (const c of items) {
      const row = document.createElement("div");
      row.className = "dr";
      const a = document.createElement("span");
      a.textContent = c.kategori;
      const b = document.createElement("span");
      b.textContent = fmtRp(c.total);
      row.append(a, b);
      list.appendChild(row);
    }
    annualPrintArea.append(t, list);
  };

  addCatList(`Pemasukan per Kategori (${rep.year})`, rep.masukCats);
  addCatList(`Pengeluaran per Kategori (${rep.year})`, rep.keluarCats);
}

document.getElementById("openAnnualBtn")!.onclick = async () => {
  annualYear = new Date().getFullYear();
  showInfoPane(annualModal);
  await renderAnnualReport();
};
annualPrevBtn.onclick = () => {
  annualYear -= 1;
  void renderAnnualReport();
};
annualNextBtn.onclick = () => {
  if (annualYear >= new Date().getFullYear()) return;
  annualYear += 1;
  void renderAnnualReport();
};
document.getElementById("annualPrintBtn")!.onclick = () => {
  window.print();
};
document.getElementById("annualBack")!.onclick = () => showInfoPane(dashModal);

// ---------- Zakat & rekap tahunan (read-only, tidak mencatat transaksi) ----------
let zakatYear = new Date().getFullYear();

function parseZakatBase(raw: string): number {
  const s = raw.trim().toLowerCase().replace(/^rp\.?\s*/, "").replace(/\s+/g, "");
  const m = s.match(/^([\d.,]+)(jt|juta|rb|ribu|k)?$/);
  if (!m) return 0;
  const num = m[1];
  const n = /^\d{1,3}([.,]\d{3})+$/.test(num)
    ? Number(num.replace(/[.,]/g, ""))
    : Number(num.replace(",", "."));
  const suffix = m[2];
  const mult = suffix === "jt" || suffix === "juta" ? 1e6 : suffix === "rb" || suffix === "ribu" || suffix === "k" ? 1e3 : 1;
  return Number.isFinite(n) ? Math.round(n * mult) : 0;
}

async function renderZakat(): Promise<void> {
  const curYear = new Date().getFullYear();
  zakatYearLabel.textContent = String(zakatYear);
  zakatPrevBtn.disabled = zakatYear <= 2000;
  zakatNextBtn.disabled = zakatYear >= curYear;
  const r = await call({ type: "zakat", year: zakatYear });
  const rec = (r.recap ?? {}) as {
    year?: number;
    totalZakat?: number;
    totalSedekah?: number;
    total?: number;
    count?: number;
    months?: { label: string; zakat: number; sedekah: number; count: number }[];
  };
  zakatSummaryEl.replaceChildren();
  const cards = document.createElement("div");
  cards.className = "dash-cards";
  const addCard = (k: string, v: string): void => {
    const d = document.createElement("div");
    d.className = "dash-card";
    const kk = document.createElement("div");
    kk.className = "k";
    kk.textContent = k;
    const vv = document.createElement("div");
    vv.className = "v";
    vv.textContent = v;
    d.append(kk, vv);
    cards.appendChild(d);
  };
  addCard("Zakat", fmtRp(Number(rec.totalZakat ?? 0)));
  addCard("Sedekah", fmtRp(Number(rec.totalSedekah ?? 0)));
  addCard("Total", fmtRp(Number(rec.total ?? 0)));
  addCard("Transaksi", String(Number(rec.count ?? 0)));
  zakatSummaryEl.appendChild(cards);

  zakatListEl.replaceChildren();
  const months = rec.months ?? [];
  if (!months.length) {
    const p = document.createElement("p");
    p.className = "info-note";
    p.textContent = `Belum ada transaksi keluar Zakat/Sedekah pada ${zakatYear}.`;
    zakatListEl.appendChild(p);
  } else {
    for (const m of months) {
      const row = document.createElement("div");
      const parts: string[] = [];
      if (m.zakat > 0) parts.push(`Zakat ${fmtRp(m.zakat)}`);
      if (m.sedekah > 0) parts.push(`Sedekah ${fmtRp(m.sedekah)}`);
      row.className = "dr" + (parts.length ? "" : " zero");
      const a = document.createElement("span");
      a.textContent = m.label;
      const b = document.createElement("span");
      b.textContent = parts.length ? parts.join(" · ") : "Rp0";
      row.append(a, b);
      zakatListEl.appendChild(row);
    }
  }
}

zakatPrevBtn.onclick = () => {
  if (zakatYear > 2000) {
    zakatYear -= 1;
    void renderZakat();
  }
};
zakatNextBtn.onclick = () => {
  if (zakatYear < new Date().getFullYear()) {
    zakatYear += 1;
    void renderZakat();
  }
};
document.getElementById("openZakat")!.onclick = async () => {
  zakatYear = new Date().getFullYear();
  zakatBaseEl.value = "";
  zakatCalcResultEl.hidden = true;
  showInfoPane(zakatModal);
  await renderZakat();
};
document.getElementById("zakatBack")!.onclick = () => showInfoPane(infoModal);
zakatCalcBtn.onclick = () => {
  const raw = zakatBaseEl.value.trim();
  const base = parseZakatBase(raw);
  zakatCalcResultEl.hidden = false;
  if (!base) {
    zakatCalcResultEl.textContent = "Nominal tidak kebaca. Contoh: 10jt atau 2.500.000.";
    return;
  }
  const amount = Math.round(base * 0.025);
  zakatCalcResultEl.textContent = `Zakat 2,5% dari ${fmtRp(base)} = ${fmtRp(amount)}`;
};
zakatBaseEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    zakatCalcBtn.click();
  }
});

document.getElementById("openAcc")!.onclick = async () => {
  showInfoPane(accModal);
  accMsgEl.hidden = true;
  await refreshAccList();
}

const splitModal = document.getElementById("splitModal")!;
const splitNoteEl = document.getElementById("splitNote") as HTMLInputElement;
const splitTotalEl = document.getElementById("splitTotal") as HTMLInputElement;
const splitAccEl = document.getElementById("splitAcc") as HTMLSelectElement;
const splitModeEl = document.getElementById("splitMode") as HTMLSelectElement;
const splitFriendsEl = document.getElementById("splitFriends") as HTMLInputElement;
const splitPreviewEl = document.getElementById("splitPreview")!;
const splitMsgEl = document.getElementById("splitMsg")!;

function updateSplitUi(): void {
  const isBebas = splitModeEl.value === "bebas";
  splitFriendsEl.placeholder = isBebas ? "budi 35rb, andi 25rb" : "budi, andi";
  splitPreviewEl.textContent = isBebas
    ? "Sisa dari total tagihan otomatis menjadi porsi saya."
    : "Total tagihan dibagi rata ke semua teman + saya.";
}

splitModeEl.addEventListener("change", updateSplitUi);

document.getElementById("openSplitBtn")!.onclick = async () => {
  const a = await call({ type: "listacc" });
  const accs = (Array.isArray(a.accounts) ? a.accounts : []) as AccRow[];
  splitAccEl.replaceChildren();
  for (const x of accs) {
    const o = document.createElement("option");
    o.value = x.nama;
    o.textContent = x.nama;
    splitAccEl.appendChild(o);
  }
  splitNoteEl.value = "";
  splitTotalEl.value = "";
  splitFriendsEl.value = "";
  splitModeEl.value = "rata";
  splitMsgEl.hidden = true;
  updateSplitUi();
  splitModal.hidden = false;
  splitNoteEl.focus();
};

document.getElementById("splitCancel")!.onclick = () => {
  splitModal.hidden = true;
};;
document.getElementById("accBack")!.onclick = () => showInfoPane(infoModal);
document.getElementById("accResetForm")!.onclick = () => {
  accNameEl.value = "";
  accSaldoEl.value = "";
  accTipeEl.value = "ewallet";
  accMsgEl.hidden = true;
};
document.getElementById("accSave")!.onclick = async () => {
  const nama = accNameEl.value.trim();
  const tipe = accTipeEl.value;
  const saldo = accSaldoEl.value.trim();
  if (!nama) {
    accMsgEl.hidden = false;
    accMsgEl.textContent = "Nama akun wajib diisi.";
    return;
  }
  if (accNames.has(nama.toLowerCase())) {
    if (!saldo) {
      accMsgEl.hidden = false;
      accMsgEl.textContent = `Akun "${nama}" sudah ada. Isi saldo untuk set saldo awal.`;
      return;
    }
    const res = await runCmd(`saldo awal ${nama} ${saldo}`);
    showToast(res.text || `Saldo awal ${nama} disimpan.`);
  } else {
    const cmd = `akun tambah ${nama} ${tipe}${saldo ? ` saldo ${saldo}` : ""}`;
    const res = await runCmd(cmd);
    showToast(res.text || `Akun ${nama} ditambah.`);
  }
  accNameEl.value = "";
  accSaldoEl.value = "";
  accMsgEl.hidden = true;
  await refreshAccList();
};

// ---------- Transaksi berulang (UI) ----------
interface RecRow {
  id: number;
  catatan: string;
  jumlah: number;
  tipe: "masuk" | "keluar";
  kategori: string;
  account_id: number | null;
  hari: number;
  mulai: string;
  terakhir: string | null;
  aktif: number;
}

async function refreshRecList(): Promise<void> {
  const [r, a] = await Promise.all([call({ type: "listrecurring" }), call({ type: "listacc" })]);
  const rows = (Array.isArray(r.recurring) ? r.recurring : []) as RecRow[];
  const accs = (Array.isArray(a.accounts) ? a.accounts : []) as AccRow[];
  const nameById = new Map(accs.map((x) => [x.id, x.nama]));

  const prevAcc = recAccEl.value;
  recAccEl.replaceChildren();
  const defaultAcc = accs.find((x) => x.nama.toLowerCase() === "cash") ?? accs[0];
  const none = document.createElement("option");
  none.value = "";
  none.textContent = defaultAcc ? `(Default: ${defaultAcc.nama})` : "(tanpa akun)";
  recAccEl.appendChild(none);
  for (const x of accs) {
    const o = document.createElement("option");
    o.value = x.nama;
    o.textContent = x.nama;
    recAccEl.appendChild(o);
  }
  if (prevAcc && accs.some((x) => x.nama === prevAcc)) recAccEl.value = prevAcc;

  recListEl.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "info-note";
    empty.textContent = "Belum ada transaksi berulang. Isi form di bawah.";
    recListEl.appendChild(empty);
    return;
  }
  for (const b of rows) {
    const item = document.createElement("div");
    item.className = "cat-item";
    const head = document.createElement("div");
    head.className = "cat-head";
    const nm = document.createElement("span");
    nm.className = "cat-name";
    nm.textContent = b.catatan;
    const badge = document.createElement("span");
    badge.className = "cat-badge";
    badge.textContent = b.aktif ? "aktif" : "nonaktif";
    head.append(nm, badge);
    const info = document.createElement("div");
    info.className = "cat-kw";
    const accName = b.account_id != null ? nameById.get(b.account_id) : undefined;
    info.textContent =
      `${b.tipe === "masuk" ? "+" : "−"}${fmtRp(b.jumlah)} · tiap tgl ${b.hari}` +
      (accName ? ` · ${accName}` : "") +
      (b.terakhir ? ` · terakhir ${b.terakhir}` : "");

    const actions = document.createElement("div");
    actions.className = "cat-actions";
    const tgl = document.createElement("button");
    tgl.textContent = b.aktif ? "Nonaktifkan" : "Aktifkan";
    tgl.onclick = async () => {
      const res = await runCmd(`berulang ${b.aktif ? "nonaktif" : "aktif"} ${b.id}`);
      showToast(res.text || "Status diubah.");
      await refreshRecList();
    };
    const ed = document.createElement("button");
    ed.textContent = "Ubah";
    ed.onclick = async () => {
      const ans = await askModalPrompt({
        title: `Ubah berulang: ${b.catatan}`,
        label: "Nominal baru (mis. 350rb)",
        defaultValue: String(b.jumlah),
        inputMode: "decimal",
        label2: "Tanggal tiap bulan (1-28)",
        defaultValue2: String(b.hari),
        inputMode2: "numeric",
        validate: (v) => {
          if (!v.value) return "Nominal wajib diisi.";
          const h = Number(v.value2 || String(b.hari));
          if (!Number.isInteger(h) || h < 1 || h > 28) return "Tanggal harus antara 1 sampai 28.";
          return null;
        },
      });
      if (!ans) return;
      const hari = Number(ans.value2 || String(b.hari));
      const res = await runCmd(`berulang ubah ${b.id} ${ans.value} tiap ${hari}`);
      showToast(res.text || "Berulang diubah.");
      await refreshRecList();
    };
    const del = document.createElement("button");
    del.textContent = "Hapus";
    del.onclick = async () => {
      if (!(await askConfirm(`Hapus transaksi berulang "${b.catatan}"?`, { title: "Hapus berulang", okText: "Hapus" }))) return;
      const res = await runCmd(`berulang hapus ${b.id}`);
      showToast(res.text || "Berulang dihapus.");
      await refreshRecList();
    };
    actions.append(tgl, ed, del);

    item.append(head, info, actions);
    recListEl.appendChild(item);
  }
}

document.getElementById("openRec")!.onclick = async () => {
  showInfoPane(recModal);
  recMsgEl.hidden = true;
  await refreshRecList();
};
document.getElementById("recBack")!.onclick = () => showInfoPane(infoModal);
document.getElementById("recResetForm")!.onclick = () => {
  recNoteEl.value = "";
  recJumlahEl.value = "";
  recHariEl.value = "1";
  recAccEl.value = "";
  recMsgEl.hidden = true;
};
document.getElementById("recSave")!.onclick = async () => {
  const note = recNoteEl.value.trim();
  const jumlah = recJumlahEl.value.trim();
  const hari = Number(recHariEl.value);
  if (!note || !jumlah) {
    recMsgEl.hidden = false;
    recMsgEl.textContent = "Catatan dan nominal wajib diisi.";
    return;
  }
  if (!Number.isInteger(hari) || hari < 1 || hari > 28) {
    recMsgEl.hidden = false;
    recMsgEl.textContent = "Tanggal harus 1-28.";
    return;
  }
  const acc = recAccEl.value;
  const res = await runCmd(`berulang ${acc ? acc + " " : ""}${note} ${jumlah} tiap ${hari}`);
  showToast(res.text || "Transaksi berulang ditambah.");
  recNoteEl.value = "";
  recJumlahEl.value = "";
  recMsgEl.hidden = true;
  await refreshRecList();
};

// ---------- Utang / Piutang (UI) ----------
interface DebtRow {
  id: number;
  arah: "utang" | "piutang";
  nama: string;
  jumlah: number;
  sisa: number;
  catatan: string | null;
  tanggal: string;
}

async function refreshDebtList(): Promise<void> {
  const r = await call({ type: "listdebt" });
  const rows = (Array.isArray(r.debts) ? r.debts : []) as DebtRow[];
  const t = (r.totals ?? {}) as { utang?: number; piutang?: number };
  debtTotalsEl.textContent =
    `Utang saya: ${fmtRp(Number(t.utang ?? 0))} · Piutang saya: ${fmtRp(Number(t.piutang ?? 0))}`;
  debtListEl.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "info-note";
    empty.textContent = "Belum ada utang/piutang. Isi form di bawah.";
    debtListEl.appendChild(empty);
    return;
  }
  for (const d of rows) {
    const item = document.createElement("div");
    item.className = "cat-item";
    const head = document.createElement("div");
    head.className = "cat-head";
    const nm = document.createElement("span");
    nm.className = "cat-name";
    nm.textContent = d.nama;
    const badge = document.createElement("span");
    badge.className = "cat-badge";
    badge.textContent = d.arah;
    head.append(nm, badge);
    const info = document.createElement("div");
    info.className = "cat-kw";
    info.textContent =
      `#${d.id} · sisa ${fmtRp(d.sisa)}` +
      (d.sisa !== d.jumlah ? ` (dari ${fmtRp(d.jumlah)})` : "") +
      ` · ${d.tanggal}`;

    const actions = document.createElement("div");
    actions.className = "cat-actions";
    const pay = document.createElement("button");
    pay.textContent = "Bayar";
    pay.onclick = async () => {
      const ans = await askModalPrompt({
        title: `${d.arah === "utang" ? "Bayar utang" : "Terima piutang"}: ${d.nama}`,
        hint: `Sisa saat ini: ${fmtRp(d.sisa)}`,
        label: "Nominal (mis. 50rb)",
        placeholder: String(d.sisa),
        inputMode: "decimal",
        syncAccountLabel:
          d.arah === "utang" ? "Sekalian potong saldo akun" : "Sekalian tambah saldo akun",
        validate: (v) => (!v.value ? "Nominal wajib diisi." : null),
      });
      if (!ans) return;
      const accSuffix = ans.account ? ` @${ans.account}` : "";
      const res = await runCmd(`bayar ${d.arah} ${d.nama} ${ans.value}${accSuffix}`);
      showToast(res.text || "Pembayaran dicatat.");
      await refreshDebtList();
    };
    const del = document.createElement("button");
    del.textContent = "Hapus";
    del.onclick = async () => {
      if (!(await askConfirm(`Hapus ${d.arah} "${d.nama}" (#${d.id})?`, { title: `Hapus ${d.arah}`, okText: "Hapus" }))) return;
      const res = await runCmd(`${d.arah} hapus ${d.id}`);
      showToast(res.text || "Dihapus.");
      await refreshDebtList();
    };
    actions.append(pay, del);

    item.append(head, info, actions);
    debtListEl.appendChild(item);
  }
}

document.getElementById("openDebt")!.onclick = async () => {
  showInfoPane(debtModal);
  debtMsgEl.hidden = true;
  await refreshDebtList();
};
document.getElementById("debtBack")!.onclick = () => showInfoPane(infoModal);
document.getElementById("debtResetForm")!.onclick = () => {
  debtNamaEl.value = "";
  debtJumlahEl.value = "";
  debtMsgEl.hidden = true;
};
document.getElementById("debtSave")!.onclick = async () => {
  const arah = debtArahEl.value === "piutang" ? "piutang" : "utang";
  const nama = debtNamaEl.value.trim();
  const jumlah = debtJumlahEl.value.trim();
  if (!nama || !jumlah) {
    debtMsgEl.hidden = false;
    debtMsgEl.textContent = "Nama dan nominal wajib diisi.";
    return;
  }
  const prep = arah === "utang" ? "ke" : "dari";
  const res = await runCmd(`${arah} ${jumlah} ${prep} ${nama}`);
  showToast(res.text || "Dicatat.");
  debtNamaEl.value = "";
  debtJumlahEl.value = "";
  debtMsgEl.hidden = true;
  await refreshDebtList();
};

// ---------- Cari / filter (UI) ----------
interface SearchRow extends Tx {}

async function refreshSearchOptions(): Promise<void> {
  const [a, c, tg] = await Promise.all([
    call({ type: "listacc" }),
    call({ type: "listcat" }),
    call({ type: "listtags" }),
  ]);
  const accs = (Array.isArray(a.accounts) ? a.accounts : []) as AccRow[];
  const cats = (Array.isArray(c.categories) ? c.categories : []) as CatRow[];
  const tags = (Array.isArray(tg.tags) ? tg.tags : []) as string[];

  const prevAcc = searchAccEl.value;
  searchAccEl.replaceChildren();
  const noneA = document.createElement("option");
  noneA.value = "";
  noneA.textContent = "(semua akun)";
  searchAccEl.appendChild(noneA);
  for (const x of accs) {
    const o = document.createElement("option");
    o.value = String(x.id);
    o.textContent = x.nama;
    searchAccEl.appendChild(o);
  }
  if (prevAcc) searchAccEl.value = prevAcc;

  const prevCat = searchCatEl.value;
  searchCatEl.replaceChildren();
  const noneC = document.createElement("option");
  noneC.value = "";
  noneC.textContent = "(semua kategori)";
  searchCatEl.appendChild(noneC);
  for (const x of cats) {
    const o = document.createElement("option");
    o.value = x.nama;
    o.textContent = x.nama;
    searchCatEl.appendChild(o);
  }
  if (prevCat) searchCatEl.value = prevCat;

  const prevTag = searchTagEl.value;
  searchTagEl.replaceChildren();
  const noneT = document.createElement("option");
  noneT.value = "";
  noneT.textContent = "(semua tag)";
  searchTagEl.appendChild(noneT);
  for (const x of tags) {
    const o = document.createElement("option");
    o.value = x;
    o.textContent = x;
    searchTagEl.appendChild(o);
  }
  if (prevTag) searchTagEl.value = prevTag;
}

async function runSearch(): Promise<void> {
  const r = await call({
    type: "search",
    q: searchQEl.value.trim(),
    accountId: searchAccEl.value ? Number(searchAccEl.value) : undefined,
    kategori: searchCatEl.value || undefined,
    tag: searchTagEl.value || undefined,
    from: searchFromEl.value || undefined,
    to: searchToEl.value || undefined,
    minRaw: searchMinEl.value.trim() || undefined,
    maxRaw: searchMaxEl.value.trim() || undefined,
  });
  if (Array.isArray(r.warnings) && r.warnings.length > 0) {
    showToast(String(r.warnings[0]));
  }
  const rows = (Array.isArray(r.results) ? r.results : []) as SearchRow[];
  searchSummaryEl.hidden = false;
  searchSummaryEl.textContent = `${rows.length} transaksi ditemukan.`;
  searchListEl.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "info-note";
    empty.textContent = "Tidak ada hasil. Longgarkan filter.";
    searchListEl.appendChild(empty);
    return;
  }
  lastSearchIds = rows.map((r) => r.id);
  syncBulkBar();
  for (const t of rows) {
    const item = document.createElement("div");
    item.className = "cat-item";
    const head = document.createElement("div");
    head.className = "cat-head";
    const left = document.createElement("span");
    left.className = "cat-left";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "bulk-check";
    cb.checked = selectedTxIds.has(t.id);
    cb.setAttribute("aria-label", `Pilih transaksi #${t.id}`);
    cb.onchange = () => {
      if (cb.checked) selectedTxIds.add(t.id);
      else selectedTxIds.delete(t.id);
      syncBulkBar();
    };
    const nm = document.createElement("span");
    nm.className = "cat-name";
    nm.textContent = `#${t.id} · ${t.kategori}`;
    left.append(cb, nm);
    const badge = document.createElement("span");
    badge.className = "cat-badge";
    badge.textContent = t.tipe;
    head.append(left, badge);
    const info = document.createElement("div");
    info.className = "cat-kw";
    info.textContent =
      `${t.tanggal} · ${t.tipe === "masuk" ? "+" : "−"}${fmtRp(t.jumlah)}` +
      (t.akun ? ` · ${t.akun}` : "") +
      (t.catatan ? ` · ${t.catatan}` : "");
    const actions = document.createElement("div");
    actions.className = "cat-actions";
    const ed = document.createElement("button");
    ed.type = "button";
    ed.textContent = "Ubah";
    ed.onclick = () => {
      void openEditTxModal(t, null, () => void runSearch());
    };
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = t.transfer_id ? "Hapus (2 baris)" : "Hapus";
    del.onclick = async () => {
      if (!(await askConfirm(`Hapus transaksi #${t.id} (${t.kategori} ${fmtRp(t.jumlah)})?`, { title: "Hapus transaksi", okText: "Hapus" }))) return;
      const res = await call({ type: "delete", txId: t.id });
      if (!res.ok) {
        showToast(String(res.error ?? "Gagal menghapus transaksi."));
        return;
      }
      const ids = Array.isArray(res.ids) ? (res.ids as number[]) : [t.id];
      removeTxRows(ids);
      showToast(
        Number(res.removed ?? 0) > 1
          ? "Transfer (2 baris) dihapus. Ketik undo untuk batalkan."
          : `Transaksi #${t.id} dihapus.`
      );
      void refresh();
      await runSearch();
    };
    actions.append(ed, del);
    item.append(head, info, actions);
    searchListEl.appendChild(item);
  }
}

const bulkBarEl = document.getElementById("bulkBar")!;
const bulkCountEl = document.getElementById("bulkCount")!;
const selectedTxIds = new Set<number>();
let lastSearchIds: number[] = [];

function syncBulkBar(): void {
  const n = selectedTxIds.size;
  bulkBarEl.hidden = n === 0;
  bulkCountEl.textContent = `${n} dipilih`;
}

async function runDuplicatesReview(): Promise<void> {
  selectedTxIds.clear();
  syncBulkBar();
  const r = await call({ type: "duplicates" });
  const groups = (Array.isArray(r.groups) ? r.groups : []) as {
    tanggal: string;
    jumlah: number;
    akun: string | null;
    catatan: string;
    txs: SearchRow[];
  }[];
  searchSummaryEl.hidden = false;
  searchListEl.replaceChildren();
  if (!groups.length) {
    searchSummaryEl.textContent = "Tidak ditemukan transaksi duplikat ✓";
    return;
  }
  const allRows = groups.flatMap((g) => g.txs);
  lastSearchIds = allRows.map((x) => x.id);
  searchSummaryEl.textContent = `${groups.length} grup berpotensi duplikat (${allRows.length} transaksi). Tinjau sebelum menghapus.`;
  for (const g of groups) {
    const hdr = document.createElement("p");
    hdr.className = "info-note";
    hdr.textContent = `Grup (${g.txs.length}×): ${g.tanggal} · ${fmtRp(g.jumlah)}${g.akun ? ` · ${g.akun}` : ""} · ${g.catatan}`;
    searchListEl.appendChild(hdr);
    for (const t of g.txs) {
      const item = document.createElement("div");
      item.className = "cat-item";
      const head = document.createElement("div");
      head.className = "cat-head";
      const left = document.createElement("span");
      left.className = "cat-left";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "bulk-check";
      cb.checked = selectedTxIds.has(t.id);
      cb.onchange = () => {
        if (cb.checked) selectedTxIds.add(t.id);
        else selectedTxIds.delete(t.id);
        syncBulkBar();
      };
      const nm = document.createElement("span");
      nm.className = "cat-name";
      nm.textContent = `#${t.id} · ${t.kategori}`;
      left.append(cb, nm);
      const badge = document.createElement("span");
      badge.className = "cat-badge";
      badge.textContent = t.tipe;
      head.append(left, badge);
      const info = document.createElement("div");
      info.className = "cat-kw";
      info.textContent = `${t.tanggal} · ${t.tipe === "masuk" ? "+" : "−"}${fmtRp(t.jumlah)}${t.akun ? ` · ${t.akun}` : ""}${t.catatan ? ` · ${t.catatan}` : ""}`;
      const actions = document.createElement("div");
      actions.className = "cat-actions";
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "Hapus";
      del.onclick = async () => {
        if (!(await askConfirm(`Hapus transaksi #${t.id}?`, { title: "Hapus duplikat", okText: "Hapus" }))) return;
        const res = await call({ type: "delete", txId: t.id });
        if (!res.ok) {
          showToast(String(res.error ?? "Gagal menghapus transaksi."));
          return;
        }
        const ids = Array.isArray(res.ids) ? (res.ids as number[]) : [t.id];
        removeTxRows(ids);
        showToast(`Transaksi #${t.id} dihapus.`);
        void refresh();
        await runDuplicatesReview();
      };
      actions.append(del);
      item.append(head, info, actions);
      searchListEl.appendChild(item);
    }
  }
}

document.getElementById("searchDupBtn")!.onclick = () => void runDuplicatesReview();
document.getElementById("bulkAll")!.onclick = () => {
  for (const id of lastSearchIds) selectedTxIds.add(id);
  searchListEl.querySelectorAll<HTMLInputElement>(".bulk-check").forEach((c) => {
    c.checked = true;
  });
  syncBulkBar();
};
document.getElementById("bulkClear")!.onclick = () => {
  selectedTxIds.clear();
  searchListEl.querySelectorAll<HTMLInputElement>(".bulk-check").forEach((c) => {
    c.checked = false;
  });
  syncBulkBar();
};
document.getElementById("bulkCat")!.onclick = async () => {
  const ids = [...selectedTxIds];
  if (!ids.length) return;
  const ans = await askModalPrompt({
    title: `Ubah kategori (${ids.length} transaksi)`,
    label: "Nama kategori tujuan",
    placeholder: "Makanan",
    validate: (v) => (!v.value ? "Kategori wajib diisi." : null),
  });
  if (!ans) return;
  const ok = await askConfirm(
    `Ubah kategori ${ids.length} transaksi terpilih menjadi "${ans.value}"? (1 langkah undo)`,
    { title: "Edit massal kategori", okText: "Terapkan", danger: false }
  );
  if (!ok) return;
  const r = await call({ type: "bulktx", action: "kategori", ids, value: ans.value });
  showToast(r.ok ? `${Number(r.updated ?? 0)} transaksi diperbarui.` : String(r.error ?? "Gagal."));
  selectedTxIds.clear();
  syncBulkBar();
  void refresh();
  await runSearch();
};
document.getElementById("bulkAcc")!.onclick = async () => {
  const ids = [...selectedTxIds];
  if (!ids.length) return;
  const aRes = await call({ type: "listacc" });
  const accs = (Array.isArray(aRes.accounts) ? aRes.accounts : []) as AccRow[];
  const ans = await askModalPrompt({
    title: `Pindah akun (${ids.length} transaksi)`,
    label: "Nama akun tujuan",
    placeholder: accs[0]?.nama ?? "BSI",
    validate: (v) => (!v.value ? "Nama akun wajib diisi." : null),
  });
  if (!ans) return;
  const target = accs.find((a) => a.nama.toLowerCase() === ans.value.toLowerCase());
  if (!target) {
    showToast(`Akun "${ans.value}" tidak ditemukan.`);
    return;
  }
  const ok = await askConfirm(
    `Pindahkan ${ids.length} transaksi terpilih ke akun "${target.nama}"? (1 langkah undo)`,
    { title: "Edit massal akun", okText: "Terapkan", danger: false }
  );
  if (!ok) return;
  const r = await call({ type: "bulktx", action: "akun", ids, accountId: target.id });
  showToast(r.ok ? `${Number(r.updated ?? 0)} transaksi dipindahkan.` : String(r.error ?? "Gagal."));
  selectedTxIds.clear();
  syncBulkBar();
  void refresh();
  await runSearch();
};
document.getElementById("bulkTag")!.onclick = async () => {
  const ids = [...selectedTxIds];
  if (!ids.length) return;
  const ans = await askModalPrompt({
    title: `Tambah/Hapus #tag (${ids.length} transaksi)`,
    hint: "Awali dengan '-' untuk menghapus tag (mis. -liburan), atau tulis biasa untuk menambah (mis. liburan).",
    label: "Tag",
    placeholder: "#liburan",
    validate: (v) => (!v.value ? "Tag wajib diisi." : null),
  });
  if (!ans) return;
  const isRemove = ans.value.startsWith("-");
  const cleanTag = ans.value.replace(/^[-#]+/, "");
  const r = await call({
    type: "bulktx",
    action: isRemove ? "removetag" : "addtag",
    ids,
    value: cleanTag,
  });
  showToast(r.ok ? `${Number(r.updated ?? 0)} transaksi diperbarui.` : String(r.error ?? "Gagal."));
  selectedTxIds.clear();
  syncBulkBar();
  void refresh();
  await runSearch();
};
document.getElementById("bulkDel")!.onclick = async () => {
  const ids = [...selectedTxIds];
  if (!ids.length) return;
  const ok = await askConfirm(
    `Hapus ${ids.length} transaksi terpilih sekaligus?

Semua perubahan bisa dibatalkan dengan 1 langkah \`undo\`.`,
    { title: "Hapus massal", okText: `Hapus ${ids.length} tx` }
  );
  if (!ok) return;
  const r = await call({ type: "bulktx", action: "delete", ids });
  const delIds = Array.isArray(r.ids) ? (r.ids as number[]) : ids;
  removeTxRows(delIds);
  showToast(`${Number(r.removed ?? 0)} transaksi dihapus. Ketik undo untuk batalkan.`);
  selectedTxIds.clear();
  syncBulkBar();
  void refresh();
  await runSearch();
};

document.getElementById("openSearch")!.onclick = async () => {
  infoBackToChat = false;
  showInfoPane(searchModal);
  searchSummaryEl.hidden = true;
  searchListEl.replaceChildren();
  await refreshSearchOptions();
};
document.getElementById("searchBack")!.onclick = () => {
  if (infoBackToChat) closeInfoSheets();
  else showInfoPane(infoModal);
};
document.getElementById("searchResetForm")!.onclick = () => {
  searchQEl.value = "";
  searchAccEl.value = "";
  searchCatEl.value = "";
  searchTagEl.value = "";
  searchFromEl.value = "";
  searchToEl.value = "";
  searchMinEl.value = "";
  searchMaxEl.value = "";
  searchSummaryEl.hidden = true;
  searchListEl.replaceChildren();
};
document.getElementById("searchRun")!.onclick = () => void runSearch();
const searchDateChips = document.getElementById("searchDateChips");
if (searchDateChips) {
  const fmtIso = (d: Date): string =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  for (const btn of searchDateChips.querySelectorAll<HTMLButtonElement>("button[data-range]")) {
    btn.onclick = () => {
      const now = new Date();
      const range = btn.dataset.range;
      if (range === "today") {
        const t = fmtIso(now);
        searchFromEl.value = t;
        searchToEl.value = t;
      } else if (range === "week") {
        const dow = (now.getDay() + 6) % 7;
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow);
        const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
        searchFromEl.value = fmtIso(start);
        searchToEl.value = fmtIso(end);
      } else if (range === "month") {
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        searchFromEl.value = fmtIso(start);
        searchToEl.value = fmtIso(end);
      }
      void runSearch();
    };
  }
}
document.getElementById("searchExportCsv")!.onclick = async () => {
  const r = await call({
    type: "exportcsv",
    q: searchQEl.value.trim(),
    accountId: searchAccEl.value ? Number(searchAccEl.value) : undefined,
    kategori: searchCatEl.value || undefined,
    tag: searchTagEl.value || undefined,
    from: searchFromEl.value || undefined,
    to: searchToEl.value || undefined,
    minRaw: searchMinEl.value.trim() || undefined,
    maxRaw: searchMaxEl.value.trim() || undefined,
  });
  if (!r.ok || !r.file) {
    showToast(String(r.error ?? "Tidak ada transaksi untuk diekspor."));
    return;
  }
  const f = r.file as { name: string; content: string };
  saveFile(f.name, f.content);
  showToast(`CSV ${Number(r.count ?? 0)} transaksi siap diunduh.`);
};

// ---------- Edit Transaksi Cepat (UI) ----------
const editTxModal = document.getElementById("editTxModal")!;
const editTxTitle = document.getElementById("editTxTitle")!;
const editTxJumlah = document.getElementById("editTxJumlah") as HTMLInputElement;
const editTxTanggal = document.getElementById("editTxTanggal") as HTMLInputElement;
const editTxExtra = document.getElementById("editTxExtra")!;
const editTxCat = document.getElementById("editTxCat") as HTMLSelectElement;
const editTxAcc = document.getElementById("editTxAcc") as HTMLSelectElement;
const editTxNote = document.getElementById("editTxNote") as HTMLInputElement;
const editTxMsg = document.getElementById("editTxMsg")!;
let editingTx: { tx: Tx; card: HTMLElement | null; onSaved?: () => void } | null = null;

async function openEditTxModal(
  tx: Tx,
  card: HTMLElement | null,
  onSaved?: () => void
): Promise<void> {
  editingTx = { tx, card, onSaved };
  editTxTitle.textContent = tx.transfer_id ? `Ubah transfer #${tx.id}` : `Ubah transaksi #${tx.id}`;
  editTxJumlah.value = String(tx.jumlah);
  editTxTanggal.value = tx.tanggal;
  editTxNote.value = tx.catatan ?? "";
  editTxMsg.hidden = true;
  editTxExtra.hidden = !!tx.transfer_id;

  if (!tx.transfer_id) {
    const [cRes, aRes] = await Promise.all([call({ type: "listcat" }), call({ type: "listacc" })]);
    const cats = (Array.isArray(cRes.categories) ? cRes.categories : []) as CatRow[];
    const accs = (Array.isArray(aRes.accounts) ? aRes.accounts : []) as AccRow[];

    editTxCat.replaceChildren();
    const catOpts = [...cats.map((c) => c.nama)];
    if (!catOpts.includes("Lainnya")) catOpts.push("Lainnya");
    if (tx.kategori && !catOpts.includes(tx.kategori)) catOpts.unshift(tx.kategori);
    for (const nm of catOpts) {
      const o = document.createElement("option");
      o.value = nm;
      o.textContent = nm;
      editTxCat.appendChild(o);
    }
    editTxCat.value = tx.kategori;

    editTxAcc.replaceChildren();
    for (const a of accs) {
      const o = document.createElement("option");
      o.value = a.nama;
      o.textContent = a.nama;
      editTxAcc.appendChild(o);
    }
    if (tx.akun) editTxAcc.value = tx.akun;
  }

  editTxModal.hidden = false;
  editTxJumlah.focus();
}

document.getElementById("editTxCancel")!.onclick = () => {
  editingTx = null;
  editTxModal.hidden = true;
};
for (const el of [editTxJumlah, editTxTanggal, editTxNote]) {
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      document.getElementById("editTxSave")!.click();
    }
  });
}

document.getElementById("editTxSave")!.onclick = async () => {
  if (!editingTx) return;
  const { tx, card, onSaved } = editingTx;
  const jmlRaw = editTxJumlah.value.trim();
  const tglRaw = editTxTanggal.value.trim();
  if (!jmlRaw) {
    editTxMsg.hidden = false;
    editTxMsg.textContent = "Nominal wajib diisi.";
    return;
  }

  let updatedTx: Tx = { ...tx };
  let changed = false;
  const changes: string[] = [];

  if (jmlRaw !== String(tx.jumlah)) {
    const r = await runCmd(`ubah #${tx.id} jadi ${jmlRaw}`);
    if (!r.ok || !Array.isArray(r.txs) || !r.txs.length) {
      editTxMsg.hidden = false;
      editTxMsg.textContent = String(r.text || r.error || "Nominal tidak valid.");
      return;
    }
    updatedTx = r.txs[0];
    changed = true;
    changes.push(`${fmtRp(tx.jumlah)} → ${fmtRp(updatedTx.jumlah)}`);
  }

  if (tglRaw && tglRaw !== tx.tanggal) {
    const r = await runCmd(`ubah #${tx.id} tanggal ${tglRaw}`);
    if (Array.isArray(r.txs) && r.txs.length) updatedTx = r.txs[0];
    changed = true;
    changes.push(`tanggal ${tx.tanggal} → ${updatedTx.tanggal}`);
  }

  if (!tx.transfer_id) {
    const newCat = editTxCat.value;
    if (newCat && newCat !== tx.kategori) {
      const r = await runCmd(`ubah #${tx.id} kategori ${newCat}`);
      if (Array.isArray(r.txs) && r.txs.length) updatedTx = r.txs[0];
      changed = true;
      changes.push(`kategori ${tx.kategori} → ${updatedTx.kategori}`);
    }
    const newAcc = editTxAcc.value;
    if (newAcc && newAcc !== (tx.akun ?? "")) {
      const r = await runCmd(`ubah #${tx.id} akun ${newAcc}`);
      if (Array.isArray(r.txs) && r.txs.length) updatedTx = r.txs[0];
      changed = true;
      changes.push(`akun ${tx.akun ?? "-"} → ${updatedTx.akun ?? "-"}`);
    }
    const newNote = editTxNote.value.trim();
    if (newNote && newNote !== (tx.catatan ?? "")) {
      const r = await runCmd(`ubah #${tx.id} catatan ${newNote}`);
      if (Array.isArray(r.txs) && r.txs.length) updatedTx = r.txs[0];
      changed = true;
      changes.push(
        `catatan ${tx.catatan ? `"${tx.catatan}"` : "(kosong)"} → ${
          updatedTx.catatan ? `"${updatedTx.catatan}"` : "(kosong)"
        }`
      );
    }
  }

  if (changed) {
    Object.assign(tx, updatedTx);
    const targets = card
      ? [card]
      : Array.from(chat.querySelectorAll<HTMLElement>(`.tx[data-tx-id="${tx.id}"]`));
    for (const el of targets) applyTxToCard(el, tx);
    if (changes.length) {
      addBubble(`Transaksi #${tx.id} diubah: ${changes.join("; ")}.`, "bot");
    }
    onSaved?.();
  }

  editingTx = null;
  editTxModal.hidden = true;
};

// ---------- Deteksi langganan (UI) ----------
interface SubRow {
  catatan: string;
  jumlah: number;
  kategori: string;
  count: number;
  hari: number;
  lastDate: string;
}

async function refreshSubsList(): Promise<void> {
  const r = await call({ type: "subscriptions" });
  const rows = (Array.isArray(r.subs) ? r.subs : []) as SubRow[];
  subsListEl.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "info-note";
    empty.textContent =
      "Belum ada pola langganan. Butuh ≥2 transaksi nominal sama yang berulang tiap bulan.";
    subsListEl.appendChild(empty);
    return;
  }
  for (const s of rows) {
    const item = document.createElement("div");
    item.className = "cat-item";
    const head = document.createElement("div");
    head.className = "cat-head";
    const nm = document.createElement("span");
    nm.className = "cat-name";
    nm.textContent = s.catatan;
    const badge = document.createElement("span");
    badge.className = "cat-badge";
    badge.textContent = `${s.count}×`;
    head.append(nm, badge);
    const info = document.createElement("div");
    info.className = "cat-kw";
    info.textContent =
      `${fmtRp(s.jumlah)} / bulan · tiap tgl ${s.hari} · ${s.kategori} · terakhir ${s.lastDate}`;
    const actions = document.createElement("div");
    actions.className = "cat-actions";
    const mk = document.createElement("button");
    mk.textContent = "Jadikan berulang";
    mk.onclick = async () => {
      const res = await runCmd(`berulang ${s.catatan} ${s.jumlah} tiap ${s.hari}`);
      showToast(res.text || "Dijadikan berulang.");
      await refreshSubsList();
    };
    actions.append(mk);
    item.append(head, info, actions);
    subsListEl.appendChild(item);
  }
}

document.getElementById("openSubs")!.onclick = async () => {
  showInfoPane(subsModal);
  await refreshSubsList();
};
document.getElementById("subsBack")!.onclick = () => showInfoPane(infoModal);

// ---------- Target / sinking fund (UI) ----------
interface GoalRow {
  id: number;
  nama: string;
  target: number;
  terkumpul: number;
  tenggat: string | null;
}

async function refreshGoalList(): Promise<void> {
  const r = await call({ type: "listgoals" });
  const rows = (Array.isArray(r.goals) ? r.goals : []) as GoalRow[];
  goalListEl.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "info-note";
    empty.textContent = "Belum ada target. Isi form di bawah (mis. Liburan 5jt).";
    goalListEl.appendChild(empty);
    return;
  }
  for (const g of rows) {
    const item = document.createElement("div");
    item.className = "cat-item";
    const head = document.createElement("div");
    head.className = "cat-head";
    const nm = document.createElement("span");
    nm.className = "cat-name";
    nm.textContent = g.nama;
    const badge = document.createElement("span");
    badge.className = "cat-badge";
    const pct = g.target > 0 ? Math.min(100, Math.floor((g.terkumpul / g.target) * 100)) : 0;
    badge.textContent = `${pct}%`;
    head.append(nm, badge);
    const sisa = Math.max(0, g.target - g.terkumpul);
    const info = document.createElement("div");
    info.className = "cat-kw";
    let line = `${fmtRp(g.terkumpul)} / ${fmtRp(g.target)} · sisa ${fmtRp(sisa)}`;
    if (g.tenggat) {
      const months = Math.ceil((new Date(g.tenggat).getTime() - Date.now()) / (30 * 86_400_000));
      line += ` · tempo ${g.tenggat}`;
      if (months > 0 && sisa > 0) line += ` · saran ${fmtRp(Math.ceil(sisa / months))}/bln`;
    }
    info.textContent = line;
    const bar = document.createElement("div");
    bar.className = "bar" + (g.terkumpul >= g.target ? " done" : "");
    const fill = document.createElement("span");
    fill.style.width = Math.min(100, Math.max(0, pct)) + "%";
    bar.appendChild(fill);
    const actions = document.createElement("div");
    actions.className = "cat-actions";
    const isi = document.createElement("button");
    isi.textContent = "Isi";
    isi.onclick = async () => {
      const sisaGoal = Math.max(0, g.target - g.terkumpul);
      const ans = await askModalPrompt({
        title: `Isi target: ${g.nama}`,
        hint: `Terkumpul ${fmtRp(g.terkumpul)} / ${fmtRp(g.target)} (sisa ${fmtRp(sisaGoal)})`,
        label: "Nominal tabungan (mis. 500rb)",
        placeholder: "500rb",
        inputMode: "decimal",
        syncAccountLabel: "Sekalian potong saldo akun",
        validate: (v) => (!v.value ? "Nominal wajib diisi." : null),
      });
      if (!ans) return;
      const accSuffix = ans.account ? ` @${ans.account}` : "";
      const res = await runCmd(`target isi ${g.nama} ${ans.value}${accSuffix}`);
      showToast(res.text || "Tersimpan.");
      await refreshGoalList();
    };
    const del = document.createElement("button");
    del.textContent = "Hapus";
    del.onclick = async () => {
      if (!(await askConfirm(`Hapus target "${g.nama}"?`, { title: "Hapus target", okText: "Hapus" }))) return;
      const res = await runCmd(`target hapus ${g.nama}`);
      showToast(res.text || "Dihapus.");
      await refreshGoalList();
    };
    actions.append(isi, del);
    item.append(head, info, bar, actions);
    goalListEl.appendChild(item);
  }
}

document.getElementById("openGoal")!.onclick = async () => {
  showInfoPane(goalModal);
  goalMsgEl.hidden = true;
  await refreshGoalList();
};
document.getElementById("goalBack")!.onclick = () => showInfoPane(infoModal);
document.getElementById("goalResetForm")!.onclick = () => {
  goalNamaEl.value = "";
  goalTargetEl.value = "";
  goalTempoEl.value = "";
  goalMsgEl.hidden = true;
};
document.getElementById("goalSave")!.onclick = async () => {
  const nama = goalNamaEl.value.trim();
  const target = goalTargetEl.value.trim();
  if (!nama || !target) {
    goalMsgEl.hidden = false;
    goalMsgEl.textContent = "Nama dan target wajib diisi.";
    return;
  }
  const tempo = goalTempoEl.value;
  const res = await runCmd(`target ${nama} ${target}${tempo ? ` tempo ${tempo}` : ""}`);
  showToast(res.text || "Target dibuat.");
  goalNamaEl.value = "";
  goalTargetEl.value = "";
  goalTempoEl.value = "";
  goalMsgEl.hidden = true;
  await refreshGoalList();
};

document.getElementById("updateReload")!.onclick = async () => {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg?.waiting) {
      // Aktifkan SW baru, lalu reload saat controllerchange.
      swReloading = true;
      reg.waiting.postMessage({ type: "SKIP_WAITING" });
      window.setTimeout(() => window.location.reload(), 2500);
      return;
    }
  } catch {
    // fallback reload biasa
  }
  window.location.reload();
};

document.getElementById("checkUpdate")!.onclick = () => void forceUpdate();

function folderPickErrorText(e: unknown): string | null {
  const err = e as { name?: string; message?: string };
  if (err?.name === "AbortError") return null;
  console.warn("[folder] gagal memilih folder:", err?.name, err?.message);
  const friendly =
    "Browser ini belum mengizinkan memilih folder. Coba di Chrome/Edge/Android, atau gunakan Backup JSON manual. Data tetap aman di perangkat.";
  if (
    !supportsFolderBackup() ||
    err?.name === "NotAllowedError" ||
    err?.name === "SecurityError" ||
    err?.name === "NotSupportedError" ||
    err?.name === "TypeError"
  ) {
    return friendly;
  }
  return "Folder belum bisa dipilih. Coba lagi, atau gunakan Backup JSON manual. Data tetap aman di perangkat.";
}

pickDirBtn.onclick = async () => {
  if (!supportsFolderBackup()) {
    showToast("Browser ini tak mendukung auto-backup folder. Pakai Backup JSON di Info → Backup & penyimpanan.");
    return;
  }
  if (folder && folderNeedsPermission) {
    const ok = await folderPermission(folder, true);
    if (!ok) {
      folderNeedsPermission = true;
      renderInfo();
      showToast("Izin folder ditolak. Ulangi, atau Matikan auto-backup untuk memilih folder lain.");
      return;
    }
    folderNeedsPermission = false;
    backupPermWarned = false;
    await autoBackup(true);
    renderInfo();
    return;
  }
  try {
    folder = await pickFolder();
    const ok = await folderPermission(folder, true);
    if (!ok) {
      folder = null;
      await forgetFolder();
      showToast("Izin folder ditolak. Auto-backup tidak aktif.");
      renderInfo();
      return;
    }
    folderNeedsPermission = false;
    backupPermWarned = false;
    await autoBackup(true);
    renderInfo();
  } catch (e) {
    const msg = folderPickErrorText(e);
    if (msg) showToast(msg);
  }
};

backupNowBtn.onclick = async () => {
  if (!folder) return;
  const ok = await folderPermission(folder, true);
  if (!ok) {
    folderNeedsPermission = true;
    showToast("Izin folder ditolak. Coba lagi lewat ☰ → Backup & penyimpanan.");
    return;
  }
  folderNeedsPermission = false;
  backupPermWarned = false;
  await autoBackup(true);
};

clearDirBtn.onclick = async () => {
  folder = null;
  folderNeedsPermission = false;
  backupPermWarned = false;
  await forgetFolder();
  showToast("Auto-backup dimatikan.");
  renderInfo();
};

// Share target (PWA): teks yang dibagikan dari app lain (notifikasi SMS,
// WhatsApp, dsb.) langsung diisi ke kolom chat lalu dikirim.
function handleSharedText(): void {
  const sp = new URLSearchParams(location.search);
  const parts = [sp.get("text"), sp.get("title"), sp.get("url")].filter(
    (x): x is string => !!x && x.trim().length > 0
  );
  if (parts.length === 0) return;
  history.replaceState({}, "", location.pathname + location.hash);
  const shared = parts.join(" ").slice(0, 500);
  input.value = shared;
  input.focus();
  if (startsWithCommand(shared)) {
    addBubble("Teks yang dibagikan berisi perintah. Periksa dulu, lalu tekan kirim.", "bot");
    return;
  }
  void send();
}


