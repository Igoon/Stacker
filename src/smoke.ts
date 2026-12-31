// smoke.ts (mobile) — uji logika inti (db + parser + bot) memakai sqlite-wasm
// build Node (in-memory). OPFS sendiri hanya ada di browser, jadi diuji manual
// lewat `npm run dev`. Tes ini memastikan skema/query/parser/bot tak rusak.
import assert from "node:assert/strict";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { createMiniDb } from "./mini-sqlite";

const sqlite3 = await sqlite3InitModule();
const oo1db = new sqlite3.oo1.DB(":memory:");
const mini = createMiniDb(sqlite3, oo1db as never);

const { initDb } = await import("./db");
initDb(mini);

const { handleMessage, deleteTxWithUndo, importCsvWithUndo, importJsonWithUndo, aiEnabled, budgetOverview, dashboardData, undoLabel, redoLabel, detectSubscriptions, zakatCalc, zakatRecap, annualReport } =
  await import("./bot");
const dbmod = await import("./db");
const { parseLocal } = await import("./parser");
const { buildGrafik, shortRp } = await import("./chart");
const { addHistoryEntry } = await import("./history");
const { THEMES, themeVars } = await import("./themes");
const { folderAction, folderButtonLabel, folderPermission } = await import("./folder");
const { setPin, checkPin, changePin, removePin, hasPin } = await import("./pin");
const { PARSER_CASES } = await import("./parser-cases");
const { hashPin, safeEqual, encryptJson, decryptJson, isEncrypted, PIN_ITER } = await import(
  "./crypto"
);
const { healthReadiness, heatmapYear } = await import("./bot/analytics");

let pass = 0;
let fail = 0;

async function check(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    pass++;
    console.log("ok  - " + name);
  } catch (e) {
    fail++;
    console.error("FAIL- " + name + ": " + (e as Error).message);
  }
}

const last = (r: { txs?: { tipe: string; kategori: string; akun?: string | null; id: number }[] }) =>
  r.txs?.[0];
const count = () => dbmod.listAll().length;

await check("kesehatan: menunggu data saat kosong & ambang kesiapan", async () => {
  const h = dashboardData().health;
  assert.equal(h.readiness, "empty", "tanpa transaksi = belum cukup data");
  assert.equal(h.score, null, "tidak ada skor angka saat kosong");
  assert.equal(h.tier, "Menunggu Data", "tier menunggu data");
  assert.equal(h.badge, "Belum Cukup Data", "badge belum cukup data");
  assert.equal(h.factors.length, 4, "4 pilar");
  assert.deepEqual(h.factors.map((f) => f.key), ["cashflow", "budget", "debt", "buffer"]);
  const check3 = h.checklist.find((c) => c.label.includes("3 transaksi"))!;
  assert.equal(check3.done, false, "checklist 3 transaksi belum selesai");
  const r = await handleMessage("skor");
  assert(r.text.includes("Menunggu Data"), "perintah skor menampilkan Menunggu Data");
  assert(!r.text.includes("/100"), "tidak ada angka /100 saat data belum cukup");

  assert.equal(healthReadiness(0, 0, 0, true, true), "empty");
  assert.equal(healthReadiness(2, 2, 0, true, true), "empty");
  assert.equal(healthReadiness(3, 1, 0, true, true), "early");
  assert.equal(healthReadiness(15, 1, 0, true, true), "early");
  assert.equal(healthReadiness(3, 2, 0, true, true), "early");
  assert.equal(healthReadiness(15, 2, 0, false, true), "empty");
  assert.equal(healthReadiness(15, 1, 1, true, true), "mature");
  assert.equal(healthReadiness(3, 2, 1, true, true), "early");
  assert.equal(healthReadiness(53, 2, 0, true, true), "early");
});

await check("pendapatan gaji masuk ke BSI", async () => {
  const t = last(await handleMessage("gaji 100rb bsi"));
  assert(t, "tidak ada tx");
  assert.equal(t!.tipe, "masuk");
  assert.equal(t!.kategori, "Gaji");
  assert.equal(t!.akun, "BSI");
});

await check("pengeluaran makan -> keluar/Makanan", async () => {
  const t = last(await handleMessage("makan 50rb"));
  assert.equal(t!.tipe, "keluar");
  assert.equal(t!.kategori, "Makanan");
});

await check("transfer dua sisi, hapus satu hapus pasangan", async () => {
  const before = count();
  const r = await handleMessage("transfer 10rb bsi ke gopay");
  assert.equal(r.txs?.length, 2);
  const n = dbmod.deleteTx(r.txs![0].id);
  assert.equal(n, 2);
  assert.equal(count(), before);
});

await check("hapus via tombol UI (deleteTxWithUndo) bisa di-undo dua arah", async () => {
  const before = count();
  const r = await handleMessage("transfer 10rb bsi ke gopay");
  assert.equal(r.txs?.length, 2);
  const res = deleteTxWithUndo(r.txs![0].id);
  assert.equal(res.removed, 2, "harus hapus 2 baris");
  assert.equal(count(), before, "dua baris hilang");
  const u = await handleMessage("undo");
  assert(u.text.includes("Dibatalkan"), "pesan undo");
  assert.equal(count(), before + 2, "dua baris transfer kembali");
});

await check("transfer dengan biaya admin jadi 3 baris", async () => {
  const before = dbmod.accountBalance(dbmod.getAccountByName("BSI")!.id);
  const r = await handleMessage("transfer 10rb bsi ke gopay biaya 2,5rb");
  assert.equal(r.txs?.length, 3, "dua sisi + biaya");
  const fee = r.txs!.find((t) => !t.transfer_id)!;
  assert.equal(fee.jumlah, 2500, "nominal biaya");
  assert.equal(fee.tipe, "keluar", "biaya keluar");
  assert.equal(
    before - dbmod.accountBalance(dbmod.getAccountByName("BSI")!.id),
    12_500,
    "saldo asal terpotong transfer + biaya"
  );
  const pair = r.txs!.filter((t) => t.transfer_id);
  await handleMessage(`hapus ${pair[0].id}`);
  await handleMessage(`hapus ${fee.id}`);
});

await check("transfer ikut tanggal; hapus dua id sekaligus tak salah lapor", async () => {
  const r = await handleMessage("transfer 10rb bsi ke gopay 2026-09-03");
  const [a, b] = r.txs!;
  assert.equal(dbmod.getTx(a.id)!.tanggal, "2026-09-03", "sisi keluar bertanggal");
  assert.equal(dbmod.getTx(b.id)!.tanggal, "2026-09-03", "sisi masuk bertanggal");
  const del = await handleMessage(`hapus ${a.id} ${b.id}`);
  assert(!del.text.includes("Tidak ada"), "pasangan tak dilaporkan hilang");
});

await check("tanggal di AWAL tak menghalangi perintah transfer", async () => {
  const r = await handleMessage("2026-11-11 transfer 10rb bsi ke gopay");
  assert.equal(r.txs?.length, 2, "dua sisi transfer");
  const [a, b] = r.txs!;
  assert(a.transfer_id && b.transfer_id, "kedua sisi punya transfer_id");
  assert.equal(dbmod.getTx(a.id)!.tanggal, "2026-11-11", "sisi keluar bertanggal awal");
  assert.equal(dbmod.getTx(b.id)!.tanggal, "2026-11-11", "sisi masuk bertanggal awal");
  await handleMessage(`hapus ${a.id}`);
});

await check("tanggal di AWAL tetap terbaca pada transaksi biasa", async () => {
  const r = await handleMessage("2026-10-05 makan 20rb");
  const t = r.txs![0];
  assert.equal(dbmod.getTx(t.id)!.tanggal, "2026-10-05", "tanggal transaksi biasa");
});

await check("ubah nominal transfer mengubah dua sisi; pindah akun ditolak", async () => {
  const r = await handleMessage("transfer 10rb bsi ke gopay");
  const [a, b] = r.txs!;
  const upd = await handleMessage(`ubah #${a.id} jadi 15rb`);
  assert(upd.text.includes("2 sisi"), "pesan transfer 2 sisi");
  assert.equal(dbmod.getTx(a.id)!.jumlah, 15_000, "sisi keluar ikut");
  assert.equal(dbmod.getTx(b.id)!.jumlah, 15_000, "sisi masuk ikut");

  const blocked = await handleMessage(`ubah #${a.id} akun ovo`);
  assert(blocked.text.includes("tidak bisa dipindah"), "pindah akun transfer ditolak");
  assert.equal(dbmod.getTx(a.id)!.account_id, dbmod.getAccountByName("bsi")!.id, "akun tak berubah");

  await handleMessage(`hapus #${a.id}`);
});

await check("multi transaksi lokal tanpa AI", async () => {
  const before = count();
  const r = await handleMessage("parkir 5rb sama kopi 18rb");
  assert.equal(r.txs?.length, 2, "dua transaksi");
  assert.equal(count(), before + 2, "dua baris masuk");
  const [parkir, kopi] = r.txs!;
  assert.equal(parkir.kategori, "Transportasi");
  assert.equal(kopi.kategori, "Makanan");
});

await check("ubah nominal mempertahankan tipe & kategori", async () => {
  const t = last(await handleMessage("gaji 1jt bsi"))!;
  assert.equal(t.tipe, "masuk");
  const r = await handleMessage(`ubah #${t.id} jadi 2jt`);
  assert(r.text.includes("Nominal diperbarui"), "pesan ubah nominal");
  const after = dbmod.getTx(t.id)!;
  assert.equal(after.jumlah, 2_000_000, "nominal berubah");
  assert.equal(after.tipe, "masuk", "tipe tetap masuk");
  assert.equal(after.kategori, "Gaji", "kategori tetap");
});

await check("ubah tanggal/catatan/kategori transaksi", async () => {
  const t = last(await handleMessage("bioskop 20rb"))!;
  await handleMessage(`ubah #${t.id} tanggal 2026-09-01`);
  assert.equal(dbmod.getTx(t.id)!.tanggal, "2026-09-01", "tanggal berubah");
  await handleMessage(`ubah #${t.id} catatan nonton bareng`);
  assert.equal(dbmod.getTx(t.id)!.catatan, "nonton bareng", "catatan berubah");
  await handleMessage(`ubah #${t.id} kategori Belanja`);
  assert.equal(dbmod.getTx(t.id)!.kategori, "Belanja", "kategori berubah");
  dbmod.deleteTx(t.id);
});

await check("akun berspasi: saldo awal & sesuaikan", async () => {
  await handleMessage("akun tambah TempMulti bank");
  await handleMessage("akun ubah TempMulti jadi Temp Multi");
  const acc = dbmod.getAccountByName("Temp Multi")!;
  await handleMessage("saldo awal Temp Multi 500rb");
  assert.equal(dbmod.accountBalance(acc.id), 500_000, "saldo awal kebaca");
  await handleMessage("sesuaikan Temp Multi 1jt");
  assert.equal(dbmod.accountBalance(acc.id), 1_000_000, "sesuaikan kebaca");
  await handleMessage("rekonsiliasi Temp Multi 1,5jt");
  assert.equal(dbmod.accountBalance(acc.id), 1_500_000, "rekonsiliasi kebaca");
  const r = await handleMessage("akun hapus Temp Multi");
  assert(r.text.includes("dihapus"), "akun spasi bisa dihapus");
});

await check("alias: buat, pakai, multi-kata, konflik, undo, backup", async () => {
  const before = count();
  const add = await handleMessage("alias tf transfer");
  assert(add.text.includes("tf → transfer"), "alias dibuat");
  const list = await handleMessage("alias");
  assert(list.text.includes("tf → transfer"), "alias tampil di daftar");

  const r = await handleMessage("tf 10rb bsi ke gopay");
  assert(r.text.startsWith("Transfer"), "alias dipakai sebagai transfer");
  assert.equal(r.txs?.length, 2, "transfer dua sisi");
  assert.equal(count(), before + 2);
  await handleMessage(`hapus #${r.txs![0].id}`);

  const multi = await handleMessage("alias jk laporan top 3");
  assert(multi.text.includes("jk → laporan top 3"), "target multi-kata");
  const top = await handleMessage("jk");
  assert(top.text.includes("Top"), "alias multi-kata dipakai");

  const blocked = await handleMessage("alias rs reset");
  assert(blocked.text.includes("diblokir"), "alias reset diblokir");

  const reserved = await handleMessage("alias laporan transfer");
  assert(reserved.text.includes("sudah dipakai"), "nama perintah ditolak");
  const bentrok = await handleMessage("alias makan transfer");
  assert(bentrok.text.includes("bentrok"), "bentrok kategori ditolak");
  const badTarget = await handleMessage("alias xx nope");
  assert(badTarget.text.includes("bukan perintah"), "target ngawur ditolak");

  assert((await handleMessage("akun tambah tf bank")).text.includes("bentrok"), "akun bentrok");
  assert(
    (await handleMessage("kategori tambah keluar tf")).text.includes("bentrok"),
    "kategori bentrok"
  );
  assert(
    (await handleMessage("kategori tambahkata Makanan | tf")).text.includes("bentrok"),
    "kata kunci bentrok"
  );
  assert(
    (await handleMessage("akun ubah bsi jadi tf")).text.includes("bentrok"),
    "rename akun bentrok"
  );
  assert(dbmod.getAccountByName("BSI"), "BSI tetap ada");

  const changed = await handleMessage("alias tf hapus");
  assert(changed.text.includes("transfer → hapus"), "alias bisa diubah");
  await handleMessage("undo");
  assert((await handleMessage("alias")).text.includes("tf → transfer"), "ubah alias bisa di-undo");

  const bkp = dbmod.exportAll();
  await handleMessage("alias reset");
  assert(!(await handleMessage("alias")).text.includes("tf →"), "reset menghapus semua");
  dbmod.importAll(bkp);
  assert((await handleMessage("alias")).text.includes("tf → transfer"), "alias ikut restore");

  await handleMessage("alias hapus tf");
  assert(!(await handleMessage("alias")).text.includes("tf →"), "hapus alias");
  const reset = await handleMessage("alias reset");
  assert(reset.text.includes("1 alias"), "sisa alias dihapus");
});

await check("hapus pakai # dan multi-id", async () => {
  const a = last(await handleMessage("kopi 10rb"));
  const b = last(await handleMessage("kopi 5rb"));
  await handleMessage(`hapus #${a!.id} ${b!.id}`);
  assert(!dbmod.getTx(a!.id));
  assert(!dbmod.getTx(b!.id));
});

