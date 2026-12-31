import { expect, test, type Page } from "@playwright/test";

// Tiap tes dapat context baru => OPFS bersih, jadi urutan tak saling ganggu.

async function boot(page: Page): Promise<void> {
  // Web Share API dimatikan supaya ekspor selalu jatuh ke unduhan biasa
  // (deterministik di headless).
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
    // Saldo default tersamar; tes yang memeriksa nominal perlu menampilkannya.
    try {
      localStorage.setItem("stacker-hide-saldo", "0");
    } catch {
      // abaikan
    }
  });
  await page.goto("/");
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
}

async function chat(page: Page, text: string): Promise<void> {
  const input = page.locator("#input");
  await input.fill(text);
  await input.press("Enter");
}

async function tapPad(page: Page, pad: "#lockPad" | "#pinPad", pin: string): Promise<void> {
  for (const d of pin) {
    await page.locator(`${pad} button[data-key="${d}"]`).click();
  }
}

async function submitPad(page: Page, pad: "#lockPad" | "#pinPad"): Promise<void> {
  await page.locator(`${pad} button[data-key="ok"]`).click();
}

async function setPinUi(page: Page, pin: string): Promise<void> {
  await page.locator("#info").click();
  await page.locator("#openSecurity").click();
  await page.locator("#pinSetBtn").click();
  await tapPad(page, "#pinPad", pin);
  await submitPad(page, "#pinPad");
  await expect(page.locator("#pinHint")).toContainText("Ulangi");
  await tapPad(page, "#pinPad", pin);
  await submitPad(page, "#pinPad");
  await expect(page.locator("#lock")).toBeVisible();
}

async function unlockUi(page: Page, pin: string): Promise<void> {
  await tapPad(page, "#lockPad", pin);
  await submitPad(page, "#lockPad");
}

async function confirmOk(page: Page): Promise<void> {
  await expect(page.locator("#confirmModal")).toBeVisible();
  await page.locator("#confirmOk").click();
}

async function confirmCancel(page: Page): Promise<void> {
  await expect(page.locator("#confirmModal")).toBeVisible();
  await page.locator("#confirmCancel").click();
}

async function promptSubmit(page: Page, val: string, val2?: string): Promise<void> {
  await expect(page.locator("#promptModal")).toBeVisible();
  await page.locator("#promptInput").fill(val);
  if (val2 !== undefined) {
    await page.locator("#promptInput2").fill(val2);
  }
  await page.locator("#promptOk").click();
}

test("catat transaksi, saldo akurat, undo mengembalikan", async ({ page }) => {
  await boot(page);

  await chat(page, "makan siang 50rb");
  await expect(page.locator("#chat .tx").last()).toContainText("Makanan");
  await expect(page.locator("#toast")).toContainText("Transaksi tercatat");
  await expect(page.locator("#saldoTot")).toHaveText(/-Rp50rb/);

  await chat(page, "undo");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Dibatalkan" })).toBeVisible();
  await expect(page.locator("#saldoTot")).toHaveText(/Rp0/);

  // Data benar-benar hilang: reload => hint transaksi tak muncul.
  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(page.locator("#chat .bubble").filter({ hasText: "transaksi tersimpan" })).toHaveCount(0);
});

test("pratinjau parse lokal saat mengetik", async ({ page }) => {
  await boot(page);
  const input = page.locator("#input");
  const pv = page.locator("#parsePreview");
  await input.fill("kopi 18rb");
  await expect(pv).toBeVisible();
  await expect(pv).toContainText("Rp18.000");
  await expect(pv).toContainText("Makanan");
  await expect(pv).toContainText("Cash");
  await expect(pv).toContainText("keluar");
  await input.press("Enter");
  await expect(pv).toBeHidden();
  await expect(page.locator("#chat .tx")).toHaveCount(1);
});

test("pratinjau multi transaksi & perintah berisiko", async ({ page }) => {
  await boot(page);
  const input = page.locator("#input");
  const pv = page.locator("#parsePreview");
  await input.fill("kopi 18rb sama teh 5rb");
  await expect(pv).toContainText("2 transaksi");
  await input.fill("transfer 50rb bsi ke gopay");
  await expect(pv).toContainText("Transfer");
  await expect(pv).toContainText("periksa");
  await input.fill("");
  await expect(pv).toBeHidden();
});

test("pengingat backup tidak diulang tiap kirim", async ({ page }) => {
  await boot(page);
  for (let i = 1; i <= 5; i++) {
    await chat(page, `kopi ${i}rb`);
    await expect(page.locator("#chat .tx")).toHaveCount(i);
  }
  const notice = page.locator("#chat .bubble").filter({ hasText: "Belum pernah backup" });
  await expect(notice).toHaveCount(1);
  await chat(page, "teh 5rb");
  await expect(notice).toHaveCount(1);
  // Pengingat kini punya aksi cepat; tombol harus ada dan bisa memicu unduhan.
  await expect(notice.getByRole("button", { name: "Backup sekarang" })).toBeVisible();
  await expect(notice.getByRole("button", { name: "Nanti" })).toBeVisible();
});

test("pengingat backup 'Nanti' tidak kembali setelah reload", async ({ page }) => {
  await boot(page);
  for (let i = 1; i <= 5; i++) {
    await chat(page, `kopi ${i}rb`);
    await expect(page.locator("#chat .tx")).toHaveCount(i);
  }
  const notice = page.locator("#chat .bubble").filter({ hasText: "Belum pernah backup" });
  await expect(notice).toHaveCount(1);
  await notice.getByRole("button", { name: "Nanti" }).click();
  const until = await page.evaluate(() => localStorage.getItem("stacker-backup-snooze"));
  expect(until).toBeTruthy();

  // Toast tidak boleh menumpuk baris terakhir bubble pengingat.
  const tb = await page.locator("#toast").boundingBox();
  const lb = await page.locator("#chat .row").last().boundingBox();
  expect((lb?.y ?? 0) + (lb?.height ?? 0)).toBeLessThanOrEqual((tb?.y ?? 0) + 1);

  // Undo menghapus setting DB yang tidak ikut snapshot (prefix backup_),
  // tetapi tunda lokal harus tetap menahan pengingat setelah reload.
  await chat(page, "teh 5rb");
  await chat(page, "undo");
  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Belum pernah backup" })
  ).toHaveCount(0);
});

test("pengingat backup muncul setelah tunda kedaluwarsa", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "stacker-backup-snooze",
      new Date(Date.now() - 60_000).toISOString()
    );
  });
  await boot(page);
  for (let i = 1; i <= 5; i++) {
    await chat(page, `kopi ${i}rb`);
    await expect(page.locator("#chat .tx")).toHaveCount(i);
  }
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Belum pernah backup" })
  ).toHaveCount(1);
});

test("bantuan dipecah per seksi agar mudah dibaca", async ({ page }) => {
  await boot(page);
  await chat(page, "help");
  // Seksi muncul sebagai bubble terpisah, bukan satu blok rapat.
  await expect(page.locator("#chat .bubble").filter({ hasText: /^Catat transaksi:/ })).toBeVisible();
  await expect(page.locator("#chat .bubble").filter({ hasText: /^Transfer:/ })).toBeVisible();
  await expect(page.locator("#chat .bubble").filter({ hasText: /^Rekonsiliasi saldo:/ })).toBeVisible();
  await expect(page.locator("#chat .bubble").filter({ hasText: /tutup 2026-11 konfirmasi/ })).toBeVisible();
  const sections = page.locator("#chat .bubble").filter({ hasText: /^(Catat transaksi|Transfer|Saldo|Rekonsiliasi saldo|Akun):/ });
  expect(await sections.count()).toBeGreaterThan(2);
});

test("grafik SVG & laporan banding tampil di chat", async ({ page }) => {
  await boot(page);
  await chat(page, "makan 50rb");
  await chat(page, "grafik komposisi");

  const svg = page.locator("#chat .bubble .chart svg").last();
  await expect(svg).toBeVisible();
  const box = await svg.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(80);
  expect(box?.height ?? 0).toBeGreaterThan(80);

  await chat(page, "laporan banding");
  // Batasi ke bubble bot: bubble pengguna "laporan banding" juga memuat kata tersebut.
  await expect(page.locator("#chat .bubble").filter({ hasText: /^Banding/ })).toBeVisible();

  await chat(page, "grafik");
  await expect(page.locator("#chat .bubble.pre").last()).toBeVisible();
});

test("chart tidak terpotong di layar kecil", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await boot(page);
  for (const c of ["makan 50rb", "transport 30rb", "belanja 20rb", "kopi 10rb", "gaji 5jt"]) {
    await chat(page, c);
  }
  await chat(page, "grafik");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Keluar per kategori" })).toBeVisible();
  await chat(page, "grafik tren 6");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Tren 6 bulan" })).toBeVisible();

  const overflow = await page.evaluate(() =>
    Array.from(document.querySelectorAll("#chat .bubble")).some(
      (b) => (b as HTMLElement).scrollWidth > (b as HTMLElement).clientWidth + 1
    )
  );
  expect(overflow).toBe(false);
});

test("share target berisi perintah tidak auto-jalan", async ({ page }) => {
  await page.goto("/?text=reset%20transaksi");
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(page.locator("#input")).toHaveValue("reset transaksi");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Semua transaksi dihapus" })
  ).toHaveCount(0);
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "berisi perintah" })
  ).toBeVisible();
});

test("share target dengan alias/sesuaikan tidak auto-jalan", async ({ page }) => {
  await page.goto("/?text=alias%20tf%20transfer");
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(page.locator("#input")).toHaveValue("alias tf transfer");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "berisi perintah" })
  ).toBeVisible();

  await page.goto("/?text=sesuaikan%20bsi%20100jt");
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(page.locator("#input")).toHaveValue("sesuaikan bsi 100jt");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "berisi perintah" }).last()
  ).toBeVisible();
});

test("tombol undo membatalkan aksi terakhir", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");
  await page.locator("#undo").click();
  await expect(page.locator("#chat .bubble").filter({ hasText: "Dibatalkan" })).toBeVisible();
  await expect(page.locator("#saldoTot")).toHaveText(/Rp0/);
});

test("undo tetap jalan setelah ada transaksi berulang berakun", async ({ page }) => {
  await boot(page);
  await chat(page, "berulang listrik 350rb tiap 5");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Berulang #" })).toBeVisible();
  await chat(page, "teh 5rb");
  await page.locator("#undo").click();
  await expect(page.locator("#chat .bubble").filter({ hasText: "Dibatalkan" })).toBeVisible();
  await expect(page.locator("#chat .bubble").filter({ hasText: "FOREIGN KEY" })).toHaveCount(0);
});

test("tombol backup terenkripsi", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");
  await page.locator("#info").click();
  await page.locator("#openStorage").click();
  await page.locator("#exportEnc").click();
  await expect(page.locator("#passModal")).toBeVisible();
  await page.locator("#passInput").fill("sandi-panjang-2026");
  await page.locator("#passOk").click();
  await expect(page.locator("#chat a.dl").last()).toContainText(".enc.json");
});

