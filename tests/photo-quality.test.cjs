const { test } = require('node:test')
const assert = require('node:assert/strict')
const { analyzePhotoPixels, checkPhotoQuality } = require('../src/photo-quality.js')

const glyphs = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30],
  C: [15, 16, 16, 16, 16, 16, 15], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  I: [31, 4, 4, 4, 4, 4, 31], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 17, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4], 0: [14, 17, 19, 21, 25, 17, 14],
  1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31],
  3: [30, 1, 1, 14, 1, 1, 30], 5: [31, 16, 16, 30, 1, 1, 30],
}

function image(width, height, value) {
  const data = new Uint8ClampedArray(width * height * 4)
  data.fill(value)
  for (let i = 3; i < data.length; i += 4) data[i] = 255
  return { data, width, height }
}

function rectangle({ data, width }, left, top, w, h, value) {
  for (let y = top; y < top + h; y++) {
    for (let x = left; x < left + w; x++) {
      const p = (y * width + x) * 4
      data[p] = data[p + 1] = data[p + 2] = value
    }
  }
}

function print(page, text, left, top, size = 2) {
  for (const [i, char] of [...text].entries()) {
    glyphs[char]?.forEach((row, y) => {
      for (let x = 0; x < 5; x++) {
        if (row & (16 >> x)) rectangle(page, left + (i * 6 + x) * size, top + y * size, size, size, 43)
      }
    })
  }
}

function documentPage({ paper = 255, desk = paper } = {}) {
  const page = image(720, 960, desk)
  rectangle(page, 36, 30, 647, 895, paper)
  print(page, 'DOCUMENTO 0123', 75, 70, 4)
  print(page, 'DATOS DEL DOCUMENTO', 75, 136, 2)
  rectangle(page, 74, 165, 567, 2, 91)
  const entries = ['DOCUMENTO DE PRUEBA 05', 'DATOS DE PRUEBA 01', 'ENTRADA 123  NOMBRE DE PRUEBA', 'DETALLE 123  DATO DE PRUEBA']
  for (let i = 0; i < 16; i++) {
    const y = 203 + i * 36
    print(page, entries[i % entries.length], 75, y)
    print(page, i % 2 ? '12 351' : '3 510', 515, y)
  }
  rectangle(page, 74, 798, 567, 2, 91)
  print(page, 'TOTAL  123 510', 460, 820)
  return page
}

function gaussianBlur({ data, width, height }, sigma) {
  const radius = Math.ceil(3 * sigma)
  const coefficients = Array.from({ length: 2 * radius + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma ** 2)))
  const weight = coefficients.reduce((sum, coefficient) => sum + coefficient, 0)
  const horizontal = new Float32Array(width * height)
  const output = image(width, height, 255)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0
      for (let i = -radius; i <= radius; i++) {
        const neighbor = y * width + Math.max(0, Math.min(width - 1, x + i))
        sum += data[neighbor * 4] * coefficients[i + radius]
      }
      horizontal[y * width + x] = sum / weight
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0
      for (let i = -radius; i <= radius; i++) {
        const neighbor = Math.max(0, Math.min(height - 1, y + i)) * width + x
        sum += horizontal[neighbor] * coefficients[i + radius]
      }
      const p = (y * width + x) * 4
      output.data[p] = output.data[p + 1] = output.data[p + 2] = sum / weight
    }
  }
  return output
}

function reflection(page, cx, cy, radiusX, radiusY, paper) {
  for (let y = 0; y < page.height; y++) {
    for (let x = 0; x < page.width; x++) {
      const distance = Math.hypot((x - cx) / radiusX, (y - cy) / radiusY)
      const background = 255 - Math.max(0, distance - 0.86) * 36
      if (background < paper) continue
      const p = (y * page.width + x) * 4
      const retainedInk = Math.max(0, Math.min(1, (distance - 0.96) * 1.6))
      const exposed = background - (paper - page.data[p]) * retainedInk
      page.data[p] = page.data[p + 1] = page.data[p + 2] = Math.max(page.data[p], exposed)
    }
  }
  return page
}

function crop(page, x, y, width, height) {
  const target = image(width, height, 255)
  for (let row = 0; row < height; row++) {
    const start = ((y + row) * page.width + x) * 4
    target.data.set(page.data.subarray(start, start + width * 4), row * width * 4)
  }
  return target
}

