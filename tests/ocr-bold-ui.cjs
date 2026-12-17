const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { chromium } = require('playwright')

test('automatic OCR bold is editable, optional and persists through Word and drafts', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../Folio.html'), 'utf8')
    .replace('<html lang="es-PY">', '<html lang="es-PY" data-ocr="true">')
    .replace("connect-src 'none'", "connect-src 'self'")
  let sample
  const server = http.createServer((req, res) => {
    if (req.method === 'GET') { res.setHeader('Content-Type', 'text/html'); res.end(html); return }
    req.resume(); req.on('end', () => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ pages: [sample] })) })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 }, acceptDownloads: true })
    const errors = []; page.on('pageerror', error => errors.push(error.message))
    await page.goto('http://127.0.0.1:' + server.address().port)
    sample = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 920; canvas.height = 640
      const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 920, 640); ctx.fillStyle = 'black'
      const blocks = []
      for (let i = 0; i < 6; i++) {
        const y = 80 + i * 75, text = i === 2 ? 'Texto normal registro comun y otra frase' : 'Texto normal de una escritura comun'
        ctx.font = '32px Georgia'; const prefix = i === 2 ? 'Texto normal ' : text
        ctx.fillText(prefix, 55, y)
        if (i === 2) { const x = 55 + ctx.measureText(prefix).width; ctx.font = 'bold 32px Georgia'; ctx.fillText('registro comun', x, y); const next = x + ctx.measureText('registro comun').width; ctx.font = '32px Georgia'; ctx.fillText(' y otra frase', next, y) }
        blocks.push({ text, bbox: [55, y - 34, 720, y + 9] })
      }
      return { image: canvas.toDataURL('image/jpeg', .95), width: 920, height: 640, blocks }
    })
    await page.getByRole('button', { name: 'Escritura pública', exact: true }).click()
    await page.locator('#escritura-title').fill('Prueba')
    await page.getByRole('button', { name: 'Escanear documento', exact: true }).click()
    await page.locator('#escritura-scan-file').setInputFiles({ name: 'prueba.png', mimeType: 'image/png', buffer: Buffer.from('fake') })
    await page.getByRole('button', { name: 'Escanear', exact: true }).click()
    const text = page.locator('#escritura-transcript')
    await text.waitFor()
    await page.getByRole('button', { name: 'Quitar negritas sugeridas' }).waitFor()
    assert.equal(await page.locator('dialog.escritura-scan').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
    await page.screenshot({ path: path.join(__dirname, '../test-results/bold-review-mobile.png') })
    const marked = await text.inputValue()
    assert.match(marked, /\*\*comun\*\*/)
    await page.getByRole('button', { name: 'Quitar negritas sugeridas' }).click()
    assert.equal((await text.inputValue()).includes('**'), false)
    await page.getByRole('button', { name: 'Volver a agregar negritas' }).click()
    assert.equal(await text.inputValue(), marked)
    await text.fill(marked + '\nCorrección propia.')
    assert.equal(await page.getByRole('button', { name: 'Quitar negritas sugeridas' }).count(), 0)
    assert.match(await page.locator('.escritura-bold-actions').innerText(), /conservar tus cambios/)
    await page.locator('#escritura-ocr-target').selectOption('clauses')
    await page.getByLabel('Revisé el texto con el documento.').check()
    await page.getByRole('button', { name: 'Insertar texto' }).click()
    assert.match(await page.locator('#escritura-clauses').inputValue(), /Corrección propia/)
    await page.locator('#escritura-appearance').fill('Inicio **resaltado**.')
    await page.locator('#escritura-closing').fill('Cierre **verificado**.')
    assert.match(await page.locator('.escritura-paper strong').allTextContents().then(x => x.join(' ')), /comun/)
    const [word] = await Promise.all([page.waitForEvent('download'), page.locator('.escritura-download').click()])
    const wordPath = path.join(__dirname, '../test-results/bold-browser.docx'); await word.saveAs(wordPath)
    const xml = require('node:child_process').execFileSync('unzip', ['-p', wordPath, 'word/document.xml'], { encoding: 'utf8' })
    assert.match(xml, /<w:r><w:rPr>[^<]*(?:(?!<\/w:rPr>)[\s\S])*<w:b\/>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr><w:t xml:space="preserve">comun<\/w:t>/)
    assert.match(xml, /<w:r><w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<w:b\/>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr><w:t xml:space="preserve">resaltado<\/w:t>/)
    assert.match(xml, /<w:r><w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<w:b\/>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr><w:t xml:space="preserve">verificado<\/w:t>/)
    await page.getByRole('button', { name: 'Archivo', exact: true }).click()
    const [draft] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Guardar borrador' }).click()])
    const draftPath = path.join(__dirname, '../test-results/bold-draft.json'); await draft.saveAs(draftPath)
    const json = JSON.parse(fs.readFileSync(draftPath, 'utf8'))
    assert.match(json.data.clauses, /\*\*comun\*\*/)
    await page.getByRole('button', { name: 'Nueva escritura', exact: true }).click()
    await page.locator('[data-escritura-file]').setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(json)) })
    await page.waitForFunction(() => document.querySelector('#escritura-clauses').value.includes('**comun**'))
    assert.match(await page.locator('#escritura-clauses').inputValue(), /\*\*comun\*\*/)
    assert.match(await page.locator('.escritura-paper strong').allTextContents().then(x => x.join(' ')), /comun/)
    assert.deepEqual(errors, [])
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }
})
