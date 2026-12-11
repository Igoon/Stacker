// Isi PRECACHE service worker dengan SEMUA aset hasil build (JS/CSS/WASM/ikon)
// supaya app bisa dibuka offline walaupun baru pertama kali dipasang.
// Dijalankan otomatis setelah `vite build`.
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

const root = process.cwd();
const dist = join(root, "dist");
const swSrc = join(root, "public", "sw.js");
const swOut = join(dist, "sw.js");

// Potong catatan di batas kalimat (utamakan) atau kata supaya version.json
// tidak menampilkan potongan di tengah kalimat seperti "…tanpa sempat…".
function clipNote(s, limit = 200) {
  if (s.length <= limit) return s;
  const hard = s.slice(0, limit - 1);
  const ends = [". ", "! ", "? "]
    .map((p) => hard.lastIndexOf(p))
    .filter((i) => i > 40);
  const sentence = ends.length ? Math.max(...ends) : -1;
  if (sentence > 40) return s.slice(0, sentence + 1);
  const at = hard.lastIndexOf(" ");
  const cut = at > 40 ? hard.slice(0, at) : hard;
  return cut.replace(/[\s,;:.\-–—]+$/u, "") + "…";
}

async function walk(dir) {
  const out = [];
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

const files = (await walk(dist))
  .map((f) => relative(dist, f).split(sep).join("/"))
  .filter((f) => f !== "sw.js" && f !== "presentasi.html" && !f.endsWith(".map"))
  .sort();

const urls = files.map((f) => (f === "index.html" ? "./" : "./" + f));
const digest = createHash("sha256");
for (const f of files) {
  digest.update(f);
  digest.update(await readFile(join(dist, f)));
}
const hash = digest.digest("hex").slice(0, 8);

let sw = await readFile(swSrc, "utf8");
sw = sw.replace(
  /\/\/ CACHE-BEGIN[\s\S]*?\/\/ CACHE-END/,
  `// CACHE-BEGIN\nconst CACHE = "stacker-${hash}";\n// CACHE-END`
);
sw = sw.replace(
  /\/\/ PRECACHE-BEGIN[\s\S]*?\/\/ PRECACHE-END/,
  `// PRECACHE-BEGIN\nconst PRECACHE = ${JSON.stringify(urls, null, 2)};\n// PRECACHE-END`
);

const html = await readFile(join(dist, "index.html"), "utf8");
const refs = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1]);
const missing = refs.filter((r) => r !== "./" && !urls.includes(r));
if (missing.length) throw new Error(`aset di index.html tidak masuk precache: ${missing.join(", ")}`);

await writeFile(swOut, sw, "utf8");

// version.json: dipakai UI untuk menampilkan "versi baru + apa yang baru".
// Sengaja TIDAK di-precache supaya saat update, fetch selalu ambil versi baru.
try {
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  let notes = [];
  try {
    const cl = await readFile(join(root, "CHANGELOG.md"), "utf8");
    const lines = cl.split(/\r?\n/);
    const start = lines.findIndex((l) => /^## \[/.test(l));
    const body = [];
    for (let i = start + 1; i >= 0 && i < lines.length && !/^## \[/.test(lines[i]); i++) {
      body.push(lines[i]);
    }
    const bullets = [];
    let cur = null;
    for (const rawLine of body) {
      const line = rawLine.trimEnd();
      if (/^\s*-\s+/.test(line)) {
        if (cur) bullets.push(cur);
        cur = line.replace(/^\s*-\s+/, "").trim();
      } else if (cur && line.trim()) {
        cur += " " + line.trim();
      } else if (cur && !line.trim()) {
        bullets.push(cur);
        cur = null;
      }
    }
    if (cur) bullets.push(cur);
    notes = bullets
      .filter(Boolean)
      .map((s) => s.replace(/\*\*/g, "").replace(/`/g, "").replace(/\s+/g, " ").trim())
      .map((s) => clipNote(s))
      .slice(0, 5);
  } catch {
    // Tanpa changelog tetap jalan.
  }
  await writeFile(
    join(dist, "version.json"),
    JSON.stringify({ version: String(pkg.version ?? ""), build: hash, notes }, null, 2),
    "utf8"
  );
} catch (e) {
  console.warn("[version.json] gagal dibuat:", e.message);
}

console.log(`sw.js: precache ${urls.length} aset (cache stacker-${hash})`);
