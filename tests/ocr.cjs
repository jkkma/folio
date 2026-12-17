const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path");
const html = fs
  .readFileSync(path.join(__dirname, "../Folio.html"), "utf8")
  .replace('<html lang="es-PY"', '<html data-ocr="true" lang="es-PY"')
  .replace("connect-src 'none'", "connect-src 'self'");
const pixel =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGwB//EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAQUCJP/EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQMBAT8BJP/EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQIBAT8BJP/EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEABj8CJP/EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAT8hJP/aAAwDAQACAAMAAAAQH//EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQMBAT8QJP/EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQIBAT8QJP/EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAT8QJP/Z";
let mode = "ok",
  requests = 0;
const remoteHeaders = [];
const server = http.createServer((req, res) => {
  if (req.method === "GET") {
    res.setHeader("Content-Type", "text/html");
    res.end(req.url === "/office"
      ? html.replace('data-ocr="true"', 'data-ocr="true" data-ocr-provider="runpod"')
      : html);
    return;
  }
  requests++;
  remoteHeaders.push(req.headers["x-folio-remote"]);
  req.resume();
  req.on("end", () => {
    const reply = () => {
      res.setHeader("Content-Type", "application/json");
      if (mode === "error") {
        res.statusCode = 500;
        res.end(JSON.stringify({ detail: "Error ficticio" }));
        return;
      }
      const blocks =
        mode === "empty"
          ? []
          : [
              { text: "Marca: Nissan", bbox: [10, 10, 70, 30] },
              { text: "Modelo: Frontier", bbox: [10, 40, 90, 60] },
              { text: "Precio: G. 195.000.000", bbox: [10, 70, 90, 90] },
              { text: "Chapa: ABC123", bbox: null },
            ];
      res.end(
        JSON.stringify({
          pages: [
            {
              image: "data:image/jpeg;base64," + pixel,
              width: 100,
              height: 100,
              blocks,
            },
            {
              image: "data:image/jpeg;base64," + pixel,
              width: 100,
              height: 100,
              blocks: mode === "empty" ? [] : [{ text: "Chasis: ABC123456", bbox: [20, 30, 80, 50] }],
            },
          ],
        }),
      );
    };
    if (mode === "slow") setTimeout(reply, 800);
    else reply();
  });
});
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--disable-dev-shm-usage"],
  });
  try {
    for (const width of [1365, 390, 320]) {
      const page = await browser.newPage({
        viewport: { width, height: 800 },
        acceptDownloads: true,
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("http://127.0.0.1:" + server.address().port);
      await page.locator("#steps button").nth(2).click();
      await page.locator("[data-act=ocr]").click();
      const upload = () =>
        page
          .locator("#ocr-file")
          .setInputFiles({
            name: "ficcion.png",
            mimeType: "image/png",
            buffer: Buffer.from("ficcion"),
          });
      const clipped = await page.evaluate(() => {
        const canvas = document.createElement('canvas'); canvas.width = 720; canvas.height = 960;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#f5f5f5'; ctx.fillRect(0, 0, 720, 960);
        ctx.fillStyle = '#222';
        for (let i = 0; i < 18; i++) ctx.fillRect(0, 150 + i * 26, 10, 4);
        return canvas.toDataURL('image/png').split(',')[1];
      });
      await page.locator('#ocr-file').setInputFiles({ name: 'cortada.png', mimeType: 'image/png', buffer: Buffer.from(clipped, 'base64') });
      await page.getByText(/bordes posiblemente cortados/).waitFor();
      mode = "error";
      await page.locator("#ocr-run").click();
      await page.getByText("Error ficticio").waitFor();
      await upload();
      assert.equal(await page.locator('#ocr-quality').innerText(), '');
      mode = "error";
      await page.locator("#ocr-run").click();
      await page.getByText("Error ficticio").waitFor();
      assert.equal(await page.locator("#ocr-run").innerText(), "Reintentar");
      mode = "empty";
      await page.locator("#ocr-run").click();
      await page.getByText("No se detectaron datos para sugerir.").waitFor();
      await upload();
      mode = "ok";
      await page.locator("#ocr-run").click();
      await page.locator("#ocr-make").waitFor();
      assert.equal(await page.locator("#ocr-make").isChecked(), false);
      await page.locator("#ocr-run").click();
      assert.match(
        await page.locator("#ocr-pickerror").innerText(),
        /Seleccioná/,
      );
      assert.equal(await page.locator('[data-source="plate"]').isDisabled(), true);
      await page.locator('[data-source="vin"]').click();
      assert.match(await page.locator("#ocr-page-label").innerText(), /2 de 2/);
      assert.equal(await page.locator("#ocr-vin").isChecked(), false);
      assert.equal(await page.locator("#ocr-highlight").evaluate(e => e.style.left), "20%");
      await page.locator('[data-source="make"]').click();
      assert.match(await page.locator("#ocr-page-label").innerText(), /1 de 2/);
      assert.equal(await page.locator("#ocr-highlight").evaluate(e => e.style.left), "10%");
      assert.equal(await page.locator("#ocr-make").isChecked(), false);
      await page.locator("#ocr-make").check();
      assert.equal(
        await page
          .locator("#modal")
          .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
        true,
      );
      fs.mkdirSync(path.join(__dirname, "../test-results"), {
        recursive: true,
      });
      await page.screenshot({
        path: path.join(__dirname, "../test-results/ocr-" + width + ".png"),
      });
      await page.locator("#ocr-run").click();
      assert.equal(await page.locator("#f-make").inputValue(), "Nissan");
      assert.equal(await page.locator("#f-model").inputValue(), "Hilux");
      assert.match(await page.locator("#paper").innerText(), /Nissan/);
      await page
        .getByRole("button", { name: "Escritura pública", exact: true })
        .click();
      await page.locator("#escritura-title").fill("Título ficticio");
      await page
        .getByRole("button", { name: "Acta de directorio", exact: true })
        .click();
      assert.equal(await page.locator("#f-make").inputValue(), "Nissan");
      await page.locator("[data-act=ocr]").click();
      await upload();
      mode = "slow";
      await page.locator("#ocr-run").click();
      await page.locator("#modal .x").click();
      await page.waitForTimeout(1000);
      assert.equal(await page.locator("#modal").isVisible(), false);
      assert.equal(await page.locator("#f-make").inputValue(), "Nissan");
      assert.deepEqual(errors, []);
      await page.close();
    }
    assert.ok(remoteHeaders.every(value => value === undefined));
    const office = await browser.newPage();
    await office.goto("http://127.0.0.1:" + server.address().port + "/office");
    const fixture = { name: "ficcion.png", mimeType: "image/png", buffer: Buffer.from("ficcion") };
    mode = "ok";
    await office.locator("#steps button").nth(2).click();
    await office.locator("[data-act=ocr]").click();
    assert.match(await office.locator("#modal").innerText(), /Runpod.*cada página/);
    assert.doesNotMatch(await office.locator("body").innerText(), /no se envían a internet/i);
    await office.locator("#ocr-file").setInputFiles(fixture);
    await office.locator("#ocr-run").click();
    await office.locator("#ocr-make").waitFor();
    await office.locator("#modal .x").click();
    await office.getByRole("button", { name: "Escritura pública", exact: true }).click();
    await office.getByRole("button", { name: "Escanear documento", exact: true }).click();
    const dialog = office.locator("dialog.escritura-scan");
    assert.match(await dialog.innerText(), /Runpod.*cada página/);
    assert.doesNotMatch(await office.locator("body").innerText(), /no se envían a internet/i);
    await office.locator("#escritura-scan-file").setInputFiles(fixture);
    await dialog.getByRole("button", { name: "Escanear", exact: true }).click();
    await office.locator("#escritura-transcript").waitFor();
    assert.deepEqual(remoteHeaders.slice(-2), ["1", "1"]);
    await office.close();
    console.log("OCR browser tests passed; requests:", requests);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  server.close();
  process.exitCode = 1;
});
