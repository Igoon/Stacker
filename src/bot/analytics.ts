// bot/analytics.ts — kalkulasi anggaran, alokasi 50/30/20, skor kesehatan, & data dashboard.
import {
  accountBalances,
  debtTotals,
  getBudget,
  getGoalByName,
  getAnnualSnapshot,
  getSetting,
  isHonorReturnCategory,
  listAccounts,
  listAll,
  listBudgets,
  listCategories,
  listGoals,
  listRange,
  ringkasRange,
  rupiah,
  saldo,
  searchTx,
  type Budget,
  type Tx,
} from "../db";
import { isoLocal, lastMonths, parsePeriod, previousMonthPeriod, previousPeriod, type Period } from "../dates";
import { buildDonutSvg, buildTrendSvg } from "../chart";

export function budgetWindow(b: Budget): Period | null {
  return b.periode === "mingguan" ? parsePeriod("minggu ini") : parsePeriod("");
}

export function spentIn(kategori: string, per: Period): number {
  const k = kategori.toLowerCase();
  return ringkasRange(per.from, per.to)
    .filter((r) => r.tipe === "keluar" && r.kategori.toLowerCase() === k)
    .reduce((a, b) => a + b.total, 0);
}

// Carry = sisa periode lalu (bisa negatif). Hanya dipakai bila rollover aktif.
export function budgetCarry(b: Budget, per?: Period | null): number {
  if (!b.rollover) return 0;
  const cur = per && b.periode !== "mingguan" ? per : budgetWindow(b);
  if (!cur) return 0;
  const prev = b.periode === "mingguan" ? previousPeriod(cur) : previousMonthPeriod(cur);
  return b.jumlah - spentIn(b.kategori, prev);
}

export function budgetEffective(b: Budget): number {
  return Math.max(0, b.jumlah + budgetCarry(b));
}

export interface BudgetRow {
  kategori: string;
  jumlah: number;
  periode: string;
  rollover: boolean;
  spent: number;
  effective: number;
  carry: number;
  pct: number;
}

// Data anggaran terstruktur untuk UI (dipakai worker).
export function budgetOverview(per?: Period | null): BudgetRow[] {
  return listBudgets()
    .map((b) => {
      const w = per && b.periode !== "mingguan" ? per : budgetWindow(b);
      const spent = w ? spentIn(b.kategori, w) : 0;
      const carry = budgetCarry(b, per);
      const effective = Math.max(0, b.jumlah + carry);
      const pct = effective > 0 ? Math.round((spent / effective) * 100) : 0;
      return {
        kategori: b.kategori,
        jumlah: b.jumlah,
        periode: b.periode,
        rollover: !!b.rollover,
        spent,
        effective,
        carry,
        pct,
      };
    })
    .sort((a, b) => a.kategori.localeCompare(b.kategori));
}

// Ringkasan dashboard (bulan berjalan) untuk UI.
const ALLOC_NEEDS = new Set([
  "makanan", "transportasi", "transport", "tagihan", "kesehatan",
  "pendidikan", "rumah", "tempat tinggal", "asuransi", "kebutuhan",
]);
const ALLOC_SAVINGS = new Set([
  "tabungan", "investasi", "dana darurat", "sedekah", "donasi", "zakat", "infak", "infaq", "shadaqah",
  "saving", "savings",
]);

const WINDFALL_WORDS = new Set(["thr", "bonus", "insentif"]);

// Bulan selesai dianggap layak untuk Data Matang hanya jika sampel pengeluaran
// hidupnya cukup (bukan sekadar 1 transaksi kecil yang menggelembungkan skor).
export const MIN_COMPLETE_MONTH_TX = 5;
export const MIN_COMPLETE_MONTH_DAYS = 3;

function livingMonthStats(
  per: Period,
  groupMap = buildGroupMap()
): { total: number; count: number; days: number; ok: boolean } {
  const rows = listRange(per.from, per.to).filter(
    (t) =>
      !t.transfer_id &&
      t.tipe === "keluar" &&
      catGroup(t.kategori, groupMap) !== "savings"
  );
  const total = rows.reduce((a, t) => a + t.jumlah, 0);
  const days = new Set(rows.map((t) => t.tanggal.slice(0, 10)).filter(Boolean)).size;
  return {
    total,
    count: rows.length,
    days,
    ok:
      rows.length >= MIN_COMPLETE_MONTH_TX &&
      days >= MIN_COMPLETE_MONTH_DAYS &&
      total > 0,
  };
}

// THR/bonus = pemasukan sekali waktu; dipisahkan dari rata-rata pemasukan rutin.
export function isWindfallCategory(nama: string): boolean {
  const n = nama.toLowerCase().trim();
  if (/(^|[^a-z0-9])(thr|bonus|insentif)([^a-z0-9]|$)/.test(n)) return true;
  if (n === "gaji") return false;
  const cat = listCategories().find((c) => c.nama.toLowerCase().trim() === n);
  return !!cat && cat.keywords.some((k) => WINDFALL_WORDS.has(k.toLowerCase().trim()));
}

export interface Alloc {
  income: number;
  windfall: number;
  routineIncome: number;
  baseIncome: number;
  usingWindfallBase: boolean;
  needs: number;
  wants: number;
  savings: number;
  unallocated: number;
  targetNeeds: number;
  targetWants: number;
  targetSavings: number;
}

