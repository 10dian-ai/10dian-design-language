#!/usr/bin/env node
// Checks the sample page, and through it feel.css and feel.js, in a headless browser. A model for checking a product
// the same way: press things, then look at what is on screen a few milliseconds later.
//   npm i -D playwright    (once)       node scripts/check-demo.mjs [--shots]     (--shots saves pictures to the current folder)
// Set CHROME to a browser binary to use that instead of Playwright's own; PLAYWRIGHT to its module path if it is installed elsewhere.
import { createServer } from 'node:http'
import { gunzipSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright')
const here = dirname(fileURLToPath(import.meta.url)), demo = pathToFileURL(join(here, '../assets/demo.html')).href
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--no-sandbox'] })
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 })
const page = await context.newPage()
const problems = []
page.on('console', message => { if (message.type() === 'error' && !/fonts\.g|ERR_|Failed to load resource/.test(message.text())) problems.push('console: ' + message.text().slice(0, 200)) })
page.on('pageerror', error => problems.push('pageerror: ' + String(error).slice(0, 300)))
await page.goto(demo); await page.waitForTimeout(600)
const note = (label, value) => console.log(label.padEnd(44), typeof value === 'string' ? value : JSON.stringify(value))
const expect = (condition, label) => { if (!condition) problems.push('FAILED: ' + label) }
const shots = process.argv.includes('--shots')

// ---- tokens ----
const tokens = await page.evaluate(() => { const css = (node, pseudo) => getComputedStyle(node, pseudo); return { glass: css(document.documentElement).getPropertyValue('--dl-glass').trim(), muted: css(document.querySelector('.hint')).color, sheet: css(document.querySelector('.dl-sheet')).backgroundColor, panel: css(document.querySelector('.dl-panel')).backgroundColor, dialogFilter: css(document.querySelector('#dlg')).backdropFilter, ambient: css(document.querySelector('.dl-ambient')).opacity, readout: document.querySelector('#readout').textContent } })
note('tokens', tokens)
expect(tokens.glass === '0.5' && /0\.85/.test(tokens.sheet) && /blur\(18px\)/.test(tokens.dialogFilter) && tokens.ambient === '0.7', 'glass tokens resolve')

// ---- a button answers where it was pressed; the others stay usable ----
const save = page.locator('[data-act]').first(), refresh = page.locator('[data-act]').nth(1)
await save.click(); await page.waitForTimeout(60)
const pressed = await save.getAttribute('data-dl-state'); await page.waitForTimeout(170)
const waiting = await save.getAttribute('data-dl-state'), others = await page.locator('[data-act]:disabled').count()
await refresh.click(); await page.waitForTimeout(60)
note('button', { at60ms: pressed, at230ms: waiting, othersDisabled: others, secondButton: await refresh.getAttribute('data-dl-state') })
expect(pressed === 'pending' && waiting === 'loading' && others === 0 && (await refresh.getAttribute('data-dl-state')) === 'pending', 'pressed button waits alone')
const done = await page.waitForFunction(() => document.querySelector('[data-act][data-dl-state=done]'), null, { timeout: 2500 }).then(() => true, () => false); expect(done, 'button shows done'); await page.waitForTimeout(1300)
expect((await save.getAttribute('data-dl-state')) === null, 'button returns to rest')
const failing = page.locator('[data-fail]'); await failing.click(); await page.waitForTimeout(900)
const bubble = await page.evaluate(() => { const b = document.querySelector('.dl-bubble'), a = document.querySelector('[data-fail]'); if (!b) return null; const r = b.getBoundingClientRect(), s = a.getBoundingClientRect(); return { gap: Math.round(r.top - s.bottom), state: a.dataset.dlState, text: b.textContent.slice(0, 16) } })
note('failure', bubble); expect(bubble && Math.abs(bubble.gap) < 20 && bubble.state === 'error', 'failure explains itself at the button')
if (shots) await page.screenshot({ path: join(process.cwd(), 'shot-buttons.png'), clip: { x: 0, y: 0, width: 1280, height: 560 } })
await page.waitForTimeout(4300); expect(await page.locator('.dl-bubble').count() === 0, 'bubble goes away')

