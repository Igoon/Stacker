// db.ts (mobile) — port skema + query dari src/db.ts ke sqlite-wasm oo1.
// Antarmuka fungsi sengaja identik agar bot.ts / parser.ts / csv.ts tak berubah.
import { isoLocal } from "./dates";
import type { MiniDb } from "./mini-sqlite";

let db: MiniDb;

// Default saat instal/reset pabrik.
const DEFAULT_ACCOUNTS: { nama: string; tipe: string }[] = [
  { nama: "Cash", tipe: "cash" },
  { nama: "BSI", tipe: "bank" },
  { nama: "Jago", tipe: "bank" },
  { nama: "GoPay", tipe: "ewallet" },
  { nama: "OVO", tipe: "ewallet" },
  { nama: "DANA", tipe: "ewallet" },
  { nama: "ShopeePay", tipe: "ewallet" },
  { nama: "Flip", tipe: "ewallet" },
];

const DEFAULT_CATEGORIES: { nama: string; keywords: string[]; tipe: string }[] = [
  { nama: "Makanan", keywords: ["makan", "minum", "sarapan", "kopi", "jajan", "camilan", "resto", "warteg", "nasi", "ayam", "bakso", "indomaret", "alfamart"], tipe: "keluar" },
  { nama: "Transportasi", keywords: ["transport", "ojek", "bensin", "gojek", "grab", "taksi", "parkir", "tol", "kereta", "bus", "angkot", "tiket"], tipe: "keluar" },
  { nama: "Belanja", keywords: ["belanja", "beli", "shopping", "baju", "sepatu", "tokopedia", "shopee"], tipe: "keluar" },
  { nama: "Tagihan", keywords: ["listrik", "air", "internet", "pulsa", "kuota", "tagihan", "token", "wifi", "bpjs", "cicilan", "sewa", "kos"], tipe: "keluar" },
  { nama: "Kesehatan", keywords: ["obat", "dokter", "klinik", "rumah sakit", "vitamin", "apotek"], tipe: "keluar" },
  { nama: "Hiburan", keywords: ["nonton", "bioskop", "game", "topup", "spotify", "netflix", "liburan", "jalan"], tipe: "keluar" },
  { nama: "Gaji", keywords: ["gaji", "upah", "honor", "tunjangan"], tipe: "masuk" },
  { nama: "THR & Bonus", keywords: ["thr", "bonus", "insentif", "tunjangan hari raya"], tipe: "masuk" },
  { nama: "Zakat", keywords: ["zakat", "fitrah", "mal"], tipe: "keluar" },
  { nama: "Sedekah", keywords: ["sedekah", "donasi", "infak", "infaq", "shadaqah"], tipe: "keduanya" },
  {
    nama: "Pengembalian Honor",
    keywords: [
      "pengembalian honor", "pengembalian kelebihan honor", "koreksi honor",
      "kelebihan honor", "honor dikembalikan", "pengembalian tunjangan",
      "tunjangan dikembalikan", "kelebihan tunjangan", "pengembalian gaji",
      "gaji dikembalikan", "kelebihan gaji", "pengembalian upah",
      "upah dikembalikan", "kelebihan upah",
    ],
    tipe: "keluar",
  },
];

const HONOR_RETURN_RE =
  /(?:pengembalian|koreksi|kelebihan|pengurang)\s+(?:kelebihan\s+)?(?:honor|tunjangan|gaji|upah)|(?:honor|tunjangan|gaji|upah)\s+(?:yang\s+)?dikembalikan/i;

export function isHonorReturnCategory(nama: string): boolean {
  return HONOR_RETURN_RE.test(nama.toLowerCase().trim());
}

export function isHonorReturnText(text: string): boolean {
  return HONOR_RETURN_RE.test(text.toLowerCase());
}

export function initDb(mini: MiniDb): void {
  db = mini;
  db.pragma("journal_mode = WAL"); // no-op di OPFS sahpool
  db.exec("PRAGMA foreign_keys = ON");

  db.exec(`
CREATE TABLE IF NOT EXISTS accounts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nama       TEXT    NOT NULL UNIQUE,
  tipe       TEXT    NOT NULL,
  saldo_awal INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS transactions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tanggal     TEXT    NOT NULL,
  jumlah      INTEGER NOT NULL,
  tipe        TEXT    NOT NULL CHECK (tipe IN ('masuk','keluar')),
  kategori    TEXT    NOT NULL,
  catatan     TEXT,
  account_id  INTEGER REFERENCES accounts(id),
  transfer_id TEXT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nama       TEXT NOT NULL UNIQUE,
  keywords   TEXT NOT NULL DEFAULT '[]',
  tipe       TEXT NOT NULL DEFAULT 'keluar',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS budgets (
  kategori TEXT PRIMARY KEY,
  jumlah   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS recurring (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  catatan    TEXT    NOT NULL,
  jumlah     INTEGER NOT NULL,
  tipe       TEXT    NOT NULL CHECK (tipe IN ('masuk','keluar')),
  kategori   TEXT    NOT NULL,
  account_id INTEGER REFERENCES accounts(id),
  hari       INTEGER NOT NULL DEFAULT 1,
  mulai      TEXT    NOT NULL,
  terakhir   TEXT,
  aktif      INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS debts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  arah       TEXT    NOT NULL CHECK (arah IN ('utang','piutang')),
  nama       TEXT    NOT NULL,
  jumlah     INTEGER NOT NULL,
  sisa       INTEGER NOT NULL,
  catatan    TEXT,
  tanggal    TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS goals (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nama       TEXT    NOT NULL UNIQUE,
  target     INTEGER NOT NULL,
  terkumpul  INTEGER NOT NULL DEFAULT 0,
  tenggat    TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS period_locks (
  period        TEXT PRIMARY KEY,
  status        TEXT NOT NULL DEFAULT 'closed',
  closed_at     TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  catatan       TEXT
);

CREATE TABLE IF NOT EXISTS annual_snapshots (
  year          INTEGER PRIMARY KEY,
  mode          TEXT NOT NULL,
  closed_at     TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  backup_name   TEXT
);

CREATE TABLE IF NOT EXISTS period_audit (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     TEXT NOT NULL,
  period TEXT NOT NULL,
  aksi   TEXT NOT NULL,
  detail TEXT
);
`);

  // Index untuk kueri laporan/riwayat pada data besar.
  db.exec(`
CREATE INDEX IF NOT EXISTS idx_tx_tanggal ON transactions(tanggal);
CREATE INDEX IF NOT EXISTS idx_tx_kategori ON transactions(kategori);
CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_tx_transfer ON transactions(transfer_id);
CREATE INDEX IF NOT EXISTS idx_rec_account ON recurring(account_id);
`);

  function hasColumn(table: string, col: string): boolean {
    return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some(
      (c) => c.name === col
    );
  }
  if (!hasColumn("transactions", "account_id")) {
    db.exec(`ALTER TABLE transactions ADD COLUMN account_id INTEGER REFERENCES accounts(id)`);
  }
  if (!hasColumn("transactions", "transfer_id")) {
    db.exec(`ALTER TABLE transactions ADD COLUMN transfer_id TEXT`);
  }
  if (!hasColumn("categories", "tipe")) {
    db.exec(`ALTER TABLE categories ADD COLUMN tipe TEXT NOT NULL DEFAULT 'keluar'`);
  }
  if (!hasColumn("categories", "ikon")) {
    db.exec(`ALTER TABLE categories ADD COLUMN ikon TEXT`);
  }
  if (!hasColumn("categories", "kelompok")) {
    db.exec(`ALTER TABLE categories ADD COLUMN kelompok TEXT`);
  }
  if (!hasColumn("budgets", "periode")) {
    db.exec(`ALTER TABLE budgets ADD COLUMN periode TEXT NOT NULL DEFAULT 'bulanan'`);
  }
  if (!hasColumn("budgets", "rollover")) {
    db.exec(`ALTER TABLE budgets ADD COLUMN rollover INTEGER NOT NULL DEFAULT 0`);
  }
  // Migrasi satu kali: jangan paksa Gaji=masuk setiap boot (user boleh ubah).
  if (!getSetting("_migr_gaji_masuk")) {
    db.prepare(`UPDATE categories SET tipe='masuk' WHERE lower(nama)='gaji' AND tipe='keluar'`).run();
    setSetting("_migr_gaji_masuk", "1");
  }

  {
    const count = (db.prepare(`SELECT COUNT(*) AS n FROM accounts`).get() as { n: number }).n;
    // Seed hanya sekali seumur DB. Kalau user sengaja menghapus semua akun,
    // jangan munculkan default lagi saat reload.
    if (!getSetting("_seed_accounts")) {
      if (count === 0) {
        const ins = db.prepare(`INSERT INTO accounts (nama, tipe) VALUES (?, ?)`);
        db.transaction(() => DEFAULT_ACCOUNTS.forEach((a) => ins.run(a.nama, a.tipe)));
      }
      setSetting("_seed_accounts", "1");
    }
  }

  const cash = db.prepare(`SELECT id FROM accounts WHERE nama = 'Cash'`).get() as
    | { id: number }
    | undefined;
  if (!getSetting("_migr_null_account")) {
    if (cash) {
      db.prepare(`UPDATE transactions SET account_id = ? WHERE account_id IS NULL`).run(cash.id);
    }
    setSetting("_migr_null_account", "1");
  }
  // Jaga invarian: total saldo = jumlah saldo akun. Baris yatim bisa muncul
  // dari data lama, transaksi berulang tanpa akun, atau backup lama.
  {
    const orphans = db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM transactions WHERE account_id IS NULL) +
                (SELECT COUNT(*) FROM recurring WHERE account_id IS NULL) AS n`
      )
      .get() as { n: number };
    if (orphans.n > 0) repairOrphanAccounts();
  }

  {
    const count = (db.prepare(`SELECT COUNT(*) AS n FROM categories`).get() as { n: number }).n;
    if (!getSetting("_seed_categories")) {
      if (count === 0) {
        const ins = db.prepare(`INSERT INTO categories (nama, keywords, tipe) VALUES (?, ?, ?)`);
        db.transaction(() =>
          DEFAULT_CATEGORIES.forEach((c) => ins.run(c.nama, JSON.stringify(c.keywords), c.tipe))
        );
      }
      setSetting("_seed_categories", "1");
    }
  }

  // Migrasi satu kali: kategori Zakat/Sedekah/THR & Bonus + pisahkan keyword
  // thr/bonus dari Gaji agar tidak ambigu dan tidak bercampur pemasukan rutin.
  if (!getSetting("_migr_kategori_2026")) {
    const catCount = (db.prepare(`SELECT COUNT(*) AS n FROM categories`).get() as { n: number }).n;
    const existsCat = db.prepare(`SELECT 1 AS ok FROM categories WHERE lower(nama) = lower(?)`);
    const insNew = db.prepare(`INSERT INTO categories (nama, keywords, tipe) VALUES (?, ?, ?)`);
    const addIfMissing = (c: { nama: string; keywords: string[]; tipe: string }): void => {
      if (!existsCat.get(c.nama)) insNew.run(c.nama, JSON.stringify(c.keywords), c.tipe);
    };
    if (catCount > 0) {
      addIfMissing({
        nama: "THR & Bonus",
        keywords: ["thr", "bonus", "insentif", "tunjangan hari raya"],
        tipe: "masuk",
      });
      addIfMissing({ nama: "Zakat", keywords: ["zakat", "fitrah", "mal"], tipe: "keluar" });
      addIfMissing({
        nama: "Sedekah",
        keywords: ["sedekah", "donasi", "infak", "infaq", "shadaqah"],
        tipe: "keduanya",
      });
    }
    const gajiRow = db
      .prepare(`SELECT id, keywords FROM categories WHERE lower(nama) = 'gaji'`)
      .get() as { id: number; keywords: string } | undefined;
    if (gajiRow) {
      let kws: string[] = [];
      try {
        kws = JSON.parse(gajiRow.keywords) as string[];
      } catch {
        kws = [];
      }
      const kept = kws.filter((k) => !["thr", "bonus"].includes(k.toLowerCase().trim()));
      if (kept.length !== kws.length) {
        db.prepare(`UPDATE categories SET keywords = ? WHERE id = ?`).run(
          JSON.stringify(kept),
          gajiRow.id
        );
      }
    }
    setSetting("_migr_kategori_2026", "1");
  }

  // Migrasi satu kali: tunjangan masuk sebagai pemasukan Gaji; tunjangan hari
  // raya masuk THR & Bonus. Hanya menambah keyword yang belum ada.
  if (!getSetting("_migr_tunjangan_2026")) {
    const addKw = (nama: string, kata: string[]): void => {
      const row = db
        .prepare(`SELECT id, keywords FROM categories WHERE lower(nama) = lower(?)`)
        .get(nama) as { id: number; keywords: string } | undefined;
      if (!row) return;
      let kws: string[] = [];
      try {
        kws = JSON.parse(row.keywords) as string[];
      } catch {
        kws = [];
      }
      const have = new Set(kws.map((k) => k.toLowerCase().trim()));
      let changed = false;
      for (const k of kata) {
        const key = k.toLowerCase().trim();
        if (!have.has(key)) {
          kws.push(k);
          have.add(key);
          changed = true;
        }
      }
      if (changed) {
        db.prepare(`UPDATE categories SET keywords = ? WHERE id = ?`).run(
          JSON.stringify(kws),
          row.id
        );
      }
    };
    addKw("Gaji", ["tunjangan"]);
    addKw("THR & Bonus", ["tunjangan hari raya"]);
    addKw("THR/Bonus", ["tunjangan hari raya"]);
    setSetting("_migr_tunjangan_2026", "1");
  }

  // Migrasi satu kali: kategori kontra-pemasukan untuk honor/tunjangan yang
  // dikembalikan. Hanya ditambahkan bila pengguna masih punya kategori lain.
  if (!getSetting("_migr_kontra_honor_2026")) {
    const catCount = (db.prepare(`SELECT COUNT(*) AS n FROM categories`).get() as { n: number }).n;
    const exists = db
      .prepare(`SELECT 1 AS ok FROM categories WHERE lower(nama) = lower(?)`)
      .get("Pengembalian Honor");
    if (catCount > 0 && !exists) {
      const c = DEFAULT_CATEGORIES.find((x) => x.nama === "Pengembalian Honor")!;
      db.prepare(`INSERT INTO categories (nama, keywords, tipe) VALUES (?, ?, ?)`).run(
        c.nama,
        JSON.stringify(c.keywords),
        c.tipe
      );
    }
    setSetting("_migr_kontra_honor_2026", "1");
  }
}

export interface Account {
  id: number;
  nama: string;
  tipe: string;
  saldo_awal: number;
  created_at: string;
  saldo?: number;
  rupiah?: string;
}

export type CategoryGroup = "kebutuhan" | "keinginan" | "tabungan";

export interface Category {
  id: number;
  nama: string;
  keywords: string[];
  tipe: string;
  ikon: string | null;
  kelompok: CategoryGroup | null;
  created_at: string;
}

export interface Tx {
  id: number;
  tanggal: string;
  jumlah: number;
  tipe: "masuk" | "keluar";
  kategori: string;
  catatan: string | null;
  account_id: number | null;
  transfer_id: string | null;
  created_at: string;
  akun?: string | null;
  ikon?: string | null;
  rupiah?: string;
}

const today = () => isoLocal();

export class PeriodLockedError extends Error {
  period: string;
  constructor(period: string) {
    super(
      `Periode ${period} sudah ditutup (tutup buku). Buka kunci dulu dengan \`buka ${period} konfirmasi\` untuk revisi, atau catat koreksi berjejak di bulan berjalan: \`koreksi #ID jadi <nominal>\` / \`koreksi #ID hapus\`.`
    );
    this.name = "PeriodLockedError";
    this.period = period;
  }
}

