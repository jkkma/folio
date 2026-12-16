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
const server = http.createServer((req, res) => {
  if (req.method === "GET") {
    res.setHeader("Content-Type", "text/html");
    res.end(html);
    return;
  }
  requests++;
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
              blocks: [],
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
      await upload();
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
      await page.locator("#ocr-make").focus();
      assert.equal(await page.locator("#ocr-highlight").isVisible(), true);
      await page.locator("#ocr-next").click();
      assert.match(await page.locator("#ocr-page-label").innerText(), /2 de 2/);
      await page.locator("#ocr-make").check();
      assert.match(await page.locator("#ocr-page-label").innerText(), /1 de 2/);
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