await check("akun ubah nama", async () => {
  assert(dbmod.getAccountByName("GoPay"), "GoPay harus ada");
  await handleMessage("akun ubah gopay jadi GoPayX");
  assert(dbmod.getAccountByName("GoPayX"), "nama baru harus ada");
  assert(!dbmod.getAccountByName("GoPay"), "nama lama harus hilang");
  // akun baru tak boleh bentrok dengan akun lain
  const r = await handleMessage("akun ubah gopayx jadi BSI");
  assert(r.text.includes("sudah ada"), "harus tolak nama yang sudah dipakai");
  await handleMessage("akun ubah gopayx jadi GoPay");
});

await check("akun tambah multi-kata", async () => {
  const r = await handleMessage("akun tambah Rumah Tangga bank saldo 1jt");
  assert(r.text.includes("Rumah Tangga"), "nama multi-kata diterima");
  const a = dbmod.getAccountByName("Rumah Tangga");
  assert(a && a.tipe === "bank", "akun multi-kata dibuat dgn tipe benar");
  assert.equal(dbmod.accountBalance(a!.id), 1_000_000, "saldo awal kebaca");
  await handleMessage("akun hapus Rumah Tangga");
});

await check("kategori keduanya: dua arah", async () => {
  await handleMessage("kategori tambah keduanya Sedekah | sedekah, donasi");
  const out = last(await handleMessage("bsi sedekah 1jt"));
  assert.equal(out!.tipe, "keluar");
  assert.equal(out!.kategori, "Sedekah");
  const inn = last(await handleMessage("bsi terima sedekah 1jt"));
  assert.equal(inn!.tipe, "masuk");
  assert.equal(inn!.kategori, "Sedekah");
});

await check("kategori: sintaks toleran, default keduanya, bentrok kata kunci", async () => {
  // A. sinonim "tambah kategori" + pemisah ':'.
  const a = await handleMessage("tambah kategori Sosial: sosial, jimpitan");
  assert(a.text.includes("Sosial") && a.text.includes("keduanya"), "sinonim + pemisah ':'");
  // D. default keduanya → dua arah.
  assert.equal(last(await handleMessage("jimpitan 10rb"))!.kategori, "Sosial");
  assert.equal(last(await handleMessage("terima jimpitan 10rb"))!.kategori, "Sosial");
  // C. tanpa pemisah → kata pertama = nama, sisanya kata kunci.
  const c = await handleMessage("kategori tambah Kegiatan kegiatan, olahraga");
  assert(c.text.includes("Kegiatan"), "tanpa pemisah: kata pertama jadi nama");
  assert.equal(last(await handleMessage("olahraga 5rb"))!.kategori, "Kegiatan");
  // B. kata kunci bentrok kategori lain → dilewati, sisanya tetap masuk.
  const b = await handleMessage("kategori tambah Sosial2 | renang, donasi");
  assert(b.text.includes("Dilewati") && b.text.includes("donasi"), "bentrok dilaporkan");
  assert.equal(last(await handleMessage("renang 5rb"))!.kategori, "Sosial2");
  // B. kata kunci = perintah → ditolak.
  const cmd = await handleMessage("kategori tambah Sosial3 | saldo");
  assert(cmd.text.includes("bentrok"), "kata kunci = perintah ditolak");
  assert(!dbmod.getCategoryByName("Sosial3"), "kategori tanpa kata kunci valid tak dibuat");
});

await check("kategori ubah/hapus: aman & sinonim", async () => {
  await handleMessage("kategori tambah TempUnik | unikku");
  assert(dbmod.getCategoryByName("TempUnik"), "kategori dibuat");
  // ubah dengan semua kata bentrok → jangan mengosongkan.
  const u = await handleMessage("kategori ubah TempUnik | kopi");
  assert(u.text.includes("tidak diganti"), "ubah bentrok ditolak");
  assert(dbmod.getCategoryByName("TempUnik")!.keywords.includes("unikku"), "kata kunci lama tetap");
  // rename ke kata perintah → ditolak.
  const rn = await handleMessage("kategori ubah TempUnik jadi saldo");
  assert(rn.text.includes("ditolak"), "rename ke kata perintah ditolak");
  assert(dbmod.getCategoryByName("TempUnik"), "nama tetap");
  // sinonim "hapus kategori".
  const del = await handleMessage("hapus kategori TempUnik");
  assert(del.text.includes("dihapus"), "sinonim hapus kategori");
  assert(!dbmod.getCategoryByName("TempUnik"), "kategori terhapus");
});

await check("akun tidak memicu kategori salah", async () => {
  const r = await handleMessage("shopeepay kopi 19300");
  const tx = last(r);
  assert(tx, "transaksi tercatat");
  assert.equal(tx!.kategori, "Makanan", "kopi = Makanan walau akun ShopeePay");
  const shopee = dbmod.getAccountByName("ShopeePay");
  assert(shopee, "akun ShopeePay ada");
  assert.equal(dbmod.getTx(tx!.id)!.account_id, shopee!.id, "akun terdeteksi ShopeePay");
});

await check("parser: ambigu (dua kata kunci tie) turunkan confidence", async () => {
  const p = parseLocal("beli kopi 20rb");
  assert(p, "terparse");
  assert.equal(p!.confidence, "low", "dua kata kunci asli tie → low");
  assert.equal(p!.reason, "kategori ambigu");
});

await check("kata perintah tak jadi transaksi", async () => {
  const before = count();
  const r = await handleMessage("hapus apa");
  assert(r.text.includes("Format"));
  assert.equal(count(), before);
});

await check("parser: arah tak salah karena prefix & angka kata kecil", async () => {
  assert.equal(parseLocal("terimakasih makan 50rb")!.result.tipe, "keluar");
  assert.equal(parseLocal("terima kasih makan 50rb")!.result.tipe, "keluar");
  assert.equal(parseLocal("anak menangis beli susu 50rb")!.result.tipe, "keluar");
  assert.equal(parseLocal("gajian 5jt")!.result.tipe, "masuk");
  assert.equal(parseLocal("beli dua"), null, "angka kata <1000 ditolak");
});

await check("parser: angka dalam kata", async () => {
  const p = parseLocal("makan lima ribu");
  assert(p, "harus terparse");
  assert.equal(p!.result.jumlah, 5000);
  assert.equal(p!.result.tipe, "keluar");
  assert.equal(p!.result.kategori, "Makanan");
  assert.equal(p!.confidence, "high");
});

await check("parser: word-boundary (kosong bukan Tagihan)", async () => {
  const p = parseLocal("tabungan kosong 10rb");
  assert(p);
  assert.notEqual(p!.result.kategori, "Tagihan");
});

await check("parser: imbuhan tetap cocok (makanan -> Makanan)", async () => {
  const p = parseLocal("makanan 50rb");
  assert.equal(p!.result.kategori, "Makanan");
});

await check("parser: override arah eksplisit", async () => {
  assert.equal(parseLocal("keluar 50rb")!.result.tipe, "keluar");
  assert.equal(parseLocal("masuk 50rb")!.result.tipe, "masuk");
});

await check("parser: arah eksplisit tanpa kategori -> high (hemat AI)", async () => {
  const kel = parseLocal("keluar 50rb");
  assert.equal(kel!.confidence, "high");
  assert.equal(kel!.result.tipe, "keluar");
  assert.equal(kel!.result.kategori, "Lainnya");
  assert.equal(kel!.explicitTipe, true);

  const mas = parseLocal("masuk 50rb");
  assert.equal(mas!.confidence, "high");
  assert.equal(mas!.result.tipe, "masuk");
});

await check("parser: tetap low saat perlu AI", async () => {
  assert.equal(parseLocal("keluar 50")!.confidence, "low");
  assert.equal(parseLocal("servis motor 150rb")!.confidence, "low");
});

await check("transfer dikecualikan dari total laporan", async () => {
  const sumKeluar = () =>
    dbmod
      .ringkasRange("2000-01-01", "2099-12-31")
      .filter((r) => r.tipe === "keluar")
      .reduce((a, b) => a + b.total, 0);
  const before = sumKeluar();
  const gopay = dbmod.getAccountByName("GoPay")!;
  const saldoBefore = dbmod.accountBalance(gopay.id);
  await handleMessage("transfer 7rb bsi ke gopay");
  assert.equal(sumKeluar(), before, "transfer tidak boleh menambah total keluar");
  assert.equal(dbmod.accountBalance(gopay.id) - saldoBefore, 7000);
});

await check("export/import roundtrip utuh", async () => {
  const before = count();
  const json = dbmod.exportAll();
  dbmod.importAll(json);
  assert.equal(count(), before, "import harus menghasilkan jumlah tx sama");
  const json2 = dbmod.exportAll();
  const stripMeta = (s: string): unknown => {
    const o = JSON.parse(s) as { exported_at?: string };
    delete o.exported_at;
    return o;
  };
  assert.deepEqual(stripMeta(json), stripMeta(json2), "export ulang harus identik");
});

await check("akun hapus: transaksi dipindah, saldo tetap konsisten", async () => {
  await handleMessage("akun tambah TempHapus bank saldo 100rb");
  const temp = dbmod.getAccountByName("TempHapus")!;
  assert(temp, "akun temp harus ada");
  const t = last(await handleMessage("TempHapus makan 25rb"));
  assert.equal(t!.akun, "TempHapus");

  const r = await handleMessage("akun hapus TempHapus");
  assert(r.text.includes("dipindah"), "pesan harus menyebut transaksi dipindah");
  assert(!dbmod.getAccountByName("TempHapus"), "akun harus hilang");

  const moved = dbmod.getTx(t!.id)!;
  assert.equal(moved.account_id, dbmod.getAccountByName("Cash")!.id, "tx pindah ke Cash");
  assert.equal(dbmod.listTx().filter((x) => x.account_id == null).length, 0, "tak boleh ada tx yatim");

  const sumAcc = dbmod.accountBalances().reduce((a, b) => a + (b.saldo ?? 0), 0);
  assert.equal(sumAcc, dbmod.saldo(), "total saldo harus = jumlah saldo akun");
});

await check("akun hapus: transaksi berulang ikut pindah (bukan FK error)", async () => {
  await handleMessage("akun tambah TempRec bank");
  const acc = dbmod.getAccountByName("TempRec")!;
  const rec = dbmod.addRecurring({
    catatan: "uji berulang",
    jumlah: 1_000,
    tipe: "keluar",
    kategori: "Lainnya",
    account_id: acc.id,
    hari: 1,
  });
  const r = await handleMessage("akun hapus TempRec");
  assert(r.text.includes("dihapus"), "hapus akun berhasil");
  assert(r.text.includes("berulang"), "pesan menyebut transaksi berulang");
  assert(!dbmod.getAccountByName("TempRec"), "akun hilang");
  assert.equal(
    dbmod.listRecurring().find((x) => x.id === rec.id)!.account_id,
    dbmod.getAccountByName("Cash")!.id,
    "recurring pindah ke Cash"
  );
  dbmod.deleteRecurring(rec.id);
});

await check("anggaran case-insensitive: tak bikin baris ganda", async () => {
  await handleMessage("anggaran Perabot 100rb");
  await handleMessage("anggaran perabot 300rb");
  const rows = dbmod.listBudgets().filter((b) => b.kategori.toLowerCase() === "perabot");
  assert.equal(rows.length, 1, "hanya boleh satu baris anggaran");
  assert.equal(rows[0].jumlah, 300000, "nilai terakhir harus menimpa");
  assert.equal(dbmod.getBudget("PERABOT")!.jumlah, 300000);
  await handleMessage("anggaran hapus perabot");
});

await check("first_use_at tak ikut backup & bertahan restore", async () => {
  dbmod.setSetting("first_use_at", "2026-01-02T03:04:05.000Z");
  const bkp = dbmod.exportAll();
  assert(!bkp.includes("first_use_at"), "tanggal pasang tak ikut backup");
  dbmod.importAll(bkp);
  assert.equal(
    dbmod.getSetting("first_use_at"),
    "2026-01-02T03:04:05.000Z",
    "tanggal pasang bertahan setelah restore"
  );
});

await check("metadata backup tak regres & stamp presisi", async () => {
  dbmod.setSetting("last_backup_at", "2099-01-01");
  dbmod.setSetting("last_backup_stamp", "2099-01-01 00:00:00");
  const bkp = dbmod.exportAll();
  const parsed = JSON.parse(bkp) as { exported_at?: string; tables: { settings: { key: string }[] } };
  assert(!!parsed.exported_at, "backup memuat exported_at");
  assert(!bkp.includes("last_backup_at"), "metadata backup lokal tak diexport");
  dbmod.importAll(bkp, { adoptBackupMeta: true });
  assert.equal(dbmod.getSetting("last_backup_at"), "2099-01-01", "metadata tidak mundur");

  // Bila lokal kosong, adopsi exported_at dari file backup.
  dbmod.setSetting("last_backup_at", null);
  dbmod.setSetting("last_backup_stamp", null);
  dbmod.importAll(bkp, { adoptBackupMeta: true });
  assert(!!dbmod.getSetting("last_backup_at"), "adopsi tanggal file backup");

  const future = new Date(Date.now() + 60_000).toISOString().slice(0, 19).replace("T", " ");
  assert.equal(dbmod.countTxSince(future), 0, "stamp masa depan = 0 transaksi baru");
  assert.ok(dbmod.countTxSince("2000-01-01 00:00:00") > 0, "stamp lama menghitung transaksi");
  dbmod.setSetting("last_backup_at", null);
  dbmod.setSetting("last_backup_stamp", null);
});

await check("export tak memuat api key AI", async () => {
  dbmod.setSetting("ai_key", "SECRET-KEY-123");
  const json = dbmod.exportAll();
  assert(!json.includes("ai_key"), "ai_key tak boleh ikut export");
  assert(!json.includes("SECRET-KEY-123"), "nilai key tak boleh bocor");
  // Restore tak boleh menghapus key lokal.
  dbmod.importAll(json);
  assert.equal(dbmod.getSetting("ai_key"), "SECRET-KEY-123", "key lokal dipertahankan");

  // Backup format lama yang memuat ai_key/pin tidak boleh menabrak UNIQUE.
  const legacy = JSON.parse(json) as {
    tables: { settings: { key: string; value: string | null }[] };
  };
  legacy.tables.settings.push({ key: "ai_key", value: "OLD-KEY" });
  legacy.tables.settings.push({ key: "pin_hash", value: "X" });
  dbmod.importAll(JSON.stringify(legacy));
  assert.equal(dbmod.getSetting("ai_key"), "SECRET-KEY-123", "key lokal menang");
  assert.equal(dbmod.getSetting("pin_hash"), null, "PIN dari backup diabaikan");

  dbmod.setSetting("ai_key", null);
});