test("dua pesan cepat diproses berurutan", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 10rb");
  await chat(page, "teh 5rb");
  await expect(page.locator("#chat .tx")).toHaveCount(2);
  await expect(page.locator("#saldoTot")).toHaveText(/-Rp15rb/);
});

test("alias tf dipakai untuk transfer", async ({ page }) => {
  await boot(page);
  await chat(page, "alias tf transfer");
  await expect(page.locator("#chat .bubble").filter({ hasText: "tf → transfer" }).last()).toBeVisible();
  await chat(page, "tf 10rb bsi ke gopay");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Transfer Rp10.000" })).toBeVisible();
  await expect(page.locator("#saldoTot")).toHaveText(/Rp0/);
  await chat(page, "alias");
  await expect(page.locator("#chat .bubble").filter({ hasText: "tf → transfer" }).last()).toBeVisible();

  // Alias juga berlaku untuk teks yang dibagikan dari app lain.
  await page.goto("/?text=" + encodeURIComponent("tf 5rb bsi ke gopay"));
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Transfer Rp5.000" })
  ).toBeVisible();
});

test("reset transaksi minta konfirmasi dulu", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");
  await expect(page.locator("#chat .tx")).toHaveCount(1);

  await chat(page, "reset transaksi");
  await confirmCancel(page);
  await expect(page.locator("#chat .tx")).toHaveCount(1, { timeout: 3000 });

  await chat(page, "reset transaksi");
  await confirmOk(page);
  await expect(page.locator("#chat .bubble").filter({ hasText: "Semua transaksi dihapus" })).toBeVisible();
  await expect(page.locator("#chat .tx")).toHaveCount(0);
});

test("menu Reset data menjalankan reset transaksi", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");
  await expect(page.locator("#chat .tx")).toHaveCount(1);

  await page.locator("#info").click();
  await page.locator("#openStorage").click();
  await page.locator("#openReset").click();
  await page.locator("#resetTxBtn").click();
  await confirmOk(page);
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Semua transaksi dihapus" })
  ).toBeVisible();
  await expect(page.locator("#chat .tx")).toHaveCount(0);
});

test("reset semua minta konfirmasi & mengosongkan data", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");
  await expect(page.locator("#saldoTot")).toHaveText(/-Rp15rb/);

  await chat(page, "reset semua");
  await confirmOk(page);
  await expect(page.locator("#chat .bubble").filter({ hasText: "Reset total" })).toBeVisible();
  await expect(page.locator("#saldoTot")).toHaveText(/Rp0/);
  await expect(page.locator("#chat .tx")).toHaveCount(0);
});

test("hapus via perintah menyinkronkan bubble", async ({ page }) => {
  await boot(page);
  await chat(page, "makan 50rb");
  const text = await page.locator("#chat .tx").last().innerText();
  const id = text.match(/#(\d+)/)?.[1];
  expect(id).toBeTruthy();
  await chat(page, `hapus #${id}`);
  await expect(page.locator("#chat .tx")).toHaveCount(0);
});

test("ekspor backup JSON lewat menu penyimpanan", async ({ page }) => {
  await boot(page);
  await expect(page.locator(".toolbar #export")).toHaveCount(0);
  await expect(page.locator(".toolbar #import")).toHaveCount(0);
  await chat(page, "kopi 15rb");
  await expect(page.locator("#chat .tx").last()).toContainText("Makanan");

  await page.locator("#info").click();
  await page.locator("#openStorage").click();

  const dl = page.waitForEvent("download");
  await page.locator("#export").click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^stacker-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(page.locator("#storeLines")).not.toContainText("Backup terakhir: belum pernah");

  const path = await file.path();
  expect(path).toBeTruthy();
});

test("restore minta konfirmasi dan bisa di-undo", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");

  await page.locator("#info").click();
  await page.locator("#openStorage").click();

  const dl = page.waitForEvent("download");
  await page.locator("#export").click();
  const path = await (await dl).path();
  expect(path).toBeTruthy();

  await page.locator("#storeBack").click();
  await chat(page, "teh 5rb");

  await page.locator("#importFile").setInputFiles(path!);
  await confirmOk(page);
  await expect(page.locator("#chat .bubble").filter({ hasText: "Backup dimuat" })).toBeVisible();

  await chat(page, "undo");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Dibatalkan" })).toBeVisible();
  await chat(page, "riwayat 10");
  await expect(page.locator("#chat .bubble").filter({ hasText: "teh" }).last()).toBeVisible();
});

test("backup kunci menghasilkan file terenkripsi", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");
  await expect(page.locator("#chat .tx").last()).toBeVisible();

  await chat(page, "backup kunci sandi-panjang-2026");
  const link = page.locator("#chat a.dl").last();
  await expect(link).toContainText(".enc.json");

  const dl = page.waitForEvent("download");
  await link.click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/\.enc\.json$/);

  const { readFile } = await import("node:fs/promises");
  const raw = await readFile((await file.path())!, "utf8");
  expect(raw).toContain('"format":"stacker-enc"');
  expect(raw).not.toContain("transactions");

  // Sandi salah tidak boleh menutup modal; bisa coba lagi tanpa pilih file ulang.
  await page.locator("#importFile").setInputFiles((await file.path())!);
  await confirmOk(page);
  await expect(page.locator("#passModal")).toBeVisible();
  await page.locator("#passInput").fill("sandi-salah");
  await page.locator("#passOk").click();
  await expect(page.locator("#passModal")).toBeVisible();
  await expect(page.locator("#passMsg")).toContainText("salah");
  await page.locator("#passInput").fill("sandi-panjang-2026");
  await page.locator("#passOk").click();
  // Konfirmasi restore sudah diberikan sebelum modal sandi; tidak ada dialog kedua.
  await expect(page.locator("#chat .bubble").filter({ hasText: "Backup dimuat" })).toBeVisible();
});

test("modal info ringkas + sub-modal (storage & tentang)", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await expect(page.locator("#infoModal")).toBeVisible();
  await expect(page.locator("#infoSummary")).toContainText(/v\d/);
  await expect(page.locator("#infoSummary")).toContainText("transaksi");
  await expect(page.locator("#openGuide")).toHaveAttribute("href", "guidebook.html");
  await expect(page.locator("#openGuide")).toHaveAttribute("target", "_blank");
  await expect(page.locator("#openGuide")).toContainText("Buku panduan");

  await page.locator("#openStorage").click();
  await expect(page.locator("#storeModal")).toBeVisible();
  await expect(page.locator("#storageWarn")).toBeHidden();
  await expect(page.locator("#storeLines")).toContainText("Backup terakhir:");
  await expect(page.locator("#storeLines")).toContainText("Pemakaian storage:");
  await expect(page.locator("#retain")).toHaveValue("30");
  await expect(page.locator("#pickDir")).toHaveText("Pilih folder auto-backup");
  await expect(page.locator("#backupNow")).toBeDisabled();
  await expect(page.locator("#storeModal .info-note").last()).toContainText(
    "Izinkan folder tersimpan"
  );
  await expect(page.locator("#storeModal .info-note").last()).toContainText(
    "Backup JSON"
  );

  await page.locator("#storeBack").click();
  await expect(page.locator("#infoModal")).toBeVisible();
  await page.locator("#openAbout").click();
  await expect(page.locator("#aboutModal")).toBeVisible();
  await expect(page.locator("#aboutLines")).toContainText("Versi: v");
  await expect(page.locator("#aboutLines")).toContainText("Host AI:");
  await expect(page.locator("#aboutModal h3")).toContainText("Tentang Stacker");
  await expect(page.locator("#aboutModal .about")).toContainText("Apache-2.0");
  await expect(page.locator("#aboutModal .about")).toContainText("Igoon");

  await page.locator("#aboutBack").click();
  await expect(page.locator("#infoModal")).toBeVisible();

  await page.locator("#openWall").click();
  await expect(page.locator("#wallModal")).toBeVisible();
  await page.locator("#wallClose").click();

  await page.locator("#info").click();
  await page.locator("#openAI").click();
  await expect(page.locator("#aiModal")).toBeVisible();
  await page.locator("#aiCancel").click();

  await page.locator("#info").click();
  await page.locator("#infoClose").click();
  await expect(page.locator("#infoModal")).toBeHidden();
});

test("buku panduan: 14 bab, TOC, checklist, salin & mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/guidebook.html");
  await expect(page).toHaveTitle("Buku Panduan Stacker");
  await expect(page.locator("h1")).toContainText("Belajar Stacker");
  await expect(page.locator(".toc-mobile")).toBeVisible();
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(page.locator("#tocMobile a")).toHaveCount(14);
  for (const id of [
    "quickstart",
    "konsep",
    "instalasi",
    "setup",
    "transaksi",
    "harian",
    "anggaran",
    "utang",
    "zakat",
    "ringkasan",
    "backup",
    "explorer",
    "referensi",
    "faq",
  ]) {
    await expect(page.locator("#" + id)).toBeVisible();
  }
  expect(await page.locator(".copy-btn").count()).toBeGreaterThanOrEqual(10);
  await expect(page.locator("#quickChecklist input[type=checkbox]")).toHaveCount(5);
  expect(await page.locator("figure.figure img").count()).toBe(4);
  await expect(page.locator("#setup .dual")).toHaveCount(3);
  await expect(page.locator("#setup .path-card")).toHaveCount(7);
  await expect(page.locator("#setup .path-card.primary")).toHaveCount(4);
  await expect(page.locator("#setup")).toContainText("Dua jalur, satu hasil");
  await expect(page.locator("#setup")).toContainText("Jalur utama · Menu");
  await expect(page.locator("#setup")).toContainText("Jalur cepat · Chat");
  await expect(page.locator(".diagram .diagram-node")).toHaveCount(4);
  await expect
    .poll(() =>
      page
        .locator(".hero-brand img")
        .evaluate((el) => (el as HTMLImageElement).naturalWidth)
    )
    .toBeGreaterThan(0);
  await expect
    .poll(() =>
      page
        .locator('.brand img[src="guide/logo.svg"]')
        .evaluate((el) => (el as HTMLImageElement).naturalWidth)
    )
    .toBeGreaterThan(0);
  await expect(page.locator(".hero-phone img")).toHaveCount(1);
  await expect(page.locator(".hero-phone img")).toHaveAttribute("loading", "eager");
  await expect(page.locator(".hero-phone img")).toHaveAttribute("alt", /Pratinjau layar utama/);
  await expect
    .poll(() =>
      page
        .locator(".hero-phone img")
        .evaluate((el) => (el as HTMLImageElement).naturalWidth)
    )
    .toBeGreaterThan(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
  ).toBe(true);
  const figures = page.locator("figure.figure img");
  for (let i = 0; i < 4; i++) {
    await figures.nth(i).scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        figures
          .nth(i)
          .evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)
      )
      .toBe(true);
  }
  await page.locator("#quickChecklist").scrollIntoViewIfNeeded();
  await page.locator("#qs3").check();
  await expect(page.locator("#checkText")).toContainText("1 / 5");
  const before = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  await page.locator("#themeToggle").click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .not.toBe(before);
  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(page.locator(".sidebar")).toBeVisible();
});