export interface PeriodLock {
  period: string;
  status: string;
  closed_at: string;
  snapshot_json: string;
  catatan: string | null;
}

export interface AnnualSnapshot {
  year: number;
  mode: string;
  closed_at: string;
  snapshot_json: string;
  backup_name: string | null;
}

export interface PeriodAudit {
  id: number;
  at: string;
  period: string;
  aksi: string;
  detail: string | null;
}

export function addPeriodAudit(period: string, aksi: string, detail?: unknown): PeriodAudit {
  const at = new Date().toISOString();
  const detailStr = detail === undefined ? null : JSON.stringify(detail);
  const info = db
    .prepare(`INSERT INTO period_audit (at, period, aksi, detail) VALUES (?, ?, ?, ?)`)
    .run(at, periodOf(period), aksi, detailStr);
  return {
    id: Number(info.lastInsertRowid),
    at,
    period: periodOf(period),
    aksi,
    detail: detailStr,
  };
}

export function listPeriodAudit(limit = 50): PeriodAudit[] {
  return db
    .prepare(`SELECT * FROM period_audit ORDER BY id DESC LIMIT ?`)
    .all(Math.min(Math.max(1, limit), 500)) as PeriodAudit[];
}

export function listPeriodAuditFor(period: string, limit = 50): PeriodAudit[] {
  return db
    .prepare(`SELECT * FROM period_audit WHERE period = ? ORDER BY id DESC LIMIT ?`)
    .all(periodOf(period), Math.min(Math.max(1, limit), 500)) as PeriodAudit[];
}

const periodOf = (tanggalOrPeriod: string): string => tanggalOrPeriod.slice(0, 7);

export function getPeriodLock(period: string): PeriodLock | undefined {
  return db
    .prepare(`SELECT * FROM period_locks WHERE period = ?`)
    .get(periodOf(period)) as PeriodLock | undefined;
}

export function listPeriodLocks(): PeriodLock[] {
  return db.prepare(`SELECT * FROM period_locks ORDER BY period ASC`).all() as PeriodLock[];
}

export function isPeriodLocked(tanggalOrPeriod: string): boolean {
  return !!getPeriodLock(tanggalOrPeriod);
}

export function assertPeriodOpen(tanggalOrPeriod: string): void {
  const p = periodOf(tanggalOrPeriod);
  if (p && getPeriodLock(p)) throw new PeriodLockedError(p);
}

export function lockPeriods(
  items: { period: string; snapshot: unknown; catatan?: string | null }[],
  closedAt = new Date().toISOString()
): void {
  const stmt = db.prepare(
    `INSERT INTO period_locks (period, status, closed_at, snapshot_json, catatan)
     VALUES (?, 'closed', ?, ?, ?)
     ON CONFLICT(period) DO UPDATE SET
       status = 'closed', closed_at = excluded.closed_at,
       snapshot_json = excluded.snapshot_json, catatan = excluded.catatan`
  );
  db.transaction(() => {
    for (const it of items) {
      const p = periodOf(it.period);
      if (!/^\d{4}-\d{2}$/.test(p)) throw new Error(`Periode tidak valid: ${it.period}`);
      stmt.run(p, closedAt, JSON.stringify(it.snapshot ?? {}), it.catatan ?? null);
    }
  });
}

export function unlockPeriod(period: string): boolean {
  return db.prepare(`DELETE FROM period_locks WHERE period = ?`).run(periodOf(period)).changes > 0;
}

export function getAnnualSnapshot(year: number): AnnualSnapshot | undefined {
  return db
    .prepare(`SELECT * FROM annual_snapshots WHERE year = ?`)
    .get(year) as AnnualSnapshot | undefined;
}

export function listAnnualSnapshots(): AnnualSnapshot[] {
  return db.prepare(`SELECT * FROM annual_snapshots ORDER BY year ASC`).all() as AnnualSnapshot[];
}

export function saveAnnualSnapshot(input: {
  year: number;
  mode: string;
  snapshot: unknown;
  backupName?: string | null;
  closedAt?: string;
}): void {
  db.prepare(
    `INSERT INTO annual_snapshots (year, mode, closed_at, snapshot_json, backup_name)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(year) DO UPDATE SET
       mode = excluded.mode, closed_at = excluded.closed_at,
       snapshot_json = excluded.snapshot_json, backup_name = excluded.backup_name`
  ).run(
    input.year,
    input.mode,
    input.closedAt ?? new Date().toISOString(),
    JSON.stringify(input.snapshot ?? {}),
    input.backupName ?? null
  );
}

// Roll-forward: saldo tahun ditutup dipertahankan dengan menambah net flow tahun
// ke saldo_awal akun, lalu transaksi tahun itu dibersihkan (sudah ada di backup).
export function rollForwardYear(year: number): number {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  return db.transaction(() => {
    const flows = db
      .prepare(
        `SELECT account_id,
                COALESCE(SUM(CASE WHEN tipe='masuk' THEN jumlah ELSE -jumlah END), 0) AS net
           FROM transactions
          WHERE tanggal >= ? AND tanggal <= ? AND account_id IS NOT NULL
          GROUP BY account_id`
      )
      .all(from, to) as { account_id: number; net: number }[];
    const upd = db.prepare(`UPDATE accounts SET saldo_awal = saldo_awal + ? WHERE id = ?`);
    for (const f of flows) upd.run(f.net, f.account_id);
    const del = db
      .prepare(`DELETE FROM transactions WHERE tanggal >= ? AND tanggal <= ?`)
      .run(from, to).changes;
    return del;
  });
}