function buildGroupMap(): Map<string, "needs" | "wants" | "savings"> {
  const map = new Map<string, "needs" | "wants" | "savings">();
  for (const c of listCategories()) {
    if (c.kelompok === "kebutuhan") map.set(c.nama.toLowerCase().trim(), "needs");
    else if (c.kelompok === "keinginan") map.set(c.nama.toLowerCase().trim(), "wants");
    else if (c.kelompok === "tabungan") map.set(c.nama.toLowerCase().trim(), "savings");
  }
  return map;
}

// Klasifikasi kategori ke kelompok 50/30/20: prioritaskan kolom `kelompok` di DB,
// lalu fallback ke heuristik nama kategori umum bila belum diatur.
function catGroup(
  nama: string,
  groupMap?: Map<string, "needs" | "wants" | "savings">
): "needs" | "wants" | "savings" {
  const n = nama.toLowerCase().trim();
  const explicit = groupMap?.get(n);
  if (explicit) return explicit;
  if (ALLOC_SAVINGS.has(n)) return "savings";
  if (ALLOC_NEEDS.has(n)) return "needs";
  return "wants";
}

// Dana darurat = dana yang disisihkan (goal) dibanding rata-rata pengeluaran
// hidup 3 bulan selesai terakhir. Transfer & kategori tabungan tidak dihitung.
export interface EmergencyFund {
  active: boolean;
  goalId: number | null;
  name: string;
  terkumpul: number;
  target: number;
  months: number;
  avgMonthly: number;
  coverage: number | null;
  sampleMonths: number;
  hasData: boolean;
}

export function emergencyFund(): EmergencyFund {
  const groupMap = buildGroupMap();
  const living = lastMonths(4)
    .slice(0, 3)
    .map((p) => livingMonthStats(p, groupMap))
    .filter((s) => s.ok)
    .map((s) => s.total);
  const avgMonthly = living.length ? living.reduce((a, b) => a + b, 0) / living.length : 0;
  const months = Math.min(
    24,
    Math.max(1, Math.round(Number(getSetting("emergency_months") ?? 6) || 6))
  );
  const idRaw = Number(getSetting("emergency_goal_id") ?? "");
  let goal =
    Number.isInteger(idRaw) && idRaw > 0
      ? listGoals().find((g) => g.id === idRaw)
      : undefined;
  if (!goal) goal = getGoalByName("Dana Darurat");
  const terkumpul = goal?.terkumpul ?? 0;
  return {
    active: !!goal,
    goalId: goal?.id ?? null,
    name: goal?.nama ?? "Dana Darurat",
    terkumpul,
    target: goal?.target ?? (avgMonthly > 0 ? Math.round(avgMonthly * months) : 0),
    months,
    avgMonthly,
    coverage: goal && avgMonthly > 0 ? terkumpul / avgMonthly : null,
    sampleMonths: living.length,
    hasData: avgMonthly > 0,
  };
}

// Panduan 50/30/20 dari pemasukan bulan berjalan (transfer dikecualikan).
// `savings` = tabungan/investasi yang benar-benar tercatat; `unallocated` = sisa pemasukan.
export function computeAlloc(periodArg = ""): Alloc {
  const per = parsePeriod(periodArg) ?? parsePeriod("");
  const rows = per ? ringkasRange(per.from, per.to) : [];
  const groupMap = buildGroupMap();
  const income = rows.filter((r) => r.tipe === "masuk").reduce((a, b) => a + b.total, 0);
  // THR/bonus bukan dasar alokasi rutin; bila hanya ada windfall, pakai total.
  const windfall = rows
    .filter((r) => r.tipe === "masuk" && isWindfallCategory(r.kategori))
    .reduce((a, b) => a + b.total, 0);
  const routineIncome = Math.max(0, income - windfall);
  const baseIncome = routineIncome > 0 ? routineIncome : income;
  const usingWindfallBase = routineIncome <= 0 && income > 0;
  let needs = 0;
  let wants = 0;
  let savings = 0;
  for (const r of rows) {
    if (r.tipe !== "keluar") continue;
    const g = catGroup(r.kategori, groupMap);
    if (g === "needs") needs += r.total;
    else if (g === "savings") savings += r.total;
    else wants += r.total;
  }
  const unallocated = baseIncome - needs - wants - savings;
  return {
    income,
    windfall,
    routineIncome,
    baseIncome,
    usingWindfallBase,
    needs,
    wants,
    savings,
    unallocated,
    targetNeeds: Math.round(baseIncome * 0.5),
    targetWants: Math.round(baseIncome * 0.3),
    targetSavings: Math.round(baseIncome * 0.2),
  };
}

export type HealthReadiness = "empty" | "early" | "mature";
export type HealthAction = "budget" | "goal" | "record" | "pay" | "";

export interface HealthFactor {
  key: string;
  label: string;
  score: number;
  weight: number;
  effectiveWeight: number;
  active: boolean;
  status: string;
  detail: string;
  action?: HealthAction;
}
export interface HealthChecklistItem {
  label: string;
  done: boolean;
  hint?: string;
}
export interface Health {
  score: number | null;
  tier: string;
  badge: string;
  readiness: HealthReadiness;
  readinessLabel: string;
  period: string;
  factors: HealthFactor[];
  tip: string;
  tipAction: HealthAction;
  summary: string;
  checklist: HealthChecklistItem[];
  totalTx: number;
  completedLivingMonths: number;
  activeWeight: number;
  confidence: number;
}

export function healthReadiness(
  totalTx: number,
  activeMonths: number,
  completedLivingMonths: number,
  hasAccounts: boolean,
  hasCategories: boolean
): HealthReadiness {
  if (totalTx < 3 || !hasAccounts || !hasCategories) return "empty";
  // Data Matang butuh volume minimum + bulan selesai yang sampelnya memadai.
  if (completedLivingMonths >= 1 && totalTx >= 15) return "mature";
  return "early";
}