// ---- everything that opens something grows out of itself and returns ----
const dialogState = () => page.evaluate(() => { const d = document.querySelector('#dlg'), r = d.getBoundingClientRect(); return { open: d.open, x: r.left, y: r.top, w: r.width, h: r.height, title: document.querySelector('#dlg-title').textContent } })
const apart = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h)
async function opens(name, selector, options, closeBy) {
  const handle = page.locator(selector).first()
  await handle.scrollIntoViewIfNeeded(); await page.waitForTimeout(150)
  const box = await handle.evaluate(node => { const r = node.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } })
  await handle.click(options)
  const early = await dialogState(); await page.waitForTimeout(900)
  const settled = await dialogState(), dimmed = await handle.evaluate(node => node.hasAttribute('data-dl-opened'))
  if (closeBy === 'esc') await page.keyboard.press('Escape'); else if (closeBy === 'x') await page.click('#dlg [data-dl-close]'); else await page.mouse.click(8, 8)
  await page.waitForTimeout(170); const leaving = await dialogState(); await page.waitForTimeout(450)
  const after = await dialogState(), restored = await handle.evaluate(node => !node.hasAttribute('data-dl-opened'))
  const from = box            // the surface starts as the whole pressed thing, however wide: a row narrows into its dialog
  const rest = { x: (1280 - settled.w) / 2, y: (900 - settled.h) / 2, w: settled.w, h: settled.h }
  const result = { grew: apart(early, from) < apart(early, rest), returned: apart(leaving, from) < apart(settled, from) - 5, dimmed, closed: !after.open, restored }
  note(`${name} (${closeBy})`, { title: settled.title, ...result })
  expect(Object.values(result).every(Boolean), `${name} ${closeBy}`)
}
for (const [name, selector, options] of [['card', '#sec-cards .dl-lift', {}], ['row', '#sec-cards .dl-row', { position: { x: 60, y: 20 } }], ['button', '#sec-open [data-dl-opens]', {}], ['small button', '#sec-open .dl-small', {}], ['list row', '#ops .line', { position: { x: 200, y: 20 } }]])
  for (const closeBy of ['esc', 'x', 'veil']) await opens(name, selector, options, closeBy)
// interrupted: closing 120 ms into the opening turns round from where it is
await page.locator('#sec-open .dl-primary').click(); await page.waitForTimeout(120); await page.keyboard.press('Escape'); await page.waitForTimeout(500)
expect(!(await dialogState()).open, 'an opening can be interrupted')
// keyboard
await page.locator('#sec-cards .dl-lift').nth(1).focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(700)
expect((await dialogState()).open, 'Enter opens a focused card'); await page.keyboard.press('Escape'); await page.waitForTimeout(500)

// ---- the light: a spot that only moves; the card rests without a transform ----
const cards = await page.locator('#sec-cards .cards').evaluate(node => { const r = node.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width } })
await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(200)
const top = await page.locator('#sec-cards .cards').evaluate(node => node.getBoundingClientRect().top)
await page.mouse.move(cards.x + 120, top + 60); await page.waitForTimeout(250)
const lit = await page.evaluate(() => { const [a, b] = document.querySelectorAll('#sec-cards .dl-lift'); return { spot: a.querySelector(':scope > .dl-glow > i')?.style.transform ?? '', lean: a.style.transform, lit: a.classList.contains('dl-lit'), tracking: a.classList.contains('dl-tracking'), neighbour: b.classList.contains('dl-near') && !!b.querySelector(':scope > .dl-edge > i')?.style.transform, variables: a.getAttribute('style')?.includes('--dl-') ?? false } })
if (shots) await page.screenshot({ path: join(process.cwd(), 'shot-cards.png'), clip: { x: 60, y: Math.max(0, top - 90), width: 1160, height: 330 } })
await page.mouse.move(5, 5); await page.waitForTimeout(900)
const rest = await page.evaluate(() => { const a = document.querySelector('#sec-cards .dl-lift'); return { transform: getComputedStyle(a).transform, scale: getComputedStyle(a).scale, near: a.classList.contains('dl-near'), glow: getComputedStyle(a.querySelector(':scope > .dl-glow')).opacity } })
note('light', { ...lit, rest }); expect(lit.spot.includes('translate') && lit.lean.includes('rotateX') && lit.lit && lit.tracking && lit.neighbour && !lit.variables && rest.transform === 'none' && !rest.near && rest.glow === '0', 'pointer light')
const frames = () => page.evaluate(() => new Promise(resolve => { const gaps = []; let last = performance.now(); const started = last; (function tick(now) { gaps.push(now - last); last = now; now - started < 1400 ? requestAnimationFrame(tick) : resolve(gaps.slice(2).sort((a, b) => a - b)) })(last) }))
const pace = gaps => ({ frames: gaps.length, p50: +gaps[Math.floor(gaps.length / 2)].toFixed(1), p95: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1), max: +gaps.at(-1).toFixed(1) })
const sweeping = frames(); for (let i = 0; i <= 60; i++) { await page.mouse.move(cards.x + 20 + (cards.w - 40) * (i / 60), top + 40 + 50 * Math.sin(i / 6)); await page.waitForTimeout(16) }
note('frames while sweeping the cards', pace(await sweeping)); await page.mouse.move(5, 5)
const opening = frames(); await page.locator('#sec-cards .dl-lift').first().click(); await page.waitForTimeout(700); await page.keyboard.press('Escape')
note('frames while a card opens and closes', pace(await opening)); await page.waitForTimeout(500)