test("tombol Undo & Redo mengubah saldo", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 5rb");
  await expect(page.locator("#saldoTot")).toContainText("-Rp5rb");
  await expect(page.locator("#undo")).toHaveAttribute("title", /kopi 5rb/);

  await page.locator("#undo").click();
  await expect(page.locator("#saldoTot")).toContainText("Rp0");
  await expect(page.locator("#redo")).toBeEnabled();
  await expect(page.locator("#redo")).toHaveAttribute("title", /kopi 5rb/);

  await page.locator("#redo").click();
  await expect(page.locator("#saldoTot")).toContainText("-Rp5rb");
  await expect(page.locator("#redo")).toBeDisabled();
});

test("Info menampilkan strip status proteksi", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  const st = page.locator("#protectStatus");
  await expect(st).toBeVisible();
  await expect(st).toContainText("PIN nonaktif");
  await expect(st).toContainText("Auto-backup nonaktif");
  await expect(st).toContainText("Belum pernah backup");
  await expect(st).toContainText("Penyimpanan");
});

test("storage: tombol penyimpanan permanen tersedia", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openStorage").click();
  const btn = page.locator("#persistStorage");
  await expect(btn).toBeVisible();
  if (await btn.isEnabled()) {
    await btn.click();
    await expect(page.locator("#toast")).toBeVisible();
  }
});

test("tema mengubah token UI & bertahan setelah reload", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openWall").click();
  await expect(page.locator("#wallModal")).toBeVisible();

  await page.locator('#wallSwatches .swatch[data-preset="forest"]').click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe("forest");

  const accent = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()
  );
  expect(accent).toBe("#34d399");
  await expect(page.locator("#wallThemeLabel")).toContainText("Hutan");
  const headerBg = await page.evaluate(
    () => getComputedStyle(document.querySelector("header")!).backgroundColor
  );
  expect(headerBg).toBe("rgb(18, 40, 28)");
  expect(await page.evaluate(() => localStorage.getItem("stacker-theme"))).toBe("forest");

  await page.locator("#wallClose").click();
  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe("forest");
});

test("ganti tema tidak menghapus wallpaper kustom", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openWall").click();

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0kAAAAASUVORK5CYII=",
    "base64"
  );
  await page.locator("#wallFile").setInputFiles({
    name: "wall.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("stacker-wallpaper")))
    .toContain('"kind":"image"');

  await page.locator('#wallSwatches .swatch[data-preset="ocean"]').click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe("ocean");
  await expect(page.locator("#wallThemeLabel")).toContainText("wallpaper kustom");

  expect(await page.evaluate(() => localStorage.getItem("stacker-wallpaper"))).toContain(
    '"kind":"image"'
  );
  const bg = await page.evaluate(
    () => (document.getElementById("chat") as HTMLElement).style.backgroundImage
  );
  expect(bg).toContain("url(");
});

test("wallpaper kustom: overlay 35–75% & bertahan setelah reload", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openWall").click();
  await expect(page.locator("#wallDim")).toBeDisabled();
  await expect(page.locator("#wallDim")).toHaveAttribute("min", "35");
  await expect(page.locator("#wallDim")).toHaveAttribute("max", "75");

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0kAAAAASUVORK5CYII=",
    "base64"
  );
  await page.locator("#wallFile").setInputFiles({
    name: "wall.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("stacker-wallpaper")))
    .toContain('"kind":"image"');
  await expect(page.locator("#wallDim")).toBeEnabled();

  await page.locator("#wallDim").evaluate((el: HTMLInputElement) => {
    el.value = "70";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.locator("#wallDimVal")).toHaveText("70%");
  const bg = await page.evaluate(
    () => (document.getElementById("chat") as HTMLElement).style.backgroundImage
  );
  expect(bg).toContain("rgba(0, 0, 0, 0.7)");
  const stored = (await page.evaluate(() =>
    JSON.parse(localStorage.getItem("stacker-wallpaper") || "{}")
  )) as { dim?: number };
  expect(stored.dim).toBeCloseTo(0.7, 5);

  await page.locator("#wallClose").click();
  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await page.locator("#info").click();
  await page.locator("#openWall").click();
  await expect(page.locator("#wallDim")).toBeEnabled();
  await expect(page.locator("#wallDimVal")).toHaveText("70%");
  const bg2 = await page.evaluate(
    () => (document.getElementById("chat") as HTMLElement).style.backgroundImage
  );
  expect(bg2).toContain("rgba(0, 0, 0, 0.7)");
});

test("warna semantik & status Belum diatur kuning", async ({ page }) => {
  await boot(page);
  await chat(page, "gaji 10jt");
  await chat(page, "makan 2jt");
  await chat(page, "transport 500rb");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody .dash-card.sem-in").filter({ hasText: "Masuk" })).toBeVisible();
  await expect(page.locator("#dashBody .dash-card.sem-out").filter({ hasText: "Keluar" })).toBeVisible();
  await expect(page.locator("#healthBadge")).toHaveClass(/early/);
  const budgetPillar = page
    .locator("#healthPillars .health-pillar-wrap")
    .filter({ hasText: "Kepatuhan anggaran" });
  await expect(budgetPillar.locator(".health-pillar-status")).toHaveClass(/warn/);
});

test("prefers-reduced-motion: animasi & transisi dinonaktifkan", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await boot(page);
  const res = await page.evaluate(() => {
    const row = document.createElement("div");
    row.className = "row";
    document.getElementById("chat")!.appendChild(row);
    const btn = document.getElementById("quickMoreBtn")!;
    const modal = document.getElementById("infoModal")!;
    const csRow = getComputedStyle(row);
    const csBtn = getComputedStyle(btn);
    const csModal = getComputedStyle(modal.querySelector(".modal-box")!);
    return {
      rowAnim: csRow.animationName,
      modalAnim: csModal.animationName,
      btnTransition: csBtn.transitionDuration,
    };
  });
  expect(res.rowAnim).toBe("none");
  expect(res.modalAnim).toBe("none");
  const trans = res.btnTransition.split(",")[0].trim();
  const ms = trans.endsWith("ms") ? parseFloat(trans) : parseFloat(trans) * 1000;
  expect(ms).toBeLessThan(1);
});

test("saldo header: rolling selesai & tersamar tidak bocor", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await chat(page, "gaji 10jt");
  await expect(page.locator("#saldoTot")).toHaveText(/^Saldo /);
  const masked = await page.locator("#saldoTot").innerText();
  expect(masked).not.toMatch(/Rp|\d/);
  await page.locator("#saldo").click();
  await expect(page.locator("#saldoTot")).toHaveText("Saldo Rp10jt");
  await expect(page.locator("#saldoTot")).not.toHaveAttribute("aria-hidden", "true");
  await chat(page, "gaji 10jt");
  await expect(page.locator("#saldoTot")).toHaveText("Saldo Rp20jt");
  await expect(page.locator("#saldoTot")).not.toHaveAttribute("aria-hidden", "true");
  await page.locator("#saldo").click();
  const hiddenAgain = await page.locator("#saldoTot").innerText();
  expect(hiddenAgain).not.toMatch(/Rp|\d/);
});

test("prefers-reduced-motion: saldo header langsung final", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await boot(page);
  await chat(page, "kopi 15rb");
  await expect(page.locator("#saldoTot")).toHaveText("Saldo -Rp15rb");
  await expect(page.locator("#saldoTot")).not.toHaveAttribute("aria-hidden", "true");
});

test("saldo tersamar default & ketuk untuk lihat", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await chat(page, "kopi 15rb");
  await expect(page.locator("#saldo")).toContainText("••••");
  await page.locator("#saldo").click();
  await expect(page.locator("#saldoTot")).toContainText("-Rp15rb");
});

test("samarkan saldo di header (toggle Tampilan)", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");
  await expect(page.locator("#chat")).toContainText("Rp15.000");

  await page.locator("#info").click();
  await page.locator("#openWall").click();
  await page.locator("#hideSaldo").check();
  await page.locator("#wallClose").click();

  // Nominal transaksi di chat tetap terlihat; hanya saldo header yang disamarkan.
  await expect(page.locator("#chat")).toContainText("Rp15.000");
  await expect(page.locator("#saldoTot")).toContainText("••••");

  await page.locator("#info").click();
  await page.locator("#openWall").click();
  await page.locator("#hideSaldo").uncheck();
  await page.locator("#wallClose").click();
  await expect(page.locator("#saldoTot")).toContainText("-Rp15rb");
});

test("menu Kategori, Anggaran, dan Ringkasan", async ({ page }) => {
  await boot(page);

  await page.locator("#info").click();
  await page.locator("#openCat").click();
  await page.locator("#catName").fill("Sosial");
  await page.locator("#catTipe").selectOption("keluar");
  await page.locator("#catKw").fill("sosial, jimpitan");
  await page.locator("#catSave").click();
  await expect(page.locator("#catList")).toContainText("Sosial");
  await page.locator("#catBack").click();

  await page.locator("#openBudget").click();
  await page.locator("#budgetCat").selectOption("Sosial");
  await page.locator("#budgetJumlah").fill("100rb");
  await page.locator("#budgetSave").click();
  await expect(page.locator("#budgetList")).toContainText("Sosial");
  await expect(page.locator("#budgetList .bar")).toBeVisible();
  await page.locator("#budgetBack").click();

  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody .dash-card").first()).toBeVisible();
  await page.locator("#dashBack").click();
});

test("menu Kategori: pilih ikon & tersimpan", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openCat").click();
  await page.locator("#catName").fill("Hobi");
  await page.locator("#catKw").fill("hobi");
  await page.locator("#catIkon").selectOption("hiburan");
  await page.locator("#catSave").click();
  const item = page.locator("#catList .cat-item").filter({ hasText: "Hobi" });
  await expect(item).toContainText("Hobi");
  await item.getByText("Ubah").click();
  await expect(page.locator("#catIkon")).toHaveValue("hiburan");
  await page.locator("#catBack").click();
});

test("menu Akun: tambah multi-kata, sesuaikan, hapus", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openAcc").click();
  await page.locator("#accName").fill("Rumah Tangga");
  await page.locator("#accTipe").selectOption("bank");
  await page.locator("#accSaldo").fill("1jt");
  await page.locator("#accSave").click();
  await expect(page.locator("#accList")).toContainText("Rumah Tangga");

  const renameLines = await page.evaluate(() => {
    const btn = [...document.querySelectorAll<HTMLButtonElement>("#accList button")].find(
      (b) => b.textContent?.trim() === "Ubah nama"
    );
    if (!btn) return 0;
    const range = document.createRange();
    range.selectNodeContents(btn);
    return range.getClientRects().length;
  });
  expect(renameLines).toBe(1);

  await page
    .locator("#accList .cat-item")
    .filter({ hasText: "Rumah Tangga" })
    .getByText("Sesuaikan")
    .click();
  await promptSubmit(page, "2jt");
  await expect(page.locator("#accList")).toContainText("Rp2.000.000");

  await page
    .locator("#accList .cat-item")
    .filter({ hasText: "Rumah Tangga" })
    .getByText("Hapus")
    .click();
  await confirmOk(page);
  await expect(page.locator("#accList")).not.toContainText("Rumah Tangga");
  await page.locator("#accBack").click();
});