export function accountBalanceAsOf(id: number, isoDate: string): number {
  const acc = db.prepare(`SELECT saldo_awal FROM accounts WHERE id = ?`).get(id) as
    | { saldo_awal: number }
    | undefined;
  if (!acc) return 0;
  const flow = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN tipe='masuk' THEN jumlah ELSE -jumlah END), 0) AS s
         FROM transactions WHERE account_id = ? AND tanggal <= ?`
    )
    .get(id, isoDate) as { s: number };
  return acc.saldo_awal + flow.s;
}

export function accountBalancesAsOf(isoDate: string): Account[] {
  return listAccounts().map((a) => {
    const saldo = accountBalanceAsOf(a.id, isoDate);
    return { ...a, saldo, rupiah: rupiahSigned(saldo) };
  });
}

const TX_SELECT = `
  SELECT t.*, a.nama AS akun, c.ikon AS ikon
    FROM transactions t
    LEFT JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON lower(c.nama) = lower(t.kategori)`;

export function addTx(input: {
  jumlah: number;
  tipe: "masuk" | "keluar";
  kategori: string;
  catatan?: string;
  tanggal?: string;
  account_id?: number | null;
  transfer_id?: string | null;
}): Tx {
  assertPeriodOpen(input.tanggal ?? today());
  const info = db
    .prepare(
      `INSERT INTO transactions (tanggal, jumlah, tipe, kategori, catatan, account_id, transfer_id)
       VALUES (@tanggal, @jumlah, @tipe, @kategori, @catatan, @account_id, @transfer_id)`
    )
    .run({
      tanggal: input.tanggal ?? today(),
      jumlah: input.jumlah,
      tipe: input.tipe,
      kategori: input.kategori,
      catatan: input.catatan ?? null,
      account_id: input.account_id ?? null,
      transfer_id: input.transfer_id ?? null,
    });
  return getTx(Number(info.lastInsertRowid))!;
}

export function getTx(id: number): Tx | undefined {
  return db.prepare(`${TX_SELECT} WHERE t.id = ?`).get(id) as Tx | undefined;
}

export function listTx(limit = 20): Tx[] {
  return db.prepare(`${TX_SELECT} ORDER BY t.id DESC LIMIT ?`).all(limit) as Tx[];
}

export function listAll(): Tx[] {
  return db.prepare(`${TX_SELECT} ORDER BY t.tanggal ASC, t.id ASC`).all() as Tx[];
}

export function countTx(): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM transactions`).get() as { n: number }).n;
}

export function countTxSince(isoDate: string): number {
  // Penanda baru berformat timestamp UTC (YYYY-MM-DD HH:MM:SS) supaya transaksi
  // yang dibuat setelah backup tidak ikut terhitung (bug "N transaksi baru").
  const stamp = isoDate.replace("T", " ").slice(0, 19);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(stamp)) {
    return (
      db
        .prepare(`SELECT COUNT(*) AS n FROM transactions WHERE created_at > ?`)
        .get(stamp) as { n: number }
    ).n;
  }
  return (
    db
      .prepare(`SELECT COUNT(*) AS n FROM transactions WHERE substr(created_at, 1, 10) >= ?`)
      .get(isoDate) as { n: number }
  ).n;
}

export function activeDaysSince(from: string): number {
  return (
    db.prepare(`SELECT COUNT(DISTINCT tanggal) AS n FROM transactions WHERE tanggal >= ?`).get(from) as {
      n: number;
    }
  ).n;
}

export function activeDaysBetween(from: string, to: string): number {
  return (
    db
      .prepare(`SELECT COUNT(DISTINCT tanggal) AS n FROM transactions WHERE tanggal BETWEEN ? AND ?`)
      .get(from, to) as { n: number }
  ).n;
}

export function totalChanges(): number {
  return db.totalChanges();
}

export function listRange(from: string, to: string): Tx[] {
  return db
    .prepare(`${TX_SELECT} WHERE t.tanggal >= ? AND t.tanggal <= ? ORDER BY t.tanggal ASC, t.id ASC`)
    .all(from, to) as Tx[];
}

const MAX_SEARCH = 10000;