// ---- table rows: one spot laid over the row under the pointer ----
await page.locator('#sec-table tbody tr').nth(1).scrollIntoViewIfNeeded(); await page.waitForTimeout(200)
const cell = await page.locator('#sec-table tbody tr').nth(1).locator('td').first().boundingBox()
await page.mouse.move(cell.x + 40, cell.y + cell.height / 2); await page.waitForTimeout(200)
const table = await page.evaluate(() => { const rows = document.querySelectorAll('#sec-table tbody tr'), spot = document.querySelector('.dl-row-glow'), r = rows[1].getBoundingClientRect(), s = spot?.getBoundingClientRect(); return { on: !!spot?.classList.contains('dl-on'), over: !!s && Math.abs(s.top - r.top) < 1 && Math.abs(s.height - r.height) < 1, moving: spot?.firstElementChild?.style.transform ?? '' } })
if (shots) await page.screenshot({ path: join(process.cwd(), 'shot-table.png'), clip: { x: 100, y: Math.max(0, cell.y - 110), width: 1080, height: 300 } })
await page.mouse.move(5, 5); await page.waitForTimeout(150)
note('table row', table); expect(table.on && table.over && table.moving.includes('translate') && !(await page.evaluate(() => document.querySelector('.dl-row-glow.dl-on'))), 'table rows are lit by a spot laid over them')

// ---- lists: the change is on screen at once ----
const names = () => page.locator('#ops .line strong').allTextContents()
const before = await names(); await page.locator('#ops .line').first().locator('[data-op=down]').click(); await page.waitForTimeout(30)
const moved = await names(); note('reorder at 30 ms', moved.slice(0, 2)); expect(moved[0] === before[1] && moved[1] === before[0], 'reorder shows at once')
await page.locator('#ops .line').first().locator('.dl-switch').click(); await page.waitForTimeout(30)
expect((await page.locator('#ops .line').first().locator('.dl-switch').getAttribute('aria-checked')) === 'false', 'switch shows at once')
const count = await page.locator('#ops .line').count(); await page.locator('#ops .line').nth(2).locator('[data-op=trash]').click(); await page.waitForTimeout(600)
expect(await page.locator('#ops .line').count() === count - 1 && await page.locator('.dl-toast').count() === 1, 'remove folds the row away and offers undo')
await page.locator('.dl-toast button').click(); await page.waitForTimeout(500); expect(await page.locator('#ops .line').count() === count, 'undo brings it back')

// ---- dropping: the row is there before the upload has finished ----
await page.locator('[data-sample="2706"]').scrollIntoViewIfNeeded(); await page.locator('[data-sample="2706"]').click(); await page.waitForTimeout(60)
const early = { rows: await page.locator('#lib .line').count(), pct: await page.locator('#lib .pct').first().textContent() }
await page.waitForTimeout(1500); const ring = await page.locator('#lib .dl-ring').first().getAttribute('data-dl-state')
note('drop', { at60ms: early, ring }); expect(early.rows === 1 && ring === 'done', 'row appears at once, then completes')
await page.evaluate(() => document.querySelector('#drop').classList.add('dl-over')); await page.waitForTimeout(700)
if (shots) await page.screenshot({ path: join(process.cwd(), 'shot-drop.png') }); await page.evaluate(() => document.querySelector('#drop').classList.remove('dl-over'))

