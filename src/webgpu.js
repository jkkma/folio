import { decodeLine, lineBlocks, textBoxes } from './webgpu-lines.js'

const assets = '/ocr-webgpu/'

async function load(name, signal) {
  const response = await fetch(assets + name, { signal })
  if (!response.ok) throw new Error('Falta un archivo de WebGPU.')
  return response
}

async function run(model, ort, pixels, dims, consume) {
  const input = new ort.Tensor('float32', pixels, dims)
  let output
  try {
    const result = await model.run({ [model.inputNames[0]]: input })
    output = result[model.outputNames[0]]
    return consume(output.data, output.dims)
  } finally {
    output?.dispose()
    input.dispose()
  }
}

function canvas(width, height) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  return element.getContext('2d', { willReadFrequently: true })
}

async function detect(image, page, model, ort) {
  const scale = 960 / Math.max(page.width, page.height)
  const side = length => Math.max(32, Math.round(length * scale / 32) * 32)
  const width = side(page.width), height = side(page.height)
  const ctx = canvas(width, height)
  ctx.drawImage(image, 0, 0, width, height)
  const { data } = ctx.getImageData(0, 0, width, height)
  const size = width * height
  const pixels = new Float32Array(3 * size)
  // PP-OCRv5 consumes BGR planes with different normalization per model.
  for (let i = 0; i < size; i++) {
    pixels[i] = (data[i * 4 + 2] / 255 - 0.485) / 0.229
    pixels[size + i] = (data[i * 4 + 1] / 255 - 0.456) / 0.224
    pixels[2 * size + i] = (data[i * 4] / 255 - 0.406) / 0.225
  }
  return run(model, ort, pixels, [1, 3, height, width],
    (scores, dims) => textBoxes(scores, dims[3], dims[2], page))
}

async function recognize(image, boxes, model, ort, alphabet) {
  // Resize crops to a common height, padding the right edge with normalized zero.
  const height = 48
  const cropWidth = box => Math.min(3200, Math.ceil(height * box.width / box.height))
  const width = Math.max(320, Math.ceil(Math.max(...boxes.map(cropWidth)) / 32) * 32)
  const ctx = canvas(width, height)
  const size = width * height
  const pixels = new Float32Array(boxes.length * 3 * size)
  boxes.forEach((box, index) => {
    const w = cropWidth(box)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, w, height)
    ctx.save()
    ctx.translate(w / 2, height / 2)
    ctx.scale(w / box.width, height / box.height)
    ctx.rotate(-box.angle)
    ctx.drawImage(image, -box.cx, -box.cy)
    ctx.restore()
    const { data } = ctx.getImageData(0, 0, w, height)
    for (let j = 0; j < w * height; j++) {
      const offset = 3 * size * index + Math.floor(j / w) * width + j % w
      pixels[offset] = data[j * 4 + 2] / 127.5 - 1
      pixels[offset + size] = data[j * 4 + 1] / 127.5 - 1
      pixels[offset + 2 * size] = data[j * 4] / 127.5 - 1
    }
  })
  await run(model, ort, pixels, [boxes.length, 3, height, width], (scores, [count, steps, chars]) => {
    if (chars !== alphabet.length || count !== boxes.length) throw new Error('Diccionario incompatible.')
    const stride = steps * chars
    boxes.forEach((box, i) => {
      box.text = decodeLine(scores.subarray(i * stride, (i + 1) * stride), alphabet)
    })
  })
}

async function scan(pages, signal, onProgress) {
  signal.throwIfAborted()
  onProgress?.('Buscando la GPU local…')
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null)
  signal.throwIfAborted()
  const info = adapter?.info
  if (!adapter || adapter.isFallbackAdapter || info?.isFallbackAdapter ||
      /swiftshader|llvmpipe|software/i.test([info?.architecture, info?.description].join(' '))) {
    throw new Error('WebGPU no encontró una GPU compatible. Verificá la aceleración gráfica del navegador.')
  }

  let device, detector, reader, failure
  const check = () => {
    signal.throwIfAborted()
    if (failure) throw failure
  }
  try {
    onProgress?.('Cargando los modelos locales de WebGPU…')
    device = await adapter.requestDevice()
    device.lost.then(() => { failure = new Error('Se perdió la conexión con la GPU. Volvé a intentar.') })
    device.addEventListener('uncapturederror', () => { failure = new Error('La GPU no pudo procesar el documento.') })
    const runtime = assets + 'ort.webgpu.min.mjs'
    const ort = await import(/* @vite-ignore */ runtime)
    ort.env.wasm.numThreads = 1
    ort.env.webgpu.adapter = adapter
    const options = { executionProviders: [{ name: 'webgpu', device }], logSeverityLevel: 3 }
    const create = async name => {
      check()
      const bytes = await (await load(name, signal)).arrayBuffer()
      check()
      return ort.InferenceSession.create(bytes, options)
    }
    const alphabet = ['', ...await (await load('alphabet.txt', signal)).text(), ' ']
    detector = await create('det.onnx')
    reader = await create('rec.onnx')
    const result = []
    for (const page of pages) {
      check()
      const label = `Página ${result.length + 1} de ${pages.length}`
      onProgress?.(`${label} · Detectando texto con WebGPU…`)
      const image = new Image()
      image.src = page.image
      await image.decode()
      check()
      const boxes = await detect(image, page, detector, ort)
      boxes.sort((a, b) => a.width / a.height - b.width / b.height)
      for (let start = 0; start < boxes.length; start += 4) {
        check()
        onProgress?.(`${label} · Reconociendo texto con WebGPU (${start + 1}/${boxes.length})…`)
        await recognize(image, boxes.slice(start, start + 4), reader, ort, alphabet)
      }
      check()
      result.push({ ...page, blocks: lineBlocks(boxes) })
    }
    return result
  } catch (cause) {
    check()
    throw new Error(reader
      ? 'No se pudo reconocer el documento con WebGPU.'
      : 'No se pudo iniciar WebGPU. Comprobá la instalación local de los modelos.', { cause })
  } finally {
    await Promise.allSettled([reader?.release(), detector?.release()])
    device?.destroy()
  }
}

// ONNX Runtime initializes a shared WebAssembly module. Drain a cancelled scan's
// in-flight GPU work before the next scan creates sessions on a new device.
let pending = Promise.resolve()
export function recognizePages(pages, signal, onProgress) {
  const job = pending.then(() => scan(pages, signal, onProgress))
  pending = job.then(() => {}, () => {})
  return job
}