// Skor kesehatan finansial 0-100 (rule-based, lokal, tanpa AI).
// Komponen tanpa data tidak dinilai (bobot 0) dan bobotnya dialihkan ke
// komponen aktif: skor = sum(w*s) / sum(w).
export function computeHealth(periodArg = ""): Health {
  const per = parsePeriod(periodArg) ?? parsePeriod("");
  const rows = per ? ringkasRange(per.from, per.to) : [];
  const groupMap = buildGroupMap();
  const income = rows.filter((r) => r.tipe === "masuk").reduce((a, b) => a + b.total, 0);
  // Pengeluaran hidup: kecualikan kategori tabungan/investasi agar menabung tidak menurunkan skor.
  const livingExpenses = rows
    .filter((r) => r.tipe === "keluar" && catGroup(r.kategori, groupMap) !== "savings")
    .reduce((a, b) => a + b.total, 0);
  // THR/bonus tidak dipakai sebagai dasar arus kas rutin; bila tidak ada
  // pemasukan rutin sama sekali, pakai total (dengan catatan di detail).
  const windfall = rows
    .filter((r) => r.tipe === "masuk" && isWindfallCategory(r.kategori))
    .reduce((a, b) => a + b.total, 0);
  const routineIncome = Math.max(0, income - windfall);
  const cashflowBase = routineIncome > 0 ? routineIncome : income;
  const usesWindfallBase = routineIncome <= 0 && windfall > 0;
  const flowBaseName = usesWindfallBase
    ? "pemasukan total (termasuk THR/bonus)"
    : "pemasukan rutin";
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const cur = parsePeriod("");

  const allTx = listAll();
  const totalTx = allTx.length;
  const activeMonths = new Set(
    allTx.map((t) => (t.tanggal ?? "").slice(0, 7)).filter(Boolean)
  ).size;
  // Bulan selesai = tiga bulan sebelum bulan berjalan (bukan bulan berjalan),
  // dan hanya bulan dengan sampel pengeluaran hidup memadai.
  const completedLivingMonths = lastMonths(4)
    .slice(0, 3)
    .filter((p) => livingMonthStats(p, groupMap).ok).length;
  const accounts = listAccounts();
  const categories = listCategories();
  const hasAccounts = accounts.length > 0;
  const hasCategories = categories.length > 0;
  const readiness = healthReadiness(
    totalTx,
    activeMonths,
    completedLivingMonths,
    hasAccounts,
    hasCategories
  );
  const readinessLabel =
    readiness === "empty" ? "Belum Cukup Data" : readiness === "early" ? "Data Awal" : "Data Matang";
  const confidence = readiness === "early" ? 0.5 : 1;
  const adjust = (s: number) => clamp(50 + (s - 50) * confidence);
  const goals = listGoals();

  // 1) Arus kas bersih (35%). Dasar = pemasukan rutin (tanpa THR/bonus).
  const cashflowActive = cashflowBase > 0 || livingExpenses > 0;
  const net = cashflowBase - livingExpenses;
  const rate = cashflowBase > 0 ? net / cashflowBase : 0;
  const ratePct = Math.round(Math.abs(rate) * 100);
  const cashflowScore = !cashflowActive
    ? 0
    : cashflowBase > 0
      ? clamp((rate / 0.3) * 100)
      : 0;
  const flowWord =
    cashflowBase > 0 ? (rate > 0 ? "Surplus" : rate < 0 ? "Defisit" : "Impas") : "Tanpa pemasukan";
  const cashflowStatus = !cashflowActive
    ? "Belum ada aktivitas"
    : flowWord === "Tanpa pemasukan"
      ? flowWord
      : `${flowWord} ${ratePct}%`;
  const cashflowDetail = !cashflowActive
    ? "Belum ada pemasukan/pengeluaran di periode ini."
    : cashflowBase > 0
      ? `net ${net < 0 ? "-" : ""}${rupiah(Math.abs(net))} (${
          rate === 0 ? "impas" : `${ratePct}% ${flowWord.toLowerCase()} dari ${flowBaseName}`
        })` +
        (!usesWindfallBase && windfall > 0
          ? ` · THR/bonus ${rupiah(windfall)} di luar skor`
          : "")
      : `pengeluaran ${rupiah(livingExpenses)} tanpa pemasukan`;

  // 2) Kepatuhan anggaran (25%). Tanpa anggaran aktif, komponen tidak dinilai.
  const allBudgets = budgetOverview(per);
  const budgets =
    per && cur && per.from !== cur.from
      ? allBudgets.filter((b) => b.periode !== "mingguan")
      : allBudgets;
  const budgetActive = budgets.length > 0;
  const inBudget = budgets.filter((b) => b.pct <= 100).length;
  const budgetScore = budgetActive ? clamp((inBudget / budgets.length) * 100) : 0;
  const budgetStatus = budgetActive ? `${inBudget}/${budgets.length} dalam batas` : "Belum diatur";
  const budgetDetail = budgetActive
    ? `${inBudget}/${budgets.length} kategori dalam batas`
    : "Belum ada anggaran aktif; komponen ini tidak dinilai.";

  // 3) Beban utang/piutang (20%). Hanya dinilai jika ada utang tercatat;
  // "tidak ada utang" bukan bukti sehat dan tidak boleh memberi 100 otomatis.
  const { utang, piutang } = debtTotals();
  const debtActive = utang > 0;
  const dti = debtActive ? (income > 0 ? utang / income : 1) : 0;
  const debtScore = debtActive ? clamp((1 - dti) * 100) : 0;
  const dtiPct = Math.round(dti * 100);
  const debtStatus = debtActive
    ? income > 0
      ? `Utang ${dtiPct}% pemasukan`
      : "Ada utang"
    : "Tanpa utang";
  const debtDetail = debtActive
    ? `utang ${rupiah(utang)}${income > 0 ? ` (${dtiPct}% pemasukan)` : " tanpa pemasukan bulan ini"}${
        piutang > 0 ? ` · piutang ${rupiah(piutang)}` : ""
      }`
    : `tidak ada utang tercatat; komponen ini tidak dinilai (bukan bukti sehat)${
        piutang > 0 ? ` · piutang ${rupiah(piutang)}` : ""
      }`;

  // 4) Cadangan & target (20%). Sumber angka sama dengan perintah `darurat`:
  // emergencyFund().coverage (dana terkumpul / rata-rata 3 bulan selesai).
  const em = emergencyFund();
  const emCoverage = em.coverage;
  const emUsable = em.active && em.hasData && emCoverage != null;
  const otherGoals = goals.filter((g) => g.id !== em.goalId);
  const goalTargets = otherGoals.filter((g) => g.target > 0);
  const goalProgress = goalTargets.length
    ? clamp(
        (goalTargets.reduce((a, g) => a + Math.min(1, g.terkumpul / g.target), 0) /
          goalTargets.length) *
          100
      )
    : 0;
  const bufferParts: number[] = [];
  const bufferDetails: string[] = [];
  if (emUsable && emCoverage != null) {
    bufferParts.push(clamp((emCoverage / 3) * 100));
    bufferDetails.push(
      `dana darurat ${emCoverage.toFixed(1).replace(".", ",")}× biaya dari target ${em.months} bulan`
    );
  } else if (em.active) {
    bufferDetails.push("dana darurat belum bisa dihitung (butuh 1 bulan pengeluaran selesai)");
  }
  if (goalTargets.length > 0) {
    bufferParts.push(goalProgress);
    bufferDetails.push(`${goalTargets.length} target rata-rata ${goalProgress}%`);
  }
  const bufferActive = bufferParts.length > 0;
  let bufferScore = 0;
  let bufferStatus = "Belum diatur";
  let bufferDetail = "Belum ada dana darurat/target aktif; komponen ini tidak dinilai.";
  if (bufferActive) {
    bufferScore = clamp(bufferParts.reduce((a, b) => a + b, 0) / bufferParts.length);
    bufferDetail = bufferDetails.join(" · ");
    bufferStatus =
      emUsable && emCoverage != null
        ? `Cakupan ${emCoverage.toFixed(1).replace(".", ",")} bln`
        : `Target ${goalProgress}%`;
  } else if (em.active) {
    bufferStatus = "Butuh data bulan selesai";
    bufferDetail =
      "Modul dana darurat belum bisa dihitung (butuh 1 bulan pengeluaran selesai); komponen ini tidak dinilai.";
  }

  const rawFactors: HealthFactor[] = [
    {
      key: "cashflow",
      label: "Arus kas bersih",
      score: cashflowActive ? adjust(cashflowScore) : 0,
      weight: cashflowActive ? 35 : 0,
      effectiveWeight: 0,
      active: cashflowActive,
      status: cashflowStatus,
      detail: cashflowDetail,
      action: "record",
    },
    {
      key: "budget",
      label: "Kepatuhan anggaran",
      score: budgetActive ? adjust(budgetScore) : 0,
      weight: budgetActive ? 25 : 0,
      effectiveWeight: 0,
      active: budgetActive,
      status: budgetStatus,
      detail: budgetDetail,
      action: "budget",
    },
    {
      key: "debt",
      label: "Utang & piutang",
      score: debtActive ? adjust(debtScore) : 0,
      weight: debtActive ? 20 : 0,
      effectiveWeight: 0,
      active: debtActive,
      status: debtStatus,
      detail: debtDetail,
      action: debtActive ? "pay" : "",
    },
    {
      key: "buffer",
      label: "Cadangan & target",
      score: bufferActive ? adjust(bufferScore) : 0,
      weight: bufferActive ? 20 : 0,
      effectiveWeight: 0,
      active: bufferActive,
      status: bufferStatus,
      detail: bufferDetail,
      action: "goal",
    },
  ];
  const activeWeight = rawFactors.reduce((a, f) => a + f.weight, 0);
  const factors: HealthFactor[] = rawFactors.map((f) => ({
    ...f,
    effectiveWeight:
      activeWeight > 0 ? Math.round((f.weight / activeWeight) * 1000) / 10 : 0,
  }));
  const weighted =
    activeWeight > 0
      ? Math.round(factors.reduce((a, f) => a + f.score * f.weight, 0) / activeWeight)
      : 0;
  const score = readiness === "empty" ? null : weighted;
  const tier =
    score == null
      ? "Menunggu Data"
      : score >= 80
        ? "Sangat Sehat"
        : score >= 60
          ? "Sehat"
          : score >= 40
            ? "Perlu Perhatian"
            : "Waspada";

  const worstBudget = [...budgets].sort((a, b) => b.pct - a.pct)[0];
  let summary: string;
  if (readiness === "empty") {
    summary =
      totalTx === 0
        ? "Belum ada transaksi. Catat minimal 3 transaksi untuk mulai menilai."
        : `Baru ${totalTx} transaksi. Catat minimal 3 transaksi untuk mulai menilai.`;
  } else if (worstBudget && worstBudget.pct >= 80) {
    const aman = cashflowActive && cashflowScore >= 60;
    summary = `${aman ? "Pemasukan aman, tapi " : ""}kategori ${worstBudget.kategori} sudah ${worstBudget.pct}% dari anggaran.`;
  } else if (!cashflowActive) {
    summary = "Belum ada aktivitas bulan ini; komponen kosong tidak dinilai.";
  } else if (cashflowScore < 60) {
    summary =
      cashflowBase <= 0
        ? "Ada pengeluaran tanpa pemasukan bulan ini."
        : net < 0
          ? `Pengeluaran melebihi pemasukan (${ratePct}%).`
          : `Arus kas masih tipis (surplus ${ratePct}% dari pemasukan rutin).`;
  } else if (debtActive && debtScore < 60) {
    summary =
      utang > 0 && income <= 0
        ? "Ada utang tanpa pemasukan bulan ini."
        : `Utang setara ${dtiPct}% pemasukan bulan ini.`;
  } else if (bufferActive && bufferScore < 60) {
    summary =
      emUsable && emCoverage != null
        ? `Dana darurat baru mencakup ${emCoverage.toFixed(1).replace(".", ",")} bulan biaya.`
        : !em.active
          ? `Progres target rata-rata baru ${goalProgress}%.`
          : "Cadangan/target masih di bawah 60%.";
  } else if (!bufferActive) {
    if (em.active) {
      summary =
        cashflowScore >= 60
          ? "Arus kas aman; cakupan dana darurat belum bisa dihitung (butuh 1 bulan pengeluaran selesai)."
          : "Cakupan dana darurat belum bisa dihitung; lengkapi data pengeluaran bulan selesai.";
    } else {
      summary =
        cashflowScore >= 60
          ? "Arus kas aman; dana darurat/target belum diatur."
          : "Atur dana darurat atau target agar cadangan terukur.";
    }
  } else {
    summary = "Arus kas positif dan kewajiban terkendali.";
  }

  let tip = "Pertahankan arus kas positif dan kewajiban terkendali.";
  let tipAction: HealthAction = "";
  const worstActive = [...factors]
    .filter((f) => f.active)
    .sort((a, b) => b.weight * (100 - b.score) - a.weight * (100 - a.score))[0];
  if (readiness === "empty") {
    if (totalTx < 3) {
      tip = totalTx === 0 ? "Catat transaksi pertama" : `Catat ${3 - totalTx} transaksi lagi`;
      tipAction = "record";
    } else if (!hasAccounts) {
      tip = "Tambah akun terlebih dahulu";
    } else if (!hasCategories) {
      tip = "Tambah kategori terlebih dahulu";
    } else {
      tip = "Atur anggaran atau target";
      tipAction = "budget";
    }
  } else if (worstBudget && worstBudget.pct >= 80) {
    tip = `Tinjau kategori ${worstBudget.kategori} (${worstBudget.pct}%)`;
    tipAction = "budget";
  } else if (worstActive && worstActive.score < 60) {
    if (worstActive.key === "cashflow") {
      tip = "Tambah pemasukan atau tekan pengeluaran (target surplus ≥30%)";
      tipAction = "record";
    } else if (worstActive.key === "debt") {
      tip = "Kurangi atau lunasi utang untuk menurunkan beban";
      tipAction = "pay";
    } else if (worstActive.key === "buffer") {
      tip = emUsable
        ? "Lengkapi dana darurat hingga 3× biaya bulanan"
        : "Atur target dana darurat 3 bulan";
      tipAction = "goal";
    } else {
      tip = "Jaga kategori tetap di bawah batas anggaran";
      tipAction = "budget";
    }
  } else if (!bufferActive) {
    if (em.active) {
      tip = "Catat pengeluaran hingga 1 bulan selesai agar cakupan dana darurat terhitung";
      tipAction = "record";
    } else {
      tip = "Atur target dana darurat 3 bulan";
      tipAction = "goal";
    }
  } else if (!budgetActive) {
    tip = "Atur anggaran kategori utama";
    tipAction = "budget";
  } else if (!cashflowActive) {
    tip = "Catat pemasukan/pengeluaran bulan ini";
    tipAction = "record";
  } else if (worstActive) {
    const generic: Record<string, string> = {
      cashflow: "Pertahankan surplus bulanan minimal 30% dari pemasukan.",
      budget: "Jaga kategori tetap di bawah batas anggaran.",
      debt: "Pertahankan utang tetap terkendali.",
      buffer: "Pertahankan dana darurat minimal 3× biaya bulanan.",
    };
    tip = generic[worstActive.key] ?? tip;
  }

  const checklist: HealthChecklistItem[] = [
    { label: "Tambah akun", done: hasAccounts },
    { label: "Catat ≥ 3 transaksi", done: totalTx >= 3, hint: `${Math.min(totalTx, 3)}/3` },
    {
      label: "Atur anggaran/target",
      done: budgets.length > 0 || goals.length > 0,
    },
    {
      label: "Selesaikan 1 bulan pengeluaran",
      done: completedLivingMonths >= 1,
      hint: `min ${MIN_COMPLETE_MONTH_TX} tx/${MIN_COMPLETE_MONTH_DAYS} hari`,
    },
    {
      label: "Catat ≥ 15 transaksi atau 2 bulan",
      done: totalTx >= 15 || activeMonths >= 2,
      hint: `${totalTx} tx · ${activeMonths} bln`,
    },
  ];

  return {
    score,
    tier,
    badge: readinessLabel,
    readiness,
    readinessLabel,
    period: per?.label ?? "bulan ini",
    factors,
    tip,
    tipAction,
    summary,
    checklist,
    totalTx,
    completedLivingMonths,
    activeWeight,
    confidence,
  };
}

