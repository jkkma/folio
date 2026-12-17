const maxEdge = 3000
const coreInk = 56
const maxBlocks = 400

export async function detectBold(page) {
  if (!Array.isArray(page?.blocks)) return []
  const empty = page.blocks.map(() => [])
  if (!page.blocks.length || page.blocks.length > maxBlocks || !validSize(page.width, page.height) || typeof page.image !== 'string' ||
      page.image.length > 24_000_000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(page.image)) return empty
  try {
    const image = new Image()
    image.src = page.image
    await image.decode()
    if (image.naturalWidth !== page.width || image.naturalHeight !== page.height) return empty
    const canvas = document.createElement('canvas')
    canvas.width = page.width
    canvas.height = page.height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return empty
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, page.width, page.height)
    canvas.width = canvas.height = 0
    return detectBoldPixels(pixels, page.blocks)
  } catch {
    return empty
  }
}

function validSize(width, height) {
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && Math.max(width, height) <= maxEdge
}

export function detectBoldPixels({ data, width, height }, blocks) {
  if (blocks.length > maxBlocks || !validSize(width, height) || data?.length !== width * height * 4) return blocks.map(() => [])
  const ink = pageInk(data, width, height)
  let budget = 3600
  const wordsByBlock = blocks.map(block => {
    const bounds = block?.bbox
    if (typeof block?.text !== 'string' || block.text.length > 12_000 || !Array.isArray(bounds) ||
        bounds.length !== 4 || !bounds.every(Number.isFinite)) return []
    const [left, top, right, bottom] = bounds.map(Math.round)
    if (left < 0 || top < 0 || right > width || bottom > height || right - left < 5 || bottom - top < 6) return []
    const tokens = Array.from(block.text.matchAll(/\S+/gu), (match, i) => ({
      i,
      start: match.index,
      end: match.index + match[0].length,
      units: wordUnits(match[0]),
      letters: (match[0].match(/\p{L}/gu) || []).length,
      key: match[0].normalize('NFC').replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''),
    }))
    if (!tokens.length || tokens.length > 700 || tokens.length > budget) return []
    budget -= tokens.length
    const visual = findVisualWords(ink, width, height, left, top, right, bottom)
    if (!visual.length || visual.length > 800) return []
    return alignWords(tokens, visual)
  })
  return classifyWords(wordsByBlock)
}

function pageInk(data, width, height) {
  const luminance = new Uint8Array(width * height)
  for (let i = 0; i < luminance.length; i++) {
    const p = i * 4
    luminance[i] = (54 * data[p] + 183 * data[p + 1] + 19 * data[p + 2]) >> 8
  }

  // The light end of each tile estimates paper brightness under uneven illumination.
  const tile = 32
  const cols = Math.ceil(width / tile)
  const rows = Math.ceil(height / tile)
  const paper = new Uint8Array(cols * rows)
  const levels = new Uint16Array(256)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      levels.fill(0)
      let count = 0
      for (let y = row * tile; y < Math.min((row + 1) * tile, height); y += 2) {
        for (let x = col * tile; x < Math.min((col + 1) * tile, width); x += 2) {
          levels[luminance[y * width + x]]++
          count++
        }
      }
      let lightest = 0
      for (let level = 255; level >= 0; level--) {
        lightest += levels[level]
        if (lightest >= count * 0.23) {
          paper[row * cols + col] = level
          break
        }
      }
    }
  }

  for (let y = 0; y < height; y++) {
    const row = Math.max(0, (y + 0.5) / tile - 0.5)
    const y0 = Math.min(rows - 1, Math.floor(row))
    const y1 = Math.min(rows - 1, y0 + 1)
    for (let x = 0; x < width; x++) {
      const col = Math.max(0, (x + 0.5) / tile - 0.5)
      const x0 = Math.min(cols - 1, Math.floor(col))
      const x1 = Math.min(cols - 1, x0 + 1)
      const low = paper[y0 * cols + x0] + (col - x0) * (paper[y0 * cols + x1] - paper[y0 * cols + x0])
      const high = paper[y1 * cols + x0] + (col - x0) * (paper[y1 * cols + x1] - paper[y1 * cols + x0])
      const light = low + (row - y0) * (high - low)
      const p = y * width + x
      luminance[p] = Math.max(0, Math.min(255, (light - luminance[p] - 12) * 255 / Math.max(40, light * 0.57)))
    }
  }
  return luminance
}