test('accepts a digital page, a sharp photographed page, and a blank white page', () => {
  assert.deepEqual(analyzePhotoPixels(documentPage()), [])
  assert.deepEqual(analyzePhotoPixels(documentPage({ paper: 221, desk: 85 })), [])
  assert.deepEqual(analyzePhotoPixels(image(720, 960, 255)), [])
})

test('ignores light smoothing but flags widespread loss of edge detail on the same page', () => {
  const page = documentPage({ paper: 224, desk: 109 })
  assert.deepEqual(analyzePhotoPixels(gaussianBlur(page, 0.65)), [])
  assert.deepEqual(analyzePhotoPixels(gaussianBlur(page, 2.9)), ['blur'])
})

test('flags a localized clipped reflection with a gradual falloff', () => {
  const page = documentPage({ paper: 218, desk: 105 })
  assert.deepEqual(analyzePhotoPixels(reflection(page, 390, 400, 103, 80, 218)), ['glare'])
})

test('distinguishes a flat white graphic from a highlight', () => {
  const page = documentPage({ paper: 224, desk: 100 })
  for (let y = 320; y <= 520; y++) {
    for (let x = 300; x <= 520; x++) {
      if (((x - 410) / 110) ** 2 + ((y - 420) / 100) ** 2 <= 1) rectangle(page, x, y, 1, 1, 255)
    }
  }
  assert.deepEqual(analyzePhotoPixels(page), [])
})

test('flags clipped glyphs at a side or bottom and accepts a close crop with intact margins', () => {
  const page = documentPage()
  assert.deepEqual(analyzePhotoPixels(crop(page, 45, 44, 640, 850)), [])
  assert.deepEqual(analyzePhotoPixels(crop(page, 76, 44, 600, 850)), ['cropped'])
  assert.deepEqual(analyzePhotoPixels(crop(page, 45, 44, 640, 562)), ['cropped'])
})

test('ignores dark borders, full-width form rules and tiny images', () => {
  const page = documentPage()
  rectangle(page, 0, 0, 8, page.height, 43)
  assert.deepEqual(analyzePhotoPixels(page), [])
  const ruledForm = documentPage()
  for (let y = 190; y < 770; y += 36) rectangle(ruledForm, 0, y, ruledForm.width, 3, 121)
  assert.deepEqual(analyzePhotoPixels(ruledForm), [])
  assert.deepEqual(analyzePhotoPixels(image(90, 140, 255)), [])
})

test('skips PDFs, oversized files, and invalid image signatures without reading the full file', async (t) => {
  const fileReader = t.mock.fn(() => { throw new Error('Unexpected full-file read') })
  const originalReader = global.FileReader
  global.FileReader = fileReader
  t.after(() => {
    if (originalReader === undefined) delete global.FileReader
    else global.FileReader = originalReader
  })
  assert.deepEqual(await checkPhotoQuality(new File(['%PDF-1.7'], 'report.pdf', { type: 'application/pdf' })), [])
  assert.deepEqual(await checkPhotoQuality(new File(['not a JPG'], 'bad.jpg', { type: 'image/jpeg' })), [])
  const overLimit = { size: 16 * 1024 * 1024 + 1, type: 'image/jpeg', slice: t.mock.fn() }
  assert.deepEqual(await checkPhotoQuality(overLimit), [])
  assert.deepEqual(await checkPhotoQuality(null), [])
  assert.equal(overLimit.slice.mock.callCount(), 0)
  assert.equal(fileReader.mock.callCount(), 0)
})

test('offers no warning when a file read is aborted or image decoding fails', async (t) => {
  const originalImage = global.Image
  const originalReader = global.FileReader
  t.after(() => {
    if (originalImage === undefined) delete global.Image
    else global.Image = originalImage
    if (originalReader === undefined) delete global.FileReader
    else global.FileReader = originalReader
  })
  const file = new File([Uint8Array.from([0xff, 0xd8, 0xff])], 'broken.jpg', { type: 'image/jpeg' })
  global.FileReader = class { readAsDataURL() { this.onabort() } }
  assert.deepEqual(await checkPhotoQuality(file), [])

  const read = t.mock.fn()
  global.FileReader = class {
    readAsDataURL(blob) {
      read(blob)
      this.result = 'data:image/jpeg;base64,/9j/'
      this.onload()
    }
  }
  global.Image = class { async decode() { throw new Error('Malformed JPEG') } }
  assert.deepEqual(await checkPhotoQuality(file), [])
  assert.equal(read.mock.callCount(), 1)
  assert.equal(read.mock.calls[0].arguments[0].type, 'image/jpeg')
})