// ---- levels and the glass knob ----
const set = (id, value) => page.evaluate(([id, value]) => { const input = document.querySelector('#' + id); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })) }, [id, value])
await set('glass', 0); await page.waitForTimeout(80)
const solid = await page.evaluate(() => ({ sheet: getComputedStyle(document.querySelector('.dl-sheet')).backgroundColor, dialog: getComputedStyle(document.querySelector('#dlg')).backgroundColor, ambient: getComputedStyle(document.querySelector('.dl-ambient')).opacity }))
note('glass 0', solid); expect(solid.sheet === 'rgb(252, 251, 254)' && solid.dialog === 'rgb(255, 255, 255)' && solid.ambient === '0', 'glass 0 is solid paper')
await set('glass', 50)
await page.locator('.seg [data-value=lite]').click(); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(200)
await page.mouse.move(cards.x + 120, top + 60); await page.waitForTimeout(250)
const lite = await page.evaluate(() => { const a = document.querySelector('#sec-cards .dl-lift'), glow = a.querySelector(':scope > .dl-glow'); return { lit: a.classList.contains('dl-lit'), scale: getComputedStyle(a).scale, glow: glow ? getComputedStyle(glow).display : 'none' } })
await page.locator('#sec-cards .dl-lift').first().click(); const instant = await dialogState()
note('lite', { ...lite, dialogWidthAtOnce: Math.round(instant.w) }); expect(!lite.lit && lite.glow === 'none' && Math.round(instant.w) === 540, 'lite: nothing travels')
await page.keyboard.press('Escape'); await page.waitForTimeout(40)
const fading = await page.evaluate(() => { const d = document.querySelector('#dlg'); return d.open && d.getAnimations().length > 0 && !d.style.transform })
await page.waitForTimeout(260); expect(fading && !(await dialogState()).open, 'lite: fades out where it is, then is closed (nothing pops, nothing travels)')
await page.locator('.seg [data-value=rich]').click()

// ---- upload(): real progress, gzip on the way up ----
const received = {}
const server = createServer((request, response) => { const chunks = []; request.on('data', chunk => chunks.push(chunk)); request.on('end', () => { const body = Buffer.concat(chunks); received[request.url] = { encoding: request.headers['content-encoding'] || 'none', type: request.headers['content-type'], bytes: body.length, text: (request.headers['content-encoding'] === 'gzip' ? gunzipSync(body) : body).toString('utf8') }; response.writeHead(request.url === '/fail' ? 500 : 200, { 'access-control-allow-origin': '*', 'content-type': 'application/json' }); response.end('{"ok":true}') }) })
server.on('request', () => {}); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const helper = await context.newPage(); await helper.goto(`http://127.0.0.1:${port}/`)
await helper.addScriptTag({ type: 'module', content: (await import('node:fs')).readFileSync(join(here, '../assets/feel.js'), 'utf8') + '\nwindow.__upload = upload' })
const sent = await helper.evaluate(async port => { const body = { name: '示例', text: '请始终以细腻、连贯的中文叙述推进剧情。'.repeat(4000) }; const marks = []; const request = await window.__upload(`http://127.0.0.1:${port}/ok`, body, { onProgress: part => marks.push(part) }); let failed = null; try { await window.__upload(`http://127.0.0.1:${port}/fail`, 'x', { gzip: false }) } catch (error) { failed = error.status } return { status: request.status, raw: JSON.stringify(body).length, last: marks.at(-1), failed } }, port)
const up = received['/ok'], plain = received['/fail']
note('upload', { ...sent, onTheWire: up.bytes, encoding: up.encoding, type: up.type, intact: JSON.parse(up.text).name === '示例', withoutGzip: plain.encoding })
expect(sent.status === 200 && sent.last === 1 && sent.failed === 500 && up.encoding === 'gzip' && up.bytes < sent.raw / 2 && JSON.parse(up.text).name === '示例' && plain.text === 'x' && plain.encoding === 'none', 'upload: gzip on the way up, progress, rejects with the status')
await helper.close(); server.close()

// ---- narrow screens ----
for (const width of [390, 620]) { const narrow = await browser.newContext({ viewport: { width, height: 800 } }); const p = await narrow.newPage(); p.on('pageerror', error => problems.push(width + ' pageerror: ' + String(error).slice(0, 200))); await p.goto(demo); await p.waitForTimeout(400); const fits = await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth); await p.locator('#sec-cards .dl-lift').first().click(); await p.waitForTimeout(800); const box = await p.evaluate(() => { const r = document.querySelector('#dlg').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth } }); note('width ' + width, { fits, dialog: box }); expect(fits && box.left >= 0 && box.right <= box.vw, 'fits at ' + width); await narrow.close() }

if (shots) { await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300); await page.screenshot({ path: join(process.cwd(), 'shot-top.png') }); await page.locator('#sec-cards .dl-lift').first().click(); await page.waitForTimeout(900); await page.screenshot({ path: join(process.cwd(), 'shot-dialog.png') }); await page.keyboard.press('Escape'); await page.waitForTimeout(400); await page.screenshot({ path: join(process.cwd(), 'shot-full.png'), fullPage: true }) }
console.log('PROBLEMS:', problems.length ? problems : 'none')
await browser.close()
process.exit(problems.length ? 1 : 0)
