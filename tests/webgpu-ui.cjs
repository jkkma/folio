const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { chromium } = require('playwright')

const html = fs.readFileSync(path.join(__dirname, '../Folio.html'), 'utf8')
const routes = {
  '/local': 'data-ocr-cpu="true" data-ocr-webgpu="true"',
  '/missing': 'data-ocr-cpu="true"',
  '/office': 'data-ocr-provider="runpod" data-ocr-cpu="true" data-ocr-webgpu="true"',
  '/gpu-only': 'data-ocr-cpu="false" data-ocr-webgpu="true"',
}
const fixture = { name: 'ficticio.pdf', mimeType: 'application/pdf', buffer: Buffer.from('PDF ficticio') }
const requests = []
let delay = false
const page = {
  image: 'data:image/jpeg;base64,AA==',
  width: 100,
  height: 100,
  blocks: [{ text: 'Marca: Nissan', bbox: [10, 10, 80, 35] }],
}
const server = http.createServer((req, res) => {
  if (req.method === 'GET' && Object.hasOwn(routes, req.url)) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(html.replace('<html lang="es-PY">', `<html lang="es-PY" data-ocr="true" ${routes[req.url]}>`)
      .replace("connect-src 'none'", "connect-src 'self'"))
    return
  }
  if (req.method !== 'POST' || req.url !== '/api/ocr') return res.writeHead(404).end()
  const prepare = req.headers['x-folio-prepare']
  requests.push({ ocr: req.headers['x-folio-ocr'], prepare, remote: req.headers['x-folio-remote'] })
  req.resume()
  req.on('end', () => {
    const respond = () => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ pages: [prepare ? { ...page, blocks: [] } : page] }))
    }
    if (delay) setTimeout(respond, 1500)
    else respond()
  })
})

async function openScan(page, editor) {
  if (editor === 'acta') {
    await page.locator('#steps button').nth(2).click()
  } else {
    await page.getByRole('button', { name: 'Escritura pública', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Escanear documento', exact: true }).click()
  const dialog = page.getByRole('dialog')
  return {
    dialog,
    method: dialog.getByLabel('Método de reconocimiento'),
    file: dialog.locator('input[type=file]'),
  }
}

;(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--disable-dev-shm-usage'],
  })
  try {
    const context = await browser.newContext({ viewport: { width: 320, height: 800 } })
    const unexpected = []
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin && (Object.hasOwn(routes, url.pathname) || url.pathname === '/api/ocr' || url.pathname === '/favicon.ico')) return route.continue()
      unexpected.push(url.href)
      return route.abort()
    })
    const page = await context.newPage()
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'gpu', {
        value: location.pathname === '/gpu-only' ? undefined : { requestAdapter: async () => null },
      })
    })
    for (const editor of ['acta', 'escritura']) {
      await page.goto(origin + '/office')
      const { dialog, method, file } = await openScan(page, editor)
      assert.equal(await method.inputValue(), 'runpod')
      assert.match(await dialog.innerText(), /Runpod.*cada página/)
      await method.selectOption('webgpu')
      assert.doesNotMatch(await dialog.innerText(), /Runpod.*cada página/)
      assert.match(await dialog.innerText(), /tu navegador reconoce el texto con la GPU/)
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
      await file.setInputFiles(fixture)
      const initialCount = requests.length
      await dialog.getByRole('button', { name: 'Escanear', exact: true }).click()
      await dialog.getByText(/Elegí CPU local para volver a intentar/).waitFor()
      assert.equal(requests.length, initialCount + 1)
      assert.deepEqual(requests.at(-1), { ocr: '1', prepare: '1', remote: undefined })
      assert.equal(await method.inputValue(), 'webgpu')
      await method.selectOption('cpu')
      await dialog.getByRole('button', { name: 'Escanear', exact: true }).click()
      await dialog.locator(editor === 'acta' ? '#ocr-make' : '#escritura-transcript').waitFor()
      assert.deepEqual(requests.at(-1), { ocr: '1', prepare: undefined, remote: undefined })

      await page.goto(origin + '/local#webgpu')
      const local = await openScan(page, editor)
      assert.equal(await local.method.inputValue(), 'webgpu')
      await local.file.setInputFiles(fixture)
      delay = true
      const pending = page.waitForRequest(req => req.method() === 'POST')
      await local.dialog.getByRole('button', { name: 'Escanear', exact: true }).click()
      const [request] = await Promise.all([pending, local.dialog.getByText('Preparando las páginas del documento…').waitFor()])
      assert.equal(await local.method.isDisabled(), true)
      await local.dialog.getByRole('button', { name: editor === 'acta' ? 'Cancelar' : 'Cerrar', exact: true }).click()
      await local.dialog.waitFor({ state: 'hidden' })
      assert.equal((await request.allHeaders())['x-folio-prepare'], '1')
      assert.equal(await request.response(), null)
      delay = false
    }

    await page.goto(origin + '/missing#webgpu')
    const missing = await openScan(page, 'acta')
    assert.equal(await missing.method.inputValue(), 'webgpu')
    assert.equal(await missing.method.locator('[value=webgpu]').isDisabled(), true)
    await missing.dialog.getByText(/instalá los archivos de WebGPU/).waitFor()
    await missing.file.setInputFiles(fixture)
    assert.equal(await missing.dialog.getByRole('button', { name: 'Escanear', exact: true }).isDisabled(), true)
    await page.goto(origin + '/gpu-only')
    const unsupported = await openScan(page, 'escritura')
    assert.equal(await unsupported.method.locator('[value=cpu]').isDisabled(), true)
    assert.equal(await unsupported.method.locator('[value=webgpu]').isDisabled(), true)
    await unsupported.dialog.getByText(/no tiene WebGPU habilitado/).waitFor()
    await unsupported.file.setInputFiles(fixture)
    assert.equal(await unsupported.dialog.getByRole('button', { name: 'Escanear', exact: true }).isDisabled(), true)
    assert.deepEqual(unexpected, [])
    console.log('WebGPU browser tests passed for availability, cancellation and explicit local CPU retry.')
  } finally {
    await browser.close()
    server.close()
  }
})().catch(error => {
  console.error(error)
  server.close()
  process.exitCode = 1
})