function deskew(ink, stride, left, top, width, height, excluded) {
  const samples = []
  for (let x = 0; x < width; x += 4) {
    if (excluded[x]) continue
    for (let y = 0; y < height; y++) {
      if (ink[(top + y) * stride + left + x] >= coreInk) samples.push(x, y)
    }
  }
  if (samples.length < 100) return 0
  const padding = Math.ceil(width * 0.09)
  const projection = new Uint32Array(height + 2 * padding)
  let best = 0
  let bestEnergy = 0
  for (let step = -10; step <= 10; step++) {
    const slope = step * 0.008
    projection.fill(0)
    for (let i = 0; i < samples.length; i += 2) projection[samples[i + 1] + padding - Math.round(slope * samples[i])]++
    let energy = 0
    for (const count of projection) energy += count * count
    energy *= 1 - Math.abs(slope) * 0.25
    if (energy > bestEnergy) {
      bestEnergy = energy
      best = slope
    }
  }
  return best
}

function projectedRuns(project, qualifies, maxGap = 0) {
  const runs = []
  for (let i = 0; i < project.length; i++) {
    if (!qualifies(project[i])) continue
    const previous = runs[runs.length - 1]
    if (previous && i - previous[1] <= maxGap) previous[1] = i + 1
    else runs.push([i, i + 1])
  }
  return runs
}

function inkHeight(weights, total, fraction) {
  let height = weights.length
  let edge = 0
  for (const weight of weights) {
    if ((edge += weight) > total * fraction) break
    height--
  }
  edge = 0
  for (let i = weights.length - 1; i >= 0; i--) {
    if ((edge += weights[i]) > total * fraction) break
    height--
  }
  return height
}

function findVisualWords(ink, stride, pageHeight, left, top, right, bottom) {
  const width = right - left
  const height = bottom - top
  const excluded = new Uint8Array(width)
  // Long vertical strokes come from rules or the page border.
  if (height >= 48) {
    for (let x = 0; x < width; x++) {
      let length = 0
      for (let y = top; y < bottom; y++) {
        length = ink[y * stride + left + x] >= coreInk ? length + 1 : 0
        if (length >= Math.max(35, height * 0.46)) {
          excluded[x] = 1
          break
        }
      }
    }
  }
  const slope = deskew(ink, stride, left, top, width, height, excluded)
  const shift = Array.from({ length: width }, (_, x) => Math.round(slope * (x - width / 2)))
  const pixel = (x, y) => {
    const sourceY = top + y + shift[x]
    return excluded[x] || sourceY < 0 || sourceY >= pageHeight ? 0 : ink[sourceY * stride + left + x]
  }
  const rows = new Uint16Array(height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixel(x, y) >= coreInk) rows[y]++
    }
  }
  const threshold = Math.max(2, Math.min(width * 0.009, Math.max(...rows) * 0.13))
  const lines = projectedRuns(rows, count => count >= threshold && count < width * 0.77, 2)
  const words = []
  for (let index = 0; index < lines.length; index++) {
    const [y0, y1] = lines[index]
    const height = y1 - y0
    if (height < 7 || height > 150) continue
    const rowInk = rows.subarray(y0, y1)
    const density = rowInk.reduce((total, count) => total + count, 0)
    // Isolated marks and nearby ruling sometimes extend the detected row beyond the printed letters.
    const size = Math.max(7, inkHeight(rowInk, density, 0.05), height * 0.78)
    const cols = new Uint16Array(width)
    for (let y = y0; y < y1; y++) {
      for (let x = 0; x < width; x++) {
        if (pixel(x, y) >= coreInk) cols[x]++
      }
    }
    const glyphs = projectedRuns(cols, count => count >= (size >= 19 ? 2 : 1))
    const line = { index, size, height, y0, y1, pixel }
    const wordGap = Math.max(2, Math.round(Math.max(size * 0.22, height * 0.19)))
    let current
    for (const [x0, x1] of glyphs) {
      if (!current || x0 - current.x1 >= wordGap) {
        current = { x0, x1, line, splits: [] }
        words.push(current)
      } else {
        if (x0 > current.x1) current.splits.push([current.x1, x0])
        current.x1 = x1
      }
    }
  }
  return words
}