test("menu Berulang: tambah, nonaktif/aktif, ubah, hapus", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openRec").click();

  await page.locator("#recNote").fill("listrik");
  await page.locator("#recJumlah").fill("350rb");
  await page.locator("#recHari").fill("5");
  await page.locator("#recSave").click();
  const item = page.locator("#recList .cat-item").filter({ hasText: "listrik" });
  await expect(item).toContainText("tiap tgl 5");
  await expect(item).toContainText("Cash");
  await expect(item.locator(".cat-badge")).toHaveText("aktif");

  await item.getByText("Nonaktifkan").click();
  await expect(item.locator(".cat-badge")).toHaveText("nonaktif");
  await item.getByText("Aktifkan").click();
  await expect(item.locator(".cat-badge")).toHaveText("aktif");

  await item.getByText("Ubah").click();
  await promptSubmit(page, "400rb", "10");
  await expect(item).toContainText("tiap tgl 10");
  await expect(item).toContainText("Rp400.000");

  await item.getByText("Hapus").click();
  await confirmOk(page);
  await expect(page.locator("#recList")).not.toContainText("listrik");
  await page.locator("#recBack").click();
});

test("menu Utang/Piutang: tambah, bayar sebagian, lunas", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openDebt").click();

  await page.locator("#debtArah").selectOption("utang");
  await page.locator("#debtNama").fill("budi");
  await page.locator("#debtJumlah").fill("100rb");
  await page.locator("#debtSave").click();
  const item = page.locator("#debtList .cat-item").filter({ hasText: "budi" });
  await expect(item).toContainText("sisa Rp100.000");
  await expect(page.locator("#debtTotals")).toContainText("Utang saya: Rp100.000");

  await item.getByText("Bayar").click();
  await promptSubmit(page, "40rb");
  await expect(item).toContainText("sisa Rp60.000");
  await expect(item).toContainText("dari Rp100.000");

  await item.getByText("Bayar").click();
  await promptSubmit(page, "60rb");
  await expect(page.locator("#debtList")).not.toContainText("budi");

  await page.locator("#debtBack").click();
});

test("menu Cari: filter kategori, nominal, kata kunci", async ({ page }) => {
  await boot(page);
  await chat(page, "makan siang 50rb");
  await chat(page, "kopi 18rb");
  await chat(page, "gaji 5jt");

  await page.locator("#info").click();
  await page.locator("#openSearch").click();

  await page.locator("#searchRun").click();
  await expect(page.locator("#searchSummary")).toContainText("3 transaksi");

  await page.locator("#searchCat").selectOption("Gaji");
  await page.locator("#searchRun").click();
  await expect(page.locator("#searchSummary")).toContainText("1 transaksi");
  await expect(page.locator("#searchList")).toContainText("Gaji");

  await page.locator("#searchCat").selectOption("");
  await page.locator("#searchMin").fill("1jt");
  await page.locator("#searchRun").click();
  await expect(page.locator("#searchSummary")).toContainText("1 transaksi");
  await expect(page.locator("#searchList")).toContainText("Rp5.000.000");

  await page.locator("#searchMin").fill("");
  await page.locator("#searchQ").fill("kopi");
  await page.locator("#searchRun").click();
  await expect(page.locator("#searchSummary")).toContainText("1 transaksi");
  await expect(page.locator("#searchList")).toContainText("kopi");

  await page.locator("#searchBack").click();
});

test("menu Langganan: deteksi pola & jadikan berulang", async ({ page }) => {
  await boot(page);
  await chat(page, "2026-01-05 spotify 50rb");
  await chat(page, "2026-02-05 spotify 50rb");
  await chat(page, "2026-03-05 spotify 50rb");

  await page.locator("#info").click();
  await page.locator("#openSubs").click();
  const item = page.locator("#subsList .cat-item").filter({ hasText: "Spotify" });
  await expect(item).toContainText("3×");
  await item.getByText("Jadikan berulang").click();
  await expect(page.locator("#subsList")).not.toContainText("Spotify");

  await page.locator("#subsBack").click();
  await page.locator("#openRec").click();
  await expect(page.locator("#recList")).toContainText("Spotify");
});

test("menu Target: tambah, isi, hapus", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openGoal").click();

  await page.locator("#goalNama").fill("Liburan");
  await page.locator("#goalTarget").fill("5jt");
  await page.locator("#goalSave").click();
  const item = page.locator("#goalList .cat-item").filter({ hasText: "Liburan" });
  await expect(item).toContainText("Rp5.000.000");

  await item.getByText("Isi").click();
  await promptSubmit(page, "1jt");
  await expect(item).toContainText("Rp1.000.000");
  await expect(item).toContainText("20%");

  await item.getByText("Hapus").click();
  await confirmOk(page);
  await expect(page.locator("#goalList .cat-item")).toHaveCount(0);
  await page.locator("#goalBack").click();
});

test("panic blur: toggle tersimpan setelah reload", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openWall").click();
  await expect(page.locator("#panicOn")).toBeChecked();
  await page.locator("#panicOn").uncheck();
  await page.locator("#wallClose").click();
  await page.reload();
  await page.waitForFunction(() => /^v\d/.test(document.getElementById("sub")?.textContent ?? ""));
  await page.locator("#info").click();
  await page.locator("#openWall").click();
  await expect(page.locator("#panicOn")).not.toBeChecked();
});

test("panic blur: aktif otomatis saat menganggur", async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("stacker-panic-idle", "1");
    } catch {
      // abaikan
    }
  });
  await page.goto("/");
  await page.waitForFunction(() => /^v\d/.test(document.getElementById("sub")?.textContent ?? ""), null, {
    timeout: 60_000,
  });
  await expect(page.locator("#panic")).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => {
    window.dispatchEvent(new Event("pointerdown"));
  });
  await expect(page.locator("#panic")).toBeHidden();
});

test("sapaan hanya untuk pengguna baru", async ({ page }) => {
  await boot(page);
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Halo! Catat transaksi" })
  ).toBeVisible();

  await chat(page, "kopi 15rb");
  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  // Riwayat chat dipulihkan; sapaan hanya untuk pengguna baru.
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "kopi 15rb" })
  ).toBeVisible();
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Halo! Catat transaksi" })
  ).toHaveCount(0);
});

test("riwayat chat bertahan setelah reload, cls menghapus permanen", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 12rb");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Tercatat" })).toBeVisible();

  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(page.locator("#chat .bubble").filter({ hasText: "kopi 12rb" })).toBeVisible();
  await expect(page.locator("#chat .bubble").filter({ hasText: "Tercatat" })).toBeVisible();

  await chat(page, "cls");
  await expect(page.locator("#chat .bubble")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  // Riwayat lama hilang; yang tampil hanya ringkasan transaksi dari DB.
  await expect(page.locator("#chat .row.me .bubble")).toHaveCount(0);
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Transaksi terakhir" })
  ).toBeVisible();
});

test("bubble transfer hilang permanen setelah undo", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 10rb");
  await expect(page.locator("#chat .tx")).toHaveCount(1);
  await chat(page, "transfer 50rb bsi ke gopay");
  const tr = page.locator("#chat .bubble").filter({ hasText: "Transfer Rp50.000" });
  await expect(tr).toHaveCount(1);
  await expect(page.locator("#chat .tx")).toHaveCount(2);

  await page.locator("#undo").click();
  await expect(page.locator("#chat .bubble").filter({ hasText: "Dibatalkan" })).toBeVisible();
  await expect(tr).toHaveCount(0);
  // Kartu transaksi lain (kopi) tidak ikut terhapus.
  await expect(page.locator("#chat .tx")).toHaveCount(1);

  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(tr).toHaveCount(0);
});

test("redo menampilkan lagi kartu transaksi", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 10rb");
  await expect(page.locator("#chat .tx")).toHaveCount(1);

  await page.locator("#undo").click();
  await expect(page.locator("#chat .bubble").filter({ hasText: "Dibatalkan" })).toBeVisible();
  await expect(page.locator("#chat .tx")).toHaveCount(0);

  await page.locator("#redo").click();
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Dijalankan ulang" })
  ).toBeVisible();
  await expect(page.locator("#chat .tx")).toHaveCount(1);
  await expect(page.locator("#chat .bubble").filter({ hasText: "Dipulihkan:" })).toBeVisible();

  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  // Ringkasan teks tetap ada setelah reload, walau kartu tidak disimpan.
  await expect(page.locator("#chat .bubble").filter({ hasText: "Dipulihkan:" })).toBeVisible();
});

test("undo berulang menghapus bubble konfirmasinya", async ({ page }) => {
  await boot(page);
  await chat(page, "berulang parkir langganan 5rb tiap 12");
  const conf = page.locator("#chat .bubble").filter({ hasText: /^Berulang #\d+/ });
  await expect(conf).toHaveCount(1);

  await page.locator("#undo").click();
  await expect(page.locator("#chat .bubble").filter({ hasText: "Dibatalkan" })).toBeVisible();
  await expect(conf).toHaveCount(0);

  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(conf).toHaveCount(0);
});

test("redo berulang menampilkan bubble konfirmasi", async ({ page }) => {
  await boot(page);
  await chat(page, "berulang parkir langganan 5rb tiap 12");
  const conf = page.locator("#chat .bubble").filter({ hasText: /^Berulang #\d+/ });
  await expect(conf).toHaveCount(1);

  await page.locator("#undo").click();
  await expect(page.locator("#chat .bubble").filter({ hasText: "Dibatalkan" })).toBeVisible();
  await expect(conf).toHaveCount(0);

  await page.locator("#redo").click();
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Dijalankan ulang" })
  ).toBeVisible();
  await expect(conf).toHaveCount(1);

  // Undo lagi menghapus bubble hasil redo dari layar.
  await page.locator("#undo").click();
  await expect(conf).toHaveCount(0);

  // Redo ulang, lalu pastikan bubble-nya juga bertahan setelah reload.
  await page.locator("#redo").click();
  await expect(conf).toHaveCount(1);
  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(conf).toHaveCount(1);
});

test("notis jatuh tempo tidak menumpuk di riwayat", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("stacker-backup-snooze", "2099-01-01");
    localStorage.setItem(
      "stacker-chat-v1",
      JSON.stringify([
        { side: "bot", text: "📅 Tagihan segera jatuh tempo: salinan lama." },
        { side: "bot", text: "📅 Tagihan segera jatuh tempo: salinan lama." },
        { side: "me", text: "catatan lama" },
      ])
    );
  });
  await boot(page);
  await expect(page.locator("#chat .bubble").filter({ hasText: "catatan lama" })).toBeVisible();
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "salinan lama" })
  ).toHaveCount(0);

  const d = new Date();
  d.setDate(d.getDate() + 1);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
  await chat(page, `target Liburan 5jt tempo ${iso}`);
  const notice = page.locator("#chat .bubble").filter({ hasText: "Target mendekati tempo" });

  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(notice).toHaveCount(1);

  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(notice).toHaveCount(1);
});

