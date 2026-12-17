const maxSide = 960
const minSide = 160
const maxFileBytes = 16 * 1024 * 1024

export async function checkPhotoQuality(file) {
  const type = file?.type
  const knownType = type === 'image/jpeg' || type === 'image/png'
  const knownExtension = (!type || type === 'application/octet-stream') && /\.(?:png|jpe?g)$/i.test(file?.name)
  if (!file?.size || file.size > maxFileBytes || (!knownType && !knownExtension)) return []

  try {
    const header = new Uint8Array(await file.slice(0, 8).arrayBuffer())
    const jpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => header[i] === byte)
    if (!jpeg && !png) return []

    // The office server's image policy permits data URLs.
    const source = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reject
      reader.onabort = reject
      reader.readAsDataURL(file.slice(0, file.size, jpeg ? 'image/jpeg' : 'image/png'))
    })
    const image = new Image()
    image.src = source
    await image.decode()

    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
    const width = Math.round(image.naturalWidth * scale)
    const height = Math.round(image.naturalHeight * scale)
    if (Math.min(width, height) < minSide) return []

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return []
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, width, height)
    return analyzePhotoPixels(ctx.getImageData(0, 0, width, height))
  } catch {
    return []
  }
}

export function analyzePhotoPixels({ data, width, height }) {
  if (Math.min(width, height) < minSide) return []

  const light = new Uint8Array(width * height)
  for (let i = 0; i < light.length; i++) {
    const p = i * 4
    const gray = (54 * data[p] + 183 * data[p + 1] + 19 * data[p + 2]) >> 8
    light[i] = 255 - (255 - gray) * data[p + 3] / 255
  }

  const warnings = []
  if (hasSoftDetail(light, width, height)) warnings.push('blur')
  if (hasClippedHighlight(light, width, height)) warnings.push('glare')
  if (hasInkAtEdge(light, width, height)) warnings.push('cropped')
  return warnings
}

function hasSoftDetail(light, width, height) {
  const divisions = 6
  let activeTiles = 0
  let softTiles = 0

  // Restrict the measurement to the interior. The page outline and the desk may be sharp.
  for (let row = 0; row < divisions; row++) {
    const top = Math.round(height * (0.1 + 0.8 * row / divisions))
    const bottom = Math.round(height * (0.1 + 0.8 * (row + 1) / divisions))
    for (let col = 0; col < divisions; col++) {
      const left = Math.round(width * (0.1 + 0.8 * col / divisions))
      const right = Math.round(width * (0.1 + 0.8 * (col + 1) / divisions))
      let fine = 0
      let coarse = 0
      let activePixels = 0
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const p = y * width + x
          const fineX = light[p + 1] - light[p - 1]
          const fineY = light[p + width] - light[p - width]
          const coarseX = light[p + 3] - light[p - 3]
          const coarseY = light[p + 3 * width] - light[p - 3 * width]
          const coarseEnergy = coarseX * coarseX + coarseY * coarseY
          fine += fineX * fineX + fineY * fineY
          coarse += coarseEnergy
          if (coarseEnergy >= 22 * 22) activePixels++
        }
      }
      // Blank or low-contrast areas cannot provide enough information about focus.
      if (activePixels < Math.max(35, (bottom - top) * (right - left) * 0.035)) continue
      activeTiles++
      if (fine < coarse * 0.18) softTiles++
    }
  }
  return activeTiles >= 5 && softTiles >= activeTiles * 0.8
}

function hasClippedHighlight(light, width, height) {
  const sample = 3
  const columns = Math.floor(width / sample)
  const rows = Math.floor(height / sample)
  const clipped = new Uint8Array(columns * rows)
  const queue = new Int32Array(clipped.length)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      clipped[y * columns + x] = Number(light[y * sample * width + x * sample] >= 250)
    }
  }

  const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]]
  for (let seed = 0; seed < clipped.length; seed++) {
    if (!clipped[seed]) continue
    let left = columns, right = 0, top = rows, bottom = 0
    let length = 1
    queue[0] = seed
    clipped[seed] = 0
    for (let head = 0; head < length; head++) {
      const next = queue[head]
      const x = next % columns
      const y = Math.floor(next / columns)
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      for (const [dx, dy] of neighbors) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || nx >= columns || ny < 0 || ny >= rows) continue
        const index = ny * columns + nx
        if (!clipped[index]) continue
        clipped[index] = 0
        queue[length++] = index
      }
    }

    // Look for interior white islands with a round or oval core, then verify the falloff.
    if (length < clipped.length * 0.003 || length > clipped.length * 0.18) continue
    const spotWidth = right - left + 1
    const spotHeight = bottom - top + 1
    const fill = length / (spotWidth * spotHeight)
    if (fill < 0.48 || fill > 0.91 || Math.max(spotWidth, spotHeight) > 4 * Math.min(spotWidth, spotHeight)) continue
    const cx = (left + right) * sample / 2
    const cy = (top + bottom) * sample / 2
    const radiusX = spotWidth * sample / 2
    const radiusY = spotHeight * sample / 2
    if (cx - 1.55 * radiusX < 0 || cx + 1.55 * radiusX >= width - 1 ||
        cy - 1.55 * radiusY < 0 || cy + 1.55 * radiusY >= height - 1) continue

    let fadingSides = 0
    for (let i = 0; i < 24; i++) {
      const angle = i * Math.PI / 12
      const dx = Math.cos(angle) * radiusX
      const dy = Math.sin(angle) * radiusY
      const near = light[Math.round(cy + dy * 1.12) * width + Math.round(cx + dx * 1.12)]
      const far = light[Math.round(cy + dy * 1.55) * width + Math.round(cx + dx * 1.55)]
      if (near >= 222 && near < 250 && far >= 150 && near - far >= 8) fadingSides++
    }
    if (fadingSides >= 13) return true
  }
  return false
}

function hasInkAtEdge(light, width, height) {
  const sides = [
    { start: 0, along: width, inward: 1, length: height },
    { start: width - 1, along: width, inward: -1, length: height },
    { start: 0, along: 1, inward: width, length: width },
    { start: (height - 1) * width, along: 1, inward: -width, length: width },
  ]
  for (const { start, along, inward, length } of sides) {
    const first = Math.max(8, Math.ceil(length * 0.06))
    const end = length - first
    let paper = 0
    let marks = 0
    let markedPixels = 0
    let firstMark = end
    let lastMark = first
    let run = 0
    let crossing = 0
    let straight = 0
    for (let i = first; i <= end; i++) {
      const p = start + i * along
      if (i < end && light[p] >= 174 && light[p + 10 * inward] >= 174) paper++
      if (i < end && light[p] <= 151) {
        run++
        if (light[p + 3 * inward] <= 169) {
          crossing++
          if (light[p + 7 * inward] <= 169 && light[p + 13 * inward] <= 169 && light[p + 22 * inward] <= 169) straight++
        }
        continue
      }
      // A rule that runs straight into the image can be part of a full-width form design.
      if (run >= 2 && run <= length * 0.04 && crossing >= 2 && straight < crossing * 0.8) {
        const before = light[p - (run + 2) * along]
        const after = light[p + along]
        if (before >= 174 && after >= 174) {
          marks++
          markedPixels += run
          firstMark = Math.min(firstMark, i - run)
          lastMark = i
        }
      }
      run = 0
      crossing = 0
      straight = 0
    }
    // Repeated short ink strokes across a light edge are more persuasive than a single dark border.
    if (marks >= 4 && markedPixels >= length * 0.012 && lastMark - firstMark >= length * 0.09 && paper >= (end - first) * 0.6) return true
  }
  return false
}