await check("AI openai tanpa base URL eksplisit = nonaktif", async () => {
  dbmod.setSetting("ai_provider", "openai");
  dbmod.setSetting("ai_base_url", null);
  assert.equal(aiEnabled(), false, "tanpa base tidak aktif");
  dbmod.setSetting("ai_base_url", "http://localhost:11434/v1");
  assert.equal(aiEnabled(), true, "base eksplisit aktif");
  dbmod.setSetting("ai_provider", null);
  dbmod.setSetting("ai_base_url", null);
});

await check("kategori hapus ikut menghapus anggaran", async () => {
  await handleMessage("kategori tambah keluar UjiHapus | ujihapus");
  await handleMessage("anggaran UjiHapus 100rb");
  const r = await handleMessage("kategori hapus UjiHapus");
  assert(r.text.includes("Anggarannya ikut dihapus"), "pesan anggaran ikut");
  assert.equal(dbmod.getBudget("UjiHapus"), undefined, "anggaran terhapus");
});

await check("reset transaksi menyertakan file backup", async () => {
  const r = await handleMessage("reset transaksi");
  assert(r.file, "harus ada file backup");
  assert(/\.json$/.test(r.file!.name), "file harus json");
  const parsed = JSON.parse(r.file!.content) as { tables?: { transactions?: unknown[] } };
  assert(parsed.tables?.transactions, "backup harus memuat transaksi");
  assert.equal(count(), 0, "semua transaksi terhapus");
  dbmod.importAll(r.file!.content);
  assert(count() > 0, "restore dari file backup harus jalan");
});

await check("parser: typo 1 huruf tetap lokal (tanpa AI)", async () => {
  const gojex = parseLocal("bsi gojex 8rb");
  assert.equal(gojex!.result.kategori, "Transportasi", "gojex -> gojek");
  assert.equal(gojex!.confidence, "high", "typo wajar tak perlu AI");
  assert.equal(gojex!.result.jumlah, 8000);

  const gajii = parseLocal("gajii 5jt");
  assert.equal(gajii!.result.tipe, "masuk", "gajii -> gaji");
  assert.equal(gajii!.result.kategori, "Gaji");
});

await check("parser: fuzzy tak mengacak kategori", async () => {
  const p = parseLocal("servis motor 150rb");
  assert.equal(p!.confidence, "low", "kata jauh tetap ke AI");
  assert.equal(parseLocal("makanan 50rb")!.result.kategori, "Makanan");
  assert.equal(parseLocal("tabungan kosong 10rb")!.result.kategori !== "Tagihan", true);
});

await check("undo mengembalikan aksi terakhir", async () => {
  const before = count();
  await handleMessage("kopi 12rb");
  assert.equal(count(), before + 1, "transaksi harus masuk");
  const r = await handleMessage("undo");
  assert(r.text.includes("Dibatalkan"), "pesan undo");
  assert.equal(count(), before, "jumlah tx kembali");
});

await check("undo tetap jalan saat ada transaksi berulang berakun", async () => {
  const cash = dbmod.getAccountByName("Cash")!;
  const rec = dbmod.addRecurring({
    catatan: "listrik undo",
    jumlah: 350_000,
    tipe: "keluar",
    kategori: "Lainnya",
    account_id: cash.id,
    hari: 5,
  });
  const before = count();
  await handleMessage("teh undo-fk 5rb");
  assert.equal(count(), before + 1, "transaksi masuk");
  const r = await handleMessage("undo");
  assert(r.text.includes("Dibatalkan"), "undo gagal: " + r.text);
  assert.equal(count(), before, "jumlah tx kembali");
  dbmod.deleteRecurring(rec.id);
});

await check("redo mengulang aksi setelah undo", async () => {
  const before = count();
  await handleMessage("kopi redo 7rb");
  assert.equal(count(), before + 1, "transaksi masuk");
  const u = await handleMessage("undo");
  assert(u.text.includes("Dibatalkan"), "pesan undo");
  assert.equal(count(), before, "undo mengembalikan");
  const r = await handleMessage("redo");
  assert(r.text.includes("Dijalankan ulang"), "pesan redo");
  assert.equal(count(), before + 1, "redo menerapkan ulang");
});

await check("redo dibatalkan oleh aksi baru", async () => {
  await handleMessage("kopi redo2 8rb");
  await handleMessage("undo");
  await handleMessage("teh redo3 9rb");
  const r = await handleMessage("redo");
  assert(r.text.includes("Tidak ada aksi"), "redo kosong setelah aksi baru");
});

await check("label undo/redo & perintah baca tidak menghapus redo", async () => {
  const before = count();
  await handleMessage("kopi label 6rb");
  assert.equal(undoLabel(), "kopi label 6rb", "label aksi terakhir");
  await handleMessage("undo");
  assert.equal(redoLabel(), "kopi label 6rb", "label redo tersedia");
  await handleMessage("riwayat 5");
  assert.equal(redoLabel(), "kopi label 6rb", "perintah baca mempertahankan redo");
  await handleMessage("teh label 7rb");
  assert.equal(redoLabel(), null, "aksi baru mengosongkan redo");
  assert.equal(count(), before + 1);
});

await check("undo mempertahankan timestamp backup lokal", async () => {
  dbmod.setSetting("last_backup_at", "2099-01-01");
  await handleMessage("kopi meta 9rb");
  dbmod.setSetting("last_backup_at", "2099-02-02");
  const u = await handleMessage("undo");
  assert(u.text.includes("Dibatalkan"), "pesan undo");
  assert.equal(dbmod.getSetting("last_backup_at"), "2099-02-02");
});

await check("riwayat perintah unik, dinormalisasi, dan dibatasi", async () => {
  let list: string[] = [];
  list = addHistoryEntry(list, "cls");
  list = addHistoryEntry(list, "  cls  ");
  list = addHistoryEntry(list, "CLS");
  assert.deepEqual(list, ["CLS"], "duplikat (case-insensitive) disatukan");
  list = addHistoryEntry(list, "riwayat");
  assert.deepEqual(list, ["riwayat", "CLS"], "entri terbaru di atas");
  list = addHistoryEntry(list, "undo");
  assert.deepEqual(list, ["riwayat", "CLS"], "perintah meta tidak dicatat");
  for (let i = 0; i < 35; i++) list = addHistoryEntry(list, `cmd ${i}`, 30);
  assert.equal(list.length, 30, "batas riwayat");
});

await check("berulang: catat otomatis, idempotent, hapus", async () => {
  const before = count();
  const r = await handleMessage("berulang listrik 350rb tiap 1");
  assert(r.text.includes("Berulang #"), "harus terdaftar");
  assert.equal(count(), before + 1, "bulan berjalan langsung dicatat");

  const recs = dbmod.listRecurring();
  const rec = recs[recs.length - 1];
  assert(rec && rec.catatan.includes("listrik"), "recurring tersimpan");
  assert.equal(rec.account_id, dbmod.getAccountByName("Cash")!.id, "berulang tanpa akun default ke Cash");
  const sumAcc = dbmod.accountBalances().reduce((a, b) => a + (b.saldo ?? 0), 0);
  assert.equal(sumAcc, dbmod.saldo(), "total saldo harus = jumlah saldo akun setelah berulang");

  const again = dbmod.runRecurring();
  assert.equal(again.created, 0, "tak boleh dobel di bulan yang sama");
  assert.equal(count(), before + 1);

  await handleMessage(`berulang nonaktif ${rec.id}`);
  assert.equal(dbmod.listRecurring().find((x) => x.id === rec.id)!.aktif, 0, "nonaktif");
  await handleMessage(`berulang aktif ${rec.id}`);
  assert.equal(dbmod.listRecurring().find((x) => x.id === rec.id)!.aktif, 1, "aktif lagi");
  const ed = await handleMessage(`berulang ubah ${rec.id} 500rb tiap 10`);
  assert(ed.text.includes("Rp500.000") && ed.text.includes("tgl 10"), "edit nominal & tanggal");
  const edited = dbmod.listRecurring().find((x) => x.id === rec.id)!;
  assert.equal(edited.jumlah, 500_000);
  assert.equal(edited.hari, 10);

  await handleMessage(`berulang hapus ${rec.id}`);
  assert(!dbmod.listRecurring().some((x) => x.id === rec.id), "harus terhapus");
});

await check("berulang data lama tanpa akun tetap masuk Cash", async () => {
  const cash = dbmod.getAccountByName("Cash")!;
  const rec = dbmod.addRecurring({
    catatan: "legacy tanpa akun",
    jumlah: 1_234,
    tipe: "keluar",
    kategori: "Lainnya",
    account_id: null,
    hari: 1,
  });
  const run = dbmod.runRecurring();
  assert(run.created >= 1, "jatuh tempo dicatat");
  const tx = dbmod.listTx().find((t) => t.catatan === "legacy tanpa akun");
  assert(tx, "transaksi legacy tercatat");
  assert.equal(tx!.account_id, cash.id, "akun null jatuh ke Cash");
  dbmod.deleteTx(tx!.id);
  dbmod.deleteRecurring(rec.id);
  const sumAcc = dbmod.accountBalances().reduce((a, b) => a + (b.saldo ?? 0), 0);
  assert.equal(sumAcc, dbmod.saldo(), "total saldo tetap = jumlah saldo akun");
});

await check("utang/piutang: catat, bayar sebagian, lunas", async () => {
  const r = await handleMessage("utang 100rb ke budi");
  assert(r.text.includes("Utang #"), "utang tercatat");
  const p = await handleMessage("piutang dari andi 40rb");
  assert(p.text.includes("Piutang #"), "piutang tercatat");

  const list = await handleMessage("utang");
  assert(list.text.includes("budi") && list.text.includes("andi"));
  assert.equal(dbmod.debtTotals().utang, 100000);
  assert.equal(dbmod.debtTotals().piutang, 40000);

  const sebagian = await handleMessage("bayar utang budi 40rb");
  assert(sebagian.text.includes("Sisa"), "harus ada sisa");
  assert.equal(dbmod.debtTotals().utang, 60000);

  const lunas = await handleMessage("bayar utang budi 100rb");
  assert(lunas.text.includes("Lunas"), "kelebihan bayar = lunas");
  assert.equal(dbmod.debtTotals().utang, 0);

  const pi = dbmod.listDebts(false).find((d) => d.arah === "piutang")!;
  const wrong = await handleMessage(`utang hapus ${pi.id}`);
  assert(wrong.text.includes("itu piutang"), "arah salah ditolak");
  const delPi = await handleMessage(`piutang hapus ${pi.id}`);
  assert(delPi.text.includes("Piutang #"), "piutang hapus jalan");
  assert.equal(dbmod.getDebt(pi.id), undefined);

  for (const d of dbmod.listDebts(false)) dbmod.deleteDebt(d.id);
});

await check("kategori ubah nama (riwayat ikut)", async () => {
  const t = last(await handleMessage("bioskop 20rb"));
  assert.equal(t!.kategori, "Hiburan");
  await handleMessage("kategori ubah Hiburan jadi HiburanX");
  assert(dbmod.getCategoryByName("HiburanX"), "nama baru harus ada");
  assert.equal(dbmod.getTx(t!.id)!.kategori, "HiburanX", "riwayat ikut berganti");
  await handleMessage("kategori ubah HiburanX jadi Hiburan");
  dbmod.deleteTx(t!.id); // biar tak mengganggu tes anggaran Hiburan
});

await check("crypto: PIN hash & backup terenkripsi", async () => {
  const h = await hashPin("1234");
  const c = await hashPin("1234", h.salt, h.iter);
  assert(safeEqual(c.hash, h.hash), "PIN benar harus cocok");
  const d = await hashPin("9999", h.salt, h.iter);
  assert(!safeEqual(d.hash, h.hash), "PIN salah tak boleh cocok");

  const clamp = await hashPin("1234", undefined, 1);
  assert.equal(clamp.iter, PIN_ITER, "iter ekstrem diklem");

  const plain = '{"version":2,"tables":{}}';
  const enc = await encryptJson(plain, "rahasia-panjang");
  assert(isEncrypted(enc), "format envelope");
  assert.equal(await decryptJson(enc, "rahasia-panjang"), plain, "dekripsi utuh");
  let failed = false;
  try {
    await decryptJson(enc, "sandi-salah-xyz");
  } catch {
    failed = true;
  }
  assert(failed, "kata sandi salah harus gagal");
});

await check("PIN: set/cek/ubah/hapus (UI), chat tak bisa set PIN", async () => {
  assert.equal(hasPin(), false, "awal tanpa PIN");
  assert.equal((await setPin("12")).ok, false, "format pendek ditolak");
  assert.equal((await setPin("1234")).ok, true, "PIN dipasang");
  assert(hasPin(), "PIN aktif");
  assert((await checkPin("1234")).ok, "PIN benar");
  assert(!(await checkPin("0000")).ok, "PIN salah");

  assert.equal((await changePin("0000", "5678")).ok, false, "PIN lama salah ditolak");
  assert.equal((await changePin("1234", "5678")).ok, true, "PIN diganti");
  assert((await checkPin("5678")).ok, "PIN baru berlaku");
  assert(!dbmod.exportAll().includes("pin_hash"), "PIN tak boleh ikut backup");

  assert.equal((await removePin("0000")).ok, false, "hapus dengan PIN salah ditolak");
  assert(hasPin(), "PIN tetap ada");
  assert.equal((await removePin("5678")).ok, true, "hapus PIN");
  assert.equal(hasPin(), false, "PIN mati");

  const chat = await handleMessage("pin atur 1234");
  assert(chat.text.includes("tidak dikenali"), "perintah PIN chat ditolak");
  assert.equal(dbmod.getSetting("pin_hash"), null, "chat tak bisa set PIN");
});

await check("backup kunci: file terenkripsi & bisa dipulihkan", async () => {
  const r = await handleMessage("backup kunci sandi-panjang-2026");
  assert(!!r.file, "harus ada file");
  assert(r.file!.name.endsWith(".enc.json"), "nama file terenkripsi");
  assert(isEncrypted(r.file!.content), "isi harus envelope");
  assert(!r.file!.content.includes("transactions"), "data tak boleh plaintext");

  const plain = await decryptJson(r.file!.content, "sandi-panjang-2026");
  const before = count();
  dbmod.importAll(plain);
  assert.equal(count(), before, "restore menghasilkan jumlah tx sama");

  const short = await handleMessage("backup kunci pendek");
  assert(!short.file && short.text.includes("minimal 8"), "tolak sandi pendek");
});