function wordUnits(text) {
  let total = 0
  for (const char of text.normalize('NFD').replace(/\p{M}/gu, '')) {
    if (/[.,:;!¡'`|]/u.test(char)) total += 0.22
    else if (/[ilItfrj()\[\]]/u.test(char)) total += 0.29
    else if (/[mwMW@]/u.test(char)) total += 0.78
    else if (/\p{Lu}/u.test(char)) total += 0.65
    else if (/\p{N}/u.test(char)) total += 0.5
    else total += 0.47
  }
  return Math.max(0.22, total)
}

function widthError(token, x0, x1, line) {
  const anticipated = line.size / 0.70 * token.units
  return Math.abs(Math.log((x1 - x0 + 1) / (anticipated + 1)))
}

function alignWords(tokens, visual) {
  // Follow reading order and allow occasional OCR omissions, annotations and ambiguous word gaps.
  const skipToken = 1, skipImage = 2, match = 3, joinImage = 4, splitImage = 5
  const row = visual.length + 1
  const count = (tokens.length + 1) * row
  const costs = new Float32Array(count)
  const moves = new Uint8Array(count)
  const splits = new Uint16Array(count)
  costs.fill(Infinity)
  costs[0] = 0
  const update = (target, cost, move, split = 0) => {
    if (cost + 0.00001 >= costs[target]) return
    costs[target] = cost
    moves[target] = move
    splits[target] = split
  }
  for (let i = 0; i <= tokens.length; i++) {
    for (let j = 0; j <= visual.length; j++) {
      const cell = i * row + j
      const cost = costs[cell]
      const token = tokens[i]
      const word = visual[j]
      if (token) update(cell + row, cost + (token.letters ? 1.05 : 0.46), skipToken)
      if (word) {
        const neighbor = visual[j + 1]
        const edge = visual[j - 1]?.line !== word.line || neighbor?.line !== word.line
        const small = word.x1 - word.x0 < 1.35 * word.line.size
        update(cell + 1, cost + (edge && small ? 0.42 : 0.90), skipImage)
      }
      if (!token || !word) continue
      const next = visual[j + 1]
      const error = widthError(token, word.x0, word.x1, word.line)
      update(cell + row + 1, cost + error, match)
      if (next?.line === word.line && next.x0 - word.x1 < word.line.size * 0.67) {
        const merged = widthError(token, word.x0, next.x1, word.line)
        update(cell + row + 2, cost + merged + 0.30, joinImage)
      }
      if (tokens[i + 1]) {
        for (let split = 0; split < word.splits.length; split++) {
          const [x1, x0] = word.splits[split]
          const first = widthError(token, word.x0, x1, word.line)
          const second = widthError(tokens[i + 1], x0, word.x1, word.line)
          if (first > 0.58 || second > 0.58) continue
          update(cell + 2 * row + 1, cost + first + second + 0.32, splitImage, split)
        }
      }
    }
  }

  const matched = []
  function add(token, word, x0, x1) {
    if (widthError(token, x0, x1, word.line) <= 0.5) {
      const evidence = measureStroke(word.line, x0, x1)
      if (evidence) matched.push({ ...token, ...evidence, line: word.line.index })
    }
  }
  let i = tokens.length
  let j = visual.length
  while (i || j) {
    const cell = i * row + j
    const last = visual[j - 1]
    switch (moves[cell]) {
      case skipToken: i--; break
      case skipImage: j--; break
      case match:
        add(tokens[--i], visual[--j], last.x0, last.x1)
        break
      case joinImage:
        j -= 2
        add(tokens[--i], visual[j], visual[j].x0, last.x1)
        break
      case splitImage: {
        const [x1, x0] = last.splits[splits[cell]]
        add(tokens[--i], last, x0, last.x1)
        add(tokens[--i], last, last.x0, x1)
        j--
        break
      }
      default: return []
    }
  }
  return matched.length >= tokens.length * 0.62 ? matched.reverse() : []
}

function measureStroke(line, x0, x1) {
  const width = x1 - x0
  if (width < 3) return null
  let area = 0
  let perimeter = 0
  const previous = new Uint8Array(width)
  const weights = []
  for (let y = line.y0; y < line.y1; y++) {
    let left = 0
    let sum = 0
    for (let x = x0; x < x1; x++) {
      const value = Math.max(0, line.pixel(x, y) - 28)
      perimeter += Math.abs(value - left) + Math.abs(value - previous[x - x0])
      previous[x - x0] = left = value
      sum += value
    }
    perimeter += left
    weights.push(sum)
    area += sum
  }
  for (const value of previous) perimeter += value
  if (area < 4 * 255 || !perimeter) return null
  const height = inkHeight(weights, area, 0.035)
  if (height < 6) return null
  // The area-to-perimeter ratio estimates stroke width while accounting for letter size.
  const stroke = 2 * area / perimeter
  return { size: line.height, score: stroke / (line.height * 0.52 + height * 0.48), stroke }
}

function classifyWords(wordsByBlock) {
  const references = wordsByBlock.flat().filter(word => word.letters >= 3)
  if (references.length < 7) return wordsByBlock.map(() => [])
  const ordered = [...references].sort((a, b) => a.score - b.score)
  const quantile = (values, at) => values[Math.floor((values.length - 1) * at)]
  const pageNormal = quantile(ordered, 0.38).score
  const normalBySize = new Map()
  const sameText = new Map()
  for (const words of wordsByBlock) {
    for (const word of words) {
      if (!normalBySize.has(word.size)) {
        const peers = ordered.filter(peer => peer.size >= word.size * 0.80 && peer.size <= word.size * 1.22)
        normalBySize.set(word.size, peers.length >= 7 ? quantile(peers, 0.38).score : pageNormal)
      }
      word.weight = word.score / normalBySize.get(word.size)
      word.bold = word.letters >= 3 && word.weight >= 1.23
      if (!word.bold && word.key) {
        if (!sameText.has(word.key)) sameText.set(word.key, [])
        sameText.get(word.key).push(word)
      }
    }
  }

  return wordsByBlock.map(words => {
    const ranges = []
    for (let i = 0; i < words.length; i++) {
      const word = words[i]
      const before = words[i - 1]
      const after = words[i + 1]
      const boldBefore = before?.bold && before.i + 1 === word.i
      const boldAfter = after?.bold && word.i + 1 === after.i
      const bridged = boldBefore && boldAfter && word.weight >= 1.08
      const neighbor = boldBefore ? before : boldAfter ? after : null
      const outer = boldBefore ? after : before
      const shortConnector = word.letters <= 2 && neighbor && word.weight >= 1.35
      const softEdge = neighbor?.line === word.line && neighbor.weight >= 1.36 && outer?.line === word.line && !outer.bold &&
        word.weight >= Math.max(1.15, outer.weight * 1.10, 1 + (neighbor.weight - 1) * 0.28) &&
        !sameText.get(word.key)?.some(peer => peer !== word && peer.score >= word.score * 0.92 && peer.score <= word.score * 1.08)
      const supported = word.letters > 0 && (bridged || shortConnector || softEdge)
      if (!word.bold && !supported) continue
      const last = ranges[ranges.length - 1]
      if (last && before?.end === last[1] && before.i + 1 === word.i) last[1] = word.end
      else ranges.push([word.start, word.end])
    }
    return ranges
  })
}