test("reload membuka chat di pesan terakhir", async ({ page }) => {
  await boot(page);
  for (let i = 1; i <= 8; i++) {
    await chat(page, `kopi ${i}rb`);
    await expect(page.locator("#chat .tx")).toHaveCount(i);
  }
  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const c = document.getElementById("chat")!;
          return c.scrollHeight - c.scrollTop - c.clientHeight;
        }),
      { timeout: 5000 }
    )
    .toBeLessThanOrEqual(4);
  await expect(page.locator("#chat .row").last()).toBeInViewport();
});

test("auto-scroll kartu tinggi saat undo bar muncul", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 520 });
  // Tanpa notis backup: tidak ada bubble notice yang kebetulan men-scroll ulang.
  await page.addInitScript(() => {
    localStorage.setItem("stacker-backup-snooze", "2099-01-01");
  });
  await boot(page);
  await expect(page.locator("#undoBar")).toBeHidden();

  await chat(page, "makan siang lengkap dengan kopi dan camilan 50rb bsi");
  await expect(page.locator("#undoBar")).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const c = document.getElementById("chat")!;
          return c.scrollHeight - c.scrollTop - c.clientHeight;
        }),
      { timeout: 3000 }
    )
    .toBeLessThanOrEqual(4);
  const clip = await page.evaluate(() => {
    const last = document.querySelector("#chat .row:last-child")!.getBoundingClientRect();
    const quick = document.getElementById("quick")!.getBoundingClientRect();
    return { lastBottom: last.bottom, quickTop: quick.top };
  });
  expect(clip.lastBottom).toBeLessThanOrEqual(clip.quickTop + 1);
  await expect(page.locator("#chat .row").last()).toBeInViewport({ ratio: 1 });
});

test("navigasi bawah, undo, dan toast tidak terpotong", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await boot(page);
  await expect(page.locator("#quickMoreRow")).toBeHidden();
  await expect(page.locator('#quick button[data-cmd="saldo"]')).toBeInViewport({ ratio: 1 });
  await page.locator("#quickMoreBtn").click();
  await expect(page.locator("#quickMoreRow")).toBeVisible();
  await expect(page.locator('#quickMoreRow button[data-cmd="target"]')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#quickMoreRow button[data-cmd="berulang"]')).toBeInViewport({ ratio: 1 });

  await chat(page, "makan 10rb");
  const ub = await page.locator("#undoBar").boundingBox();
  const cb = await page.locator("#chat").boundingBox();
  expect((ub?.y ?? 0) + (ub?.height ?? 0)).toBeLessThanOrEqual((cb?.y ?? 0) + 1);

  await chat(page, "cls");
  await expect(page.locator("#toast")).toContainText("Layar dibersihkan");
  await expect(page.locator("#quickMoreRow")).toBeVisible();
  const tb = await page.locator("#toast").boundingBox();
  const mb = await page.locator("#quickMoreRow").boundingBox();
  expect((tb?.y ?? 0) + (tb?.height ?? 0)).toBeLessThanOrEqual((mb?.y ?? 0) + 1);
});

test("baris utama quick actions satu baris saat Kunci dan Undo tampil", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await boot(page);
  await setPinUi(page, "1234");
  await unlockUi(page, "1234");
  await expect(page.locator("#quickLock")).toBeVisible();
  await expect(page.locator("#quickLock")).toHaveText("");
  const measure = () =>
    page.evaluate(() => {
      const row = document.getElementById("quick")!;
      const btns = [...row.querySelectorAll("button")].filter(
        (b) => !(b as HTMLButtonElement).hidden && getComputedStyle(b).display !== "none",
      );
      const tops = btns.map((b) => Math.round(b.getBoundingClientRect().top));
      return {
        count: btns.length,
        oneLine: new Set(tops).size === 1,
        overflow: row.scrollWidth > row.clientWidth + 1,
        tops,
        widths: btns.map((b) => Math.round(b.getBoundingClientRect().width)),
        rowWidth: row.clientWidth,
        scrollWidth: row.scrollWidth,
      };
    });
  let m = await measure();
  expect(m.count).toBe(5);
  expect(m.oneLine, JSON.stringify(m)).toBe(true);
  expect(m.overflow, JSON.stringify(m)).toBe(false);
  await chat(page, "kopi 10rb");
  await expect(page.locator("#undoBar")).toBeVisible();
  m = await measure();
  expect(m.oneLine, JSON.stringify(m)).toBe(true);
  expect(m.overflow, JSON.stringify(m)).toBe(false);
});

test("Kembali dari Cari/Ringkasan mengikuti asal buka", async ({ page }) => {
  await boot(page);
  await page.locator("#quickDash").click();
  await expect(page.locator("#dashModal")).toBeVisible();
  await page.locator("#dashBack").click();
  await expect(page.locator("#dashModal")).toBeHidden();
  await expect(page.locator("#infoModal")).toBeHidden();

  await page.locator("#quickMoreBtn").click();
  await page.locator("#quickSearch").click();
  await expect(page.locator("#searchModal")).toBeVisible();
  await page.locator("#searchBack").click();
  await expect(page.locator("#searchModal")).toBeHidden();
  await expect(page.locator("#infoModal")).toBeHidden();

  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await page.locator("#dashBack").click();
  await expect(page.locator("#infoModal")).toBeVisible();
  await page.locator("#openSearch").click();
  await page.locator("#searchBack").click();
  await expect(page.locator("#infoModal")).toBeVisible();
});

test("chip cepat mengisi input saat belum ada transaksi", async ({ page }) => {
  await boot(page);
  await expect(page.locator("#chips")).toBeVisible();
  await page.locator("#chips button", { hasText: "gaji 5jt" }).click();
  await expect(page.locator("#input")).toHaveValue("gaji 5jt");
});

test("cls membersihkan layar + riwayat perintah (panah atas)", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 10rb");
  await expect(page.locator("#chat .tx")).toHaveCount(1);

  await chat(page, "cls");
  await expect(page.locator("#toast")).toContainText("Layar dibersihkan");
  await expect(page.locator("#chat .bubble")).toHaveCount(0);

  await page.locator("#input").press("ArrowUp");
  await expect(page.locator("#input")).toHaveValue("cls");
  await page.locator("#input").press("ArrowUp");
  await expect(page.locator("#input")).toHaveValue("kopi 10rb");
});

test("saran perintah dari riwayat saat mengetik", async ({ page }) => {
  await boot(page);
  await chat(page, "grafik");
  await page.locator("#input").fill("gra");
  await expect(page.locator("#suggest")).toBeVisible();
  await page.locator("#suggest button", { hasText: "grafik" }).click();
  await expect(page.locator("#input")).toHaveValue("grafik");
});

test("app shortcut: ?action=ringkasan & cari", async ({ page }) => {
  await page.goto("/?action=ringkasan");
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(page.locator("#dashModal")).toBeVisible();

  await page.goto("/?action=cari");
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(page.locator("#input")).toHaveValue("cari ");
});

test("tombol Riwayat perintah (layar sentuh)", async ({ page }) => {
  await boot(page);
  await chat(page, "grafik");
  await page.locator("#history").click();
  await expect(page.locator("#histModal")).toBeVisible();
  await page.locator("#histList .hist-item", { hasText: "grafik" }).click();
  await expect(page.locator("#histModal")).toBeHidden();
  await expect(page.locator("#input")).toHaveValue("grafik");
});

test("Tentang: dipakai sejak & mode; haptic toggle; undo state", async ({ page }) => {
  await boot(page);
  await expect(page.locator("#undo")).toBeDisabled();
  await chat(page, "kopi 15rb");
  await expect(page.locator("#undo")).toBeEnabled();

  await page.locator("#info").click();
  await page.locator("#openAbout").click();
  await expect(page.locator("#aboutLines")).toContainText("Dipakai sejak");
  await expect(page.locator("#aboutLines")).toContainText("Mode:");
  await page.locator("#aboutBack").click();

  await page.locator("#openWall").click();
  await expect(page.locator("#hapticNotice")).toBeChecked();
  await page.locator("#hapticNotice").uncheck();
  await expect(page.locator("#toast")).toContainText("Getar dimatikan");
  await page.locator("#wallClose").click();
});

test("Ringkasan menampilkan kartu Hari ini", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody")).toContainText("Hari ini");
  await page.locator("#dashBack").click();
});

test("kategori Zakat/Sedekah/THR dikenali & THR/Bonus terpisah di Ringkasan", async ({ page }) => {
  await boot(page);
  await chat(page, "zakat 2,5jt");
  await expect(page.locator("#chat .tx").last()).toContainText("Zakat");
  await chat(page, "thr 5jt");
  await expect(page.locator("#chat .tx").last()).toContainText("THR & Bonus");
  await chat(page, "bonus 2jt");
  await expect(page.locator("#chat .tx").last()).toContainText("THR & Bonus");
  await chat(page, "sedekah 100rb");
  await expect(page.locator("#chat .tx").last()).toContainText("Sedekah");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody")).toContainText("Rata-rata net rutin 3 bln");
  const wfCard = page.locator("#dashBody .dash-card").filter({ hasText: "THR/Bonus" });
  await expect(wfCard).toContainText("Rp7.000.000");
});

test("panel Zakat & rekap: ringkasan, tahun, kalkulator", async ({ page }) => {
  await boot(page);
  const curYear = await page.evaluate(() => new Date().getFullYear());
  await chat(page, "zakat 2,5jt");
  await chat(page, "sedekah 500rb");
  await chat(page, `${curYear - 1}-03-10 zakat 1jt`);
  await page.locator("#info").click();
  await page.locator("#openZakat").click();
  await expect(page.locator("#zakatModal")).toBeVisible();
  await expect(page.locator("#zakatYearLabel")).toHaveText(String(curYear));
  await expect(page.locator("#zakatSummary")).toContainText("Rp2.500.000");
  await expect(page.locator("#zakatSummary")).toContainText("Rp500.000");
  await expect(page.locator("#zakatSummary")).toContainText("Rp3.000.000");
  await expect(page.locator("#zakatList .dr")).toHaveCount(12);
  await expect(page.locator("#zakatList")).toContainText("Rp0");
  await expect(page.locator("#zakatList")).toContainText("Zakat");
  await page.locator("#zakatBase").fill("10jt");
  await page.locator("#zakatCalcBtn").click();
  await expect(page.locator("#zakatCalcResult")).toContainText("Rp250.000");
  await page.locator("#zakatBase").fill("ngawur");
  await page.locator("#zakatCalcBtn").click();
  await expect(page.locator("#zakatCalcResult")).toContainText("tidak kebaca");
  await page.locator("#zakatPrev").click();
  await expect(page.locator("#zakatYearLabel")).toHaveText(String(curYear - 1));
  await expect(page.locator("#zakatSummary")).toContainText("Rp1.000.000");
  await page.locator("#zakatNext").click();
  await expect(page.locator("#zakatYearLabel")).toHaveText(String(curYear));
  await page.locator("#zakatBack").click();
  await expect(page.locator("#infoModal")).toBeVisible();
});

test("perintah zakat rekap tahun kosong tetap 12 baris Rp0", async ({ page }) => {
  await boot(page);
  const curYear = await page.evaluate(() => new Date().getFullYear());
  await chat(page, `zakat rekap ${curYear - 2}`);
  const bubble = page
    .locator("#chat .bubble")
    .filter({ hasText: `Rekap zakat & sedekah ${curYear - 2}` })
    .last();
  await expect(bubble).toContainText("Belum ada transaksi keluar Zakat/Sedekah tahun ini.");
  const text = await bubble.innerText();
  expect(
    (text.match(/^  (Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agu|Sep|Okt|Nov|Des): Rp0$/gm) ?? []).length
  ).toBe(12);
});

