const { test } = require('node:test')
const assert = require('node:assert/strict')
const { detectBold, detectBoldPixels } = require('../src/ocr-bold.js')

const font = {
  A: [14, 17, 17, 31, 17, 17, 17], C: [15, 16, 16, 16, 16, 16, 15],
  D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16], I: [31, 4, 4, 4, 4, 4, 31],
  L: [16, 16, 16, 16, 16, 16, 31], M: [17, 27, 21, 17, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
  X: [17, 17, 10, 4, 10, 17, 17],
}

function fixture(lines, { skew = 0, shaded = false, border = false } = {}) {
  const width = 520
  const height = 45 + lines.length * 34
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      data[i] = data[i + 1] = data[i + 2] = shaded ? 150 + Math.floor(73 * x / width) : 255
      data[i + 3] = 255
    }
  }

  function pixel(x, y) {
    const i = ((y + Math.round(skew * (x - width / 2))) * width + x) * 4
    data[i] = data[i + 1] = data[i + 2] = 38
  }

  for (const [line, words] of lines.entries()) {
    let offset = 42
    const y = 30 + line * 34
    for (const [word, style] of words) {
      const letters = [...word.toUpperCase().normalize('NFD').replace(/\p{M}/gu, '')]
      for (const [i, char] of letters.entries()) {
        font[char]?.forEach((bits, row) => {
          const slant = style === 'italic' ? Math.floor((6 - row) * 0.75) : 0
          const thick = style === 'bold' ? 3 : 2
          for (let col = 0; col < 5; col++) {
            if (!(bits & (16 >> col))) continue
            for (let dy = 0; dy < thick; dy++) {
              for (let dx = 0; dx < thick; dx++) pixel(offset + i * 12 + 2 * col + dx + slant, y + 2 * row + dy)
            }
          }
        })
      }
      offset += letters.length * 12 + 6
    }
  }
  if (border) {
    for (let y = 20; y < height - 12; y++) pixel(22, y)
  }
  return { data, width, height }
}

const controls = [
  [['FIRMA'], ['DE'], ['MODELO']],
  [['TEXTO'], ['NORMAL'], ['DOCUMENTO']],
  [['ESTE'], ['TEXTO'], ['ES'], ['NORMAL']],
]

function detectFixture(lines, options, separator = '\n') {
  const image = fixture(lines, options)
  const text = lines.map(line => line.map(([word]) => word).join('  ')).join(separator)
  const blocks = [{ bbox: [19, 16, image.width - 12, image.height - 9], text }]
  return { text, ranges: detectBoldPixels(image, blocks)[0] }
}

test('locates only the heavier occurrence of the same uppercase word in a paragraph', () => {
  const lines = [...controls, [['MÓDELO'], ['MÓDELO', 'bold'], ['MÓDELO']]]
  const { text, ranges } = detectFixture(lines, { shaded: true, skew: 0.022, border: true }, '   ')
  const middle = [...text.matchAll(/MÓDELO/gu)][1].index
  assert.deepEqual(ranges, [[middle, middle + 'MÓDELO'.length]])
})

test('joins a bold phrase across a physical line break and preserves recognized whitespace', () => {
  const lines = [...controls, [['TEXTO'], ['DOCUMENTO', 'bold']], [['MODELO', 'bold'], ['NORMAL']]]
  const { text, ranges } = detectFixture(lines)
  const start = text.indexOf('DOCUMENTO\nMODELO')
  assert.deepEqual(ranges.map(([a, b]) => text.slice(a, b)), ['DOCUMENTO\nMODELO'])
  assert.equal(ranges[0][0], start)
})

test('accepts regular and italic text with an uppercase vocabulary', () => {
  const lines = [...controls, [['TEXTO'], ['MÓDELO', 'italic'], ['DOCUMENTO']]]
  const { ranges } = detectFixture(lines, { skew: -0.018 })
  assert.deepEqual(ranges, [])
})

test('fails quietly for invalid previews, missing coordinates and an insufficient baseline', async () => {
  const sample = fixture([[['MÓDELO', 'bold']]])
  const blocks = [
    { text: 'MÓDELO', bbox: [35, 25, 125, 52] },
    { text: 'MÓDELO', bbox: null },
    { text: 'MÓDELO', bbox: [0, 0, 520, -1] },
  ]
  assert.deepEqual(detectBoldPixels(sample, blocks), [[], [], []])
  assert.deepEqual(await detectBold({ ...sample, blocks, image: 'https://example.invalid/photo.jpg' }), [[], [], []])
  assert.deepEqual(await detectBold({ ...sample, blocks, image: 'data:image/jpeg;base64,broken=' }), [[], [], []])
  assert.deepEqual(await detectBold(null), [])
})
