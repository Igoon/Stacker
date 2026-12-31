import {
  accountBalancesAsOf,
  checkIntegrity,
  findDuplicateGroups,
  getAnnualSnapshot,
  getPeriodLock,
  listAccounts,
  listAnnualSnapshots,
  listBudgets,
  listPeriodLocks,
  listRange,
  lockPeriods,
  pendingRecurring,
  ringkasRange,
  rollForwardYear,
  saldoAsOf,
  saveAnnualSnapshot,
  unlockPeriod,
  rupiah,
  rupiahSigned,
  type PeriodLock,
} from "./db";
import { exportJson } from "./backup";
import { parsePeriod, type Period } from "./dates";
import {
  annualReport,
  computeHealth,
  spentIn,
  zakatRecap,
  type AnnualReport,
} from "./bot/analytics";

export interface PeriodSnapshot {
  period: string;
  from: string;
  to: string;
  transaksi: number;
  masuk: number;
  keluar: number;
  net: number;
  saldo_akhir: { akun: string; saldo: number }[];
  total_saldo: number;
  skor: number | null;
  tier: string;
  readiness: string;
  duplikat: number;
  berulang_tertunda: number;
  rollover_count: number;
  rollover_sisa: number;
  integritas: string[];
}

export interface AnnualSnapshotData {
  year: number;
  mode: "arsip" | "mulai-baru";
  report: AnnualReport;
  zakat: { totalZakat: number; totalSedekah: number; count: number };
  duplikat: number;
  berulang_tertunda: number;
  selisih_saldo: number;
  integritas: string[];
  periods: string[];
}

function periodOrThrow(ym: string): Period {
  const p = parsePeriod(ym);
  if (!p || !/^\d{4}-\d{2}$/.test(ym)) throw new Error("Format periode: YYYY-MM, mis. `tutup 2026-11`.");
  return p;
}

export function monthPeriodLabel(ym: string): string {
  return periodOrThrow(ym).label;
}

export function buildPeriodSnapshot(ym: string): PeriodSnapshot {
  const per = periodOrThrow(ym);
  const rows = ringkasRange(per.from, per.to);
  const masuk = rows.filter((r) => r.tipe === "masuk").reduce((a, b) => a + b.total, 0);
  const keluar = rows.filter((r) => r.tipe === "keluar").reduce((a, b) => a + b.total, 0);
  const accs = accountBalancesAsOf(per.to);
  const h = computeHealth(ym);
  const dup = findDuplicateGroups().filter((g) => g.tanggal >= per.from && g.tanggal <= per.to).length;
  const pending = pendingRecurring(per.to).length;
  const budgets = listBudgets().filter((b) => b.rollover && b.periode !== "mingguan");
  const rolloverSisa = budgets.reduce((a, b) => a + b.jumlah - spentIn(b.kategori, per), 0);
  return {
    period: ym,
    from: per.from,
    to: per.to,
    transaksi: listRange(per.from, per.to).length,
    masuk,
    keluar,
    net: masuk - keluar,
    saldo_akhir: accs.map((a) => ({ akun: a.nama, saldo: a.saldo ?? 0 })),
    total_saldo: accs.reduce((a, x) => a + (x.saldo ?? 0), 0),
    skor: h.score,
    tier: h.tier,
    readiness: h.readinessLabel,
    duplikat: dup,
    berulang_tertunda: pending,
    rollover_count: budgets.length,
    rollover_sisa: rolloverSisa,
    integritas: checkIntegrity(),
  };
}

function listNonZero(snapshot: PeriodSnapshot): string[] {
  const nz = snapshot.saldo_akhir.filter((a) => a.saldo !== 0);
  if (!nz.length) return ["  (semua akun Rp0)"];
  return nz.map((a) => `  ${a.akun}: ${rupiahSigned(a.saldo)}`);
}

export function previewMonthClose(ym: string): string {
  const per = periodOrThrow(ym);
  const lock = getPeriodLock(ym);
  if (lock) {
    return `Periode ${ym} (${per.label}) sudah ditutup pada ${lock.closed_at}. Buka dulu dengan \`buka ${ym}\` bila perlu revisi.`;
  }
  const s = buildPeriodSnapshot(ym);
  const checks = [
    `  ${s.duplikat === 0 ? "OK" : "!"} Duplikat: ${s.duplikat} grup`,
    `  ${s.berulang_tertunda === 0 ? "OK" : "!"} Berulang belum tercatat: ${s.berulang_tertunda} item`,
    `  ${s.rollover_count === 0 ? "OK" : "i"} Rollover anggaran: ${s.rollover_count} kategori, sisa ${rupiahSigned(s.rollover_sisa)}`,
    `  ${s.integritas.length === 0 ? "OK" : "!"} Integritas data: ${s.integritas.length ? s.integritas.join("; ") : "OK"}`,
  ];
  return [
    `Tutup buku ${ym} (${per.label}) — soft close`,
    "",
    `Transaksi: ${s.transaksi}`,
    `Masuk: ${rupiah(s.masuk)} · Keluar: ${rupiah(s.keluar)} · Selisih: ${rupiahSigned(s.net)}`,
    "Saldo akhir per akun:",
    ...listNonZero(s),
    `Total saldo: ${rupiahSigned(s.total_saldo)}`,
    `Skor kesehatan: ${s.skor == null ? "—" : `${s.skor}/100`} (${s.tier} · ${s.readiness})`,
    "",
    "Validasi:",
    ...checks,
    "",
    `Ketik \`tutup ${ym} konfirmasi\` untuk mengunci periode ini.`,
    "Setelah dikunci, catat/ubah/hapus transaksi bertanggal periode ini akan ditolak sampai `buka`.",
  ].join("\n");
}

