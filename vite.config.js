import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import lucide from 'lucide'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const csp = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'"
const fontNames = ['dm-sans', 'source-serif-4']

function folioAssets() {
  return {
    name: 'folio-assets',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/src/style.css')) return
      for (const font of fontNames) {
        const asset = new URL(`./node_modules/@fontsource-variable/${font}/files/${font}-latin-wght-normal.woff2`, import.meta.url)
        code = code.replace(`@${font}@`, readFileSync(asset).toString('base64'))
      }
      return code
    },
    transformIndexHtml(html, { server }) {
      const names = read('./src/icons.txt').trim().split(/\s+/)
      const icons = names.map(name => {
        if (!lucide[name]) throw Error(`Unknown Lucide icon ${name}`)
        const svg = lucide[name].map(([tag, attrs]) =>
          `<${tag} ${Object.entries(attrs).map(([key, value]) => `${key}="${value}"`).join(' ')}/>`
        ).join('')
        return `<symbol id="ic-${name}" viewBox="0 0 24 24">${svg}</symbol>`
      }).join('')
      return html
        .replace('<!--icons-->', () => icons)
        .replace('<!--offline-csp-->', server ? '' : `<meta http-equiv="Content-Security-Policy" content="${csp}">`)
    },
  }
}

export default defineConfig({
  plugins: [folioAssets(), vue(), tailwindcss(), viteSingleFile({ removeViteModuleLoader: true })],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
})