test("Ringkasan++: net worth, proyeksi, tren 6 bulan", async ({ page }) => {
  await boot(page);
  await chat(page, "gaji 5jt");
  await chat(page, "makan 200rb");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody")).toContainText("Net worth");
  await expect(page.locator("#dashBody")).toContainText("Proyeksi net rutin");
  await expect(page.locator("#dashBody")).toContainText("Kesehatan finansial");
  await expect(page.locator("#dashBody")).toContainText("Tren 6 bulan");
  await expect(page.locator("#dashBody svg")).toHaveCount(2);
  await page.locator("#dashBack").click();
});

test("Ringkasan: kalender heatmap pengeluaran bulanan", async ({ page }) => {
  await boot(page);
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const ym = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
  const day1 = `${ym}-01`;
  const day2 = `${ym}-02`;
  const day3 = `${ym}-03`;
  const daysInMonth = new Date(prev.getFullYear(), prev.getMonth() + 1, 0).getDate();
  await chat(page, `${day1} makan 50rb`);
  await chat(page, `${day1} transport 20rb`);
  await chat(page, `${day2} makan 200rb`);
  await chat(page, `${day2} nonton 100rb`);
  await chat(page, `${day3} zakat 1jt`);
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await page.locator("#dashPrev").click();
  await expect(page.locator("#heatCard")).toBeVisible();
  await expect(page.locator("#dashBody")).toContainText("Kalender pengeluaran");
  await expect(page.locator("#heatGrid .heat-day")).toHaveCount(daysInMonth);
  await expect(page.locator(`#heatGrid .heat-day[data-date="${day1}"]`)).toHaveClass(/level-1/);
  await expect(page.locator(`#heatGrid .heat-day[data-date="${day2}"]`)).toHaveClass(/level-4/);
  await expect(page.locator(`#heatGrid .heat-day[data-date="${day3}"]`)).toHaveClass(/level-0/);
  await expect(page.locator("#heatSummary")).toContainText("Rp370.000");
  await expect(page.locator("#heatSummary")).toContainText(`2/${daysInMonth}`);
  await page.locator(`#heatGrid .heat-day[data-date="${day2}"]`).click();
  await expect(page.locator("#heatDetail")).toContainText("Rp300.000");
  await expect(page.locator("#heatDetail")).toContainText("2 transaksi");
  await expect(page.locator("#heatDetail")).toContainText("terutama Makanan");
  await page.locator("#dashPrev").click();
  await expect(page.locator("#heatEmpty")).toBeVisible();
  await expect(page.locator("#heatEmpty")).toContainText("Belum ada pengeluaran hidup");
});

test("tunjangan dikenali sebagai pemasukan Gaji", async ({ page }) => {
  await boot(page);
  await chat(page, "tunjangan 500rb");
  await expect(page.locator("#chat .tx").last()).toContainText("Gaji");
  await expect(page.locator("#chat .tx").last()).toContainText("+Rp500.000");
  await chat(page, "tunjangan transport 300rb");
  await expect(page.locator("#chat .tx").last()).toContainText("Gaji");
  await chat(page, "tunjangan hari raya 2jt");
  await expect(page.locator("#chat .tx").last()).toContainText("THR & Bonus");
});

test("pengembalian honor mengurangi Gaji di grafik per kategori", async ({ page }) => {
  await boot(page);
  await chat(page, "honor 5jt");
  await expect(page.locator("#chat .tx").last()).toContainText("Gaji");
  await expect(page.locator("#chat .tx").last()).toContainText("+Rp5.000.000");
  await chat(page, "pengembalian honor 1jt");
  await expect(page.locator("#chat .tx").last()).toContainText("Pengembalian Honor");
  await expect(page.locator("#chat .tx").last()).toContainText("-Rp1.000.000");
  await chat(page, "grafik");
  const chartBubble = page.locator("#chat .bubble").filter({ hasText: "Masuk per kategori" }).last();
  await expect(chartBubble).toContainText("Masuk   4jt");
  await expect(chartBubble).toContainText("Keluar  0");
  await expect(chartBubble).toContainText("Gaji");
  await expect(chartBubble).toContainText("4jt");
  await expect(chartBubble).not.toContainText("Keluar per kategori");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody")).toContainText("Rp4.000.000");
  await page.locator("#dashBack").click();
});

test("perintah grafik heatmap tahunan", async ({ page }) => {
  await boot(page);
  const y = await page.evaluate(() => new Date().getFullYear() - 1);
  await chat(page, `${y}-01-10 makan 100rb`);
  await chat(page, `${y}-03-15 makan 800rb`);
  await chat(page, `${y}-03-15 nonton 200rb`);
  await chat(page, `${y}-04-01 zakat 1jt`);
  await chat(page, `grafik heatmap ${y}`);
  const bubble = page
    .locator("#chat .bubble")
    .filter({ hasText: `Heatmap pengeluaran hidup ${y}` })
    .last();
  await expect(bubble).toBeVisible();
  await expect(bubble).toContainText("Total Rp1.100.000");
  await expect(bubble).toContainText("Hari aktif 2/");
  await expect(bubble).toContainText("Top 3 hari");
  await expect(bubble).toContainText(`${y}-03-15`);
  await expect(bubble.locator(".chart svg")).toBeVisible();
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  await expect(bubble.locator(".chart svg rect.hm-cell")).toHaveCount(leap ? 366 : 365);
  const overflow = await page.evaluate(() =>
    Array.from(document.querySelectorAll("#chat .bubble")).some(
      (b) => (b as HTMLElement).scrollWidth > (b as HTMLElement).clientWidth + 1
    )
  );
  expect(overflow).toBe(false);
});

test("Kesehatan finansial: menunggu data saat kosong", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#healthBadge")).toHaveText("Belum Cukup Data");
  await expect(page.locator("#healthScore")).toHaveText("—");
  await expect(page.locator("#healthTier")).toHaveText("Menunggu");
  await expect(page.locator("#healthStatus")).toHaveText("Menunggu Data");
  await expect(page.locator("#healthSummary")).toContainText("minimal 3 transaksi");
  await expect(page.locator("#healthChecklist")).toContainText("0/3");
  await expect(page.locator("#healthChecklist")).toContainText("Tambah akun");
  await expect(page.locator("#healthChecklist")).toContainText("Atur anggaran/target");
  await expect(page.locator("#healthChecklist")).toContainText("Selesaikan 1 bulan pengeluaran");
  await expect(page.locator("#healthPillars .health-pillar")).toHaveCount(4);
  await expect(page.locator("#healthPillars")).toContainText("Arus kas bersih");
  await expect(page.locator("#healthPillars")).toContainText("Belum ada aktivitas");
  await expect(page.locator("#healthPillars")).toContainText("Belum diatur");
  await expect(page.locator("#healthPillars")).toContainText("Tanpa utang");
  await expect(page.locator("#healthNextBtn")).toContainText("Catat transaksi pertama");
});

test("Kesehatan finansial: Data Awal lalu Data Matang & pilar interaktif", async ({ page }) => {
  await boot(page);
  const iso = (monthsAgo: number): string => {
    const d = new Date();
    d.setMonth(d.getMonth() - monthsAgo, 10);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
  };
  await chat(page, "gaji 10jt");
  await chat(page, "makan 2jt");
  await chat(page, "transport 500rb");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#healthBadge")).toHaveText("Data Awal");
  await expect(page.locator("#healthNote")).toContainText("Skor awal (estimasi)");
  await expect(page.locator("#healthScore")).toHaveText("75");
  await expect(page.locator("#healthScore")).not.toHaveText("100");
  await expect(page.locator("#healthTier")).toHaveText(/Sangat Sehat|Sehat|Perlu Perhatian|Waspada/);
  await expect(page.locator("#healthSummary")).toContainText("dana darurat/target belum diatur");
  await expect(page.locator("#healthChecklist")).toBeVisible();
  await expect(page.locator("#healthChecklist")).toContainText("Selesaikan 1 bulan pengeluaran");
  const budgetPillar = page
    .locator("#healthPillars .health-pillar-wrap")
    .filter({ hasText: "Kepatuhan anggaran" });
  await expect(budgetPillar.locator(".health-pillar-status")).toHaveText("Belum diatur");
  await budgetPillar.locator(".health-pillar").click();
  await expect(budgetPillar.locator(".health-pillar-detail")).toBeVisible();
  await expect(budgetPillar.locator(".health-pillar-detail")).toContainText("Tidak dinilai");
  await expect(budgetPillar.locator(".health-pillar-action")).toHaveText("Atur anggaran");
  const cashPillar = page
    .locator("#healthPillars .health-pillar-wrap")
    .filter({ hasText: "Arus kas bersih" });
  await cashPillar.locator(".health-pillar").click();
  await expect(cashPillar.locator(".health-pillar-detail")).toContainText("Bobot efektif 100%");
  await expect(
    page.locator("#dashBody .hint").filter({ hasText: "Bobot efektif" })
  ).toContainText("total bobot aktif (35%)");

  await page.locator("#dashBack").click();
  await page.locator("#infoClose").click();
  for (let i = 0; i < 12; i++) await chat(page, `kopi ${10 + i}rb`);
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  // 15 transaksi bulan berjalan belum cukup: belum ada bulan pengeluaran selesai.
  await expect(page.locator("#healthBadge")).toHaveText("Data Awal");
  await expect(page.locator("#healthScore")).not.toHaveText("100");
  await expect(page.locator("#healthChecklist")).toContainText("Selesaikan 1 bulan pengeluaran");

  await page.locator("#dashBack").click();
  await page.locator("#infoClose").click();
  const prevDay = (day: number): string => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1, day);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
  };
  for (const [day, amt] of [
    [10, "200rb"], [10, "200rb"], [11, "200rb"], [12, "200rb"], [12, "200rb"],
  ] as [number, string][]) {
    await chat(page, `${prevDay(day)} makan ${amt}`);
  }
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#healthBadge")).toHaveText("Data Matang");
  await expect(page.locator("#healthScore")).toHaveText(/^\d+$/);
  await expect(page.locator("#healthChecklist")).toHaveCount(0);
});