export function confirmMonthClose(ym: string): { text: string; noUndo: true } {
  const per = periodOrThrow(ym);
  const lock = getPeriodLock(ym);
  if (lock) return { text: `Periode ${ym} sudah ditutup pada ${lock.closed_at}.`, noUndo: true };
  const snapshot = buildPeriodSnapshot(ym);
  const closedAt = new Date().toISOString();
  lockPeriods([{ period: ym, snapshot: { ...snapshot, closed_at: closedAt }, catatan: null }], closedAt);
  return {
    text:
      `Tutup buku ${ym} (${per.label}) berhasil. Periode terkunci (soft close).\n` +
      `Masuk ${rupiah(snapshot.masuk)} · Keluar ${rupiah(snapshot.keluar)} · Net ${rupiahSigned(snapshot.net)}\n` +
      `Total saldo ${rupiahSigned(snapshot.total_saldo)} · Skor ${snapshot.skor ?? "—"}.\n` +
      "Undo dikosongkan untuk menjaga integritas periode. Gunakan `buka " + ym + "` untuk revisi.",
    noUndo: true,
  };
}

export function previewYearClose(year: number, mode: "arsip" | "mulai-baru"): string {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return "Format tahun: YYYY, mis. `tutup 2026`.";
  }
  const existing = getAnnualSnapshot(year);
  const now = new Date();
  if (year > now.getFullYear()) {
    return `Tahun ${year} belum berjalan. Maksimal tahun ${now.getFullYear()}.`;
  }
  if (existing && existing.mode === "mulai-baru") {
    return `Tahun ${year} sudah ditutup mode mulai baru (roll-forward); transaksi lama sudah ada di backup.`;
  }
  const report = annualReport(year);
  const z = zakatRecap(year);
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const dup = findDuplicateGroups().filter((g) => g.tanggal >= yearStart && g.tanggal <= yearEnd).length;
  const pending = pendingRecurring(yearEnd).length;
  const selisih = accountBalancesAsOf(yearEnd).reduce((a, x) => a + (x.saldo ?? 0), 0) - saldoAsOf(yearEnd);
  const issues = checkIntegrity();
  const modeLabel = mode === "arsip" ? "ARSIP (transaksi tetap disimpan)" : "MULAI BARU / ROLL-FORWARD (transaksi tahun lama dibersihkan setelah backup)";
  const warnMonth = year === now.getFullYear() && now.getMonth() < 11 ? "\nCatatan: tahun berjalan belum selesai; tutup tahun sebaiknya setelah 31 Desember." : "";
  return [
    `Tutup tahun ${year} — ${modeLabel}`,
    existing ? `Catatan: snapshot tahun ${year} sudah ada; konfirmasi akan memperbarui snapshot & kunci bulanan.` : "",
    "",
    `Masuk ${rupiah(report.masuk)} · Rutin ${rupiah(report.masukRutin)} · THR/Bonus ${rupiah(report.windfall)} · Keluar ${rupiah(report.keluar)} · Net ${rupiahSigned(report.net)}`,
    `Saldo akhir 31 Des ${year}: ${rupiahSigned(saldoAsOf(yearEnd))} · Selisih cek saldo: ${rupiahSigned(selisih)}`,
    `Rekap zakat ${year}: Zakat ${rupiah(z.totalZakat)} · Sedekah ${rupiah(z.totalSedekah)} (${z.count} transaksi)`,
    "",
    "Checklist akhir tahun:",
    `  ${selisih === 0 ? "OK" : "!"} Selisih saldo: ${rupiahSigned(selisih)}`,
    `  ${issues.length === 0 ? "OK" : "!"} Integritas data: ${issues.length ? issues.join("; ") : "OK"}`,
    `  ${dup === 0 ? "OK" : "!"} Duplikat: ${dup} grup`,
    `  ${pending === 0 ? "OK" : "!"} Berulang belum tercatat: ${pending} item`,
    `  OK Backup JSON otomatis akan dibuat sebelum penguncian (file dikembalikan saat konfirmasi).`,
    "",
    mode === "mulai-baru"
      ? "Mode mulai baru: backup JSON wajib dibuat, ringkasan tahunan disimpan, saldo akhir dipindah menjadi dasar tahun berikutnya, lalu transaksi tahun ini dibersihkan."
      : "Mode arsip: semua bulan tahun ini dikunci, ringkasan tahunan disimpan, transaksi tetap ada untuk laporan perbandingan.",
    warnMonth,
    "",
    `Ketik \`${mode === "mulai-baru" ? `tutup ${year} arsip` : `tutup ${year}`} konfirmasi\` untuk melanjutkan.`,
  ]
    .filter((x) => x !== "")
    .join("\n");
}