await check("parser korpus: kalimat nyata", async () => {
  for (const c of PARSER_CASES) {
    const p = parseLocal(c.input);
    assert(p, `tak terparse: ${c.input}`);
    assert.equal(p!.result.tipe, c.tipe, `${c.input}: tipe`);
    assert.equal(p!.result.kategori, c.kategori, `${c.input}: kategori`);
    assert.equal(p!.result.jumlah, c.jumlah, `${c.input}: jumlah`);
    assert.equal(p!.confidence, c.confidence, `${c.input}: confidence`);
    if (c.tanggal) assert.equal(p!.result.tanggal, c.tanggal, `${c.input}: tanggal`);
  }
});

await check("backup hanya ditandai setelah file benar-benar disimpan", async () => {
  dbmod.setSetting("last_backup_at", null);
  const r = await handleMessage("backup");
  assert(!!r.file, "harus ada file");
  assert.equal(dbmod.getSetting("last_backup_at"), null, "belum ditandai sebelum unduh");
});

await check("anggaran: set, peringatan 80%/tembus, list, hapus", async () => {
  await handleMessage("anggaran Hiburan 100rb");
  assert((await handleMessage("anggaran")).text.includes("Hiburan"));
  const r80 = await handleMessage("nonton 90rb");
  assert(r80.text.includes("Anggaran") && !r80.text.includes("tembus"), "harus peringatan 80%");
  const r100 = await handleMessage("nonton 20rb");
  assert(r100.text.includes("tembus"), "harus peringatan tembus");
  await handleMessage("anggaran hapus Hiburan");
  assert(!(await handleMessage("anggaran")).text.includes("Hiburan"));
});

await check("laporan / grafik / cari tidak kosong", async () => {
  assert((await handleMessage("laporan")).text.length > 0);
  assert((await handleMessage("grafik")).text.length > 0);
  assert((await handleMessage("cari kopi")).text.length > 0);
});

await check("grafik bar kategori mengikuti persentase total", async () => {
  const out = buildGrafik({
    label: "uji",
    masuk: 0,
    keluar: 100000,
    keluarCats: [
      { kategori: "A", total: 50000 },
      { kategori: "B", total: 30000 },
      { kategori: "C", total: 20000 },
    ],
    masukCats: [],
    daily: [],
  });
  const lines = out.split("\n");
  const getLine = (name: string) => {
    const l = lines.find((x) => x.startsWith(name + " "));
    assert(l, "baris kategori " + name);
    return l!;
  };
  const frac = (name: string) => {
    const m = getLine(name).match(/[█▌░]{10}/);
    assert(m, "bar 10 sel untuk " + name);
    return (m![0].match(/█/g)?.length ?? 0) / 10 + (m![0].match(/▌/g)?.length ?? 0) * 0.05;
  };
  assert.equal(frac("A"), 0.5, "A 50% = setengah bar, bukan penuh");
  assert.equal(frac("B"), 0.3, "B 30% = 3 sel");
  assert.equal(frac("C"), 0.2, "C 20% = 2 sel");
  assert(getLine("A").includes("50%"), "label persen A 50%");
  assert(getLine("B").includes("30%"), "label persen B 30%");
  assert(getLine("C").includes("20%"), "label persen C 20%");

  // 47% = 9 setengah-sel = 4 penuh + 1 setengah (4,5 sel), bukan 5 penuh.
  const out47 = buildGrafik({
    label: "uji47",
    masuk: 0,
    keluar: 100,
    keluarCats: [
      { kategori: "Tagihan", total: 47 },
      { kategori: "Lain", total: 53 },
    ],
    masukCats: [],
    daily: [],
  });
  const line47 = out47.split("\n").find((l) => l.startsWith("Tagihan "))!;
  assert(line47.includes("47%"), "label Tagihan 47%");
  assert.equal(
    line47.match(/[█▌░]{10}/)?.[0],
    "████▌░░░░░",
    "bar 47% = 4 penuh + 1 setengah (4,5 sel)"
  );
});

await check("laporan paket: banding, arus kas, top, akun", async () => {
  const banding = await handleMessage("laporan banding");
  assert(banding.text.includes("Banding"), "banding harus ada");
  assert(banding.text.includes("vs"), "harus ada pembanding");

  const kas = await handleMessage("laporan arus kas 6");
  assert(kas.text.includes("Arus kas 6 bulan"), "arus kas");
  assert(kas.svg?.startsWith("<svg") && kas.svg!.endsWith("</svg>"), "arus kas punya svg valid");

  const kasAkun = await handleMessage("laporan arus kas bsi 6");
  assert(kasAkun.text.includes("· BSI"), "arus kas filter akun");
  const trenAkun = await handleMessage("grafik tren gopay 6");
  assert(trenAkun.text.includes("· GoPay"), "tren filter akun");

  const top = await handleMessage("laporan top 5");
  assert(top.text.includes("Top"), "top pengeluaran");

  const akun = await handleMessage("laporan akun bsi");
  assert(akun.text.includes("Akun BSI"), "laporan per akun");
  assert(akun.text.includes("Saldo sekarang"), "saldo akun ikut");

  const bad = await handleMessage("laporan banding zzz");
  assert(bad.text.includes("tidak dikenali"), "periode ngawur ditolak");
});

await check("grafik SVG: donut komposisi & tren 6 bulan", async () => {
  const donut = await handleMessage("grafik komposisi");
  assert(donut.svg?.startsWith("<svg") && donut.svg!.endsWith("</svg>"), "donut svg valid");
  assert(donut.text.includes("Komposisi"), "legend komposisi");

  const tren = await handleMessage("grafik tren 6");
  assert(tren.svg?.startsWith("<svg") && tren.svg!.endsWith("</svg>"), "tren svg valid");
  assert((tren.svg!.match(/<rect /g) ?? []).length >= 12, "6 bulan x 2 bar");
  assert(!tren.svg!.includes("NaN"), "tak boleh ada NaN");
});

await check("anggaran mingguan: cap minggu ini", async () => {
  await handleMessage("kategori tambah keluar UjiMinggu | ujiminggu");
  await handleMessage("anggaran UjiMinggu 100rb mingguan");
  const b = dbmod.getBudget("UjiMinggu")!;
  assert.equal(b.periode, "mingguan", "periode mingguan tersimpan");
  assert.equal(b.rollover, 0, "rollover default mati");

  const r80 = await handleMessage("ujiminggu 90rb");
  assert(r80.text.includes("Anggaran UjiMinggu") && r80.text.includes("minggu ini"), "peringatan mingguan");
  const r100 = await handleMessage("ujiminggu 20rb");
  assert(r100.text.includes("tembus minggu ini"), "tembus mingguan");

  const upd = await handleMessage("anggaran UjiMinggu 200rb");
  assert(upd.text.includes("/minggu"), "update tanpa periode tetap mingguan");

  await handleMessage("anggaran hapus UjiMinggu");
  for (const t of dbmod.listAll()) if (t.kategori === "UjiMinggu") dbmod.deleteTx(t.id);
});

await check("previousMonthPeriod: bulan kalender, bukan 30 hari", async () => {
  const { parsePeriod, previousMonthPeriod } = await import("./dates");
  const q = previousMonthPeriod(parsePeriod("2026-03")!);
  assert.equal(q.from, "2026-02-01", "mulai tanggal 1");
  assert.equal(q.to, "2026-02-28", "akhir bulan Februari");
});

await check("anggaran rollover: carry periode lalu bisa negatif", async () => {
  const { parsePeriod, previousMonthPeriod } = await import("./dates");
  const prev = previousMonthPeriod(parsePeriod("")!);
  await handleMessage("anggaran UjiRoll 100rb");
  await handleMessage("anggaran rollover UjiRoll");
  const b = dbmod.getBudget("UjiRoll")!;
  assert.equal(b.rollover, 1, "rollover aktif");

  const t = dbmod.addTx({
    tanggal: prev.from,
    jumlah: 120_000,
    tipe: "keluar",
    kategori: "UjiRoll",
  });
  const list = await handleMessage("anggaran");
  assert(list.text.includes("UjiRoll [bulanan ↻]"), "badge periode + rollover");
  assert(list.text.includes("Rp80.000"), "limit efektif = 100rb - 20rb carry");
  assert(list.text.includes("carry -Rp20.000"), "carry negatif tampil");

  await handleMessage("anggaran no-rollover UjiRoll");
  assert.equal(dbmod.getBudget("UjiRoll")!.rollover, 0, "rollover bisa dimatikan");
  await handleMessage("anggaran hapus UjiRoll");
  dbmod.deleteTx(t.id);
});

await check("import dari UI bisa di-undo", async () => {
  const bkp = dbmod.exportAll();
  const total = count();
  dbmod.deleteAllTx();
  assert.equal(count(), 0, "kosong sebelum import");
  importJsonWithUndo(bkp);
  assert.equal(count(), total, "import memulihkan jumlah");
  const u = await handleMessage("undo");
  assert(u.text.includes("Dibatalkan"), "pesan undo");
  assert.equal(count(), 0, "undo mengembalikan kondisi sebelum import");
});

await check("hapus semua kategori tidak memunculkan seed default lagi", async () => {
  for (const c of dbmod.listCategories()) dbmod.deleteCategory(c.id);
  assert.equal(dbmod.listCategories().length, 0, "kategori kosong");
  initDb(mini);
  assert.equal(dbmod.listCategories().length, 0, "init ulang tidak re-seed");
});

await check("budgetOverview & dashboardData (untuk UI)", async () => {
  await handleMessage("kategori tambah keluar UjiDash | ujidash");
  await handleMessage("anggaran UjiDash 100rb");
  await handleMessage("ujidash 30rb");
  const b = budgetOverview().find((x) => x.kategori === "UjiDash");
  assert(b && b.spent >= 30000 && b.effective >= 100000, "budget overview terhitung");
  const d = dashboardData();
  assert(typeof d.totalSaldo === "number" && !!d.label, "dashboard data terisi");
  assert(typeof d.today.count === "number" && typeof d.today.keluar === "number", "today terisi");
  await handleMessage("anggaran hapus UjiDash");
  await handleMessage("kategori hapus UjiDash");
});

await check("checkIntegrity mendeteksi anggaran yatim", async () => {
  dbmod.setBudget("HantuX", 100_000);
  const issues = dbmod.checkIntegrity();
  assert(issues.some((x) => x.includes("HantuX")), "anggaran tanpa kategori terdeteksi");
  dbmod.deleteBudget("HantuX");
  assert(!dbmod.checkIntegrity().some((x) => x.includes("HantuX")), "hilang setelah dihapus");
});

await check("reset akun/kategori/semua + backup", async () => {
  // reset akun: transaksi + akun dihapus, default dibuat ulang.
  await handleMessage("makan siang 10rb");
  const ra = await handleMessage("reset akun");
  assert(ra.file, "reset akun menyertakan backup");
  assert.equal(dbmod.listAccounts().length, 8, "akun default dibuat ulang");
  assert.equal(count(), 0, "transaksi ikut terhapus");
  assert(dbmod.getAccountByName("BSI"), "BSI default ada lagi");

  // reset kategori: semua kategori + anggaran dihapus.
  await handleMessage("kategori tambah UjiReset | ujireset");
  await handleMessage("anggaran UjiReset 100rb");
  const rk = await handleMessage("reset kategori");
  assert(rk.file, "reset kategori menyertakan backup");
  assert.equal(dbmod.listCategories().length, 0, "kategori kosong");
  assert.equal(dbmod.getBudget("UjiReset"), undefined, "anggaran ikut terhapus");

  // reset semua: pabrik (akun + kategori default), settings direset.
  await handleMessage("makan 5rb");
  const rs = await handleMessage("reset semua");
  assert(rs.file, "reset semua menyertakan backup");
  assert.equal(dbmod.listCategories().length, 11, "kategori default kembali");
  assert.equal(dbmod.listAccounts().length, 8, "akun default kembali");
  assert.equal(count(), 0, "transaksi kosong");
  assert.equal(dbmod.getSetting("cmd_aliases"), null, "settings direset");
});