test("bulan dengan 1 transaksi kecil tidak mematangkan skor", async ({ page }) => {
  await boot(page);
  await chat(page, "gaji 10jt");
  await chat(page, "makan 2jt");
  await chat(page, "transport 500rb");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#healthScore")).toHaveText("75");
  await page.locator("#dashBack").click();
  await page.locator("#infoClose").click();
  const d = new Date();
  d.setMonth(d.getMonth() - 1, 10);
  const thinDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-10`;
  await chat(page, `${thinDate} makan 10rb`);
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#healthBadge")).toHaveText("Data Awal");
  await expect(page.locator("#healthNote")).toContainText("Skor awal (estimasi)");
  await expect(page.locator("#healthScore")).not.toHaveText("100");
  await expect(page.locator("#healthScore")).toHaveText("75");
});

test("pengingat tutup buku bulan lalu muncul sekali per bulan", async ({ page }) => {
  await boot(page);
  const d = new Date();
  d.setMonth(d.getMonth() - 1, 10);
  const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const tgl = `${ym}-10`;
  await chat(page, `${tgl} makan 50rb`);
  const notice = page.locator("#chat .bubble").filter({ hasText: `Tutup buku ${ym} belum dilakukan` });
  await expect(notice.last()).toBeVisible();
  await chat(page, "cls");
  await chat(page, "saldo");
  await expect(page.locator("#chat .bubble").filter({ hasText: `Tutup buku ${ym} belum dilakukan` })).toHaveCount(0);
});

test("dana darurat: aktif, isi, dan tampil di Ringkasan", async ({ page }) => {
  await boot(page);
  const isoDay = (monthsAgo: number, day: number): string => {
    const d = new Date();
    d.setMonth(d.getMonth() - monthsAgo, day);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
  };
  for (const monthsAgo of [2, 1]) {
    for (const [day, amt] of [
      [10, "200rb"], [10, "200rb"], [11, "200rb"], [12, "200rb"], [12, "200rb"],
    ] as [number, string][]) {
      await chat(page, `${isoDay(monthsAgo, day)} makan ${amt}`);
    }
  }
  await chat(page, "darurat aktif");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Dana darurat aktif" })
  ).toBeVisible();

  await chat(page, "target isi Dana Darurat 2jt");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Target Dana Darurat" })
  ).toBeVisible();

  await chat(page, "darurat");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Dana darurat:" }).last()
  ).toContainText("2,0 bulan");

  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody")).toContainText("Dana darurat");
  await expect(page.locator("#dashBody")).toContainText("Cakupan: 2,0 bulan");
  await expect(page.locator("#healthPillars")).toContainText("Cakupan 2,0 bln");
});

test("Kesehatan: cadangan tidak mengarang cakupan tanpa bulan selesai", async ({ page }) => {
  await boot(page);
  await chat(page, "makan 2jt");
  await chat(page, "darurat aktif");
  await chat(page, "darurat");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Dana darurat:" }).last()
  ).toContainText("belum bisa dihitung");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  const buffer = page
    .locator("#healthPillars .health-pillar-wrap")
    .filter({ hasText: "Cadangan & target" });
  await expect(buffer.locator(".health-pillar-status")).toHaveText("Butuh data bulan selesai");
  await expect(page.locator("#healthCard")).not.toContainText("Cakupan 0");
  await buffer.locator(".health-pillar").click();
  await expect(buffer.locator(".health-pillar-detail")).toContainText("belum bisa dihitung");
});

test("dana darurat: goal lama tidak tertimpa & validasi target", async ({ page }) => {
  await boot(page);
  await chat(page, "target Dana Darurat 10jt");
  await chat(page, "darurat aktif");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "dipertahankan" }).last()
  ).toBeVisible();
  await chat(page, "darurat");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Dana darurat:" }).last()
  ).toContainText("Rp10.000.000");

  await chat(page, "darurat target 0");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Bulan harus 1-24" }).last()
  ).toBeVisible();
  await chat(page, "darurat");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Dana darurat:" }).last()
  ).toContainText("Rp10.000.000");

  // Target Rp0 tidak boleh diklaim "tercapai".
  await chat(page, "target hapus Dana Darurat");
  await chat(page, "darurat aktif");
  await chat(page, "target isi Dana Darurat 50rb");
  const lastStatus = page.locator("#chat .bubble").filter({ hasText: "Target Dana Darurat:" }).last();
  await expect(lastStatus).toContainText("target belum diatur");
  await expect(lastStatus).not.toContainText("tercapai");
});

test("dana darurat: tombol dashboard punya jejak chat", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody")).toContainText("Belum diatur");
  await page.locator("#dashBody").getByRole("button", { name: "Aktifkan" }).click();
  await expect(page.locator("#dashModal")).toBeHidden();
  await expect(page.locator("#infoModal")).toBeHidden();
  await expect(page.locator("#chat .bubble").filter({ hasText: /^darurat aktif$/ })).toBeVisible();

  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody")).toContainText("Cakupan:");
  await page.locator("#dashBody").getByRole("button", { name: "Isi", exact: true }).click();
  await promptSubmit(page, "250rb");
  await expect(page.locator("#dashModal")).toBeHidden();
  await expect(
    page.locator("#chat .bubble").filter({ hasText: /^target isi Dana Darurat 250rb$/ })
  ).toBeVisible();
});

test("edit transaksi: bubble ringkasan & undo memperbarui kartu", async ({ page }) => {
  await boot(page);
  await chat(page, "tes edit modal 13rb");
  await expect(page.locator("#chat .tx .tx-amt").last()).toContainText("Rp13.000");

  await page.locator("#chat .tx .tx-edit").last().click();
  await expect(page.locator("#editTxModal")).toBeVisible();
  await page.locator("#editTxJumlah").fill("15000");
  await page.locator("#editTxSave").click();
  await expect(page.locator("#editTxModal")).toBeHidden();
  await expect(page.locator("#toast")).toBeHidden();
  await expect(
    page.locator("#chat .bubble").filter({ hasText: /diubah:.*Rp13\.000 → Rp15\.000/ })
  ).toBeVisible();
  await expect(page.locator("#chat .tx .tx-amt").last()).toContainText("Rp15.000");

  await page.locator("#undo").click();
  await expect(
    page.locator("#chat .bubble").filter({ hasText: /^Dibatalkan\./ }).last()
  ).toBeVisible();
  await expect(page.locator("#chat .tx .tx-amt").last()).toContainText("Rp13.000");
});

test("alokasi & proyeksi: THR/Bonus di luar basis rutin", async ({ page }) => {
  await boot(page);
  await chat(page, "gaji 10jt");
  await chat(page, "makan 3jt");
  await chat(page, "thr 5jt");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody")).toContainText("Proyeksi net rutin");
  await expect(page.locator("#allocNote")).toContainText("Pemasukan rutin Rp10.000.000");
  await expect(page.locator("#allocNote")).toContainText("THR/Bonus di luar alokasi Rp5.000.000");
  const needsRow = page.locator("#dashBody .dr").filter({ hasText: "Kebutuhan (50%)" });
  await expect(needsRow).toContainText("Rp3.000.000 (30%)");
  await expect(needsRow).not.toContainText("(20%)");
  await expect(page.locator("#dashBody")).not.toContainText("Rp7.500.000");
});

test("Ringkasan: alokasi 50/30/20 tampil", async ({ page }) => {
  await boot(page);
  await chat(page, "gaji 10jt");
  await chat(page, "makan 3jt");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await expect(page.locator("#dashBody")).toContainText("Alokasi 50/30/20");
  await expect(page.locator("#dashBody")).toContainText("Kebutuhan (50%)");
  await page.locator("#dashBack").click();
});

test("Kesehatan: THR/bonus di luar skor arus kas rutin", async ({ page }) => {
  await boot(page);
  await chat(page, "gaji 10jt");
  await chat(page, "makan 2jt");
  await chat(page, "transport 500rb");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  const cash = page
    .locator("#healthPillars .health-pillar-wrap")
    .filter({ hasText: "Arus kas bersih" });
  const before = await cash.locator(".health-pillar-status").innerText();
  await page.locator("#dashBack").click();
  await page.locator("#infoClose").click();
  await chat(page, "thr 20jt");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  const cash2 = page
    .locator("#healthPillars .health-pillar-wrap")
    .filter({ hasText: "Arus kas bersih" });
  await expect(cash2.locator(".health-pillar-status")).toHaveText(before);
  await cash2.locator(".health-pillar").click();
  await expect(cash2.locator(".health-pillar-detail")).toContainText("di luar skor");
});

test("Laporan tahunan: pemasukan rutin vs THR/Bonus", async ({ page }) => {
  await boot(page);
  await chat(page, "gaji 10jt");
  await chat(page, "thr 5jt");
  await chat(page, "makan 2jt");
  await page.locator("#info").click();
  await page.locator("#openDash").click();
  await page.locator("#openAnnualBtn").click();
  await expect(page.locator("#annualModal")).toBeVisible();
  await expect(
    page.locator("#annualPrintArea .dash-card").filter({ hasText: "Total Pemasukan" })
  ).toContainText("Rp15.000.000");
  await expect(
    page.locator("#annualPrintArea .dash-card").filter({ hasText: "Pemasukan Rutin" })
  ).toContainText("Rp10.000.000");
  await expect(
    page.locator("#annualPrintArea .dash-card").filter({ hasText: "THR/Bonus" })
  ).toContainText("Rp5.000.000");
});

test("atribut hidden benar-benar menyembunyikan (baris idle tanpa PIN)", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openSecurity").click();
  // Tanpa PIN, baris "Kunci otomatis" harus tersembunyi (meski label ber-display flex).
  await expect(page.locator("#idleRow")).toBeHidden();
  await page.locator("#secBack").click();
});

test("Hapus semua data ada di Reset data, bukan Keamanan", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openSecurity").click();
  await expect(page.locator("#wipeData")).toBeHidden();
  await page.locator("#secBack").click();
  await page.locator("#openStorage").click();
  await page.locator("#openReset").click();
  await expect(page.locator("#wipeData")).toBeVisible();
  await page.locator("#resetBack").click();
  await page.locator("#storeBack").click();
});

test("Periksa data & toggle bunyi pengingat", async ({ page }) => {
  await boot(page);
  await page.locator("#info").click();
  await page.locator("#openStorage").click();
  await page.locator("#openReset").click();
  await page.locator("#checkData").click();
  await expect(page.locator("#checkResult")).toContainText("tidak ada masalah");
  await expect(page.locator("#resetModal")).toBeVisible();
  await page.locator("#resetBack").click();
  await page.locator("#storeBack").click();

  await page.locator("#openWall").click();
  await expect(page.locator("#soundNotice")).toBeChecked();
  await page.locator("#soundNotice").uncheck();
  await expect(page.locator("#toast")).toContainText("Bunyi pengingat dimatikan");
  await page.locator("#wallClose").click();
});

test("CSP aktif & panel keamanan menampilkan build + hash", async ({ page }) => {
  await boot(page);

  const csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute("content");
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("object-src 'none'");

  await page.locator("#info").click();
  await page.locator("#openAbout").click();
  await expect(page.locator("#aboutLines")).toContainText("Build:");
  await expect(page.locator("#aboutLines")).toContainText(/Hash bundle SHA-256: [0-9a-f]{64}/, {
    timeout: 15_000,
  });
  await expect(page.locator("#aboutLines")).toContainText("Host AI:");
});

test("cooldown PIN bertahan setelah reload (keypad visual)", async ({ page }) => {
  await boot(page);
  await setPinUi(page, "1234");
  await expect(page.locator("#lock")).toBeVisible();

  for (let i = 1; i <= 5; i++) {
    await tapPad(page, "#lockPad", "0000");
    await submitPad(page, "#lockPad");
    await expect(page.locator("#lockMsg")).toContainText(
      i < 5 ? `PIN salah (${i}/5)` : "Terlalu banyak salah"
    );
  }

  await page.reload();
  await expect(page.locator("#lock")).toBeVisible({ timeout: 60_000 });
  await tapPad(page, "#lockPad", "1234");
  await submitPad(page, "#lockPad");
  await expect(page.locator("#lockMsg")).toContainText("Tunggu");
  await expect(page.locator("#lock")).toBeVisible();
});

test("PIN: set via keypad, ubah, unlock, hapus", async ({ page }) => {
  await boot(page);
  await setPinUi(page, "1234");
  await expect(page.locator("#chat .bubble").filter({ hasText: "1234" })).toHaveCount(0);

  await tapPad(page, "#lockPad", "9999");
  await submitPad(page, "#lockPad");
  await expect(page.locator("#lockMsg")).toContainText("PIN salah");
  await expect(page.locator("#lock")).toBeVisible();

  await unlockUi(page, "1234");
  await expect(page.locator("#lock")).toBeHidden();

  // Ubah PIN lewat sub-modal Keamanan di ℹ.
  await page.locator("#info").click();
  await page.locator("#openSecurity").click();
  await page.locator("#pinChangeBtn").click();
  await tapPad(page, "#pinPad", "1234");
  await submitPad(page, "#pinPad");
  await expect(page.locator("#pinHint")).toContainText("PIN baru");
  await tapPad(page, "#pinPad", "5678");
  await submitPad(page, "#pinPad");
  await expect(page.locator("#pinHint")).toContainText("Ulangi");
  await tapPad(page, "#pinPad", "5678");
  await submitPad(page, "#pinPad");
  await expect(page.locator("#lock")).toBeVisible();

  await unlockUi(page, "5678");
  await expect(page.locator("#lock")).toBeHidden();

  // Hapus PIN.
  await page.locator("#info").click();
  await page.locator("#openSecurity").click();
  await page.locator("#pinDeleteBtn").click();
  await tapPad(page, "#pinPad", "5678");
  await submitPad(page, "#pinPad");
  await expect(page.locator("#secModal")).toBeVisible();
  await page.locator("#secBack").click();
  await page.locator("#infoClose").click();
  await expect(page.locator("#toast")).toContainText("PIN dihapus");

  // Reload: PIN sudah mati, jadi app langsung terbuka tanpa overlay.
  await page.reload();
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(page.locator("#lock")).toBeHidden();
});

test("kunci manual: tombol gembok & Shift+L mengunci, PIN membuka", async ({ page }) => {
  await boot(page);
  // Sebelum PIN aktif, gembok tidak tampil.
  await expect(page.locator("#quickLock")).toBeHidden();
  await setPinUi(page, "1234");
  await unlockUi(page, "1234");
  await expect(page.locator("#lock")).toBeHidden();

  // Tombol gembok langsung tampil setelah PIN aktif (tanpa buka menu).
  await expect(page.locator("#quickLock")).toBeVisible();
  await page.locator("#quickLock").click();
  await expect(page.locator("#lock")).toBeVisible();
  await unlockUi(page, "1234");
  await expect(page.locator("#lock")).toBeHidden();

  // Pintasan Shift+L.
  await page.keyboard.press("Shift+L");
  await expect(page.locator("#lock")).toBeVisible();
  await unlockUi(page, "1234");
  await expect(page.locator("#lock")).toBeHidden();
});


test("hapus semua data membersihkan storage dan mereset app", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");
  await expect(page.locator("#saldoTot")).toHaveText(/-Rp15rb/);
  await page.evaluate(() =>
    localStorage.setItem("stacker-wallpaper", JSON.stringify({ kind: "default" }))
  );

  await page.locator("#info").click();
  await page.locator("#openStorage").click();
  await page.locator("#openReset").click();
  await page.locator("#wipeData").click();
  await confirmOk(page);
  await confirmOk(page);

  // Reload otomatis: app kembali bersih dan localStorage dibersihkan.
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(page.locator("#saldoTot")).toHaveText(/Rp0/);
  expect(await page.evaluate(() => localStorage.getItem("stacker-wallpaper"))).toBeNull();
});

test("hapus semua data wajib PIN bila PIN aktif", async ({ page }) => {
  await boot(page);
  await chat(page, "kopi 15rb");
  await setPinUi(page, "1234");
  await unlockUi(page, "1234");
  await expect(page.locator("#lock")).toBeHidden();

  await page.locator("#info").click();
  await page.locator("#openStorage").click();
  await page.locator("#openReset").click();
  await page.locator("#wipeData").click();
  await confirmOk(page);
  await expect(page.locator("#pinModal")).toBeVisible();

  // PIN salah ditolak; modal tetap terbuka.
  await tapPad(page, "#pinPad", "0000");
  await submitPad(page, "#pinPad");
  await expect(page.locator("#pinMsg")).toContainText("salah");
  await expect(page.locator("#pinModal")).toBeVisible();

  // PIN benar -> konfirmasi terakhir -> lanjut hapus.
  await tapPad(page, "#pinPad", "1234");
  await submitPad(page, "#pinPad");
  await confirmOk(page);
  await expect(page.locator("#sub")).toHaveText(/^v\d/, { timeout: 60_000 });
  await expect(page.locator("#lock")).toBeHidden();
  await expect(page.locator("#saldoTot")).toHaveText(/Rp0/);
});

test("autocomplete #tag & filter #tag di modal Cari", async ({ page }) => {
  await boot(page);
  await chat(page, "makan siang 50rb #liburan");
  await chat(page, "kopi 20rb #kerja");

  // Autocomplete #tag saat mengetik #
  await page.locator("#input").fill("tiket 100rb #lib");
  await expect(page.locator("#suggest")).toBeVisible();
  await page.locator("#suggest button", { hasText: "#liburan" }).click();
  await expect(page.locator("#input")).toHaveValue("tiket 100rb #liburan ");

  // Filter #tag di modal Cari
  await page.locator("#quickMoreBtn").click();
  await page.locator("#quickSearch").click();
  await expect(page.locator("#searchModal")).toBeVisible();
  await page.locator("#searchTag").selectOption("#liburan");
  await page.locator("#searchRun").click();
  await expect(page.locator("#searchSummary")).toContainText("1 transaksi ditemukan");
  await expect(page.locator("#searchList")).toContainText("#liburan");
  await expect(page.locator("#searchList")).not.toContainText("#kerja");
  await page.locator("#searchBack").click();
});

test("tutup buku bulanan: pratinjau, kunci, tolak transaksi, buka", async ({ page }) => {
  await boot(page);
  await chat(page, "tutup 2099-01");
  await expect(page.locator("#chat .bubble").filter({ hasText: "bulan masa depan" }).last()).toBeVisible();
  await chat(page, "2025-11-10 makan 100rb");
  await expect(page.locator("#chat .tx").last()).toContainText("Makanan");
  await chat(page, "tutup 2025-11");
  const preview = page.locator("#chat .bubble").filter({ hasText: "Tutup buku 2025-11" }).last();
  await expect(preview).toContainText("Validasi:");
  await expect(preview).toContainText("Saldo dompet saat ini");
  await expect(preview).toContainText("tutup 2025-11 konfirmasi");
  await chat(page, "tutup 2025-11 konfirmasi");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Tutup buku 2025-11 (November 2025) berhasil" }).last()
  ).toBeVisible();
  await chat(page, "2025-11-20 makan 50rb");
  await expect(page.locator("#chat .bubble").filter({ hasText: "sudah ditutup" }).last()).toBeVisible();
  await expect(page.locator("#chat .tx")).toHaveCount(1);
  await chat(page, "buka 2025-11");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Buka kunci 2025-11" }).last()).toBeVisible();
  await chat(page, "buka 2025-11 konfirmasi");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Kunci periode 2025-11" }).last()).toBeVisible();
  await chat(page, "2025-11-20 makan 50rb");
  await expect(page.locator("#chat .tx")).toHaveCount(2);
});

test("koreksi berjejak di bulan berjalan untuk transaksi terkunci", async ({ page }) => {
  await boot(page);
  await chat(page, "2025-10-10 makan 100rb");
  await expect(page.locator("#chat .tx")).toHaveCount(1);
  await chat(page, "tutup 2025-10 konfirmasi");
  await expect(page.locator("#chat .bubble").filter({ hasText: "berhasil" }).last()).toBeVisible();
  await chat(page, "koreksi #1 jadi 150rb");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Koreksi tercatat di bulan berjalan." }).last()
  ).toBeVisible();
  await expect(page.locator("#toast")).toContainText("Koreksi tercatat");
  await expect(page.locator("#chat .tx")).toHaveCount(2);
  await expect(page.locator("#chat .tx").last()).toContainText("Koreksi");
  await expect(page.locator("#chat .tx").first()).toContainText("Rp100.000");
  await chat(page, "tutup riwayat");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Riwayat audit" }).last()).toContainText("koreksi");
});

test("tutup buku tahunan: backup otomatis, kunci 12 bulan, laporan tetap", async ({ page }) => {
  await boot(page);
  await chat(page, "2024-06-10 gaji 2jt bsi");
  await expect(page.locator("#chat .tx").last()).toContainText("Gaji");
  await chat(page, "tutup 2024");
  const preview = page.locator("#chat .bubble").filter({ hasText: "Tutup tahun 2024" }).last();
  await expect(preview).toContainText("Checklist akhir tahun");
  await expect(preview).toContainText("Rekap zakat 2024");
  const dlPromise = page.waitForEvent("download");
  await chat(page, "tutup 2024 konfirmasi");
  const file = await dlPromise;
  expect(file.suggestedFilename()).toMatch(/^backup-sebelum-tutup-2024-/);
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Tutup tahun 2024 berhasil" }).last()
  ).toBeVisible();
  await chat(page, "2024-07-01 makan 10rb");
  await expect(page.locator("#chat .bubble").filter({ hasText: "sudah ditutup" }).last()).toBeVisible();
  await chat(page, "laporan tahunan 2024");
  await expect(
    page.locator("#chat .bubble").filter({ hasText: "Laporan Tahunan 2024" }).last()
  ).toContainText("Gaji: Rp2.000.000");
  await chat(page, "buka 2024-06");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Buka kunci 2024-06" }).last()).toBeVisible();
  await chat(page, "buka 2024-06 konfirmasi");
  await expect(page.locator("#chat .bubble").filter({ hasText: "Kunci periode 2024-06" }).last()).toBeVisible();
});

test("dokumen v2.53.3: presentasi kontra honor & catatan zakat", async ({ page }) => {
  await page.goto("/presentasi.html");
  await expect(page.locator("body")).toContainText("v2.53.3");
  await expect(page.locator("body")).toContainText("Pengembalian Honor = kontra-pemasukan");
  await expect(page.locator("body")).toContainText("pengembalian honor 1jt");
  await expect(page.locator("body")).toContainText("tunjangan dikembalikan 1jt");
  await page.goto("/guidebook.html");
  await expect(page.locator("body")).toContainText("v2.53.3");
  await expect(page.locator("body")).toContainText("Rekap tidak menghitung dasar pemasukan");
  await expect(page.locator("body")).toContainText("kontra honor tidak mengubah angka rekap zakat");
});
