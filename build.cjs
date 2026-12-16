const { readFileSync, readdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const dist = join(__dirname, 'dist')
const files = readdirSync(dist)
if (files.length !== 1 || files[0] !== 'index.html') {
  throw Error('The offline build must contain one HTML file')
}
const html = readFileSync(join(dist, 'index.html'), 'utf8')
if (!html.includes("<html lang=\"es-PY\">") || !html.includes("connect-src 'none'")) {
  throw Error('The offline build is missing its language or content security policy')
}

const licenses = [
  'lucide/LICENSE',
  '@fontsource-variable/dm-sans/LICENSE',
  '@fontsource-variable/source-serif-4/LICENSE',
  'vue/LICENSE',
  'reka-ui/LICENSE',
  'class-variance-authority/LICENSE',
  'tailwind-merge/LICENSE.md',
  'tailwindcss/LICENSE',
  'tw-animate-css/LICENSE',
].map(file => readFileSync(join(__dirname, 'node_modules', file), 'utf8'))
writeFileSync(join(__dirname, 'Folio.html'), html + '\n<!-- ' + licenses.join('\n').replace(/--/g, '—') + ' -->\n')
