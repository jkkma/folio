import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeLine, lineBlocks, textBoxes } from '../src/webgpu-lines.js'
import { recognizePages } from '../src/webgpu.js'

test('CTC preserves repeated letters after blanks, accents and spaces', () => {
  const alphabet = ['', 'A', 'ñ', 'o', 'í', ' ']
  const input = indices => Float32Array.from(indices.flatMap(index => alphabet.map((_, i) => i === index ? 0.95 : 0.01)))
  assert.equal(decodeLine(input([1, 1, 2, 2, 3, 5, 5, 4, 0, 4]), alphabet), 'Año íí')
  assert.equal(decodeLine(input([0, 0]), alphabet), '')
  assert.equal(decodeLine(input([1, 2]).map(p => p / 3), alphabet), '')
})

test('detection maps two regions to the original page, clips edges and filters noise', () => {
  const width = 32, height = 16
  const scores = new Float32Array(width * height)
  for (let y = 0; y < 5; y++) {
    // At the row boundary these are adjacent in memory but not in the image.
    scores.fill(0.95, y * width, y * width + 8)
    scores.fill(0.95, y * width + 24, (y + 1) * width)
    scores.fill(0.45, (y + 10) * width, (y + 10) * width + 9)
  }
  scores[15] = 1
  const boxes = textBoxes(scores, width, height, { width: 320, height: 160 })
  assert.equal(boxes.length, 2)
  assert.deepEqual(boxes.map(b => b.bbox), [[0, 0, 104, 74], [216, 0, 320, 74]])
  assert.deepEqual(textBoxes(new Float32Array(9), 3, 3, { width: 30, height: 30 }), [])
})

test('deskewed reading order retains table cells and unites their source bounds', () => {
  const box = (text, cx, cy) => ({
    text, cx, cy, width: 80, height: 16, angle: Math.atan(-0.1),
    bbox: [cx - 40, cy - 8, cx + 40, cy + 8],
  })
  assert.deepEqual(lineBlocks([
    box('2025', 260, 75), box('Año', 260, 30), box('Hilux', 60, 95), box('Modelo', 60, 50), box('', 150, 15),
  ]), [
    { text: 'Modelo\tAño', bbox: [20, 22, 300, 58] },
    { text: 'Hilux\t2025', bbox: [20, 67, 300, 103] },
  ])
})

test('an aborted scan does not start inference or block the next scan', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(recognizePages([], controller.signal, assert.fail), { name: 'AbortError' })
  await assert.rejects(recognizePages([], new AbortController().signal), /GPU compatible/)
})

test('software adapters do not trigger runtime loading or CPU fallback', async () => {
  const saved = Object.getOwnPropertyDescriptor(navigator, 'gpu')
  try {
    for (const info of [{ isFallbackAdapter: true }, { architecture: 'swiftshader' }, { description: 'llvmpipe' }]) {
      Object.defineProperty(navigator, 'gpu', { configurable: true, value: { requestAdapter: async () => ({ info }) } })
      await assert.rejects(recognizePages([], new AbortController().signal), /GPU compatible/)
    }
  } finally {
    if (saved) Object.defineProperty(navigator, 'gpu', saved)
    else delete navigator.gpu
  }
})

// Opt in on a machine with the local assets installed and a WebGPU-capable browser.
test('GPU detector and reader handle tilted Latin text at different scales', {
  skip: process.env.FOLIO_REAL_WEBGPU !== '1', timeout: 120_000,
}, async () => {
  const { chromium } = await import('playwright')
  const { homedir } = await import('node:os')
  const { join, basename } = await import('node:path')
  const root = join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'folio/models/webgpu')
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--enable-features=Vulkan'], headless: false,
  })
  try {
    const page = await browser.newPage()
    // Serve only the source modules and installed files. No HTTP server or Internet.
    await page.route('**/*', route => {
      const { origin, pathname } = new URL(route.request().url())
      if (origin !== 'http://127.0.0.1') return route.abort()
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
      if (['/webgpu.js', '/webgpu-lines.js'].includes(pathname)) return route.fulfill({ path: 'src' + pathname })
      if (pathname.startsWith('/ocr-webgpu/')) return route.fulfill({ path: join(root, basename(pathname)) })
      return route.abort()
    })
    await page.goto('http://127.0.0.1/')
    const result = await page.evaluate(async () => {
      const { recognizePages } = await import('/webgpu.js')
      const fixture = (scale, angle) => {
        const c = document.createElement('canvas')
        c.width = 1200 * scale
        c.height = 500 * scale
        const ctx = c.getContext('2d')
        ctx.scale(scale, scale)
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, 1200, 500)
        ctx.rotate(angle)
        ctx.fillStyle = 'black'
        ctx.font = '40px "DejaVu Sans", sans-serif'
        ctx.fillText('Vehículo: Toyota Hilux', 65, 140)
        ctx.fillText('Año: 2025', 780, 140)
        ctx.fillText('Asunción, República del Paraguay', 65, 240)
        ctx.fillText('La señora María Núñez recibió la matrícula.', 65, 340)
        return { width: c.width, height: c.height, image: c.toDataURL('image/jpeg', 0.9), blocks: [] }
      }
      const pages = [fixture(0.5, 0), fixture(1, -0.07), fixture(2, 0)]
      const controller = new AbortController()
      const cancelled = await recognizePages(pages, controller.signal, text => {
        if (text.includes('Reconociendo')) controller.abort()
      }).catch(error => error.name)

      let dispatches = 0
      const original = GPUComputePassEncoder.prototype.dispatchWorkgroups
      GPUComputePassEncoder.prototype.dispatchWorkgroups = function (...args) {
        dispatches++
        return original.apply(this, args)
      }
      const counts = []
      const output = await recognizePages(pages, new AbortController().signal, text => {
        if (text.startsWith('Página')) counts.push(dispatches)
      })
      counts.push(dispatches)
      return { cancelled, counts, rows: output.map(p => p.blocks.map(b => b.text)) }
    })
    assert.equal(result.cancelled, 'AbortError')
    assert.equal(result.counts.length, 7)
    assert.ok(result.counts.slice(1).every((n, i) => n > result.counts[i]), 'Both models should dispatch on each page')
    assert.equal(result.rows.length, 3)
    for (const rows of result.rows) assert.deepEqual(rows, [
      'Vehículo: Toyota Hilux\tAño: 2025',
      'Asunción, República del Paraguay',
      'La señora María Núñez recibió la matrícula.',
    ])
  } finally {
    await browser.close()
  }
})
