// Run against the local server with the fictional vehicle fixture.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const out = path.resolve("test-results");
const webgpu = process.env.FOLIO_REAL_WEBGPU === "1";
const origin = new URL(process.env.FOLIO_TEST_URL || "http://127.0.0.1:8765").origin;
(async () => {
  fs.mkdirSync(out, { recursive: true });
  execFileSync(".venv/bin/python", [
    "-c",
    `
import sys
from pathlib import Path
from PIL import ImageFont
from tests.vehicle_invoice import vehicle_sheet, encoded
out = Path('test-results')
font = ImageFont.truetype('DejaVuSans.ttf', 42) if sys.argv[1] == 'webgpu' else None
image = vehicle_sheet(font)
(out / 'ocr-prueba-vehiculo.jpg').write_bytes(encoded(image, 'JPEG', quality=94))
(out / 'ocr-prueba-vehiculo.pdf').write_bytes(encoded(image, 'PDF'))
`,
    webgpu ? 'webgpu' : 'cpu',
  ]);
  const browser = await chromium.launch({
    headless: !webgpu,
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--disable-dev-shm-usage", ...(webgpu ? ["--enable-features=Vulkan"] : [])],
  });
  try {
    const page = await browser.newPage({
      acceptDownloads: true,
      viewport: { width: 1365, height: 820 },
    });
    const external = [], requests = [];
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      external.push(url.href);
      return route.abort();
    });
    page.on("request", request => requests.push(request));
    if (webgpu) await page.addInitScript(() => {
      window.folioTestGpuDispatches = 0;
      const encoder = GPUComputePassEncoder.prototype;
      const dispatch = encoder.dispatchWorkgroups;
      encoder.dispatchWorkgroups = function (...args) {
        window.folioTestGpuDispatches++;
        return dispatch.apply(this, args);
      };
    });
    page.setDefaultTimeout(webgpu ? 120000 : 600000);
    await page.goto(webgpu ? origin + "/#webgpu" : origin);
    if (webgpu) {
      const adapter = await page.evaluate(async () => {
        const gpu = await navigator.gpu?.requestAdapter();
        return gpu && { vendor: gpu.info.vendor, architecture: gpu.info.architecture, fallback: gpu.info.isFallbackAdapter };
      });
      assert.equal(adapter?.fallback, false, "No se encontró una GPU física para WebGPU.");
      console.log("WebGPU adapter:", adapter.vendor, adapter.architecture);
    }
    await page.locator("#steps button").nth(2).click();
    const old = await page.locator("#f-make").inputValue();
    await page.locator("[data-act=ocr]").click();
    if (webgpu) assert.equal(await page.locator("#ocr-method").inputValue(), "webgpu");
    else await page.locator("#ocr-method").selectOption("cpu");
    await page
      .locator("#ocr-file")
      .setInputFiles(path.join(out, "ocr-prueba-vehiculo.jpg"));
    await page.locator("#ocr-run").click();
    await page.waitForFunction(
      () =>
        document.querySelector("#ocr-status")?.textContent.startsWith("Lectura terminada") ||
        document.querySelector("#ocr-run")?.textContent === "Reintentar",
    );
    const actaDispatches = webgpu && await page.evaluate(() => window.folioTestGpuDispatches);
    if (webgpu) assert.ok(actaDispatches > 0, "WebGPU did not dispatch GPU compute for the JPG.");
    assert.equal(
      await page.locator("#ocr-make").count(),
      1,
      await page.locator("#ocr-status").textContent() + " " + (await page.locator("#ocr-transcript").allTextContents()).join(" "),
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
    if (webgpu) {
      await page.locator('[data-source="vin"]').click();
      assert.equal(await page.locator("#ocr-highlight").isVisible(), true);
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
    const actaFile = path.join(out, `real-${webgpu ? 'webgpu' : 'ocr'}-acta.docx`);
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
    if (webgpu) assert.equal(await page.locator("#escritura-scan-method").inputValue(), "webgpu");
    else await page.locator("#escritura-scan-method").selectOption("cpu");
    await page
      .locator("#escritura-scan-file")
      .setInputFiles(path.join(out, "ocr-prueba-vehiculo.pdf"));
    await page
      .locator(".escritura-scan")
      .getByRole("button", { name: "Escanear", exact: true })
      .click();
    await page.waitForFunction(() => {
      const dialog = document.querySelector(".escritura-scan");
      return document.querySelector("#escritura-transcript") ||
        (dialog.querySelector('[role=status]').textContent.trim() &&
          !dialog.querySelector(".dlgbtn .primary").disabled);
    });
    assert.equal(
      await page.locator("#escritura-transcript").count(),
      1,
      await page.locator(".escritura-scan p.help[role=status]").innerText(),
    );
    assert.equal(await page.locator("#escritura-clauses").inputValue(), "");
    const text = await page.locator("#escritura-transcript").inputValue();
    assert.match(text, /JTFABCD47P0123456/i);
    assert.match(text, /45[. ]?000/);
    if (webgpu) {
      assert.ok(await page.evaluate(() => window.folioTestGpuDispatches) > actaDispatches,
        "WebGPU did not dispatch GPU compute for the PDF.");
      await page.getByText("Ubicar texto de esta página", { exact: true }).click();
      await page.locator(".escritura-blocks").getByRole("button", { name: /JTFABCD47P0123456/i }).click();
      assert.equal(await page.locator(".escritura-scan-frame span").isVisible(), true);
    }
    await page.locator("#escritura-ocr-target").selectOption("clauses");
    await page.locator(".escritura-scan input[type=checkbox]").check();
    await page.getByRole("button", { name: "Insertar texto" }).click();
    assert.match(
      await page.locator("#escritura-clauses").inputValue(),
      /JTFABCD47P0123456/i,
    );
    const download = page.waitForEvent("download");
    await page.locator(".escritura-download").click();
    const file = path.join(out, `real-${webgpu ? 'webgpu' : 'ocr'}-escritura.docx`);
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
    const ocrRequests = requests.filter(request => new URL(request.url()).pathname === "/api/ocr");
    assert.equal(ocrRequests.length, 2);
    for (const request of ocrRequests) {
      const headers = await request.allHeaders();
      assert.equal(headers['x-folio-prepare'], webgpu ? '1' : undefined);
      assert.equal(headers['x-folio-remote'], undefined);
    }
    assert.equal(requests.some(request => new URL(request.url()).pathname.startsWith('/ocr-webgpu/')), webgpu);
    assert.deepEqual(external, []);
    console.log(`Real ${webgpu ? 'WebGPU' : 'CPU OCR'} passed for JPG and PDF, with explicit review and export and no external requests.`);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