export function listTags(): string[] {
  const counts = new Map<string, number>();
  for (const t of listAll()) {
    if (t.transfer_id || !t.catatan) continue;
    const tags = new Set(
      (t.catatan.match(/#[a-zA-Z0-9_-]{2,30}/g) ?? []).map((x) => x.toLowerCase())
    );
    for (const tg of tags) {
      counts.set(tg, (counts.get(tg) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tg]) => tg);
}

export function searchTx(
  query: string,
  opts: {
    accountId?: number;
    from?: string;
    to?: string;
    kategori?: string;
    tag?: string;
    tipe?: "masuk" | "keluar";
    min?: number;
    max?: number;
    limit?: number;
  } = {}
): Tx[] {
  const limit = Math.min(Math.max(1, opts.limit ?? 20), MAX_SEARCH);
  const where: string[] = [];
  const args: (string | number)[] = [];

  const q = query.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
    where.push(
      `(t.catatan LIKE ? ESCAPE '\\' OR t.kategori LIKE ? ESCAPE '\\' OR a.nama LIKE ? ESCAPE '\\')`
    );
    args.push(like, like, like);
  }
  if (opts.from) {
    where.push(`t.tanggal >= ?`);
    args.push(opts.from);
  }
  if (opts.to) {
    where.push(`t.tanggal <= ?`);
    args.push(opts.to);
  }
  if (opts.accountId != null) {
    where.push(`t.account_id = ?`);
    args.push(opts.accountId);
  }
  if (opts.kategori) {
    where.push(`t.kategori = ?`);
    args.push(opts.kategori);
  }
  if (opts.tipe) {
    where.push(`t.tipe = ?`);
    args.push(opts.tipe);
  }
  if (opts.min != null) {
    where.push(`t.jumlah >= ?`);
    args.push(opts.min);
  }
  if (opts.max != null) {
    where.push(`t.jumlah <= ?`);
    args.push(opts.max);
  }

  const tagNorm = opts.tag?.trim().toLowerCase();
  const tagPrefixed = tagNorm ? (tagNorm.startsWith("#") ? tagNorm : "#" + tagNorm) : "";
  if (tagPrefixed) {
    const like = `%${tagPrefixed.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
    where.push(`LOWER(t.catatan) LIKE ? ESCAPE '\\'`);
    args.push(like);
  }

  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  if (tagPrefixed) {
    const escaped = tagPrefixed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![a-zA-Z0-9_-])${escaped}(?![a-zA-Z0-9_-])`, "i");
    const rows = db
      .prepare(`${TX_SELECT} ${clause} ORDER BY t.tanggal DESC, t.id DESC LIMIT ?`)
      .all(...args, Math.min(MAX_SEARCH, limit * 5)) as Tx[];
    return rows.filter((t) => !!t.catatan && re.test(t.catatan)).slice(0, limit);
  }
  args.push(limit);
  return db
    .prepare(`${TX_SELECT} ${clause} ORDER BY t.tanggal DESC, t.id DESC LIMIT ?`)
    .all(...args) as Tx[];
}

export function updateTx(
  id: number,
  fields: Partial<Pick<Tx, "jumlah" | "tipe" | "kategori" | "catatan" | "tanggal" | "account_id">>
): Tx | undefined {
  const cur = getTx(id);
  if (!cur) return undefined;
  assertPeriodOpen(cur.tanggal);
  if (fields.tanggal) assertPeriodOpen(fields.tanggal);
  const next = { ...cur, ...fields };
  db.prepare(
    `UPDATE transactions
       SET tanggal=@tanggal, jumlah=@jumlah, tipe=@tipe, kategori=@kategori,
           catatan=@catatan, account_id=@account_id
     WHERE id=@id`
  ).run(next);
  return getTx(id);
}

// Ubah nominal transfer di KEDUA sisi supaya pasangan tetap seimbang.
export function updateTransferAmount(id: number, jumlah: number): Tx[] | null {
  const tx = getTx(id);
  if (!tx?.transfer_id) return null;
  assertPeriodOpen(tx.tanggal);
  const rows = db
    .prepare(`SELECT id FROM transactions WHERE transfer_id = ? ORDER BY id ASC`)
    .all(tx.transfer_id) as { id: number }[];
  db.transaction(() => {
    for (const r of rows) {
      db.prepare(`UPDATE transactions SET jumlah = ? WHERE id = ?`).run(jumlah, r.id);
    }
  });
  return rows.map((r) => getTx(r.id)!).filter(Boolean);
}

// Ubah tanggal transfer di KEDUA sisi.
export function updateTransferDate(id: number, tanggal: string): Tx[] | null {
  const tx = getTx(id);
  if (!tx?.transfer_id) return null;
  assertPeriodOpen(tx.tanggal);
  assertPeriodOpen(tanggal);
  const rows = db
    .prepare(`SELECT id FROM transactions WHERE transfer_id = ? ORDER BY id ASC`)
    .all(tx.transfer_id) as { id: number }[];
  db.transaction(() => {
    for (const r of rows) {
      db.prepare(`UPDATE transactions SET tanggal = ? WHERE id = ?`).run(tanggal, r.id);
    }
  });
  return rows.map((r) => getTx(r.id)!).filter(Boolean);
}

export function deleteTxWithIds(id: number): { removed: number; ids: number[] } {
  const tx = getTx(id);
  if (!tx) return { removed: 0, ids: [] };
  assertPeriodOpen(tx.tanggal);
  if (tx.transfer_id) {
    const rows = db
      .prepare(`SELECT id FROM transactions WHERE transfer_id = ?`)
      .all(tx.transfer_id) as { id: number }[];
    db.prepare(`DELETE FROM transactions WHERE transfer_id = ?`).run(tx.transfer_id);
    return { removed: rows.length, ids: rows.map((r) => r.id) };
  }
  db.prepare(`DELETE FROM transactions WHERE id = ?`).run(id);
  return { removed: 1, ids: [id] };
}

export function deleteTx(id: number): number {
  return deleteTxWithIds(id).removed;
}

export function deleteAllTx(): number {
  if (listPeriodLocks().length > 0) {
    throw new Error(
      "Masih ada periode terkunci (tutup buku). Buka kuncinya dengan `buka YYYY-MM` sebelum reset transaksi."
    );
  }
  return db.prepare(`DELETE FROM transactions`).run().changes;
}

// Periksa konsistensi data (read-only). Mengembalikan daftar masalah.
export function checkIntegrity(): string[] {
  const issues: string[] = [];

  const badTransfers = db
    .prepare(
      `SELECT transfer_id, COUNT(*) AS n FROM transactions
       WHERE transfer_id IS NOT NULL GROUP BY transfer_id HAVING COUNT(*) <> 2`
    )
    .all() as { transfer_id: string; n: number }[];
  for (const b of badTransfers) {
    issues.push(`Transfer ${String(b.transfer_id).slice(0, 8)} punya ${b.n} baris (harus 2).`);
  }

  const ghostBudgets = db
    .prepare(
      `SELECT b.kategori AS kategori FROM budgets b
       LEFT JOIN categories c ON lower(c.nama) = lower(b.kategori)
       WHERE c.id IS NULL`
    )
    .all() as { kategori: string }[];
  for (const b of ghostBudgets) issues.push(`Anggaran "${b.kategori}" tanpa kategori.`);

  const txAcc = db
    .prepare(
      `SELECT COUNT(*) AS n FROM transactions t
       LEFT JOIN accounts a ON a.id = t.account_id
       WHERE t.account_id IS NOT NULL AND a.id IS NULL`
    )
    .get() as { n: number };
  if (txAcc.n > 0) issues.push(`${txAcc.n} transaksi merujuk akun yang tak ada.`);

  const recAcc = db
    .prepare(
      `SELECT COUNT(*) AS n FROM recurring r
       LEFT JOIN accounts a ON a.id = r.account_id
       WHERE r.account_id IS NOT NULL AND a.id IS NULL`
    )
    .get() as { n: number };
  if (recAcc.n > 0) issues.push(`${recAcc.n} transaksi berulang merujuk akun yang tak ada.`);

  return issues;
}

// Hapus semua kategori + anggarannya (tanpa seed ulang).
export function resetCategories(): number {
  return db.transaction(() => {
    const n = (db.prepare(`SELECT COUNT(*) AS n FROM categories`).get() as { n: number }).n;
    db.prepare(`DELETE FROM budgets`).run();
    db.prepare(`DELETE FROM categories`).run();
    return n;
  });
}

// Hapus semua akun + transaksi/berulang, lalu buat ulang akun default.
export function resetAccounts(): { accounts: number; tx: number; recurring: number } {
  return db.transaction(() => {
    const a = (db.prepare(`SELECT COUNT(*) AS n FROM accounts`).get() as { n: number }).n;
    const t = (db.prepare(`SELECT COUNT(*) AS n FROM transactions`).get() as { n: number }).n;
    const rc = (db.prepare(`SELECT COUNT(*) AS n FROM recurring`).get() as { n: number }).n;
    db.prepare(`DELETE FROM transactions`).run();
    db.prepare(`DELETE FROM recurring`).run();
    db.prepare(`DELETE FROM accounts`).run();
    const ins = db.prepare(`INSERT INTO accounts (nama, tipe) VALUES (?, ?)`);
    DEFAULT_ACCOUNTS.forEach((acc) => ins.run(acc.nama, acc.tipe));
    return { accounts: a, tx: t, recurring: rc };
  });
}

// Reset pabrik: kosongkan semua data + kembalikan default (akun + kategori).
export function resetAll(): void {
  db.transaction(() => {
    for (const t of [
      "transactions",
      "recurring",
      "debts",
      "goals",
      "budgets",
      "categories",
      "accounts",
      "settings",
      "period_locks",
      "annual_snapshots",
      "period_audit",
    ]) {
      db.prepare(`DELETE FROM ${t}`).run();
    }
    const insA = db.prepare(`INSERT INTO accounts (nama, tipe) VALUES (?, ?)`);
    DEFAULT_ACCOUNTS.forEach((a) => insA.run(a.nama, a.tipe));
    const insC = db.prepare(`INSERT INTO categories (nama, keywords, tipe) VALUES (?, ?, ?)`);
    DEFAULT_CATEGORIES.forEach((c) => insC.run(c.nama, JSON.stringify(c.keywords), c.tipe));
    setSetting("_seed_accounts", "1");
    setSetting("_seed_categories", "1");
  });
}

export function listAccounts(): Account[] {
  return db.prepare(`SELECT * FROM accounts ORDER BY id ASC`).all() as Account[];
}

export function listCategories(tipe?: "masuk" | "keluar"): Category[] {
  const rows = db
    .prepare(`SELECT id, nama, keywords, tipe, ikon, kelompok, created_at FROM categories ORDER BY id ASC`)
    .all() as {
    id: number;
    nama: string;
    keywords: string;
    tipe: string;
    ikon: string | null;
    kelompok: CategoryGroup | null;
    created_at: string;
  }[];
  const cats = rows.map((r) => {
    let keywords: string[] = [];
    try {
      keywords = JSON.parse(r.keywords) as string[];
    } catch {
      keywords = [];
    }
    return { ...r, keywords };
  });
  if (tipe) return cats.filter((c) => c.tipe === tipe || c.tipe === "keduanya");
  return cats;
}

export function categoryNames(tipe?: "masuk" | "keluar"): string[] {
  const names = listCategories(tipe).map((c) => c.nama);
  return [...names, "Lainnya"];
}

export function getCategoryByName(nama: string): Category | undefined {
  return listCategories().find((c) => c.nama.toLowerCase() === nama.trim().toLowerCase());
}

export function addCategory(nama: string, keywords: string[], tipe = "keluar"): Category {
  const info = db
    .prepare(`INSERT INTO categories (nama, keywords, tipe) VALUES (?, ?, ?)`)
    .run(nama.trim(), JSON.stringify(keywords), tipe);
  return {
    id: Number(info.lastInsertRowid),
    nama: nama.trim(),
    keywords,
    tipe,
    ikon: null,
    kelompok: null,
    created_at: new Date().toISOString(),
  };
}

export function setCategoryTipe(id: number, tipe: string): void {
  db.prepare(`UPDATE categories SET tipe = ? WHERE id = ?`).run(tipe, id);
}

export function deleteCategory(id: number): boolean {
  return db.prepare(`DELETE FROM categories WHERE id = ?`).run(id).changes > 0;
}

export function updateCategoryKeywords(id: number, keywords: string[]): void {
  db.prepare(`UPDATE categories SET keywords = ? WHERE id = ?`).run(JSON.stringify(keywords), id);
}

export function renameCategory(id: number, nama: string): void {
  const cat = db.prepare(`SELECT nama FROM categories WHERE id = ?`).get(id) as
    | { nama: string }
    | undefined;
  if (!cat) return;
  const baru = nama.trim();
  const lama = cat.nama;
  db.transaction(() => {
    db.prepare(`UPDATE categories SET nama = ? WHERE id = ?`).run(baru, id);
    // Riwayat transaksi & anggaran ikut diganti supaya laporan tetap konsisten.
    db.prepare(`UPDATE transactions SET kategori = ? WHERE lower(kategori) = lower(?)`).run(baru, lama);
    const bOld = db
      .prepare(`SELECT kategori FROM budgets WHERE lower(kategori) = lower(?)`)
      .get(lama) as { kategori: string } | undefined;
    if (bOld) {
      const bNew = db
        .prepare(`SELECT kategori FROM budgets WHERE lower(kategori) = lower(?)`)
        .get(baru) as { kategori: string } | undefined;
      if (bNew) db.prepare(`DELETE FROM budgets WHERE kategori = ?`).run(bOld.kategori);
      else db.prepare(`UPDATE budgets SET kategori = ? WHERE kategori = ?`).run(baru, bOld.kategori);
    }
  });
}

export function setCategoryIcon(nama: string, ikon: string | null): void {
  db.prepare(`UPDATE categories SET ikon = ? WHERE lower(nama) = lower(?)`).run(ikon, nama.trim());
}

export function setCategoryGroup(nama: string, kelompok: CategoryGroup | null): void {
  db.prepare(`UPDATE categories SET kelompok = ? WHERE lower(nama) = lower(?)`).run(
    kelompok,
    nama.trim()
  );
}

export function getAccountByName(nama: string): Account | undefined {
  return db.prepare(`SELECT * FROM accounts WHERE lower(nama) = lower(?)`).get(nama.trim()) as
    | Account
    | undefined;
}

export function addAccount(nama: string, tipe: string, saldo_awal = 0): Account {
  const info = db
    .prepare(`INSERT INTO accounts (nama, tipe, saldo_awal) VALUES (?, ?, ?)`)
    .run(nama.trim(), tipe, saldo_awal);
  return db.prepare(`SELECT * FROM accounts WHERE id = ?`).get(Number(info.lastInsertRowid)) as Account;
}

// Hapus akun. Transaksi & transaksi berulang DIPINDAH ke akun fallback (Cash
// diutamakan) supaya tak ada baris yatim/FK error.
export function deleteAccount(id: number): {
  deleted: boolean;
  moved: number;
  movedRecurring: number;
  to: string | null;
} {
  return db.transaction(() => {
    const acc = db.prepare(`SELECT * FROM accounts WHERE id = ?`).get(id) as Account | undefined;
    if (!acc) return { deleted: false, moved: 0, movedRecurring: 0, to: null };

    const fallback =
      (db.prepare(`SELECT * FROM accounts WHERE id <> ? AND lower(nama) = 'cash'`).get(id) as
        | Account
        | undefined) ?? (db.prepare(`SELECT * FROM accounts WHERE id <> ? ORDER BY id ASC`).get(id) as
        | Account
        | undefined);

    let moved = 0;
    let movedRecurring = 0;
    if (fallback) {
      moved = db
        .prepare(`UPDATE transactions SET account_id = ? WHERE account_id = ?`)
        .run(fallback.id, id).changes;
      movedRecurring = db
        .prepare(`UPDATE recurring SET account_id = ? WHERE account_id = ?`)
        .run(fallback.id, id).changes;
    } else {
      // Akun terakhir: biarkan baris terkait tanpa akun supaya FK tak menghalangi.
      moved = db
        .prepare(`UPDATE transactions SET account_id = NULL WHERE account_id = ?`)
        .run(id).changes;
      movedRecurring = db
        .prepare(`UPDATE recurring SET account_id = NULL WHERE account_id = ?`)
        .run(id).changes;
    }

    const deleted = db.prepare(`DELETE FROM accounts WHERE id = ?`).run(id).changes > 0;
    return { deleted, moved, movedRecurring, to: fallback?.nama ?? null };
  });
}

export function renameAccount(id: number, nama: string): void {
  db.prepare(`UPDATE accounts SET nama = ? WHERE id = ?`).run(nama.trim(), id);
}

export function setAccountSaldoAwal(id: number, value: number): void {
  db.prepare(`UPDATE accounts SET saldo_awal = ? WHERE id = ?`).run(value, id);
}

export function accountFlow(id: number): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN tipe='masuk' THEN jumlah ELSE -jumlah END), 0) AS s
         FROM transactions WHERE account_id = ?`
    )
    .get(id) as { s: number };
  return row.s;
}

export function accountBalance(id: number): number {
  const acc = db.prepare(`SELECT saldo_awal FROM accounts WHERE id = ?`).get(id) as
    | { saldo_awal: number }
    | undefined;
  if (!acc) return 0;
  return acc.saldo_awal + accountFlow(id);
}

export function reconcileAccount(id: number, target: number): number {
  const awal = target - accountFlow(id);
  db.prepare(`UPDATE accounts SET saldo_awal = ? WHERE id = ?`).run(awal, id);
  return awal;
}

export function accountBalances(): Account[] {
  return listAccounts().map((a) => {
    const saldo = accountBalance(a.id);
    return { ...a, saldo, rupiah: rupiahSigned(saldo) };
  });
}

// Ikat transaksi & transaksi berulang tanpa akun ke dompet default supaya
// total saldo selalu sama dengan jumlah saldo akun. Mengembalikan jumlah baris
// yang diperbaiki (0 bila tak ada akun atau tak ada baris yatim).
export function repairOrphanAccounts(): number {
  const fallback = getAccountByName("Cash") ?? listAccounts()[0];
  if (!fallback) return 0;
  return db.transaction(() => {
    const tx = db
      .prepare(`UPDATE transactions SET account_id = ? WHERE account_id IS NULL`)
      .run(fallback.id).changes;
    const rec = db
      .prepare(`UPDATE recurring SET account_id = ? WHERE account_id IS NULL`)
      .run(fallback.id).changes;
    return tx + rec;
  });
}

export function saldo(accountId?: number): number {
  if (accountId != null) return accountBalance(accountId);
  const row = db.prepare(`SELECT COALESCE(SUM(saldo_awal), 0) AS s FROM accounts`).get() as {
    s: number;
  };
  const flow = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN tipe='masuk' THEN jumlah ELSE -jumlah END), 0) AS s
       FROM transactions`
    )
    .get() as { s: number };
  return row.s + flow.s;
}

