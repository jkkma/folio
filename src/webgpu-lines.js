// PP-OCRv5 DB postprocessing. Find connected text regions in the probability
// map, then expand the shrunken regions before sampling the original image.
export function textBoxes(scores, width, height, page) {
  const sx = page.width / width, sy = page.height / height
  const queue = new Int32Array(scores.length)
  const boxes = []
  for (let start = 0; start < scores.length; start++) {
    if (!(scores[start] > 0.3)) continue
    let sum = scores[start], size = 1
    queue[0] = start
    scores[start] = 0
    let xSum = 0, ySum = 0, xxSum = 0, xySum = 0
    for (let n = 0; n < size; n++) {
      const index = queue[n], x = index % width, y = Math.floor(index / width)
      xSum += x
      ySum += y
      xxSum += x * x
      xySum += x * y
      for (let j = Math.max(y - 1, 0); j <= Math.min(y + 1, height - 1); j++) {
        for (let i = Math.max(x - 1, 0); i <= Math.min(x + 1, width - 1); i++) {
          const next = j * width + i
          if (scores[next] > 0.3) {
            queue[size++] = next
            sum += scores[next]
            scores[next] = 0
          }
        }
      }
    }
    if (size < 10 || sum / size < 0.6) continue
    // Estimate each line's baseline for slightly tilted photos.
    const slope = (size * xySum - xSum * ySum) / (size * xxSum - xSum ** 2)
    const angle = Math.abs(slope) < 0.4 ? Math.atan(slope * sy / sx) : 0
    const c = Math.cos(angle), s = Math.sin(angle)
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
    for (let n = 0; n < size; n++) {
      const x = (queue[n] % width + 0.5) * sx
      const y = (Math.floor(queue[n] / width) + 0.5) * sy
      const u = x * c + y * s, v = y * c - x * s
      left = Math.min(left, u)
      right = Math.max(right, u)
      top = Math.min(top, v)
      bottom = Math.max(bottom, v)
    }
    const w = right - left + sx, h = bottom - top + sy
    if (w < 3 * sx || h < 3 * sy) continue
    const pad = 1.5 * w * h / (2 * (w + h))
    const cx = ((left + right) * c - (top + bottom) * s) / 2
    const cy = ((left + right) * s + (top + bottom) * c) / 2
    const dx = (w / 2 + pad) * c + (h / 2 + pad) * Math.abs(s)
    const dy = (w / 2 + pad) * Math.abs(s) + (h / 2 + pad) * c
    const bbox = [
      Math.max(0, Math.floor(cx - dx)), Math.max(0, Math.floor(cy - dy)),
      Math.min(page.width, Math.ceil(cx + dx)), Math.min(page.height, Math.ceil(cy + dy)),
    ]
    boxes.push({ cx, cy, angle, width: w + 2 * pad, height: h + 2 * pad, bbox })
    if (boxes.length >= 1000) break
  }
  return boxes
}

// CTC merges repeated predictions except when separated by a blank (class 0).
export function decodeLine(data, alphabet) {
  let last = 0, confidence = 0, count = 0, text = ''
  for (let offset = 0; offset < data.length; offset += alphabet.length) {
    let best = 0
    for (let i = 1; i < alphabet.length; i++) {
      if (data[offset + i] > data[offset + best]) best = i
    }
    if (best && best !== last) {
      text += alphabet[best]
      confidence += data[offset + best]
      count++
    }
    last = best
  }
  return count && confidence / count >= 0.5 ? text.trim() : ''
}

// Preserve invoice columns as tab-separated cells for the existing parser.
export function lineBlocks(boxes) {
  // Align centers to the median baseline before grouping tilted invoice rows.
  const angles = boxes.filter(b => b.width > 3 * b.height).map(b => b.angle).sort((a, b) => a - b)
  const slope = Math.tan(angles[Math.floor(angles.length / 2)] ?? 0)
  const y = box => box.cy - slope * box.cx
  const rows = []
  for (const box of boxes.filter(b => b.text).sort((a, b) => y(a) - y(b))) {
    const row = rows.at(-1)
    if (row && y(box) - y(row[0]) < 0.45 * Math.min(box.height, row[0].height)) row.push(box)
    else rows.push([box])
  }
  return rows.map(row => {
    row.sort((a, b) => a.cx - b.cx)
    const bbox = [...row[0].bbox]
    let text = row[0].text
    for (const box of row.slice(1)) {
      const [x0, y0, x1, y1] = box.bbox
      text += (x0 - bbox[2] > box.height * 0.6 ? '\t' : ' ') + box.text
      bbox[0] = Math.min(bbox[0], x0)
      bbox[1] = Math.min(bbox[1], y0)
      bbox[2] = Math.max(bbox[2], x1)
      bbox[3] = Math.max(bbox[3], y1)
    }
    return { text, bbox }
  })
}
