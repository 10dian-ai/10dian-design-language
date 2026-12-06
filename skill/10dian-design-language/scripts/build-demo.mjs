#!/usr/bin/env node
// Builds assets/demo.html: the sample page (assets/demo.template.html) with tokens.css, feel.css and feel.js inlined, so
// that it opens straight from disk (browsers do not load ES modules from file:// URLs). Run it after changing any of them.
//   node scripts/build-demo.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const assets = join(dirname(fileURLToPath(import.meta.url)), '../assets')
let page = readFileSync(join(assets, 'demo.template.html'), 'utf8')
for (const name of ['tokens.css', 'feel.css', 'feel.js']) {
  const marker = `/*@${name}*/`
  if (!page.includes(marker)) throw new Error('marker missing: ' + marker)
  page = page.replace(marker, () => readFileSync(join(assets, name), 'utf8').trimEnd())
}
writeFileSync(join(assets, 'demo.html'), page)
console.log('demo.html', (Buffer.byteLength(page) / 1024).toFixed(1) + ' KB')