export function saldoAsOf(isoDate: string): number {
  const row = db.prepare(`SELECT COALESCE(SUM(saldo_awal), 0) AS s FROM accounts`).get() as {
    s: number;
  };
  const flow = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN tipe='masuk' THEN jumlah ELSE -jumlah END), 0) AS s
       FROM transactions WHERE tanggal <= ?`
    )
    .get(isoDate) as { s: number };
  return row.s + flow.s;
}

// Ringkasan per tipe+kategori dengan pengembalian honor sebagai kontra-pemasukan:
// baris pengembalian tidak masuk keluar, melainkan mengurangi pemasukan Gaji
// (atau kategori pemasukan utama lain bila Gaji tidak ada).
function ringkasDenganKontra(rows: { tipe: string; kategori: string; total: number }[]) {
  let kontra = 0;
  const base: { tipe: string; kategori: string; total: number }[] = [];
  for (const r of rows) {
    if (isHonorReturnCategory(r.kategori)) kontra += r.total;
    else base.push({ ...r });
  }
  if (kontra <= 0) return base;

  let target = "";
  try {
    const cats = listCategories();
    const gaji = cats.find((c) => c.nama.toLowerCase().trim() === "gaji");
    if (gaji) target = gaji.nama;
    else {
      const inc = cats.find(
        (c) =>
          c.tipe !== "keluar" &&
          !isHonorReturnCategory(c.nama) &&
          c.keywords.some((k) => /^(gaji|upah|honor|tunjangan|tunjangan hari raya)$/i.test(k.trim()))
      );
      if (inc) target = inc.nama;
    }
  } catch {
    target = "";
  }
  if (!target) {
    target =
      base
        .filter((r) => r.tipe === "masuk")
        .sort((a, b) => b.total - a.total)[0]?.kategori ?? "Pengembalian Honor";
  }

  const low = target.toLowerCase().trim();
  const row = base.find((r) => r.tipe === "masuk" && r.kategori.toLowerCase().trim() === low);
  if (row) row.total -= kontra;
  else base.push({ tipe: "masuk", kategori: target, total: -kontra });
  return base;
}

export function ringkasRange(
  from: string,
  to: string,
  accountId?: number,
  includeTransfer = false
) {
  const where = [`tanggal >= ?`, `tanggal <= ?`];
  const args: (string | number)[] = [from, to];
  if (!includeTransfer) where.push(`transfer_id IS NULL`);
  if (accountId != null) {
    where.push(`account_id = ?`);
    args.push(accountId);
  }
  const rows = db
    .prepare(
      `SELECT tipe, kategori, SUM(jumlah) AS total
         FROM transactions
        WHERE ${where.join(" AND ")}
        GROUP BY tipe, kategori
        ORDER BY total DESC`
    )
    .all(...args) as { tipe: string; kategori: string; total: number }[];
  return ringkasDenganKontra(rows);
}

export function transferRange(
  from: string,
  to: string,
  accountId?: number
): { masuk: number; keluar: number } {
  const where = [`tanggal >= ?`, `tanggal <= ?`, `transfer_id IS NOT NULL`];
  const args: (string | number)[] = [from, to];
  if (accountId != null) {
    where.push(`account_id = ?`);
    args.push(accountId);
  }
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN tipe='masuk'  THEN jumlah ELSE 0 END), 0) AS masuk,
         COALESCE(SUM(CASE WHEN tipe='keluar' THEN jumlah ELSE 0 END), 0) AS keluar
       FROM transactions
      WHERE ${where.join(" AND ")}`
    )
    .get(...args) as { masuk: number; keluar: number };
  return row;
}

export function dailySeries(
  from: string,
  to: string,
  accountId?: number,
  includeTransfer = false
): { tanggal: string; masuk: number; keluar: number }[] {
  const where = [`tanggal >= ?`, `tanggal <= ?`];
  const args: (string | number)[] = [from, to];
  if (!includeTransfer) where.push(`transfer_id IS NULL`);
  if (accountId != null) {
    where.push(`account_id = ?`);
    args.push(accountId);
  }
  const rows = db
    .prepare(
      `SELECT tanggal, tipe, kategori, jumlah
         FROM transactions
        WHERE ${where.join(" AND ")}`
    )
    .all(...args) as { tanggal: string; tipe: string; kategori: string; jumlah: number }[];
  const byDay = new Map<string, { tanggal: string; masuk: number; keluar: number }>();
  for (const r of rows) {
    const e = byDay.get(r.tanggal) ?? { tanggal: r.tanggal, masuk: 0, keluar: 0 };
    if (isHonorReturnCategory(r.kategori)) e.masuk -= r.jumlah;
    else if (r.tipe === "masuk") e.masuk += r.jumlah;
    else e.keluar += r.jumlah;
    byDay.set(r.tanggal, e);
  }
  return [...byDay.values()].sort((a, b) => a.tanggal.localeCompare(b.tanggal));
}

export const rupiah = (n: number) => "Rp" + Math.abs(n).toLocaleString("id-ID");
export const rupiahSigned = (n: number) => (n < 0 ? "-" : "") + rupiah(n);

