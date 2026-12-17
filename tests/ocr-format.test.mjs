import { test } from 'node:test'
import assert from 'node:assert/strict'
import { markBlock, formatOcrPages } from '../src/ocr-format.js'

test('marks precise UTF-16 ranges and preserves punctuation and page breaks', () => {
  const pages = [{ blocks: [{ text: 'Texto normal, especial y común.' }, { text: 'Segunda línea.' }] }, { blocks: [{ text: 'Otra página.' }] }]
  const result = formatOcrPages(pages, [[[[14, 22]]], [[[0, 4]]]])
  assert.equal(result, 'Texto normal, **especial** y común.\nSegunda línea.\n\n**Otra** página.')
  assert.equal(result.replaceAll('**', ''), formatOcrPages(pages))
})
test('merges adjacent ranges and ignores invalid or conflicting markers', () => {
  assert.equal(markBlock('abcd ef', [[0, 2], [2, 4], [99, 100], [-1, 1]]), '**abcd** ef')
  assert.equal(markBlock('**ya** existe', [[2, 4]]), '**ya** existe')
  assert.equal(markBlock('a*b', [[2, 3]]), 'a*b')
})