export function confirmYearClose(
  year: number,
  mode: "arsip" | "mulai-baru"
): { text: string; file: { name: string; content: string }; autoSaveFile: true; noUndo: true } {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new Error("Format tahun: YYYY, mis. `tutup 2026`.");
  }
  const existing = getAnnualSnapshot(year);
  if (existing && existing.mode === "mulai-baru") {
    throw new Error(
      `Tahun ${year} sudah ditutup mode mulai baru (roll-forward); transaksi lama sudah ada di backup.`
    );
  }
  const yearEnd = `${year}-12-31`;
  const closedAt = new Date().toISOString();
  const stamp = closedAt.replace(/[:.]/g, "-").slice(0, 19);
  const backupName = `backup-sebelum-tutup-${year}-${stamp}.json`;
  const backup = exportJson();
  const report = annualReport(year);
  const z = zakatRecap(year);
  const periods = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  const monthSnapshots = periods.map((p) => ({ period: p, snapshot: { ...buildPeriodSnapshot(p), closed_at: closedAt }, catatan: `tutup tahun ${year}` }));
  const data: AnnualSnapshotData = {
    year,
    mode,
    report,
    zakat: { totalZakat: z.totalZakat, totalSedekah: z.totalSedekah, count: z.count },
    duplikat: findDuplicateGroups().filter((g) => g.tanggal >= `${year}-01-01` && g.tanggal <= yearEnd).length,
    berulang_tertunda: pendingRecurring(yearEnd).length,
    selisih_saldo:
      accountBalancesAsOf(yearEnd).reduce((a, x) => a + (x.saldo ?? 0), 0) - saldoAsOf(yearEnd),
    integritas: checkIntegrity(),
    periods,
  };
  saveAnnualSnapshot({ year, mode, snapshot: data, backupName, closedAt });
  lockPeriods(monthSnapshots, closedAt);
  let deleted = 0;
  if (mode === "mulai-baru") {
    deleted = rollForwardYear(year);
  }
  const modeNote =
    mode === "mulai-baru"
      ? `Mode mulai baru: ${deleted} transaksi ${year} dibersihkan; saldo akhir dipindah ke dasar tahun berikutnya. Backup tersedia: ${backupName}`
      : `Mode arsip: transaksi ${year} tetap tersimpan; semua bulan terkunci. Backup: ${backupName}`;
  return {
    text:
      `Tutup tahun ${year} berhasil.\n` +
      `Masuk ${rupiah(report.masuk)} · Keluar ${rupiah(report.keluar)} · Net ${rupiahSigned(report.net)}\n` +
      `Rekap zakat: Zakat ${rupiah(z.totalZakat)} · Sedekah ${rupiah(z.totalSedekah)} (${z.count} transaksi)\n` +
      `12 bulan (${year}-01 s.d. ${year}-12) dikunci. ${modeNote}\n` +
      "Undo dikosongkan. Backup otomatis disimpan; gunakan `buka " + `${year}-MM` + "` untuk revisi bulan tertentu.",
    file: { name: backupName, content: backup },
    autoSaveFile: true,
    noUndo: true,
  };
}

export function unlockMonth(ym: string): { text: string; noUndo: true } {
  const per = periodOrThrow(ym);
  const lock = getPeriodLock(ym);
  if (!lock) return { text: `Periode ${ym} (${per.label}) tidak terkunci.`, noUndo: true };
  unlockPeriod(ym);
  const annual = getAnnualSnapshot(Number(ym.slice(0, 4)));
  const warn =
    annual?.mode === "mulai-baru"
      ? `\nCatatan: tahun ${annual.year} ditutup mode mulai baru; transaksi lama sudah diarsipkan di backup, jadi membuka kunci hanya mengizinkan perubahan pada data yang tersisa.`
      : "";
  return {
    text: `Kunci periode ${ym} (${per.label}) dibuka. Revisi transaksi bulan ini diizinkan kembali.${warn}`,
    noUndo: true,
  };
}

export function listLocksSummary(): string {
  const locks = listPeriodLocks();
  const annuals = listAnnualSnapshots();
  if (!locks.length && !annuals.length) return "Belum ada periode atau tahun yang ditutup.";
  const lines = ["Periode terkunci:"];
  if (locks.length) for (const l of locks) lines.push(`  ${l.period} · ${l.status} · ${l.closed_at}`);
  else lines.push("  -");
  if (annuals.length) {
    lines.push("", "Arsip tahunan:");
    for (const a of annuals) lines.push(`  ${a.year} · ${a.mode} · ${a.closed_at}${a.backup_name ? ` · ${a.backup_name}` : ""}`);
  }
  return lines.join("\n");
}
