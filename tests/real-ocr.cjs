// Run against the local server with the fictional vehicle fixture.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const out = path.resolve("test-results");
(async () => {
  fs.mkdirSync(out, { recursive: true });
  execFileSync(".venv/bin/python", [
    "-c",
    `
import sys
sys.path.insert(0, 'tests')
from test_ocr import vehicle_sheet, encoded
from pathlib import Path
out = Path('test-results')
image = vehicle_sheet()
(out / 'ocr-prueba-vehiculo.jpg').write_bytes(encoded(image, 'JPEG', quality=94))
(out / 'ocr-prueba-vehiculo.pdf').write_bytes(encoded(image, 'PDF'))
`,
  ]);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage({
      acceptDownloads: true,
      viewport: { width: 1365, height: 820 },
    });
    page.setDefaultTimeout(600000);
    await page.goto("http://127.0.0.1:8765");
    await page.locator("#steps button").nth(2).click();
    const old = await page.locator("#f-make").inputValue();
    await page.locator("[data-act=ocr]").click();
    await page
      .locator("#ocr-file")
      .setInputFiles(path.join(out, "ocr-prueba-vehiculo.jpg"));
    await page.locator("#ocr-run").click();
    await page.waitForFunction(
      () =>
        document.querySelector("#ocr-make") ||
        document.querySelector("#ocr-run")?.textContent === "Reintentar",
    );
    assert.equal(
      await page.locator("#ocr-make").count(),
      1,
      await page.locator("#ocr-status").innerText(),
    );
    assert.equal(await page.locator("#f-make").inputValue(), old);
    assert.equal(await page.locator("#ocr-make").isChecked(), false);
    for (const key of ["make", "model", "year", "vin", "price"]) {
      assert.equal(
        await page.locator("#ocr-" + key).count(),
        1,
        "Missing OCR suggestion: " + key,
      );
      await page.locator("#ocr-" + key).check();
    }
    await page.locator("#ocr-run").click();
    assert.match(
      await page.locator("#f-vin").inputValue(),
      /JTFABCD47P0123456/i,
    );
    assert.equal(await page.locator("#f-currency").inputValue(), "USD");
    assert.match(await page.locator("#f-price").inputValue(), /45[. ]?000/);
    await page.locator(".actions .download").click();
    const actaDownload = page.waitForEvent("download");
    await page.locator("#modal [data-act=accept]").click();
    const actaFile = path.join(out, "real-ocr-acta.docx");
    await (await actaDownload).saveAs(actaFile);
    const actaXml = execFileSync(
      "unzip",
      ["-p", actaFile, "word/document.xml"],
      { encoding: "utf8" },
    );
    assert.match(actaXml, /JTFABCD47P0123456/i);
    assert.match(actaXml, /45[. ]?000/);
    await page
      .getByRole("button", { name: "Escritura pública", exact: true })
      .click();
    await page
      .locator("#escritura-title")
      .fill("Compraventa ficticia de vehículo");
    await page.locator("#escritura-number").fill("24");
    await page
      .getByRole("button", { name: "Escanear documento", exact: true })
      .click();
    await page
      .locator("#escritura-scan-file")
      .setInputFiles(path.join(out, "ocr-prueba-vehiculo.pdf"));
    await page
      .locator(".escritura-scan")
      .getByRole("button", { name: "Escanear", exact: true })
      .click();
    await page.waitForFunction(() => {
      const message = document
        .querySelector(".escritura-scan .help")
        ?.textContent?.trim();
      return (
        document.querySelector("#escritura-transcript") ||
        (message && !message.includes("Reconociendo"))
      );
    });
    assert.equal(
      await page.locator("#escritura-transcript").count(),
      1,
      await page.locator(".escritura-scan .help").innerText(),
    );
    assert.equal(await page.locator("#escritura-clauses").inputValue(), "");
    const text = await page.locator("#escritura-transcript").inputValue();
    assert.match(text, /JTFABCD47P0123456/i);
    assert.match(text, /45[. ]?000/);
    await page.locator("#escritura-ocr-target").selectOption("clauses");
    await page.locator(".escritura-scan input[type=checkbox]").check();
    await page.getByRole("button", { name: "Insertar texto" }).click();
    assert.match(
      await page.locator("#escritura-clauses").inputValue(),
      /JTFABCD47P0123456/i,
    );
    const download = page.waitForEvent("download");
    await page.locator(".escritura-download").click();
    const file = path.join(out, "real-ocr-escritura.docx");
    await (await download).saveAs(file);
    const xml = execFileSync("unzip", ["-p", file, "word/document.xml"], {
      encoding: "utf8",
    });
    assert.match(xml, /JTFABCD47P0123456/i);
    assert.match(xml, /45[. ]?000/);
    await page
      .getByRole("button", { name: "Acta de directorio", exact: true })
      .click();
    assert.match(
      await page.locator("#f-vin").inputValue(),
      /JTFABCD47P0123456/i,
    );
    console.log(
      "Real OCR browser flow passed for JPG and PDF; explicit review and export verified.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