export interface ZakatMonthRow {
  month: number;
  label: string;
  zakat: number;
  sedekah: number;
  count: number;
}
export interface ZakatRecap {
  year: number;
  totalZakat: number;
  totalSedekah: number;
  total: number;
  count: number;
  zakatCount: number;
  sedekahCount: number;
  months: ZakatMonthRow[];
  byCategory: { kategori: string; total: number; count: number }[];
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const SEDEKAH_WORDS = new Set(["sedekah", "donasi", "infak", "infaq", "shadaqah"]);

function givingRole(nama: string): "zakat" | "sedekah" | null {
  const n = nama.toLowerCase().trim();
  if (n.includes("zakat")) return "zakat";
  if ([...SEDEKAH_WORDS].some((w) => n.includes(w))) return "sedekah";
  const cat = listCategories().find((c) => c.nama.toLowerCase().trim() === n);
  const kws = (cat?.keywords ?? []).map((k) => k.toLowerCase().trim());
  if (kws.some((k) => k === "zakat" || k === "fitrah" || k === "zakat penghasilan")) return "zakat";
  if (kws.some((k) => SEDEKAH_WORDS.has(k))) return "sedekah";
  return null;
}

// Rekap zakat & sedekah yang benar-benar dibayarkan (transaksi keluar) dalam setahun.
export function zakatRecap(year: number): ZakatRecap {
  const y = Math.trunc(Number(year)) || new Date().getFullYear();
  const prefix = `${String(y).padStart(4, "0")}-`;
  const months: ZakatMonthRow[] = MONTH_SHORT.map((label, i) => ({
    month: i + 1,
    label,
    zakat: 0,
    sedekah: 0,
    count: 0,
  }));
  const catMap = new Map<string, { kategori: string; total: number; count: number }>();
  let totalZakat = 0;
  let totalSedekah = 0;
  let zakatCount = 0;
  let sedekahCount = 0;
  let count = 0;
  for (const t of listAll()) {
    if (t.transfer_id || t.tipe !== "keluar") continue;
    if (!t.tanggal.startsWith(prefix)) continue;
    const role = givingRole(t.kategori);
    if (!role) continue;
    const m = Number(t.tanggal.slice(5, 7));
    const row = months[m - 1];
    if (!row) continue;
    row.count += 1;
    count += 1;
    const key = t.kategori.toLowerCase().trim();
    const entry = catMap.get(key) ?? { kategori: t.kategori, total: 0, count: 0 };
    entry.total += t.jumlah;
    entry.count += 1;
    catMap.set(key, entry);
    if (role === "zakat") {
      row.zakat += t.jumlah;
      totalZakat += t.jumlah;
      zakatCount += 1;
    } else {
      row.sedekah += t.jumlah;
      totalSedekah += t.jumlah;
      sedekahCount += 1;
    }
  }
  return {
    year: y,
    totalZakat,
    totalSedekah,
    total: totalZakat + totalSedekah,
    count,
    zakatCount,
    sedekahCount,
    months,
    byCategory: [...catMap.values()].sort((a, b) => b.total - a.total),
  };
}

export function zakatCalc(base: number): { base: number; amount: number; rate: number } {
  const b = Math.max(0, Math.round(Number(base) || 0));
  return { base: b, amount: Math.round(b * 0.025), rate: 2.5 };
}

export interface DailySpendingDay {
  date: string;
  total: number;
  count: number;
  topKategori: string;
  topTotal: number;
}

// Pengeluaran hidup harian: keluar, tanpa transfer, tanpa kelompok Masa Depan
// (tabungan/investasi/zakat/sedekah/donasi). Dipakai dashboard & heatmap tahunan.
function collectDailyLiving(from: string, to: string): DailySpendingDay[] {
  const groupMap = buildGroupMap();
  const dailyMap = new Map<
    string,
    { total: number; count: number; cats: Map<string, number> }
  >();
  for (const t of listRange(from, to)) {
    if (t.transfer_id || t.tipe !== "keluar" || isHonorReturnCategory(t.kategori)) continue;
    if (catGroup(t.kategori, groupMap) === "savings") continue;
    const day = t.tanggal.slice(0, 10);
    if (!day) continue;
    const entry = dailyMap.get(day) ?? { total: 0, count: 0, cats: new Map<string, number>() };
    entry.total += t.jumlah;
    entry.count += 1;
    entry.cats.set(t.kategori, (entry.cats.get(t.kategori) ?? 0) + t.jumlah);
    dailyMap.set(day, entry);
  }
  return [...dailyMap.entries()]
    .map(([date, e]) => {
      const topCat = [...e.cats.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      return {
        date,
        total: e.total,
        count: e.count,
        topKategori: topCat?.[0] ?? "",
        topTotal: topCat?.[1] ?? 0,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface HeatmapYear {
  year: number;
  total: number;
  activeDays: number;
  avgActive: number;
  highest: DailySpendingDay | null;
  topDays: DailySpendingDay[];
  daily: DailySpendingDay[];
}

export function heatmapYear(yearArg?: number): HeatmapYear {
  const now = new Date();
  const year =
    typeof yearArg === "number" && Number.isInteger(yearArg) && yearArg >= 2000 && yearArg <= 2100
      ? yearArg
      : now.getFullYear();
  const daily = collectDailyLiving(`${year}-01-01`, `${year}-12-31`);
  const total = daily.reduce((a, d) => a + d.total, 0);
  const activeDays = daily.length;
  const topDays = [...daily]
    .sort((a, b) => b.total - a.total || a.date.localeCompare(b.date))
    .slice(0, 3);
  return {
    year,
    total,
    activeDays,
    avgActive: activeDays > 0 ? total / activeDays : 0,
    highest: topDays[0] ?? null,
    topDays,
    daily,
  };
}

export function dashboardData(periodArg = ""): {
  ym: string;
  label: string;
  masuk: number;
  keluar: number;
  net: number;
  totalSaldo: number;
  netWorth: number;
  utang: number;
  piutang: number;
  projNet: number;
  avg3Net: number;
  windfall: number;
  masukRutin: number;
  dailySpending: DailySpendingDay[];
  top: { kategori: string; total: number }[];
  accounts: { nama: string; saldo: number }[];
  today: { keluar: number; masuk: number; count: number };
  trend: { label: string; masuk: number; keluar: number }[];
  svg: string;
  trendSvg: string;
  alloc: Alloc;
  health: Health;
  emergency: EmergencyFund;
} {
  const per = parsePeriod(periodArg) ?? parsePeriod("");
  const ym = per?.from.slice(0, 7) ?? isoLocal().slice(0, 7);
  const label = per?.label ?? "bulan ini";
  const rows = per ? ringkasRange(per.from, per.to) : [];
  const keluarCats = rows
    .filter((r) => r.tipe === "keluar")
    .map((r) => ({ kategori: r.kategori, total: r.total }));
  const masukCats = rows
    .filter((r) => r.tipe === "masuk")
    .map((r) => ({ kategori: r.kategori, total: r.total }));
  const masuk = masukCats.reduce((a, c) => a + c.total, 0);
  const keluar = keluarCats.reduce((a, c) => a + c.total, 0);
  const windfall = masukCats
    .filter((c) => isWindfallCategory(c.kategori))
    .reduce((a, c) => a + c.total, 0);
  const masukRutin = masuk - windfall;
  const top = [...keluarCats].sort((a, b) => b.total - a.total).slice(0, 5);
  const svg = keluarCats.length ? buildDonutSvg(keluarCats, { maxCats: 5, centerLabel: "keluar" }) : "";
  // Pengeluaran hidup harian untuk kalender heatmap (lihat collectDailyLiving).
  const dailySpending = per ? collectDailyLiving(per.from, per.to) : [];
  const accounts = accountBalances()
    .filter((a) => (a.saldo ?? 0) !== 0)
    .map((a) => ({ nama: a.nama, saldo: a.saldo ?? 0 }));
  const tFrom = parsePeriod("hari ini")?.from ?? "";
  const txsToday = tFrom
    ? searchTx("", { from: tFrom, to: tFrom, limit: 500 }).filter((t) => !t.transfer_id)
    : [];
  const todayKontra = txsToday
    .filter((t) => isHonorReturnCategory(t.kategori))
    .reduce((a, t) => a + t.jumlah, 0);
  const today = {
    keluar: txsToday
      .filter((t) => t.tipe === "keluar" && !isHonorReturnCategory(t.kategori))
      .reduce((a, t) => a + t.jumlah, 0),
    masuk:
      txsToday.filter((t) => t.tipe === "masuk").reduce((a, t) => a + t.jumlah, 0) - todayKontra,
    count: txsToday.length,
  };

  // Net worth = aset (saldo akun + piutang) − utang.
  const { utang, piutang } = debtTotals();
  const totalSaldo = saldo();
  const netWorth = totalSaldo + piutang - utang;

  // Tren 6 bulan + rata-rata net 3 bulan.
  const monthNet = (p: Period): { label: string; masuk: number; keluar: number } => {
    const rr = ringkasRange(p.from, p.to);
    return {
      label: p.label.slice(0, 3),
      masuk: rr.filter((x) => x.tipe === "masuk").reduce((a, b) => a + b.total, 0),
      keluar: rr.filter((x) => x.tipe === "keluar").reduce((a, b) => a + b.total, 0),
    };
  };
  const trend = lastMonths(6).map(monthNet);
  const trendSvg = trend.length ? buildTrendSvg(trend) : "";
  // Rata-rata net rutin 3 bulan selesai: THR/bonus tidak dihitung agar tidak
  // mengaburkan pemasukan bulanan rutin; bulan berjalan dikecualikan.
  const routineNet = (p: Period): number => {
    const rr = ringkasRange(p.from, p.to);
    const incRutin = rr
      .filter((x) => x.tipe === "masuk" && !isWindfallCategory(x.kategori))
      .reduce((a, b) => a + b.total, 0);
    const out = rr.filter((x) => x.tipe === "keluar").reduce((a, b) => a + b.total, 0);
    return incRutin - out;
  };
  const nets = lastMonths(4).slice(0, 3).map(routineNet);
  const avg3Net = nets.length ? Math.round(nets.reduce((a, b) => a + b, 0) / nets.length) : 0;

  // Proyeksi net rutin: THR/bonus dikecualikan; proyeksi hanya bulan berjalan
  // mulai hari ke-3 agar tidak melonjak 30x di tanggal 1.
  const iso = isoLocal();
  const curYm = iso.slice(0, 7);
  const dayN = Number(iso.slice(8, 10)) || 1;
  const dim = per ? Number(per.to.slice(8, 10)) || 31 : 31;
  const routineMonthNet = masukRutin - keluar;
  const projNet =
    ym === curYm && dayN >= 3
      ? Math.round((routineMonthNet / dayN) * dim)
      : routineMonthNet;

  return {
    ym,
    label,
    masuk,
    keluar,
    net: masuk - keluar,
    totalSaldo,
    netWorth,
    utang,
    piutang,
    projNet,
    avg3Net,
    windfall,
    masukRutin,
    dailySpending,
    top,
    accounts,
    today,
    trend,
    svg,
    trendSvg,
    alloc: computeAlloc(periodArg),
    health: computeHealth(periodArg),
    emergency: emergencyFund(),
  };
}

export function budgetWarn(t: Tx): string | null {
  if (t.tipe !== "keluar" || isHonorReturnCategory(t.kategori)) return null;
  const b = getBudget(t.kategori);
  if (!b) return null;
  const carry = budgetCarry(b);
  const limit = Math.max(0, b.jumlah + carry);
  if (limit <= 0) return null;
  const cur = budgetWindow(b);
  if (!cur) return null;
  const spent = spentIn(b.kategori, cur);
  const prev = spent - t.jumlah;
  const per = b.periode === "mingguan" ? "minggu ini" : "bulan ini";
  const carryNote = carry !== 0 ? ` (limit ${rupiah(limit)}, carry ${carry > 0 ? "+" : "-"}${rupiah(Math.abs(carry))})` : "";
  if (prev < limit && spent >= limit) {
    return `⚠️ Anggaran ${t.kategori} tembus ${per}: ${rupiah(spent)} / ${rupiah(limit)}${carryNote}`;
  }
  if (prev < limit * 0.8 && spent >= limit * 0.8) {
    return `⚠️ Anggaran ${t.kategori} ${Math.floor((spent / limit) * 100)}% ${per}: ${rupiah(spent)} / ${rupiah(limit)}${carryNote}`;
  }
  return null;
}


export interface AnnualMonthRow {
  month: number;
  label: string;
  masuk: number;
  keluar: number;
  net: number;
}

export interface AnnualReport {
  year: number;
  masuk: number;
  windfall: number;
  masukRutin: number;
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
  months: AnnualMonthRow[];
  masukCats: { kategori: string; total: number }[];
  keluarCats: { kategori: string; total: number }[];
}

const SHORT_BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export function annualReport(yearArg?: number): AnnualReport {
  const year =
    yearArg && Number.isInteger(yearArg) && yearArg >= 2000 && yearArg <= 2100
      ? yearArg
      : new Date().getFullYear();
  const prevYear = year - 1;
  const groupMap = buildGroupMap();

  const annualSnap = getAnnualSnapshot(year);
  if (annualSnap) {
    const liveRows = ringkasRange(`${year}-01-01`, `${year}-12-31`);
    if (liveRows.length === 0) {
      try {
        const saved = JSON.parse(annualSnap.snapshot_json) as AnnualReport & {
          report?: AnnualReport;
        };
        if (saved?.report && saved.report.year === year) return saved.report;
        if (saved && saved.year === year && Array.isArray(saved.months)) return saved;
      } catch {
        // snapshot rusak: lanjut hitung dari data aktif
      }
    }
  }

  const rows = ringkasRange(`${year}-01-01`, `${year}-12-31`);
  const masukCats = rows
    .filter((r) => r.tipe === "masuk")
    .map((r) => ({ kategori: r.kategori, total: r.total }))
    .sort((a, b) => b.total - a.total);
  const keluarCats = rows
    .filter((r) => r.tipe === "keluar")
    .map((r) => ({ kategori: r.kategori, total: r.total }))
    .sort((a, b) => b.total - a.total);

  const masuk = masukCats.reduce((a, b) => a + b.total, 0);
  const windfall = masukCats
    .filter((c) => isWindfallCategory(c.kategori))
    .reduce((a, b) => a + b.total, 0);
  const masukRutin = masuk - windfall;
  const keluar = keluarCats.reduce((a, b) => a + b.total, 0);
  const masaDepan = keluarCats
    .filter((c) => catGroup(c.kategori, groupMap) === "savings")
    .reduce((a, b) => a + b.total, 0);

  const prevRows = ringkasRange(`${prevYear}-01-01`, `${prevYear}-12-31`);
  const prevMasuk = prevRows.filter((r) => r.tipe === "masuk").reduce((a, b) => a + b.total, 0);
  const prevKeluar = prevRows.filter((r) => r.tipe === "keluar").reduce((a, b) => a + b.total, 0);
  const prevNet = prevMasuk - prevKeluar;

  const pctDelta = (cur: number, prev: number): number | null =>
    prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;

  const months: AnnualMonthRow[] = [];
  for (let mo = 1; mo <= 12; mo++) {
    const p = parsePeriod(`${year}-${String(mo).padStart(2, "0")}`);
    const mr = p ? ringkasRange(p.from, p.to) : [];
    const mIn = mr.filter((r) => r.tipe === "masuk").reduce((a, b) => a + b.total, 0);
    const mOut = mr.filter((r) => r.tipe === "keluar").reduce((a, b) => a + b.total, 0);
    months.push({
      month: mo,
      label: SHORT_BULAN[mo - 1],
      masuk: mIn,
      keluar: mOut,
      net: mIn - mOut,
    });
  }

  const { utang, piutang } = debtTotals();
  const totalSaldo = saldo();
  const netWorth = totalSaldo + piutang - utang;

  return {
    year,
    masuk,
    windfall,
    masukRutin,
    keluar,
    net: masuk - keluar,
    masaDepan,
    prevYear,
    prevMasuk,
    prevKeluar,
    prevNet,
    masukPct: pctDelta(masuk, prevMasuk),
    keluarPct: pctDelta(keluar, prevKeluar),
    netWorth,
    totalSaldo,
    utang,
    piutang,
    months,
    masukCats,
    keluarCats,
  };
}
