const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { mkdirSync, readFileSync } = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')
const { chromium } = require('playwright')

const root = path.resolve(__dirname, '..')
const results = path.join(root, 'test-results')
mkdirSync(results, { recursive: true })

test('escritura draft, formatting, DOCX and mobile workflow coexist with the acta', async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--disable-dev-shm-usage'],
  })
  try {
    const page = await browser.newPage({ acceptDownloads: true, offline: true, viewport: { width: 1365, height: 820 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.goto(pathToFileURL(path.join(root, 'Folio.html')).href)

    const acta = page.getByRole('button', { name: 'Acta de directorio', exact: true })
    const escritura = page.getByRole('button', { name: 'Escritura pública', exact: true })
    const newEscritura = page.getByRole('button', { name: 'Nueva escritura', exact: true })
    const field = key => page.locator('#escritura-' + key)
    const preview = page.locator('.escritura-paper')
    const openFile = data => page.locator('[data-escritura-file]').setInputFiles({
      name: 'escritura-prueba.json', mimeType: 'application/json', buffer: data,
    })
    const download = async (button, filename) => {
      const downloading = page.waitForEvent('download')
      await button.click()
      const received = await downloading
      const file = path.join(results, filename)
      await received.saveAs(file)
      return file
    }

    await page.locator('#f-company').fill('Acta ficticia S.A.')
    await escritura.click()
    assert.equal(await page.locator('.escritura-download').isEnabled(), false)
    assert.doesNotMatch(await preview.innerText(), /DOY FE|Escritura número|Lapacho/)
    await field('title').fill('Instrumento de prueba')
    await field('number').fill('007')
    await field('folio').fill('0009')
    await field('register').fill('Registro ficticio.-')
    await field('appearance').fill('En la ciudad de prueba comparece Lucía Ficticia.')
    await field('clauses').fill('Entrega del documento <b>de prueba</b>.')
    const clauses = field('clauses')
    const clauseText = await clauses.inputValue()
    await clauses.evaluate(el => el.setSelectionRange(0, 0))
    await clauses.press('Control+b')
    assert.equal(await clauses.inputValue(), '****' + clauseText)
    await clauses.press('Control+b')
    assert.equal(await clauses.inputValue(), clauseText)
    await clauses.evaluate(el => el.setSelectionRange(el.value.length, el.value.length))
    await clauses.press('Control+b')
    assert.equal(await clauses.inputValue(), clauseText + '****')
    await clauses.press('Control+b')
    assert.equal(await clauses.inputValue(), clauseText)
    await field('closing').fill('Lectura y firmas.- DOY FE.-')
    await field('closing').evaluate(el => el.setSelectionRange(19, 25))
    await page.getByRole('button', { name: 'Negrita' }).click()
    assert.match(await field('closing').inputValue(), /\*\*DOY FE\*\*/)
    assert.equal(await preview.getByText('DOY FE', { exact: true }).evaluate(el => el.tagName), 'STRONG')
    assert.match(await preview.innerText(), /<b>de prueba<\/b>/)
    assert.equal(await preview.locator('b').count(), 0)
    await acta.click()
    assert.equal(await page.locator('#f-company').inputValue(), 'Acta ficticia S.A.')
    await escritura.click()
    assert.equal(await field('number').inputValue(), '007')
    await newEscritura.click()
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
    assert.equal(await field('folio').inputValue(), '0009')

    const word = await download(page.locator('.escritura-download'), 'escritura-browser.docx')
    const document = execFileSync('unzip', ['-p', word, 'word/document.xml'], { encoding: 'utf8' })
    const settings = execFileSync('unzip', ['-p', word, 'word/settings.xml'], { encoding: 'utf8' })
    assert.match(document, /INSTRUMENTO DE PRUEBA/)
    assert.match(document, /ESCRITURA NÚMERO 007/)
    assert.match(document, /FOLIO 0009/)
    assert.match(document, /Registro ficticio\.-/)
    assert.doesNotMatch(document, /REGISTRO Registro|ficticio\.\-\.\-/)
    assert.match(document, /<w:b\/><w:i\/>.*DOY FE/)
    assert.match(document, /&lt;b&gt;de prueba&lt;\/b&gt;/)
    assert.match(document, /w:line="556" w:lineRule="exact"/)
    assert.match(settings, /<w:mirrorMargins\/>/)
    assert.equal((document.match(/<w:p>/g) || []).length, 2)

    await page.locator('#filebtn').press('ArrowDown')
    await page.getByRole('menuitem', { name: 'Guardar borrador' }).waitFor()
    const draft = await download(page.getByRole('menuitem', { name: 'Guardar borrador' }), 'escritura-browser.json')
    await newEscritura.click()
    assert.equal(await field('title').inputValue(), '')
    await openFile(Buffer.from('{"app":"folio"}'))
    await page.getByText('No se pudo abrir el borrador').waitFor()
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
    await openFile(readFileSync(draft))
    await page.waitForFunction(() => document.querySelector('#escritura-title').value === 'Instrumento de prueba')
    assert.equal(await field('closing').inputValue(), 'Lectura y firmas.- **DOY FE**.-')
    await acta.click()
    assert.equal(await page.locator('#f-company').inputValue(), 'Acta ficticia S.A.')
    await escritura.click()
    assert.equal(await page.title(), 'Folio · Escritura pública')
    assert.equal(await page.locator('.brandtail').innerText(), 'Escrituras públicas')
    await page.emulateMedia({ media: 'print' })
    assert.equal(await page.locator('#paper').isVisible(), false)
    assert.equal(await preview.isVisible(), true)
    await page.emulateMedia({ media: 'screen' })
    for (const width of [910, 390, 320]) {
      await page.setViewportSize({ width, height: 760 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})

test('local escritura OCR lets the user review and append a transcription', async () => {
  const { createServer } = require('node:http')
  const html = readFileSync(path.join(root, 'Folio.html'), 'utf8')
    .replace('<html lang="es-PY">', '<html lang="es-PY" data-ocr="true">')
    .replace("connect-src 'none'", "connect-src 'self'")
  const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGwB//EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAQUCJP/EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQMBAT8BJP/EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQIBAT8BJP/EABQQEAEAAAAAAAAAAAAAAAAAAACD/2gAIAQEABj8CJP/EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAT8hJP/aAAwDAQACAAMAAAAQH//EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQMBAT8QJP/EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQIBAT8QJP/EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAT8QJP/Z'
  let posted = 0
  const server = createServer((request, response) => {
    if (request.method === 'GET') {
      response.setHeader('Content-Type', 'text/html')
      response.end(html)
      return
    }
    if (request.url !== '/api/ocr' || request.headers['x-folio-ocr'] !== '1') {
      response.writeHead(400).end()
      return
    }
    posted++
    request.resume()
    request.on('end', () => {
      const pages = ['Texto ficticio de la primera página.', 'Texto ficticio de la segunda página.']
        .map((text, index) => ({ image: jpeg, width: 100, height: 100, blocks: [{ text, bbox: index ? null : [10, 20, 80, 40] }] }))
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ pages }))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--disable-dev-shm-usage'] })
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 820 } })
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto('http://127.0.0.1:' + server.address().port)
      await page.getByRole('button', { name: 'Escritura pública', exact: true }).click()
      const clauses = page.locator('#escritura-clauses')
      const closing = page.locator('#escritura-closing')
      await clauses.fill('Cláusula previamente redactada.-')
      await page.getByRole('button', { name: 'Escanear documento', exact: true }).click()
      const clipped = await page.evaluate(() => {
        const canvas = document.createElement('canvas'); canvas.width = 720; canvas.height = 960
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#f5f5f5'; ctx.fillRect(0, 0, 720, 960)
        ctx.fillStyle = '#222'
        for (let i = 0; i < 18; i++) ctx.fillRect(0, 150 + i * 26, 10, 4)
        return canvas.toDataURL('image/png').split(',')[1]
      })
      await page.locator('#escritura-scan-file').setInputFiles({ name: 'cortada.png', mimeType: 'image/png', buffer: Buffer.from(clipped, 'base64') })
      await page.getByText(/bordes posiblemente cortados/).waitFor()
      await page.getByRole('button', { name: 'Escanear', exact: true }).click()
      await page.locator('#escritura-transcript').waitFor()
      await page.locator('#escritura-scan-file').setInputFiles({ name: 'ficcion.png', mimeType: 'image/png', buffer: Buffer.from('ficcion') })
      await page.getByRole('button', { name: 'Escanear', exact: true }).click()
      const transcript = page.locator('#escritura-transcript')
      await transcript.waitFor()
      assert.match(await transcript.inputValue(), /primera página.*\n\n.*segunda página/s)
      await page.getByText('Ubicar texto de esta página').click()
      await page.getByRole('button', { name: 'Texto ficticio de la primera página.' }).click()
      assert.equal(await page.locator('.escritura-scan-frame span').evaluate(e => e.style.left), '10%')
      assert.equal(await transcript.inputValue(), 'Texto ficticio de la primera página.\n\nTexto ficticio de la segunda página.')
      await page.getByRole('button', { name: 'Siguiente', exact: true }).click()
      await page.getByText('Página 2 de 2', { exact: true }).waitFor()
      assert.equal(await page.getByRole('button', { name: 'Texto ficticio de la segunda página.' }).isDisabled(), true)
      assert.equal(await page.locator('.escritura-scan-frame span').count(), 0)
      assert.equal(await clauses.inputValue(), 'Cláusula previamente redactada.-')
      const insert = page.getByRole('button', { name: 'Insertar texto', exact: true })
      assert.equal(await insert.isEnabled(), false)
      await page.locator('#escritura-ocr-target').selectOption('clauses')
      const verified = page.getByLabel('Revisé el texto con el documento.')
      await verified.check()
      await transcript.fill('Transcripción corregida.-')
      assert.equal(await verified.isChecked(), false)
      assert.equal(await insert.isEnabled(), false)
      await verified.check()
      await insert.click()
      assert.equal(await clauses.inputValue(), 'Cláusula previamente redactada.-\n\nTranscripción corregida.-')
      assert.equal(await closing.inputValue(), '')
      assert.equal(posted, 2)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})