export function getSetting(key: string): string | null {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function setSetting(key: string, value: string | null): void {
  if (value === null) {
    db.prepare(`DELETE FROM settings WHERE key = ?`).run(key);
    return;
  }
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

export type BudgetPeriode = "bulanan" | "mingguan";

export interface Budget {
  kategori: string;
  jumlah: number;
  periode: BudgetPeriode;
  rollover: number;
}

export function listBudgets(): Budget[] {
  return db
    .prepare(`SELECT kategori, jumlah, periode, rollover FROM budgets ORDER BY kategori ASC`)
    .all() as Budget[];
}

export function getBudget(kategori: string): Budget | undefined {
  return db
    .prepare(`SELECT kategori, jumlah, periode, rollover FROM budgets WHERE lower(kategori) = lower(?)`)
    .get(kategori.trim()) as Budget | undefined;
}

// PK budgets case-sensitive, tapi lookup pakai lower(). Upsert manual: cari dulu
// baris yang cocok tanpa peduli huruf besar/kecil supaya tak muncul duplikat
// "Makanan" vs "makanan". Opsi periode/rollover dipertahankan bila tak diisi.
export function setBudget(
  kategori: string,
  jumlah: number,
  opts?: { periode?: BudgetPeriode; rollover?: boolean }
): void {
  const nama = kategori.trim();
  const row = db
    .prepare(`SELECT kategori FROM budgets WHERE lower(kategori) = lower(?)`)
    .get(nama) as { kategori: string } | undefined;
  if (row) {
    if (opts?.periode) {
      db.prepare(`UPDATE budgets SET jumlah = ?, periode = ? WHERE kategori = ?`).run(jumlah, opts.periode, row.kategori);
    } else {
      db.prepare(`UPDATE budgets SET jumlah = ? WHERE kategori = ?`).run(jumlah, row.kategori);
    }
    if (opts?.rollover != null) {
      db.prepare(`UPDATE budgets SET rollover = ? WHERE kategori = ?`).run(opts.rollover ? 1 : 0, row.kategori);
    }
    return;
  }
  db.prepare(`INSERT INTO budgets (kategori, jumlah, periode, rollover) VALUES (?, ?, ?, ?)`).run(
    nama,
    jumlah,
    opts?.periode ?? "bulanan",
    opts?.rollover ? 1 : 0
  );
}

export function deleteBudget(kategori: string): boolean {
  return db
    .prepare(`DELETE FROM budgets WHERE lower(kategori) = lower(?)`)
    .run(kategori.trim()).changes > 0;
}

// ---------- Transaksi berulang (bulanan) ----------
export interface Recurring {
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

export function listRecurring(): Recurring[] {
  return db.prepare(`SELECT * FROM recurring ORDER BY id ASC`).all() as Recurring[];
}

export function addRecurring(input: {
  catatan: string;
  jumlah: number;
  tipe: "masuk" | "keluar";
  kategori: string;
  account_id?: number | null;
  hari: number;
  mulai?: string;
}): Recurring {
  const info = db
    .prepare(
      `INSERT INTO recurring (catatan, jumlah, tipe, kategori, account_id, hari, mulai)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.catatan.trim(),
      input.jumlah,
      input.tipe,
      input.kategori,
      input.account_id ?? null,
      Math.min(28, Math.max(1, Math.round(input.hari))),
      input.mulai ?? isoLocal()
    );
  return db.prepare(`SELECT * FROM recurring WHERE id = ?`).get(Number(info.lastInsertRowid)) as Recurring;
}

export function deleteRecurring(id: number): boolean {
  return db.prepare(`DELETE FROM recurring WHERE id = ?`).run(id).changes > 0;
}

export function updateRecurring(
  id: number,
  fields: Partial<Pick<Recurring, "jumlah" | "hari" | "catatan" | "aktif">>
): boolean {
  const cur = listRecurring().find((r) => r.id === id);
  if (!cur) return false;
  db.prepare(
    `UPDATE recurring SET jumlah = ?, hari = ?, catatan = ?, aktif = ? WHERE id = ?`
  ).run(
    fields.jumlah ?? cur.jumlah,
    fields.hari ?? cur.hari,
    fields.catatan ?? cur.catatan,
    fields.aktif ?? cur.aktif,
    id
  );
  return true;
}

function daysInMonth(y: number, m: number): number {
  return new Date(y, m, 0).getDate();
}

// Catat transaksi berulang yang sudah jatuh tempo. Idempotent: `terakhir`
// menyimpan tanggal posting terakhir, jadi pemanggilan berulang tak menduplikasi.
export function runRecurring(today = isoLocal()): { created: number; entries: string[] } {
  const t = today.split("-").map(Number);
  const ty = t[0];
  const tm = t[1];
  let created = 0;
  const entries: string[] = [];
  // Berulang tanpa akun tetap harus masuk ke salah satu dompet supaya total
  // saldo bisa direkonsiliasi dengan rincian per akun.
  const fallback = getAccountByName("Cash") ?? listAccounts()[0];

  for (const rec of listRecurring().filter((r) => r.aktif)) {
    const anchor = rec.terakhir ?? rec.mulai;
    const a = anchor.split("-").map(Number);
    if (a.length < 2 || !a[0] || !a[1]) continue;

    // Mulai dari bulan setelah posting terakhir (atau bulan `mulai` bila belum pernah).
    let y = a[0];
    let m = a[1] + (rec.terakhir ? 1 : 0);
    while (m > 12) {
      m -= 12;
      y += 1;
    }

    let guard = 0;
    while ((y < ty || (y === ty && m <= tm)) && guard++ < 24) {
      const day = Math.min(rec.hari, daysInMonth(y, m));
      const tanggal = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (tanggal > today) break;
      if (isPeriodLocked(tanggal)) {
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
        continue;
      }

      addTx({
        jumlah: rec.jumlah,
        tipe: rec.tipe,
        kategori: rec.kategori,
        catatan: rec.catatan,
        tanggal,
        account_id: rec.account_id ?? fallback?.id ?? null,
      });
      db.prepare(`UPDATE recurring SET terakhir = ? WHERE id = ?`).run(tanggal, rec.id);
      created++;
      entries.push(`${rec.catatan} ${rupiah(rec.jumlah)} (${tanggal})`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }

  return { created, entries };
}

// Cek murah apakah ada transaksi berulang yang jatuh tempo (tanpa menulis).
export function recurringDue(today = isoLocal()): boolean {
  const t = today.split("-").map(Number);
  const ty = t[0];
  const tm = t[1];
  for (const rec of listRecurring().filter((r) => r.aktif)) {
    const anchor = rec.terakhir ?? rec.mulai;
    const a = anchor.split("-").map(Number);
    if (a.length < 2 || !a[0] || !a[1]) continue;
    let y = a[0];
    let m = a[1] + (rec.terakhir ? 1 : 0);
    while (m > 12) {
      m -= 12;
      y += 1;
    }
    let guard = 0;
    while ((y < ty || (y === ty && m <= tm)) && guard++ < 24) {
      const day = Math.min(rec.hari, daysInMonth(y, m));
      const tanggal = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (tanggal > today) break;
      if (isPeriodLocked(tanggal)) {
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
        continue;
      }
      return true;
    }
  }
  return false;
}

export function pendingRecurring(today = isoLocal()): string[] {
  const t = today.split("-").map(Number);
  const ty = t[0];
  const tm = t[1];
  const out: string[] = [];
  for (const rec of listRecurring().filter((r) => r.aktif)) {
    const anchor = rec.terakhir ?? rec.mulai;
    const a = anchor.split("-").map(Number);
    if (a.length < 2 || !a[0] || !a[1]) continue;
    let y = a[0];
    let m = a[1] + (rec.terakhir ? 1 : 0);
    while (m > 12) {
      m -= 12;
      y += 1;
    }
    let guard = 0;
    while ((y < ty || (y === ty && m <= tm)) && guard++ < 24) {
      const day = Math.min(rec.hari, daysInMonth(y, m));
      const tanggal = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (tanggal > today) break;
      if (!isPeriodLocked(tanggal)) {
        out.push(`${rec.catatan} ${rupiah(rec.jumlah)} (${tanggal})`);
      }
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }
  return out;
}

// ---------- Utang / piutang (ledger terpisah, tidak mengubah saldo) ----------
export interface Debt {
  id: number;
  arah: "utang" | "piutang";
  nama: string;
  jumlah: number;
  sisa: number;
  catatan: string | null;
  tanggal: string;
}

export function listDebts(onlyOutstanding = true): Debt[] {
  return db
    .prepare(
      `SELECT * FROM debts ${onlyOutstanding ? "WHERE sisa > 0" : ""} ORDER BY arah ASC, nama ASC, id ASC`
    )
    .all() as Debt[];
}

export function addDebt(input: {
  arah: "utang" | "piutang";
  nama: string;
  jumlah: number;
  catatan?: string;
  tanggal?: string;
}): Debt {
  const info = db
    .prepare(
      `INSERT INTO debts (arah, nama, jumlah, sisa, catatan, tanggal)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.arah,
      input.nama.trim(),
      input.jumlah,
      input.jumlah,
      input.catatan ?? null,
      input.tanggal ?? isoLocal()
    );
  return db.prepare(`SELECT * FROM debts WHERE id = ?`).get(Number(info.lastInsertRowid)) as Debt;
}

// Bayar/terima pembayaran: alokasikan ke baris tertua lebih dulu.
export function payDebt(
  arah: "utang" | "piutang",
  nama: string,
  jumlah: number
): { paid: number; sisaTotal: number; nama: string } {
  const rows = db
    .prepare(
      `SELECT * FROM debts WHERE arah = ? AND lower(nama) = lower(?) AND sisa > 0 ORDER BY id ASC`
    )
    .all(arah, nama.trim()) as Debt[];
  let left = jumlah;
  for (const r of rows) {
    if (left <= 0) break;
    const take = Math.min(left, r.sisa);
    db.prepare(`UPDATE debts SET sisa = sisa - ? WHERE id = ?`).run(take, r.id);
    left -= take;
  }
  const paid = jumlah - left;
  const rest = db
    .prepare(`SELECT COALESCE(SUM(sisa),0) AS s FROM debts WHERE arah = ? AND lower(nama) = lower(?)`)
    .get(arah, nama.trim()) as { s: number };
  return { paid, sisaTotal: rest.s, nama: nama.trim() };
}

export function getDebt(id: number): Debt | undefined {
  return db.prepare(`SELECT * FROM debts WHERE id = ?`).get(id) as Debt | undefined;
}

export function deleteDebt(id: number): boolean {
  return db.prepare(`DELETE FROM debts WHERE id = ?`).run(id).changes > 0;
}

export function debtTotals(): { utang: number; piutang: number } {
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN arah='utang'   THEN sisa ELSE 0 END),0) AS utang,
         COALESCE(SUM(CASE WHEN arah='piutang' THEN sisa ELSE 0 END),0) AS piutang
       FROM debts`
    )
    .get() as { utang: number; piutang: number };
  return row;
}

export interface Goal {
  id: number;
  nama: string;
  target: number;
  terkumpul: number;
  tenggat: string | null;
}

export function listGoals(): Goal[] {
  return db.prepare(`SELECT * FROM goals ORDER BY id ASC`).all() as Goal[];
}

export function getGoalByName(nama: string): Goal | undefined {
  return db.prepare(`SELECT * FROM goals WHERE lower(nama) = lower(?)`).get(nama.trim()) as
    | Goal
    | undefined;
}

export function addGoal(input: { nama: string; target: number; tenggat?: string | null }): Goal {
  const info = db
    .prepare(`INSERT INTO goals (nama, target, tenggat) VALUES (?, ?, ?)`)
    .run(input.nama.trim(), input.target, input.tenggat ?? null);
  return db.prepare(`SELECT * FROM goals WHERE id = ?`).get(Number(info.lastInsertRowid)) as Goal;
}

// tambah (positif) / ambil (negatif); tak boleh di bawah 0.
export function contributeGoal(id: number, delta: number): void {
  db.prepare(`UPDATE goals SET terkumpul = MAX(0, terkumpul + ?) WHERE id = ?`).run(delta, id);
}

export function setGoalTarget(id: number, target: number): void {
  db.prepare(`UPDATE goals SET target = ? WHERE id = ?`).run(Math.max(0, Math.round(target)), id);
}

export function deleteGoal(id: number): boolean {
  return db.prepare(`DELETE FROM goals WHERE id = ?`).run(id).changes > 0;
}

export function setGoalDeadline(id: number, tenggat: string | null): void {
  db.prepare(`UPDATE goals SET tenggat = ? WHERE id = ?`).run(tenggat, id);
}

// Key settings yang TIDAK ikut export: kredensial + penanda snapshot internal.
// first_use_at = kapan app dipasang/dipakai pertama (lokal perangkat). Jangan
// ikut backup supaya tak terbawa/tertimpa ke perangkat lain saat restore.
const SETTING_EXPORT_SKIP = new Set([
  "ai_key",
  "ai_base_url",
  "ai_model",
  "pin_hash",
  "pin_salt",
  "pin_iter",
  "pin_fails",
  "pin_lock_until",
  "first_use_at",
  // Metadata backup bersifat lokal perangkat; backup file membawa exported_at.
  "last_backup_at",
  "last_backup_stamp",
]);

export function withTransaction<T>(fn: () => T): T {
  return db.transaction(fn);
}
const settingExportable = (key: string): boolean =>
  !SETTING_EXPORT_SKIP.has(key) && !key.startsWith("backup_") && key !== "_backup_keys";

// Export/import seluruh isi DB (backup/restore + migrasi antar device).
// API key AI sengaja dibuang supaya file backup aman dibagikan.
export function exportAll(): string {
  const settings = (db.prepare(`SELECT key, value FROM settings ORDER BY key ASC`).all() as {
    key: string;
    value: string | null;
  }[]).filter((s) => settingExportable(s.key));
  const tables: Record<string, unknown[]> = {
    accounts: listAccounts(),
    transactions: db.prepare(`SELECT * FROM transactions ORDER BY id ASC`).all() as unknown[],
    categories: db
      .prepare(`SELECT id, nama, keywords, tipe, ikon, kelompok, created_at FROM categories ORDER BY id ASC`)
      .all() as unknown[],
    budgets: listBudgets(),
    recurring: listRecurring(),
    debts: listDebts(false),
    goals: listGoals(),
    settings,
    period_locks: listPeriodLocks(),
    annual_snapshots: listAnnualSnapshots(),
    period_audit: db.prepare(`SELECT * FROM period_audit ORDER BY id ASC`).all() as unknown[],
  };
  return JSON.stringify({ version: 2, exported_at: new Date().toISOString(), tables });
}

export interface BackupInspect {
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
}

// Periksa struktur & ringkasan isi file backup JSON tanpa menimpa data DB.
export function inspectBackup(json: string): BackupInspect {
  const parsed = JSON.parse(json) as { version?: unknown; tables?: unknown };
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !parsed.tables ||
    typeof parsed.tables !== "object" ||
    Array.isArray(parsed.tables)
  ) {
    throw new Error("Format backup tidak dikenali.");
  }
  const t = parsed.tables as Record<string, unknown[]>;
  const tableKeys = [
    "accounts",
    "transactions",
    "categories",
    "budgets",
    "recurring",
    "debts",
    "goals",
    "settings",
    "period_locks",
    "annual_snapshots",
    "period_audit",
  ];
  for (const k of tableKeys) {
    if (t[k] !== undefined && !Array.isArray(t[k])) {
      throw new Error(`Struktur backup rusak: tabel "${k}" tidak valid.`);
    }
  }
  let minDate: string | null = null;
  let maxDate: string | null = null;
  const txs = t.transactions ?? [];
  for (const row of txs) {
    const tx = row as Record<string, unknown>;
    if (
      !tx ||
      typeof tx !== "object" ||
      typeof tx.tanggal !== "string" ||
      typeof tx.jumlah !== "number" ||
      !Number.isFinite(tx.jumlah) ||
      (tx.tipe !== "masuk" && tx.tipe !== "keluar") ||
      typeof tx.kategori !== "string"
    ) {
      throw new Error("Struktur backup rusak: ada baris transaksi tidak valid.");
    }
    if (!minDate || tx.tanggal < minDate) minDate = tx.tanggal;
    if (!maxDate || tx.tanggal > maxDate) maxDate = tx.tanggal;
  }
  return {
    version:
      typeof parsed.version === "number" || typeof parsed.version === "string"
        ? parsed.version
        : "?",
    transactions: txs.length,
    accounts: (t.accounts ?? []).length,
    categories: (t.categories ?? []).length,
    budgets: (t.budgets ?? []).length,
    recurring: (t.recurring ?? []).length,
    debts: (t.debts ?? []).length,
    goals: (t.goals ?? []).length,
    minDate,
    maxDate,
  };
}

export function importAll(
  json: string,
  opts: { adoptBackupMeta?: boolean } = {}
): void {
  const parsed = JSON.parse(json) as { version?: unknown; tables?: unknown };
  if (!parsed || typeof parsed !== "object" || !parsed.tables || typeof parsed.tables !== "object" || Array.isArray(parsed.tables)) {
    throw new Error("Format backup tidak dikenali.");
  }
  const t = parsed.tables as Record<string, unknown[]>;
  const tableKeys = [
    "accounts",
    "transactions",
    "categories",
    "budgets",
    "recurring",
    "debts",
    "goals",
    "settings",
    "period_locks",
    "annual_snapshots",
    "period_audit",
  ];
  for (const k of tableKeys) {
    if (t[k] !== undefined && !Array.isArray(t[k])) {
      throw new Error(`Struktur backup rusak: tabel "${k}" tidak valid.`);
    }
  }
  for (const row of t.transactions ?? []) {
    const tx = row as Record<string, unknown>;
    if (
      !tx ||
      typeof tx !== "object" ||
      typeof tx.tanggal !== "string" ||
      typeof tx.jumlah !== "number" ||
      !Number.isFinite(tx.jumlah) ||
      (tx.tipe !== "masuk" && tx.tipe !== "keluar") ||
      typeof tx.kategori !== "string"
    ) {
      throw new Error("Struktur backup rusak: ada baris transaksi tidak valid.");
    }
  }

  // Konfigurasi AI & PIN lokal tidak ikut di backup (lihat exportAll). Pertahankan
  // pengaturan lokal agar restore tidak membocorkan/menimpa setting perangkat ini.
  const localAiKey = getSetting("ai_key");
  const localAiBase = getSetting("ai_base_url");
  const localAiModel = getSetting("ai_model");
  const localFirstUse = getSetting("first_use_at");
  const localLastBackup = getSetting("last_backup_at");
  const localLastBackupStamp = getSetting("last_backup_stamp");
  const localPin = {
    hash: getSetting("pin_hash"),
    salt: getSetting("pin_salt"),
    iter: getSetting("pin_iter"),
  };

  db.transaction(() => {
    // Hapus anak sebelum induk: transactions & recurring sama-sama punya FK ke
    // accounts. Dengan foreign_keys=ON, menghapus accounts lebih dulu gagal
    // SQLITE_CONSTRAINT_FOREIGNKEY (undo/restore mati).
    db.exec(
      `DELETE FROM transactions; DELETE FROM recurring; DELETE FROM accounts;
       DELETE FROM categories; DELETE FROM budgets; DELETE FROM debts;
       DELETE FROM goals; DELETE FROM settings; DELETE FROM period_locks;
       DELETE FROM annual_snapshots; DELETE FROM period_audit;`
    );

    const insAcc = db.prepare(
      `INSERT INTO accounts (id, nama, tipe, saldo_awal, created_at) VALUES (?, ?, ?, ?, ?)`
    );
    for (const r of t.accounts ?? []) {
      const a = r as { id: number; nama: string; tipe: string; saldo_awal: number; created_at: string };
      insAcc.run(a.id, a.nama, a.tipe, a.saldo_awal, a.created_at);
    }

    const insCat = db.prepare(
      `INSERT INTO categories (id, nama, keywords, tipe, ikon, kelompok, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of t.categories ?? []) {
      const c = r as {
        id: number;
        nama: string;
        keywords: string;
        tipe: string;
        ikon?: string | null;
        kelompok?: string | null;
        created_at: string;
      };
      const kl =
        c.kelompok === "kebutuhan" || c.kelompok === "keinginan" || c.kelompok === "tabungan"
          ? c.kelompok
          : null;
      insCat.run(c.id, c.nama, c.keywords, c.tipe, c.ikon ?? null, kl, c.created_at);
    }

    const insTx = db.prepare(
      `INSERT INTO transactions (id, tanggal, jumlah, tipe, kategori, catatan, account_id, transfer_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of t.transactions ?? []) {
      const x = r as {
        id: number; tanggal: string; jumlah: number; tipe: string; kategori: string;
        catatan: string | null; account_id: number | null; transfer_id: string | null; created_at: string;
      };
      insTx.run(x.id, x.tanggal, x.jumlah, x.tipe, x.kategori, x.catatan ?? null, x.account_id ?? null, x.transfer_id ?? null, x.created_at);
    }

    const insBudget = db.prepare(
      `INSERT INTO budgets (kategori, jumlah, periode, rollover) VALUES (?, ?, ?, ?)`
    );
    for (const r of t.budgets ?? []) {
      const b = r as { kategori: string; jumlah: number; periode?: string; rollover?: number };
      insBudget.run(b.kategori, b.jumlah, b.periode === "mingguan" ? "mingguan" : "bulanan", b.rollover ? 1 : 0);
    }

    const insRec = db.prepare(
      `INSERT INTO recurring (id, catatan, jumlah, tipe, kategori, account_id, hari, mulai, terakhir, aktif, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of t.recurring ?? []) {
      const x = r as Recurring;
      insRec.run(
        x.id,
        x.catatan,
        x.jumlah,
        x.tipe,
        x.kategori,
        x.account_id ?? null,
        x.hari,
        x.mulai,
        x.terakhir ?? null,
        x.aktif ?? 1,
        (x as unknown as { created_at: string }).created_at
      );
    }

    const insDebt = db.prepare(
      `INSERT INTO debts (id, arah, nama, jumlah, sisa, catatan, tanggal, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of t.debts ?? []) {
      const x = r as Debt & { created_at?: string };
      insDebt.run(
        x.id,
        x.arah,
        x.nama,
        x.jumlah,
        x.sisa,
        x.catatan ?? null,
        x.tanggal,
        x.created_at ?? new Date().toISOString()
      );
    }

    const insGoal = db.prepare(
      `INSERT INTO goals (id, nama, target, terkumpul, tenggat, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const r of t.goals ?? []) {
      const x = r as Goal & { created_at?: string };
      insGoal.run(
        x.id,
        x.nama,
        x.target,
        x.terkumpul ?? 0,
        x.tenggat ?? null,
        x.created_at ?? new Date().toISOString()
      );
    }

    const insSetting = db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)`);
    for (const r of t.settings ?? []) {
      const s = r as { key: string; value: string | null };
      // Kredensial/PIN selalu lokal; backup lama yang memuatnya tak boleh
      // menabrak UNIQUE atau menimpa kunci perangkat ini.
      if (!settingExportable(s.key)) continue;
      insSetting.run(s.key, s.value ?? null);
    }
    if (localAiKey) insSetting.run("ai_key", localAiKey);
    if (localAiBase) insSetting.run("ai_base_url", localAiBase);
    if (localAiModel) insSetting.run("ai_model", localAiModel);
    // Tanggal pasang tetap milik perangkat ini (tidak ditimpa isi backup).
    if (localFirstUse) insSetting.run("first_use_at", localFirstUse);
    // Metadata backup juga lokal; jangan hilang/regres karena restore.
    if (localLastBackup) insSetting.run("last_backup_at", localLastBackup);
    if (localLastBackupStamp) insSetting.run("last_backup_stamp", localLastBackupStamp);
    if (localPin.hash && localPin.salt) {
      insSetting.run("pin_hash", localPin.hash);
      insSetting.run("pin_salt", localPin.salt);
      insSetting.run("pin_iter", localPin.iter ?? "120000");
    }

    const insLock = db.prepare(
      `INSERT INTO period_locks (period, status, closed_at, snapshot_json, catatan)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const r of t.period_locks ?? []) {
      const x = r as PeriodLock;
      if (!x || typeof x.period !== "string") continue;
      insLock.run(
        periodOf(x.period),
        x.status === "closed" ? "closed" : String(x.status ?? "closed"),
        x.closed_at ?? new Date().toISOString(),
        typeof x.snapshot_json === "string" ? x.snapshot_json : JSON.stringify(x.snapshot_json ?? {}),
        x.catatan ?? null
      );
    }
    const insAnnual = db.prepare(
      `INSERT INTO annual_snapshots (year, mode, closed_at, snapshot_json, backup_name)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const r of t.annual_snapshots ?? []) {
      const x = r as AnnualSnapshot;
      if (!x || !Number.isInteger(Number(x.year))) continue;
      insAnnual.run(
        Number(x.year),
        String(x.mode ?? "arsip"),
        x.closed_at ?? new Date().toISOString(),
        typeof x.snapshot_json === "string" ? x.snapshot_json : JSON.stringify(x.snapshot_json ?? {}),
        x.backup_name ?? null
      );
    }
    const insAudit = db.prepare(
      `INSERT INTO period_audit (at, period, aksi, detail) VALUES (?, ?, ?, ?)`
    );
    for (const r of t.period_audit ?? []) {
      const x = r as PeriodAudit;
      if (!x || typeof x.period !== "string" || typeof x.aksi !== "string") continue;
      insAudit.run(
        x.at ?? new Date().toISOString(),
        periodOf(x.period),
        x.aksi,
        x.detail ?? null
      );
    }
  });
  // Backup baru membawa exported_at. Adopsi bila lebih baru dari metadata lokal
  // supaya status tidak mundur ke "belum pernah".
  const exportedAt =
    typeof (parsed as { exported_at?: unknown }).exported_at === "string"
      ? String((parsed as { exported_at?: unknown }).exported_at)
      : "";
  const exportedDate = new Date(exportedAt);
  if (opts.adoptBackupMeta && exportedAt && Number.isFinite(exportedDate.getTime())) {
    const stamp = exportedDate.toISOString().slice(0, 19).replace("T", " ");
    const localStamp = localLastBackupStamp ?? localLastBackup ?? "";
    if (!localStamp || stamp > localStamp) {
      const d = new Date(exportedAt);
      setSetting(
        "last_backup_at",
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
          d.getDate()
        ).padStart(2, "0")}`
      );
      setSetting("last_backup_stamp", stamp);
    }
  }
  // Backup lama mungkin memuat baris tanpa akun; langsung rapikan agar saldo
  // total dan rincian per dompet konsisten tanpa perlu reload.
  repairOrphanAccounts();
}

