// OCR text is left unchanged; formatting is represented only by optional delimiters.
export function markBlock(text, spans) {
  if (typeof text !== 'string' || !Array.isArray(spans) || text.includes('**')) return typeof text === 'string' ? text : ''
  const ranges = spans.filter(span => Array.isArray(span) && span.length === 2 && span.every(Number.isInteger) && span[0] >= 0 && span[1] > span[0] && span[1] <= text.length && !text.slice(span[0], span[1]).includes('*') && text[span[0]-1] !== '*' && text[span[1]] !== '*')
    .sort((a, b) => a[0] - b[0])
  const merged = []
  for (const [start, end] of ranges) {
    const previous = merged.at(-1)
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end)
    else merged.push([start, end])
  }
  let result = '', cursor = 0
  for (const [start, end] of merged) {
    result += text.slice(cursor, start) + '**' + text.slice(start, end) + '**'
    cursor = end
  }
  return result + text.slice(cursor)
}
export function formatOcrPages(pages, detections = []) {
  return pages.map((page, pi) => page.blocks.map((block, bi) => markBlock(block.text, detections[pi]?.[bi])).join('\n')).join('\n\n').trim()
}