function relativeLuminance(color: string): number {
  // Mendukung hex (#rgb/#rrggbb) dan rgb()/rgba() karena tema Glass memakai
  // warna semi-transparan. Alpha diabaikan (lapisan tetap cukup pekat).
  let parts: number[] | null = null;
  const m = color.trim().match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    parts = m[1]
      .split(",")
      .slice(0, 3)
      .map((x) => Number(x.trim()));
  } else {
    const raw = color.replace("#", "");
    const full =
      raw.length === 3
        ? raw
            .split("")
            .map((c) => c + c)
            .join("")
        : raw;
    parts = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  }
  if (!parts || parts.some((n) => !Number.isFinite(n))) {
    return Number.NaN;
  }
  const rgb = parts.map((n) => {
    const c = n / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

await check("tema: token lengkap & kontras WCAG AA", async () => {
  const required = [
    "--bg",
    "--app-bg",
    "--surface",
    "--surface-2",
    "--surface-3",
    "--surface-4",
    "--border",
    "--text",
    "--muted",
    "--accent",
    "--accent-2",
    "--bubble-out",
    "--bubble-out-text",
    "--on-accent",
    "--danger",
    "--danger-text",
    "--danger-bg",
    "--danger-bg-hover",
    "--warning",
    "--code-bg",
    "--editor-bg",
    "--wallpaper",
    "--chart-1",
    "--chart-8",
  ];
  const ids = new Set<string>();
  for (const theme of THEMES) {
    assert(!ids.has(theme.id), "id tema unik: " + theme.id);
    ids.add(theme.id);
    const vars = themeVars(theme);
    for (const key of required) assert(vars[key], `${theme.id}: token ${key} kosong`);

    const pairs: Array<[string, string, string]> = [
      ["--text", "--bg", "text/bg"],
      ["--muted", "--bg", "muted/bg"],
      ["--muted", "--surface-2", "muted/surface-2"],
      ["--muted", "--surface-3", "muted/surface-3"],
      ["--accent", "--surface-2", "accent/surface-2"],
      ["--danger", "--surface-2", "danger/surface-2"],
      ["--on-accent", "--accent", "on-accent/accent"],
      ["--bubble-out-text", "--bubble-out", "bubble-out"],
      ["--danger-text", "--bg", "danger-text/bg"],
    ];
    for (const [fg, bg, label] of pairs) {
      const ratio = contrastRatio(vars[fg], vars[bg]);
      assert(ratio >= 4.5, `${theme.id} ${label} ${ratio.toFixed(2)} < 4.5`);
    }
  }
});

await check("folder: izin & label tombol", async () => {
  let requested = 0;
  const handle = {
    name: "Backup",
    kind: "directory",
    queryPermission: async () => "prompt",
    requestPermission: async () => {
      requested++;
      return "granted";
    },
    getFileHandle: async () => ({
      createWritable: async () => ({ write: async () => {}, close: async () => {} }),
    }),
  } as never;

  assert.equal(await folderPermission(handle, false), false);
  assert.equal(requested, 0, "query saja tidak boleh meminta izin");
  assert.equal(await folderPermission(handle, true), true);
  assert.equal(requested, 1, "requestPermission dipanggil sekali");

  assert.equal(folderButtonLabel(false, false), "Pilih folder auto-backup");
  assert.equal(folderButtonLabel(true, true), "Izinkan folder tersimpan");
  assert.equal(folderButtonLabel(true, false), "Ganti folder…");
  assert.equal(folderAction(false, true), "pick");
});

await check("header: ringkas rupiah (shortRp)", async () => {
  assert.equal(shortRp(10_000_000), "10jt");
  assert.equal(shortRp(1_500_000), "1,5jt");
  assert.equal(shortRp(500_000), "500rb");
  assert.equal(shortRp(2_000_000_000), "2M");
  assert.equal(shortRp(750), "750");
});

await check("auto-kategori dari riwayat (lokal, tanpa AI)", async () => {
  const a = dbmod.addTx({ jumlah: 20000, tipe: "keluar", kategori: "Makanan", catatan: "padang", account_id: null });
  const b = dbmod.addTx({ jumlah: 25000, tipe: "keluar", kategori: "Makanan", catatan: "padang", account_id: null });
  const r = await handleMessage("padang 30000");
  assert.equal(r.txs?.[0]?.kategori, "Makanan", "kategori ditebak dari riwayat");
  assert(!r.text.includes("diproses AI"), "tidak memanggil AI");
  assert(r.text.includes("ditebak dari riwayat"), "ada catatan tebakan");
  dbmod.deleteTx(a.id);
  dbmod.deleteTx(b.id);
});

await check("auto-kategori: tanpa dukungan riwayat tetap Lainnya", async () => {
  const r = await handleMessage("zqxwk 50000");
  assert.equal(r.txs?.[0]?.kategori, "Lainnya", "tanpa riwayat -> Lainnya");
});

await check("deteksi langganan: pola bulanan nominal sama", async () => {
  const tgls = ["2026-01-05", "2026-02-05", "2026-03-05"];
  const ids = tgls.map(
    (tanggal) =>
      dbmod.addTx({ jumlah: 54900, tipe: "keluar", kategori: "Hiburan", catatan: "spotify", tanggal, account_id: null }).id
  );
  const s = detectSubscriptions().find((x) => x.jumlah === 54900);
  assert(s, "langganan terdeteksi");
  assert.equal(s!.count, 3, "3 kejadian");
  assert.equal(s!.hari, 5, "tanggal 5");
  assert.equal(s!.catatan, "Spotify", "label vendor");
  ids.forEach((id) => dbmod.deleteTx(id));
});

await check("deteksi langganan: nominal acak/jarak tak wajar tak terdeteksi", async () => {
  const a = dbmod.addTx({ jumlah: 33333, tipe: "keluar", kategori: "Lainnya", catatan: "acak satu", tanggal: "2026-01-10", account_id: null });
  const b = dbmod.addTx({ jumlah: 33333, tipe: "keluar", kategori: "Lainnya", catatan: "acak dua", tanggal: "2026-01-20", account_id: null });
  assert(!detectSubscriptions().some((x) => x.jumlah === 33333), "bukan langganan");
  dbmod.deleteTx(a.id);
  dbmod.deleteTx(b.id);
});

await check("dashboard++: net worth, proyeksi, tren 6 bln", async () => {
  const d = dashboardData();
  assert.equal(d.netWorth, d.totalSaldo + d.piutang - d.utang, "net worth = saldo + piutang - utang");
  assert.equal(d.trend.length, 6, "tren 6 bulan");
  assert(typeof d.projNet === "number" && Number.isFinite(d.projNet), "proyeksi net");
  assert(typeof d.avg3Net === "number" && Number.isFinite(d.avg3Net), "rata-rata net 3 bln");
});

await check("target: buat, isi, ambil, hapus", async () => {
  const c = await handleMessage("target Liburan 5jt");
  assert(c.text.includes("dibuat"), "target dibuat");
  const i = await handleMessage("target isi Liburan 1jt");
  assert(i.text.includes("Rp1.000.000"), "terkumpul 1jt");
  const a = await handleMessage("target ambil Liburan 200rb");
  assert(a.text.includes("Rp800.000"), "sisa 800rb");
  const list = await handleMessage("target");
  assert(list.text.includes("Liburan"), "tampil di daftar");
  const d = await handleMessage("target hapus Liburan");
  assert(d.text.includes("dihapus"), "dihapus");
});

await check("target: tempo tersimpan + ikut backup", async () => {
  await handleMessage("target Motor 6jt tempo 2027-12-31");
  const list = await handleMessage("target");
  assert(list.text.includes("2027-12-31"), "tempo tersimpan");
  assert(dbmod.exportAll().includes("Motor"), "goals ikut export backup");
  await handleMessage("target hapus Motor");
});

await check("alokasi 50/30/20: hitung kelompok & konsistensi", async () => {
  await handleMessage("gaji 10jt");
  await handleMessage("makan 3jt");
  await handleMessage("nonton 1jt");
  const r = await handleMessage("alokasi");
  assert(r.text.includes("Kebutuhan") && r.text.includes("Keinginan"), "baris alokasi ada");
  const a = dashboardData().alloc;
  assert(a.income >= 10_000_000, "income terhitung");
  assert(a.needs >= 3_000_000, "needs (Makanan) terhitung");
  assert(a.wants >= 1_000_000, "wants (Hiburan) terhitung");
  assert.equal(
    a.unallocated,
    a.income - a.needs - a.wants - a.savings,
    "unallocated = income - needs - wants - savings"
  );
  assert.equal(a.targetNeeds, Math.round(a.income * 0.5), "target needs 50%");
});

await check("kategori ikon kustom terbaca di transaksi", async () => {
  await handleMessage("kategori tambah Ujikon | ujikon");
  const r = await handleMessage("kategori ikon Ujikon kesehatan");
  assert(r.text.includes("kesehatan"), "ikon tersimpan");
  const t = await handleMessage("ujikon 10rb");
  assert.equal(t.txs?.[0]?.ikon, "kesehatan", "transaksi membawa ikon kategori");
  await handleMessage("kategori hapus Ujikon");
});

await check("skor kesehatan 0-100 & faktor", async () => {
  const h = dashboardData().health;
  assert(h.score != null && h.score >= 0 && h.score <= 100, "skor dalam 0-100");
  assert.equal(h.factors.length, 4, "4 pilar");
  assert(h.tier.length > 0, "tier terisi");
  assert(h.period.length > 0, "label periode terisi");
  assert(h.readiness !== "empty", "data smoke sudah cukup");
  const active = h.factors.filter((f) => f.active);
  assert(active.length > 0, "ada komponen aktif");
  assert(active.every((f) => f.weight > 0), "komponen aktif punya bobot");
  const effSum = active.reduce((a, f) => a + f.effectiveWeight, 0);
  assert(Math.abs(effSum - 100) < 0.5, "bobot efektif komponen aktif berjumlah 100%");
  const wsum = active.reduce((a, f) => a + f.weight, 0);
  const expected = Math.round(active.reduce((a, f) => a + f.score * f.weight, 0) / wsum);
  assert.equal(h.score, expected, "skor = rata-rata berbobot komponen aktif (redistribusi)");
  assert.equal(h.activeWeight, wsum, "total bobot aktif dilaporkan");
  const debt = h.factors.find((f) => f.key === "debt")!;
  if (!debt.active) {
    assert.equal(debt.score, 0, "tanpa utang tidak diberi skor 100");
    assert.equal(debt.weight, 0, "tanpa utang tidak dinilai");
    assert.equal(debt.effectiveWeight, 0, "tanpa utang tanpa bobot efektif");
  }
  const r = await handleMessage("skor");
  assert(r.text.includes("/100"), "perintah skor jalan");
  assert(!r.text.includes("Cukup"), "label lama Cukup tidak dipakai lagi");
});

await check("skor kesehatan per periode & tanpa pemasukan", async () => {
  const h = dashboardData("2020-01").health;
  assert(h.period.toLowerCase().includes("2020"), "label periode mengikuti argumen");
  const cf = h.factors.find((f) => f.key === "cashflow")!;
  assert.equal(cf.weight, 0, "arus kas tak dinilai tanpa aktivitas");
  assert.equal(cf.active, false, "arus kas nonaktif tanpa aktivitas");
  assert.equal(cf.score, 0, "skor arus kas nol saat tidak dinilai");
  const r = await handleMessage("skor 2020-01");
  assert(r.text.includes("2020"), "perintah skor menerima periode");
});

await check("skor lampau: periode tanpa data & saldoAsOf", async () => {
  const h = dashboardData("2020-01").health;
  const cf = h.factors.find((f) => f.key === "cashflow")!;
  assert.equal(cf.status, "Belum ada aktivitas", "status arus kas tanpa aktivitas");
  assert.equal(dbmod.activeDaysBetween("2020-01-01", "2020-01-31"), 0, "tanpa aktivitas 2020");
  assert.equal(dbmod.saldoAsOf("2999-12-31"), dbmod.saldo(), "saldoAsOf(akhir) = saldo sekarang");
});


await check("peringatan duplikat transaksi dalam 2 menit", async () => {
  const r1 = await handleMessage("kopi duplikat 23rb bsi");
  assert(r1.txs?.length === 1, "tx pertama masuk");
  const r2 = await handleMessage("kopi duplikat 23rb bsi");
  assert(r2.text.includes("Mirip transaksi #"), "peringatan duplikat muncul");
  await handleMessage(`hapus #${r1.txs![0].id} #${r2.txs![0].id}`);
});

await check("dashboardData menerima parameter periode bulan", async () => {
  const d = dashboardData("2026-01");
  assert.equal(d.ym, "2026-01", "ym sesuai parameter");
  assert(d.label.toLowerCase().includes("januari"), "label bulan sesuai");
});

await check("bayar utang dengan @akun memotong saldo akun", async () => {
  const bsi = dbmod.getAccountByName("BSI")!;
  const before = dbmod.accountBalance(bsi.id);
  await handleMessage("utang 50rb ke cindy");
  const r = await handleMessage("bayar utang cindy 20rb @bsi");
  assert(r.txs?.length === 1, "transaksi pengeluaran dibuat");
  assert.equal(before - dbmod.accountBalance(bsi.id), 20_000, "saldo BSI terpotong 20rb");
  assert.equal(dbmod.debtTotals().utang, 30_000, "sisa utang 30rb");
  await handleMessage("undo");
  for (const d of dbmod.listDebts(false)) dbmod.deleteDebt(d.id);
});

await check("target isi dengan @akun memotong saldo akun", async () => {
  const bsi = dbmod.getAccountByName("BSI")!;
  const before = dbmod.accountBalance(bsi.id);
  await handleMessage("target UjiAkun 1jt");
  const r = await handleMessage("target isi UjiAkun 100rb @bsi");
  assert(r.txs?.length === 1, "transaksi tabungan dibuat");
  assert.equal(before - dbmod.accountBalance(bsi.id), 100_000, "saldo BSI terpotong 100rb");
  assert.equal(dbmod.getGoalByName("UjiAkun")!.terkumpul, 100_000, "terkumpul 100rb");
  await handleMessage("undo");
  await handleMessage("target hapus UjiAkun");
});


await check("tag lintas kategori: daftar & rekap #tag", async () => {
  const t1 = await handleMessage("makan siang 50rb #liburan");
  const t2 = await handleMessage("tiket kereta 200rb #liburan");
  const list = await handleMessage("tag");
  assert(list.text.includes("#liburan"), "daftar tag memuat #liburan");
  const detail = await handleMessage("tag #liburan");
  assert(detail.text.includes("2 transaksi"), "jumlah transaksi tag benar");
  assert(detail.text.includes("Rp250.000"), "total keluar lintas kategori benar");
  assert(dbmod.listTags().includes("#liburan"), "listTags memuat #liburan");
  const filtered = dbmod.searchTx("", { tag: "#liburan" });
  assert.equal(filtered.length, 2, "searchTx filter tag menemukan 2 transaksi");
  await handleMessage(`hapus #${t1.txs![0].id} #${t2.txs![0].id}`);
});

await check("import CSV menambah transaksi & bisa di-undo", async () => {
  const before = count();
  const sampleCsv = [
    "id,tanggal,tipe,akun,kategori,jumlah,catatan",
    "1,2026-10-01,keluar,BSI,Makanan,45000,nasi padang #csvtest",
    "2,2026-10-02,masuk,BSI,Gaji,1000000,bonus #csvtest",
    ",,,,selisih,955000,Rp955.000",
  ].join("\r\n");
  const res = importCsvWithUndo(sampleCsv);
  assert.equal(res.imported, 2, "2 baris diimport, baris selisih dilewati");
  assert.equal(count(), before + 2, "jumlah transaksi bertambah 2");
  await handleMessage("undo");
  assert.equal(count(), before, "import CSV bisa dibatalkan dengan undo");
});

await check("parser: tolak nomor telepon, angka > 1T, dan batas kata k", async () => {
  assert.equal(parseLocal("08123456789"), null, "nomor HP tanpa satuan diabaikan");
  assert.equal(parseLocal("beli 99999999999999"), null, "angka > 1 triliun ditolak");
  const rKopi = parseLocal("5 kopi");
  assert.equal(rKopi?.result.jumlah, 5, "5 kopi bukan 5000");
  const rKg = parseLocal("10 kg");
  assert.equal(rKg?.result.jumlah, 10, "10 kg bukan 10000");
});

await check("import CSV: duplikat, tanggal invalid, transfer dilewati", async () => {
  const sample = [
    "tanggal,tipe,akun,kategori,jumlah,catatan",
    "2026-10-01,keluar,BSI,Makanan,25000,kopi #csvdup",
    "2026-10-02,masuk,BSI,Gaji,1000000,bonus #csvdup",
  ].join("\r\n");
  const first = importCsvWithUndo(sample);
  assert.equal(first.imported, 2, "2 baris pertama diimport");

  // Impor ulang CSV yang sama -> dicegah duplikat.
  const dupRes = importCsvWithUndo(sample);
  assert.equal(dupRes.imported, 0, "impor ulang tidak menggandakan");
  assert.equal(dupRes.duplicates, 2, "2 duplikat terdeteksi");

  // Tanggal tak valid & transfer dilewati.
  const badCsv = [
    "tanggal,tipe,akun,kategori,jumlah,catatan",
    "2026-02-30,keluar,BSI,Makanan,10000,tanggal salah",
    "2026-10-03,keluar,BSI,Transfer,50000,tf ke gopay",
  ].join("\r\n");
  const badRes = importCsvWithUndo(badCsv);
  assert.equal(badRes.imported, 0, "tanggal salah & transfer dilewati");
  assert.equal(badRes.skipped, 2, "2 baris dilewati");
});

await check("dates: peringatan untuk tanggal tidak valid & tanggal masa depan", async () => {
  const rInv = await handleMessage("2026-02-30 makan 25rb");
  assert(rInv.txs?.length === 1, "transaksi tetap tercatat");
  assert(rInv.text.includes("tidak valid"), "peringatan tanggal tidak valid muncul");
  const rFut = await handleMessage("2099-01-15 makan 25rb");
  assert(rFut.txs?.length === 1, "transaksi masa depan tetap tercatat");
  assert(rFut.text.includes("masa depan"), "peringatan tanggal masa depan muncul");
  await handleMessage(`hapus #${rInv.txs![0].id} #${rFut.txs![0].id}`);
});

await check("kategori kelompok: pemetaan 50/30/20 kustom & roundtrip backup", async () => {
  await handleMessage("kategori tambah keluar KosKustom | koskustom");
  await handleMessage("kategori kelompok KosKustom kebutuhan");
  await handleMessage("kategori tambah keluar EmasKustom | emaskustom");
  await handleMessage("kategori kelompok EmasKustom tabungan");

  const t1 = await handleMessage("koskustom 500rb");
  const t2 = await handleMessage("emaskustom 1jt");
  const alloc = dashboardData().alloc;
  assert(alloc.needs >= 500_000, "KosKustom masuk needs");
  assert(alloc.savings >= 1_000_000, "EmasKustom masuk savings tercatat");

  const snap = dbmod.exportAll();
  assert(snap.includes('"kelompok":"kebutuhan"'), "kelompok ikut export backup");
  dbmod.importAll(snap);
  assert.equal(dbmod.getCategoryByName("KosKustom")?.kelompok, "kebutuhan", "kelompok bertahan setelah restore");
  assert.equal(dbmod.getCategoryByName("EmasKustom")?.kelompok, "tabungan", "kelompok tabungan bertahan");

  await handleMessage(`hapus #${t1.txs![0].id} #${t2.txs![0].id}`);
  await handleMessage("kategori hapus KosKustom");
  await handleMessage("kategori hapus EmasKustom");
});

await check("backup: inspectBackup valid & tolak file rusak tanpa ubah DB", async () => {
  const before = count();
  const snap = dbmod.exportAll();
  const info = dbmod.inspectBackup(snap);
  assert.equal(info.transactions, before, "inspectBackup hitung transaksi akurat");
  assert(info.accounts >= 1, "inspectBackup hitung akun");
  assert.equal(count(), before, "inspectBackup tidak mengubah DB");

  let threw = false;
  try {
    dbmod.inspectBackup('{"version":2,"tables":{"transactions":"bukan-array"}}');
  } catch {
    threw = true;
  }
  assert(threw, "inspectBackup menolak struktur tabel rusak");
  assert(dbmod.countTxSince("2000-01-01") >= 0, "countTxSince mengembalikan angka valid");
});

await check("kategori kelompok: alias masa-depan/future & auto", async () => {
  await handleMessage("kategori tambah keluar DanaKustom | danakustom");
  const r1 = await handleMessage("kategori kelompok DanaKustom masa-depan");
  assert(r1.text.includes("masa depan"), "balasan memakai label masa depan");
  assert.equal(
    dbmod.getCategoryByName("DanaKustom")?.kelompok,
    "tabungan",
    "alias masa-depan dipetakan ke tabungan"
  );
  await handleMessage("kategori kelompok DanaKustom future");
  assert.equal(dbmod.getCategoryByName("DanaKustom")?.kelompok, "tabungan", "alias future juga valid");
  await handleMessage("kategori kelompok DanaKustom auto");
  assert.equal(dbmod.getCategoryByName("DanaKustom")?.kelompok, null, "auto mengosongkan kelompok");
  await handleMessage("kategori hapus DanaKustom");
});

await check("edit massal (multi-ID ubah), gabung kategori/akun, & duplikat (1 langkah undo)", async () => {
  const t1 = (await handleMessage("kopi massal 20rb bsi")).txs![0];
  const t2 = (await handleMessage("kopi massal 20rb bsi")).txs![0];

  // Deteksi duplikat (tanpa hapus otomatis)
  const dups = dbmod.findDuplicateGroups();
  assert(dups.some((g) => g.txs.length >= 2 && g.jumlah === 20_000), "grup duplikat terdeteksi");
  const dupCmd = await handleMessage("duplikat");
  assert(dupCmd.text.includes("berpotensi duplikat"), "perintah duplikat tampil");

  // Multi-ID ubah kategori & tag (1 langkah undo)
  const uCat = await handleMessage(`ubah #${t1.id} #${t2.id} kategori Belanja`);
  assert(uCat.text.includes("2 transaksi"), "multi-ID ubah kategori");
  assert.equal(dbmod.getTx(t1.id)!.kategori, "Belanja");
  assert.equal(dbmod.getTx(t2.id)!.kategori, "Belanja");
  await handleMessage("undo");
  assert.equal(dbmod.getTx(t1.id)!.kategori, "Makanan", "undo 1 langkah kembalikan 2 tx");

  await handleMessage(`ubah ${t1.id} ${t2.id} tag #batch`);
  assert(dbmod.getTx(t1.id)!.catatan?.includes("#batch"), "tag massal ditambahkan");
  await handleMessage(`ubah ${t1.id} ${t2.id} hapustag #batch`);
  assert(!dbmod.getTx(t1.id)!.catatan?.includes("#batch"), "tag massal dihapus");

  // Gabung kategori
  await handleMessage("kategori tambah keluar SrcKat | srckat");
  const tKat = (await handleMessage("srckat 15rb")).txs![0];
  const mKat = await handleMessage("kategori gabung SrcKat ke Makanan");
  assert(mKat.text.includes("digabung"), "gabung kategori sukses");
  assert.equal(dbmod.getCategoryByName("SrcKat"), undefined, "kategori sumber terhapus");
  assert.equal(dbmod.getTx(tKat.id)!.kategori, "Makanan", "tx kategori sumber pindah");
  await handleMessage("undo");
  assert(dbmod.getCategoryByName("SrcKat"), "undo kembalikan kategori sumber");

  // Gabung akun (saldo awal + transfer internal)
  await handleMessage("akun tambah SrcAcc bank saldo 100rb");
  await handleMessage("akun tambah DstAcc bank saldo 200rb");
  await handleMessage("transfer 50rb SrcAcc ke DstAcc");
  const mAcc = await handleMessage("akun gabung SrcAcc ke DstAcc");
  assert(mAcc.text.includes("digabung"), "gabung akun sukses");
  assert.equal(dbmod.getAccountByName("SrcAcc"), undefined, "akun sumber terhapus");
  assert.equal(dbmod.accountBalance(dbmod.getAccountByName("DstAcc")!.id), 300_000, "saldo gabungan utuh 300rb");
  await handleMessage("undo");
  assert(dbmod.getAccountByName("SrcAcc"), "undo kembalikan akun sumber");

  // Bersihkan data uji
  await handleMessage(`hapus #${t1.id} #${t2.id} #${tKat.id}`);
  await handleMessage("kategori hapus SrcKat");
  await handleMessage("akun hapus SrcAcc");
  await handleMessage("akun hapus DstAcc");
});

await check("patungan (split bill): sama rata, split bebas, validasi, & 1 langkah undo", async () => {
  const bsi = dbmod.getAccountByName("BSI")!;
  const balBefore = dbmod.accountBalance(bsi.id);

  // 1. Sama rata: 100rb / 3 orang (saya + budi + andi)
  const eq = await handleMessage("patungan makan 100rb @bsi dengan budi, andi");
  assert.equal(eq.txs?.length, 1, "1 transaksi pengeluaran tercatat");
  assert.equal(balBefore - dbmod.accountBalance(bsi.id), 100_000, "saldo BSI terpotong 100rb");
  assert.equal(dbmod.debtTotals().piutang, 66_666, "piutang 2 teman = 33.333 x 2");
  await handleMessage("undo");
  assert.equal(dbmod.accountBalance(bsi.id), balBefore, "undo 1 langkah kembalikan saldo");
  assert.equal(dbmod.debtTotals().piutang, 0, "undo 1 langkah hapus piutang");

  // 2. Split bebas: 100rb (budi 35rb, andi 25rb -> porsi saya 40rb)
  const fr = await handleMessage("patungan makan 100rb @bsi budi 35rb, andi 25rb");
  assert.equal(fr.txs?.length, 1, "1 transaksi pengeluaran split bebas");
  assert(fr.text.includes("Rp40.000"), "porsi saya Rp40.000");
  assert.equal(dbmod.debtTotals().piutang, 60_000, "piutang teman 60rb");

  // 3. Validasi melebihi total ditolak
  const bad = await handleMessage("patungan makan 100rb budi 70rb, andi 50rb");
  assert(bad.text.includes("melebihi total"), "porsi melebihi total ditolak");

  await handleMessage("undo");
  assert.equal(dbmod.debtTotals().piutang, 0, "bersih setelah undo");
});

await check("laporan tahunan: ringkasan setahun & perbandingan antartahun", async () => {
  const r = await handleMessage("laporan tahunan 2026");
  assert(r.text.includes("Laporan Tahunan 2026"), "judul laporan tahunan");
  assert(r.text.includes("Masa Depan"), "baris Masa Depan tampil");
  assert(r.text.includes("vs 2025"), "pembanding tahun sebelumnya tampil");
});

await check("kategori 2026: default & migrasi keyword Gaji", async () => {
  const gaji = dbmod.getCategoryByName("Gaji")!;
  assert(gaji, "Gaji ada");
  assert(!gaji.keywords.includes("thr") && !gaji.keywords.includes("bonus"), "Gaji tanpa thr/bonus");
  const z = dbmod.getCategoryByName("Zakat");
  assert(z && z.tipe === "keluar", "Zakat keluar");
  const s = dbmod.getCategoryByName("Sedekah");
  assert(s && s.tipe === "keduanya", "Sedekah dua arah");
  const t = dbmod.getCategoryByName("THR & Bonus");
  assert(t && t.tipe === "masuk" && t.keywords.includes("thr") && t.keywords.includes("bonus"), "THR & Bonus masuk");

  // Simulasi DB lama: Gaji masih punya thr/bonus, Zakat & THR belum ada.
  dbmod.updateCategoryKeywords(gaji.id, [...gaji.keywords, "thr", "bonus"]);
  dbmod.deleteCategory(z!.id);
  dbmod.deleteCategory(t!.id);
  dbmod.setSetting("_migr_kategori_2026", null);
  initDb(mini);
  assert(dbmod.getCategoryByName("Zakat"), "migrasi menambah Zakat");
  assert(dbmod.getCategoryByName("THR & Bonus"), "migrasi menambah THR & Bonus");
  const gaji2 = dbmod.getCategoryByName("Gaji")!;
  assert.deepEqual(gaji2.keywords, ["gaji", "upah", "honor", "tunjangan"], "keyword Gaji bersih");
  initDb(mini);
  assert.equal(
    dbmod.listCategories().filter((c) => c.nama.toLowerCase() === "zakat").length,
    1,
    "migrasi idempoten, tidak duplikat"
  );
});

await check("kategori zakat/sedekah/THR: dikenali & tidak mendistorsi rutin", async () => {
  const pz = parseLocal("zakat 2,5jt")!;
  assert.equal(pz.result.kategori, "Zakat", "zakat -> Zakat");
  assert.equal(pz.result.tipe, "keluar", "zakat keluar");
  assert.equal(pz.confidence, "high", "zakat yakin tinggi");
  const pt = parseLocal("thr 5jt")!;
  assert.equal(pt.result.tipe, "masuk", "thr masuk");
  assert.equal(pt.result.kategori, "THR & Bonus", "thr -> THR & Bonus");
  assert.equal(pt.confidence, "high", "thr yakin tinggi");
  const pb = parseLocal("bonus 2jt")!;
  assert.equal(pb.result.kategori, "THR & Bonus", "bonus -> THR & Bonus");
  assert.equal(pb.confidence, "high", "bonus yakin tinggi");
  const ps = parseLocal("sedekah 100rb")!;
  assert.equal(ps.result.kategori, "Sedekah", "sedekah -> Sedekah");
  assert.equal(ps.result.tipe, "keluar", "sedekah keluar");
  const psi = parseLocal("terima sedekah 100rb")!;
  assert.equal(psi.result.kategori, "Sedekah", "terima sedekah -> Sedekah");
  assert.equal(psi.result.tipe, "masuk", "terima sedekah masuk");

  // Zakat = Masa Depan/savings, bukan kebutuhan/keinginan & tidak mengubah arus kas hidup.
  const allocBefore = dashboardData().alloc;
  const cfBefore = dashboardData().health.factors.find((f) => f.key === "cashflow")!;
  const zr = await handleMessage("zakat 1jt");
  assert.equal(last(zr)?.kategori, "Zakat", "transaksi zakat tersimpan");
  const allocAfter = dashboardData().alloc;
  assert.equal(allocAfter.savings - allocBefore.savings, 1_000_000, "zakat ke Masa Depan");
  assert.equal(allocAfter.needs, allocBefore.needs, "zakat bukan kebutuhan");
  assert.equal(allocAfter.wants, allocBefore.wants, "zakat bukan keinginan");
  const cfAfter = dashboardData().health.factors.find((f) => f.key === "cashflow")!;
  assert.equal(cfAfter.detail, cfBefore.detail, "zakat tidak mengubah detail arus kas");
  assert.equal(cfAfter.score, cfBefore.score, "zakat tidak mengubah skor arus kas");

  // Gaji rutin menaikkan rata-rata net rutin; THR tidak.
  const d = new Date();
  d.setMonth(d.getMonth() - 1, 10);
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
  const avg0 = dashboardData().avg3Net;
  const gr = await handleMessage(`${ymd} gaji 3jt`);
  assert.equal(last(gr)?.kategori, "Gaji", "gaji rutin -> Gaji");
  const avg1 = dashboardData().avg3Net;
  await handleMessage(`${ymd} thr 9jt`);
  const avg2 = dashboardData().avg3Net;
  assert.equal(avg1, avg0 + 1_000_000, "gaji rutin menaikkan rata-rata rutin");
  assert.equal(avg2, avg1, "THR tidak mengubah rata-rata net rutin");

  const tn = await handleMessage("bonus 2jt");
  assert.equal(last(tn)?.kategori, "THR & Bonus", "bonus via handler");
  const dn = dashboardData();
  assert(dn.windfall >= 2_000_000, "bonus dihitung windfall bulan ini");
  assert.equal(dn.masukRutin + dn.windfall, dn.masuk, "masuk = rutin + windfall");

  const sr = await handleMessage("bsi sedekah 100rb");
  assert.equal(last(sr)?.kategori, "Sedekah", "sedekah keluar");
  const sri = await handleMessage("bsi terima sedekah 50rb");
  assert.equal(last(sri)?.kategori, "Sedekah", "terima sedekah masuk");
  assert.equal(last(sri)?.tipe, "masuk", "arah masuk sedekah");
});

await check("zakat: rekap tahunan & kalkulator 2,5%", async () => {
  await handleMessage("2024-03-10 zakat 2,5jt");
  await handleMessage("2024-04-15 sedekah 500rb");
  await handleMessage("2024-04-01 bsi terima sedekah 200rb"); // masuk: bukan zakat dibayarkan
  await handleMessage("2024-05-05 bonus 10jt"); // pemasukan, bukan zakat
  const rec = zakatRecap(2024);
  assert.equal(rec.totalZakat, 2_500_000, "total zakat 2024");
  assert.equal(rec.totalSedekah, 500_000, "total sedekah keluar 2024");
  assert.equal(rec.total, 3_000_000, "total zakat+sedekah 2024");
  assert.equal(rec.count, 2, "2 transaksi keluar dihitung");
  assert.equal(rec.months.length, 12, "12 bulan selalu dikembalikan");
  assert.equal(rec.months[2].label, "Mar", "label bulan Maret");
  assert.equal(rec.months[2].zakat, 2_500_000, "zakat Maret");
  assert.equal(rec.months[3].sedekah, 500_000, "sedekah April");

  const rr = await handleMessage("zakat rekap 2024");
  assert(rr.text.includes("Rekap zakat & sedekah 2024"), "rekap via perintah");
  assert(rr.text.includes("Rp2.500.000") && rr.text.includes("Rp500.000"), "nominal rekap tampil");
  assert(!rr.text.includes("Rp200.000"), "sedekah masuk tidak dihitung");
  assert(rr.text.includes("Jan: Rp0"), "bulan kosong tampil sebagai baris Rp0");
  assert(rr.text.includes("Des: Rp0"), "Desember kosong tetap tampil");
  const r2 = await handleMessage("zakat 2024");
  assert(r2.text.includes("Rekap zakat & sedekah 2024"), "zakat <tahun> = rekap");

  // Tahun kosong: perintah tetap mencetak 12 baris Rp0 seperti panel.
  const empty = await handleMessage("zakat rekap 2019");
  assert(empty.text.includes("Rekap zakat & sedekah 2019"), "rekap tahun kosong");
  assert(empty.text.includes("Belum ada transaksi keluar Zakat/Sedekah tahun ini."), "catatan kosong tetap ada");
  assert.equal(
    (empty.text.match(/^  (Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agu|Sep|Okt|Nov|Des): Rp0$/gm) ?? []).length,
    12,
    "tahun kosong tetap 12 baris Jan-Des Rp0"
  );
  assert(empty.text.indexOf("  Jan: Rp0") < empty.text.indexOf("  Des: Rp0"), "urutan Jan-Des");

  // zakat 2,5jt tetap transaksi (bukan perintah rekap)
  const ztx = await handleMessage("2024-06-01 zakat 1jt");
  assert.equal(last(ztx)?.kategori, "Zakat", "zakat bertanggal tetap tx");
  assert.equal(last(ztx)?.tipe, "keluar", "zakat bertanggal keluar");
  assert.equal(zakatRecap(2024).totalZakat, 3_500_000, "total zakat bertambah");
  const zToday = await handleMessage("zakat 100rb");
  assert.equal(last(zToday)?.kategori, "Zakat", "zakat tanpa tanggal tetap tx");

  const c1 = await handleMessage("zakat hitung 10jt");
  assert(c1.text.includes("Rp250.000"), "kalkulator 10jt = 250rb");
  const c2 = await handleMessage("zakat hitung 2,5jt");
  assert(c2.text.includes("Rp62.500"), "kalkulator 2,5jt = 62,5rb");
  assert.equal(zakatCalc(1_000_001).amount, 25_000, "pembulatan 2,5%");
  const bad = await handleMessage("zakat hitung");
  assert(bad.text.includes("Format"), "zakat hitung tanpa nominal ditolak");
  const badY = await handleMessage("zakat rekap abc");
  assert(badY.text.includes("Format"), "tahun rekap invalid ditolak");
});

await check("alokasi & proyeksi: THR/bonus di luar pemasukan rutin", async () => {
  const p0 = dashboardData().projNet;
  await handleMessage("bonus 3jt");
  const p1 = dashboardData().projNet;
  assert.equal(p1, p0, "bonus tidak mengubah proyeksi net rutin");

  await handleMessage("gaji 1jt");
  const b = dashboardData().alloc;
  await handleMessage("gaji 4jt");
  await handleMessage("thr 6jt");
  const a = dashboardData().alloc;
  assert.equal(a.routineIncome - b.routineIncome, 4_000_000, "gaji menambah pemasukan rutin");
  assert.equal(a.windfall - b.windfall, 6_000_000, "THR menambah windfall");
  assert.equal(a.income - b.income, 10_000_000, "total masuk tetap aktual");
  assert.equal(a.income, a.routineIncome + a.windfall, "income = routine + windfall");
  assert.equal(a.targetNeeds - b.targetNeeds, 2_000_000, "target 50% hanya dari rutin (+4jt)");
  assert.equal(a.targetWants - b.targetWants, 1_200_000, "target 30% hanya dari rutin");
  assert.equal(a.targetSavings - b.targetSavings, 800_000, "target 20% hanya dari rutin");
  assert.equal(a.unallocated - b.unallocated, 4_000_000, "sisa alokasi hanya bertambah rutin");
  assert.equal(a.targetNeeds, Math.round(a.baseIncome * 0.5), "target memakai baseIncome");
  const al = await handleMessage("alokasi");
  assert(al.text.includes("THR/Bonus (di luar alokasi rutin)"), "perintah alokasi tampilkan THR/Bonus terpisah");
  assert(al.text.includes("Pemasukan rutin:"), "perintah alokasi pakai pemasukan rutin");
  assert(al.text.includes("Dasar alokasi:"), "perintah alokasi tampilkan dasar");
});

await check("skor arus kas: THR/bonus di luar pemasukan rutin", async () => {
  const cf0 = dashboardData().health.factors.find((f) => f.key === "cashflow")!;
  assert(cf0.active, "arus kas aktif");
  assert(cf0.detail.includes("pemasukan rutin"), "detail sebut pemasukan rutin");
  assert(cf0.detail.includes("di luar skor"), "detail sebut THR/bonus di luar skor");
  await handleMessage("thr 25jt");
  const cf1 = dashboardData().health.factors.find((f) => f.key === "cashflow")!;
  assert.equal(cf1.score, cf0.score, "THR tidak mengubah skor arus kas");
  assert.equal(cf1.status, cf0.status, "status arus kas tetap");
  assert(cf1.detail.includes("di luar skor"), "detail tetap sebut THR/bonus");
});

await check("laporan tahunan: pemasukan rutin vs THR/bonus", async () => {
  const y = new Date().getFullYear() - 1;
  const b = annualReport(y);
  await handleMessage(`${y}-07-10 gaji 1jt`);
  await handleMessage(`${y}-07-15 thr 2jt`);
  const a = annualReport(y);
  assert.equal(a.masuk - b.masuk, 3_000_000, "total masuk +3jt");
  assert.equal(a.masukRutin - b.masukRutin, 1_000_000, "rutin +1jt");
  assert.equal(a.windfall - b.windfall, 2_000_000, "windfall +2jt");
  assert.equal(a.masuk, a.masukRutin + a.windfall, "masuk = rutin + windfall");
  const rr = await handleMessage(`laporan tahunan ${y}`);
  assert(rr.text.includes("Rutin") && rr.text.includes("THR/Bonus"), "perintah sebut rutin & THR/Bonus");
});

await check("dashboard: dailySpending pengeluaran hidup", async () => {
  await handleMessage("2018-03-10 makan 50rb");
  await handleMessage("2018-03-10 transport 20rb");
  await handleMessage("2018-03-11 zakat 1jt");
  await handleMessage("2018-03-12 transfer 100rb bsi ke gopay");
  const d = dashboardData("2018-03");
  assert.equal(d.dailySpending.length, 1, "hanya hari dengan pengeluaran hidup");
  const day = d.dailySpending[0];
  assert.equal(day.date, "2018-03-10", "tanggal harian");
  assert.equal(day.total, 70_000, "total harian 70rb");
  assert.equal(day.count, 2, "2 transaksi hidup");
  assert.equal(day.topKategori, "Makanan", "kategori teratas harian");
  assert.equal(day.topTotal, 50_000, "total kategori teratas");
});

await check("grafik heatmap tahunan (SVG + data)", async () => {
  await handleMessage("2016-02-29 makan 100rb");
  await handleMessage("2016-06-15 makan 800rb");
  await handleMessage("2016-06-15 zakat 1jt");
  const h = heatmapYear(2016);
  assert.equal(h.total, 900_000, "total pengeluaran hidup 2016");
  assert.equal(h.activeDays, 2, "2 hari aktif");
  assert.equal(h.highest?.date, "2016-06-15", "hari tertinggi");
  assert.equal(h.highest?.total, 800_000, "nominal tertinggi");
  assert.equal(h.highest?.topKategori, "Makanan", "kategori teratas");
  const r = await handleMessage("grafik heatmap 2016");
  assert(r.svg?.startsWith("<svg") && r.svg.endsWith("</svg>"), "svg heatmap valid");
  assert((r.svg!.match(/class="hm-cell hm-[0-4]"/g) ?? []).length === 366, "366 sel kabisat");
  assert(r.svg!.includes("hm-4"), "level tertinggi ada");
  assert(!r.svg!.includes("NaN"), "tanpa NaN");
  assert(r.svg!.length < 80_000, "svg muat riwayat chat");
  assert(r.text.includes("Total Rp900.000"), "total teks");
  assert(r.text.includes("Top 3 hari"), "top 3 hari");
  assert(r.text.includes("2016-06-15"), "tanggal teratas");
  const empty = await handleMessage("grafik heatmap 2017");
  assert((empty.svg!.match(/class="hm-cell hm-0"/g) ?? []).length === 365, "tahun kosong sel level 0");
  const bad = await handleMessage("grafik heatmap abc");
  assert(bad.text.includes("Format:"), "format invalid ditolak");
});

await check("tunjangan dikenali sebagai Gaji & migrasi keyword", async () => {
  const p = parseLocal("tunjangan 500rb")!;
  assert.equal(p.result.tipe, "masuk", "tunjangan = pemasukan");
  assert.equal(p.result.kategori, "Gaji", "tunjangan -> Gaji");
  assert.equal(p.confidence, "high", "tunjangan yakin tinggi");
  const pt = parseLocal("tunjangan transport 300rb")!;
  assert.equal(pt.result.tipe, "masuk", "tunjangan transport masuk");
  assert.equal(pt.result.kategori, "Gaji", "tunjangan transport -> Gaji");
  assert.equal(pt.confidence, "high", "tunjangan transport yakin tinggi");
  const pr = parseLocal("tunjangan hari raya 2jt")!;
  assert.equal(pr.result.tipe, "masuk", "tunjangan hari raya masuk");
  assert.equal(pr.result.kategori, "THR & Bonus", "tunjangan hari raya -> THR & Bonus");
  const tx = last(await handleMessage("tunjangan 500rb"));
  assert.equal(tx?.tipe, "masuk", "handler tunjangan masuk");
  assert.equal(tx?.kategori, "Gaji", "handler tunjangan -> Gaji");

  const gaji = dbmod.getCategoryByName("Gaji")!;
  dbmod.updateCategoryKeywords(
    gaji.id,
    gaji.keywords.filter((k) => k.toLowerCase() !== "tunjangan")
  );
  const thr = dbmod.getCategoryByName("THR & Bonus")!;
  dbmod.updateCategoryKeywords(
    thr.id,
    thr.keywords.filter((k) => k.toLowerCase() !== "tunjangan hari raya")
  );
  dbmod.setSetting("_migr_tunjangan_2026", null);
  initDb(mini);
  assert(
    dbmod.getCategoryByName("Gaji")!.keywords.includes("tunjangan"),
    "migrasi menambah tunjangan ke Gaji"
  );
  assert(
    dbmod.getCategoryByName("THR & Bonus")!.keywords.includes("tunjangan hari raya"),
    "migrasi menambah tunjangan hari raya ke THR & Bonus"
  );
});

await check("pengembalian honor: kontra-pemasukan, bukan pengeluaran", async () => {
  for (const teks of [
    "pengembalian honor 1jt",
    "koreksi honor 1jt",
    "kelebihan honor 1jt",
    "honor dikembalikan 1jt",
    "tunjangan dikembalikan 1jt",
    "pengembalian tunjangan 1jt",
  ]) {
    const p = parseLocal(teks)!;
    assert.equal(p.result.tipe, "keluar", `${teks}: arah keluar (kontra)`);
    assert.equal(p.result.kategori, "Pengembalian Honor", `${teks}: kategori kontra`);
    assert.equal(p.confidence, "high", `${teks}: yakin tinggi`);
  }

  const saldoAwal = dbmod.saldo();
  const h = await handleMessage("2015-05-10 honor 5jt");
  assert.equal(last(h)?.tipe, "masuk", "honor bruto masuk");
  assert.equal(last(h)?.kategori, "Gaji", "honor -> Gaji");
  const r = await handleMessage("2015-05-10 pengembalian honor 1jt");
  assert.equal(last(r)?.tipe, "keluar", "pengembalian tercatat keluar untuk saldo");
  assert.equal(last(r)?.kategori, "Pengembalian Honor", "kategori pengembalian");
  assert.equal(dbmod.saldo() - saldoAwal, 4_000_000, "saldo turun neto 4jt");

  const rr = dbmod.ringkasRange("2015-05-01", "2015-05-31");
  const gaji = rr.find((x) => x.tipe === "masuk" && x.kategori === "Gaji");
  assert.equal(gaji?.total, 4_000_000, "ringkasan: Gaji neto 4jt");
  assert(!rr.some((x) => x.tipe === "keluar" && x.kategori === "Pengembalian Honor"), "bukan keluar");
  assert(!rr.some((x) => x.tipe === "keluar" && x.total > 0), "pengembalian tidak jadi pengeluaran");

  const d = dashboardData("2015-05");
  assert.equal(d.masuk, 4_000_000, "dashboard masuk neto 4jt");
  assert.equal(d.keluar, 0, "dashboard keluar 0");
  assert.equal(d.net, 4_000_000, "dashboard net 4jt");
  assert.equal(d.dailySpending.length, 0, "heatmap harian tidak menghitung pengembalian");
  assert.equal(d.alloc.income, 4_000_000, "alokasi memakai pemasukan neto");
  assert.equal(d.alloc.wants, 0, "pengembalian bukan keinginan");
  const cf = d.health.factors.find((f) => f.key === "cashflow")!;
  assert(cf.detail.includes("Rp4.000.000"), "arus kas memakai pemasukan neto");

  const gr = await handleMessage("grafik mei 2015");
  assert(gr.text.includes("Masuk   4jt"), "grafik masuk neto 4jt");
  assert(gr.text.includes("Keluar  0"), "grafik keluar 0");
  const gajiLine = gr.text.split("\n").find((l) => l.startsWith("Gaji"));
  assert(gajiLine?.includes("4jt"), "grafik per kategori: Gaji neto 4jt");
  assert(!gr.text.includes("Pengembalian"), "pengembalian tidak tampil sebagai kategori keluar");

  const lap = await handleMessage("laporan mei 2015");
  assert(lap.text.includes("Gaji: Rp4.000.000"), "laporan: Gaji neto");
  assert(!lap.text.includes("Pengembalian Honor"), "laporan: tanpa kategori keluar pengembalian");

  const ar = annualReport(2015);
  assert.equal(ar.masukCats.find((c) => c.kategori === "Gaji")?.total, 4_000_000, "tahunan: Gaji neto");
  assert(!ar.keluarCats.some((c) => c.kategori === "Pengembalian Honor"), "tahunan: bukan pengeluaran");

  // Pengembalian tanpa honor bruto di periode itu: pemasukan boleh negatif,
  // tetapi tidak boleh muncul NaN atau masuk sebagai pengeluaran.
  await handleMessage("2014-07-01 pengembalian honor 2jt");
  const dEdge = dashboardData("2014-07");
  assert.equal(dEdge.masuk, -2_000_000, "edge: masuk negatif");
  assert.equal(dEdge.keluar, 0, "edge: keluar 0");
  assert.equal(dEdge.dailySpending.length, 0, "edge: bukan pengeluaran hidup");
  const grEdge = await handleMessage("grafik juli 2014");
  assert(!grEdge.text.includes("NaN"), "edge: grafik tanpa NaN");
  assert(grEdge.text.includes("pengurang"), "edge: baris negatif ditandai pengurang");

  // Migrasi DB lama: kategori kontra ditambahkan sekali, idempoten.
  const kontra = dbmod.getCategoryByName("Pengembalian Honor")!;
  dbmod.deleteCategory(kontra.id);
  dbmod.setSetting("_migr_kontra_honor_2026", null);
  initDb(mini);
  assert(dbmod.getCategoryByName("Pengembalian Honor"), "migrasi menambah Pengembalian Honor");
  initDb(mini);
  assert.equal(
    dbmod.listCategories().filter((c) => c.nama.toLowerCase() === "pengembalian honor").length,
    1,
    "migrasi kontra idempoten"
  );
});

await check("tutup buku bulanan: pratinjau, kunci, proteksi, buka", async () => {
  const tMakan = await handleMessage("2011-03-10 makan 100rb bsi");
  const tGaji = await handleMessage("2011-03-15 gaji 1jt bsi");
  const makanId = last(tMakan)!.id;
  assert(last(tGaji)?.kategori === "Gaji", "gaji 2011 tercatat");

  const now = new Date();
  const curYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const fut = await handleMessage("tutup 2099-01");
  assert(fut.text.includes("bulan masa depan"), "tutup bulan masa depan ditolak");
  const cur = await handleMessage(`tutup ${curYm}`);
  assert(cur.text.includes("belum selesai"), "tutup bulan berjalan ditolak");

  const pv = await handleMessage("tutup 2011-03");
  assert(pv.text.includes("Tutup buku 2011-03"), "pratinjau tutup bulanan");
  assert(pv.text.includes("Validasi:"), "pratinjau memuat validasi");
  assert(pv.text.includes("Arus periode:"), "label arus periode");
  assert(pv.text.includes("Saldo akhir akun per"), "label saldo historis");
  assert(pv.text.includes("Saldo dompet saat ini"), "label saldo dompet saat ini");
  assert(pv.text.includes("tutup 2011-03 konfirmasi"), "perintah konfirmasi ditampilkan");
  assert(!dbmod.getPeriodLock("2011-03"), "pratinjau belum mengunci");

  const cf = await handleMessage("tutup 2011-03 konfirmasi");
  assert(cf.text.includes("berhasil"), "konfirmasi tutup berhasil");
  const lock = dbmod.getPeriodLock("2011-03");
  assert(lock && lock.status === "closed", "periode terkunci");
  const snap = JSON.parse(lock!.snapshot_json) as {
    masuk: number; keluar: number; net: number;
    saldo_akhir: { akun: string; saldo: number }[];
    skor: number | null; transaksi: number;
  };
  assert.equal(snap.masuk, 1_000_000, "snapshot masuk");
  assert.equal(snap.keluar, 100_000, "snapshot keluar");
  assert.equal(snap.net, 900_000, "snapshot net");
  assert.equal(snap.saldo_akhir.find((a) => a.akun === "BSI")?.saldo, 900_000, "snapshot saldo BSI");
  assert.equal(snap.saldo_akhir.reduce((a, x) => a + x.saldo, 0), 900_000, "snapshot total akun");
  assert.equal(snap.transaksi, 2, "snapshot jumlah transaksi");
  assert.equal(undoLabel(), null, "undo dikosongkan setelah kunci");

  const beforeCount = count();
  const blockedAdd = await handleMessage("2011-03-20 makan 50rb bsi");
  assert(blockedAdd.text.includes("sudah ditutup"), "catat tanggal terkunci ditolak");
  assert.equal(count(), beforeCount, "tidak ada tx bertambah");
  const blockedEdit = await handleMessage(`ubah #${makanId} jadi 200rb`);
  assert(blockedEdit.text.includes("sudah ditutup"), "ubah tx terkunci ditolak");
  assert.equal(dbmod.getTx(makanId)!.jumlah, 100_000, "nominal tx terkunci tetap");
  const blockedDel = await handleMessage(`hapus #${makanId}`);
  assert(blockedDel.text.includes("sudah ditutup"), "hapus tx terkunci ditolak");
  assert(dbmod.getTx(makanId), "tx terkunci masih ada");

  // Jalur koreksi berjejak di bulan berjalan, tanpa mengubah tx terkunci.
  const corr = await handleMessage(`koreksi #${makanId} jadi 150rb`);
  assert(corr.text.includes("Koreksi tercatat"), "koreksi membuat entri baru");
  assert(corr.toast === "Koreksi tercatat", "koreksi punya toast umpan balik");
  const adj = corr.txs?.[0] as { kategori?: string; tipe?: string; jumlah?: number } | undefined;
  assert.equal(adj?.kategori, "Koreksi", "kategori koreksi");
  assert.equal(adj?.tipe, "keluar", "koreksi tambahan pengeluaran");
  assert.equal(adj?.jumlah, 50_000, "selisih koreksi 50rb");
  assert.equal(dbmod.getTx(makanId)!.jumlah, 100_000, "tx asli terkunci tidak berubah");
  assert(
    dbmod.listPeriodAuditFor("2011-03").some((a) => a.aksi === "koreksi"),
    "audit koreksi tercatat"
  );
  const riwayat = await handleMessage("tutup riwayat");
  assert(riwayat.text.includes("Riwayat audit") && riwayat.text.includes("koreksi"), "riwayat audit tampil");

  const bukaPreview = await handleMessage("buka 2011-03");
  assert(bukaPreview.text.includes("Buka kunci 2011-03"), "buka minta konfirmasi");
  assert(bukaPreview.text.includes("konfirmasi"), "contoh konfirmasi buka");
  assert(dbmod.getPeriodLock("2011-03"), "belum terbuka sebelum konfirmasi");
  const buka = await handleMessage("buka 2011-03 konfirmasi");
  assert(buka.text.includes("dibuka"), "buka kunci berhasil");
  assert(!dbmod.getPeriodLock("2011-03"), "kunci terhapus");
  assert(
    dbmod.listPeriodAuditFor("2011-03").some((a) => a.aksi === "buka"),
    "audit buka tercatat"
  );
  const editOk = await handleMessage(`ubah #${makanId} jadi 200rb`);
  assert(last(editOk), "edit setelah buka berhasil");
  assert.equal(dbmod.getTx(makanId)!.jumlah, 200_000, "nominal tx ter-update");
  assert.equal(undoLabel(), "ubah #" + makanId + " jadi 200rb", "undo kembali tersedia setelah edit");
});

await check("tutup buku tahunan: arsip (data tetap) & backup", async () => {
  const pv = await handleMessage("tutup 2011");
  assert(pv.text.includes("Tutup tahun 2011"), "pratinjau tahunan");
  assert(pv.text.includes("ARSIP"), "mode arsip default");
  assert(pv.text.includes("Checklist akhir tahun"), "checklist ada");
  assert(pv.text.includes("Rekap zakat 2011"), "rekap zakat ada");
  const cf = await handleMessage("tutup 2011 konfirmasi");
  assert(cf.text.includes("Tutup tahun 2011 berhasil"), "konfirmasi tahunan berhasil");
  assert(cf.file?.name.startsWith("backup-sebelum-tutup-2011-"), "backup otomatis dibuat");
  assert(cf.autoSaveFile === true, "backup ditandai auto-save");
  const backupTables = JSON.parse(cf.file!.content).tables;
  assert(Array.isArray(backupTables.period_locks), "backup memuat tabel period_locks");
  assert(Array.isArray(backupTables.annual_snapshots), "backup memuat tabel annual_snapshots");
  assert(Array.isArray(backupTables.period_audit), "backup memuat tabel period_audit");
  const ann = dbmod.getAnnualSnapshot(2011);
  assert(ann && ann.mode === "arsip", "snapshot tahunan mode arsip");
  assert.equal(dbmod.listPeriodLocks().filter((l) => l.period.startsWith("2011-")).length, 12, "12 bulan terkunci");
  assert(dbmod.listAll().some((t) => t.tanggal.startsWith("2011-03")), "transaksi arsip tetap ada");
  assert.equal(annualReport(2011).masuk, 1_000_000, "laporan tahunan tetap jalan");
  assert((await handleMessage("2011-03-21 makan 10rb bsi")).text.includes("sudah ditutup"), "bulan dalam tahun terkunci");
  assert.equal(undoLabel(), null, "undo kosong setelah tutup tahun");
});

await check("tutup buku tahunan: roll-forward (mulai baru) + fallback tahunan", async () => {
  await handleMessage("2010-06-10 gaji 2jt bsi");
  await handleMessage("2010-06-15 makan 500rb bsi");
  const saldoBefore = dbmod.saldo();
  const bsiBefore = dbmod.accountBalances().find((a) => a.nama === "BSI")!.saldo;
  const pv = await handleMessage("tutup 2010 arsip");
  assert(pv.text.includes("MULAI BARU"), "pratinjau roll-forward");
  const cf = await handleMessage("tutup 2010 arsip konfirmasi");
  assert(cf.text.includes("Tutup tahun 2010 berhasil"), "konfirmasi roll-forward berhasil");
  assert(cf.file?.name.startsWith("backup-sebelum-tutup-2010-"), "backup roll-forward ada");
  assert.equal(dbmod.getAnnualSnapshot(2010)?.mode, "mulai-baru", "snapshot mode mulai-baru");
  assert.equal(dbmod.listAll().filter((t) => t.tanggal.startsWith("2010-")).length, 0, "tx 2010 dibersihkan");
  assert.equal(dbmod.saldo(), saldoBefore, "saldo total tidak berubah");
  assert.equal(dbmod.accountBalances().find((a) => a.nama === "BSI")!.saldo, bsiBefore, "saldo BSI tidak berubah");
  const rep = annualReport(2010);
  assert.equal(rep.masuk, 2_000_000, "fallback tahunan: masuk");
  assert.equal(rep.keluar, 500_000, "fallback tahunan: keluar");
  assert.equal(rep.net, 1_500_000, "fallback tahunan: net");
  assert.equal(rep.masukCats.find((c) => c.kategori === "Gaji")?.total, 2_000_000, "fallback kategori");
  assert.equal(dbmod.listPeriodLocks().filter((l) => l.period.startsWith("2010-")).length, 12, "12 bulan 2010 terkunci");
  const blocked = await handleMessage("2010-06-20 makan 10rb bsi");
  assert(blocked.text.includes("sudah ditutup"), "catat ke tahun roll-forward ditolak");
  const resetBlocked = await handleMessage("reset transaksi");
  assert(resetBlocked.text.includes("Masih ada periode terkunci"), "reset ditolak saat ada kunci");
  const reopenPreview = await handleMessage("buka 2010-06");
  assert(reopenPreview.text.includes("Buka kunci 2010-06"), "pratinjau buka roll-forward");
  const reopen = await handleMessage("buka 2010-06 konfirmasi");
  assert(reopen.text.includes("dibuka"), "buka bulan tahun roll-forward");
  assert(reopen.text.includes("roll-forward") || reopen.text.includes("mulai baru") || reopen.text.includes("backup"), "peringatan arsip roll-forward");
});

console.log(`\n${pass} ok, ${fail} fail`);
if (fail > 0) process.exit(1);