export interface DuplicateGroup {
  key: string;
  tanggal: string;
  jumlah: number;
  akun: string | null;
  catatan: string;
  txs: Tx[];
}

// Kelompokkan transaksi non-transfer yang identik (tanggal, nominal, akun, catatan)
// untuk ditinjau pengguna (tidak menghapus otomatis).
export function findDuplicateGroups(): DuplicateGroup[] {
  const map = new Map<string, Tx[]>();
  for (const t of listAll()) {
    if (t.transfer_id) continue;
    const note = (t.catatan ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    const key = `${t.tanggal}|${t.jumlah}|${t.account_id ?? ""}|${note}`;
    const arr = map.get(key);
    if (arr) arr.push(t);
    else map.set(key, [t]);
  }
  const out: DuplicateGroup[] = [];
  for (const [key, txs] of map.entries()) {
    if (txs.length < 2) continue;
    const first = txs[0];
    out.push({
      key,
      tanggal: first.tanggal,
      jumlah: first.jumlah,
      akun: first.akun ?? null,
      catatan: first.catatan ?? first.kategori,
      txs,
    });
  }
  return out.sort((a, b) => (a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : b.txs.length - a.txs.length));
}

// Gabung kategori sumber ke tujuan secara atomik.
export function mergeCategory(
  fromName: string,
  toName: string
): { movedTx: number; movedRec: number; from: string; to: string } {
  const src = getCategoryByName(fromName);
  const dst = getCategoryByName(toName);
  if (!src) throw new Error(`Kategori "${fromName}" tidak ada.`);
  if (!dst) throw new Error(`Kategori "${toName}" tidak ada.`);
  if (src.id === dst.id) throw new Error("Kategori sumber dan tujuan sama.");

  return db.transaction(() => {
    const movedTx = db
      .prepare(`UPDATE transactions SET kategori = ? WHERE lower(kategori) = lower(?)`)
      .run(dst.nama, src.nama).changes;
    const movedRec = db
      .prepare(`UPDATE recurring SET kategori = ? WHERE lower(kategori) = lower(?)`)
      .run(dst.nama, src.nama).changes;

    const mergedKw = [...new Set([...dst.keywords, ...src.keywords])];
    db.prepare(`UPDATE categories SET keywords = ? WHERE id = ?`).run(
      JSON.stringify(mergedKw),
      dst.id
    );

    const bSrc = getBudget(src.nama);
    if (bSrc) {
      const bDst = getBudget(dst.nama);
      if (bDst) {
        db.prepare(`DELETE FROM budgets WHERE kategori = ?`).run(bSrc.kategori);
      } else {
        db.prepare(`UPDATE budgets SET kategori = ? WHERE kategori = ?`).run(
          dst.nama,
          bSrc.kategori
        );
      }
    }

    db.prepare(`DELETE FROM categories WHERE id = ?`).run(src.id);
    return { movedTx, movedRec, from: src.nama, to: dst.nama };
  });
}

// Gabung akun sumber ke tujuan secara atomik: gabung saldo_awal, bersihkan transfer
// internal antar keduanya, pindahkan transaksi & berulang tersisa, lalu hapus sumber.
export function mergeAccount(
  fromName: string,
  toName: string
): { movedTx: number; movedRec: number; removedInternalTransfers: number; from: string; to: string } {
  const src = getAccountByName(fromName);
  const dst = getAccountByName(toName);
  if (!src) throw new Error(`Akun "${fromName}" tidak ada.`);
  if (!dst) throw new Error(`Akun "${toName}" tidak ada.`);
  if (src.id === dst.id) throw new Error("Akun sumber dan tujuan sama.");

  return db.transaction(() => {
    // 1. Gabungkan saldo awal sumber ke tujuan.
    db.prepare(`UPDATE accounts SET saldo_awal = saldo_awal + ? WHERE id = ?`).run(
      src.saldo_awal,
      dst.id
    );

    // 2. Cari & hapus transfer internal antara src <-> dst agar tidak jadi transfer ke diri sendiri.
    const internalTids = db
      .prepare(
        `SELECT transfer_id FROM transactions
         WHERE transfer_id IS NOT NULL AND account_id IN (?, ?)
         GROUP BY transfer_id
         HAVING COUNT(DISTINCT account_id) = 2`
      )
      .all(src.id, dst.id) as { transfer_id: string }[];
    let removedInternalTransfers = 0;
    for (const row of internalTids) {
      db.prepare(`DELETE FROM transactions WHERE transfer_id = ?`).run(row.transfer_id);
      removedInternalTransfers++;
    }

    // 3. Pindahkan transaksi & berulang tersisa dari src ke dst.
    const movedTx = db
      .prepare(`UPDATE transactions SET account_id = ? WHERE account_id = ?`)
      .run(dst.id, src.id).changes;
    const movedRec = db
      .prepare(`UPDATE recurring SET account_id = ? WHERE account_id = ?`)
      .run(dst.id, src.id).changes;

    // 4. Hapus akun sumber.
    db.prepare(`DELETE FROM accounts WHERE id = ?`).run(src.id);
    return { movedTx, movedRec, removedInternalTransfers, from: src.nama, to: dst.nama };
  });
}

// Edit massal transaksi dalam satu transaksi DB.
export function bulkUpdateTx(
  ids: number[],
  patch: {
    kategori?: string;
    account_id?: number;
    addTag?: string;
    removeTag?: string;
  }
): { updated: number; skippedTransfers: number } {
  const uniq = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
  if (!uniq.length) return { updated: 0, skippedTransfers: 0 };

  const normTag = (raw?: string): string | null => {
    if (!raw) return null;
    const clean = raw.trim().replace(/^#/, "");
    if (!/^[a-zA-Z0-9_-]{2,30}$/.test(clean)) return null;
    return "#" + clean.toLowerCase();
  };
  const tagAdd = normTag(patch.addTag);
  const tagRem = normTag(patch.removeTag);

  return db.transaction(() => {
    let updated = 0;
    let skippedTransfers = 0;
    for (const id of uniq) {
      const cur = getTx(id);
      if (!cur) continue;
      assertPeriodOpen(cur.tanggal);
      if (cur.transfer_id && (patch.kategori !== undefined || patch.account_id !== undefined)) {
        skippedTransfers++;
        continue;
      }
      const next: Partial<Pick<Tx, "kategori" | "account_id" | "catatan">> = {};
      let dirty = false;

      if (patch.kategori !== undefined && cur.kategori !== patch.kategori) {
        next.kategori = patch.kategori;
        dirty = true;
      }
      if (patch.account_id !== undefined && cur.account_id !== patch.account_id) {
        next.account_id = patch.account_id;
        dirty = true;
      }
      if (tagAdd || tagRem) {
        let note = (cur.catatan ?? "").trim();
        if (tagAdd) {
          const re = new RegExp(`(?<![a-zA-Z0-9_-])${tagAdd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-zA-Z0-9_-])`, "i");
          if (!re.test(note)) {
            note = note ? `${note} ${tagAdd}` : tagAdd;
            dirty = true;
          }
        }
        if (tagRem) {
          const re = new RegExp(`(?<![a-zA-Z0-9_-])${tagRem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-zA-Z0-9_-])`, "gi");
          const cleaned = note.replace(re, "").replace(/\s+/g, " ").trim();
          if (cleaned !== note) {
            note = cleaned;
            dirty = true;
          }
        }
        if (dirty) next.catatan = note || null;
      }

      if (dirty) {
        updateTx(id, next);
        updated++;
      }
    }
    return { updated, skippedTransfers };
  });
}

// Hapus massal transaksi dalam satu transaksi DB.
export function bulkDeleteTx(ids: number[]): { removed: number; ids: number[] } {
  const uniq = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
  if (!uniq.length) return { removed: 0, ids: [] };
  return db.transaction(() => {
    const deleted = new Set<number>();
    for (const id of uniq) {
      if (deleted.has(id)) continue;
      const res = deleteTxWithIds(id);
      for (const x of res.ids) deleted.add(x);
    }
    return { removed: deleted.size, ids: [...deleted] };
  });
}
