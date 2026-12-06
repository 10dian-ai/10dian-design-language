#!/usr/bin/env node
// Times what a person feels: from a press to the result on screen, in a real browser, on a slowed-down network.
// For every step it reports
//   - the wait: milliseconds from the press until the "done" condition first holds
//   - the answer: whether the pressed element itself had changed 100 ms after the press, and how many controls on the
//     page were disabled at that moment (a jump means one lock for the whole page)
//   - the requests made meanwhile, with their sizes and times
// Usage: npm i -D playwright (once), then   node measure.mjs scenario.json [--out result.json]
// The scenario format is shown in measure.example.json. Run it before a change and again after it.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const file = process.argv[2]
if (!file) { console.error('usage: node measure.mjs scenario.json [--out result.json]'); process.exit(2) }
const scenario = JSON.parse(readFileSync(file, 'utf8')), folder = dirname(resolve(file))
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright')
const NETWORKS = { local: null, rtt120: { latency: 120, up: 10, down: 50 }, rtt200: { latency: 200, up: 3, down: 20 }, ...(scenario.networks || {}) }
const address = path => /^[a-z]+:/i.test(path) ? path : path.startsWith('./') || path.startsWith('../') ? pathToFileURL(resolve(folder, path)).href : (scenario.base || '') + path

const browser = await chromium.launch({ headless: true, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--no-sandbox'] })
const context = await browser.newContext({ viewport: scenario.viewport || { width: 1440, height: 900 }, ...(scenario.storageState ? { storageState: resolve(folder, scenario.storageState) } : {}) })
const page = await context.newPage(), cdp = await context.newCDPSession(page)
await cdp.send('Network.enable')
const network = name => { const link = NETWORKS[name]; return cdp.send('Network.emulateNetworkConditions', link ? { offline: false, latency: link.latency, uploadThroughput: link.up * 1e6 / 8, downloadThroughput: link.down * 1e6 / 8 } : { offline: false, latency: 0, uploadThroughput: -1, downloadThroughput: -1 }) }

let requests = []
const watched = new RegExp(scenario.requests || '^/api/')
page.on('requestfinished', async request => {
  const url = new URL(request.url()); if (!watched.test(url.pathname)) return
  const sizes = await request.sizes().catch(() => null), timing = request.timing()
  requests.push({ method: request.method(), path: url.pathname, requestKB: sizes ? +(sizes.requestBodySize / 1024).toFixed(1) : null, responseKB: sizes ? +(sizes.responseBodySize / 1024).toFixed(1) : null, firstByteMs: Math.round(timing.responseStart), ms: Math.round(timing.responseEnd) })
})

// A stopwatch inside the page: the moment of the last press, what the pressed element looked like, and the first moment
// each watched condition holds.
await page.addInitScript(() => {
  const look = node => { if (!(node instanceof Element)) return ''; const style = getComputedStyle(node); return [node.outerHTML.length, node.className, node.getAttribute('aria-busy'), node.disabled, style.transform, style.scale, style.opacity, style.backgroundColor, style.boxShadow, node.getAnimations({ subtree: true }).length].join('|') }
  const disabled = () => document.querySelectorAll('button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled=true]').length
  window.__feel = { marks: {}, look, disabled }
  document.addEventListener('pointerdown', event => {
    const control = event.target.closest('button, a, [role=button], [role=switch], label, summary, input') || event.target
    window.__feel.before = { look: look(control), disabled: disabled() }
    window.__feel.marks = { press: performance.now() }
    setTimeout(() => { window.__feel.after = { changed: look(control) !== window.__feel.before.look, disabled: disabled() } }, 100)
  }, true)
  window.__feel.watch = (name, source) => {
    const test = new Function('return (' + source + ')()')
    const check = () => { if (window.__feel.marks[name] === undefined && window.__feel.marks.press !== undefined && test()) { window.__feel.marks[name] = performance.now(); observer.disconnect() } }
    const observer = new MutationObserver(check)
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
  }
})

const results = []
for (const step of scenario.steps) {
  await network('local')
  if (step.goto) { await page.goto(address(step.goto)); if (step.ready) await page.waitForSelector(step.ready); await page.waitForTimeout(step.settle ?? 500) }
  for (const selector of step.before || []) { await page.click(selector); await page.waitForTimeout(300) }
  await network(step.network || scenario.network || 'rtt120')
  requests = []
  await page.evaluate(source => { window.__feel.marks = {}; window.__feel.after = null; window.__feel.watch('done', source) }, step.done)
  await page.click(step.press, step.position ? { position: step.position } : {})
  await page.waitForFunction(() => window.__feel.marks.done !== undefined, null, { timeout: step.timeout ?? 60000 })
  await page.waitForTimeout(400)
  const { marks, before, after } = await page.evaluate(() => ({ marks: window.__feel.marks, before: window.__feel.before, after: window.__feel.after }))
  const row = { name: step.name, network: step.network || scenario.network || 'rtt120', waitMs: Math.round(marks.done - marks.press), answeredWithin100ms: !!after?.changed, controlsDisabledAt100ms: after ? after.disabled - before.disabled : null, requests }
  results.push(row)
  console.log(`${row.name}\n  等待 ${row.waitMs} ms（${row.network}）；被点的元素 100 ms 内${row.answeredWithin100ms ? '有' : '没有'}变化；同时被禁用的控件多了 ${row.controlsDisabledAt100ms} 个\n  ${requests.map(item => `${item.method} ${item.path} ${item.ms} ms${item.requestKB ? `，上行 ${item.requestKB} KB` : ''}${item.responseKB ? `，下行 ${item.responseKB} KB` : ''}`).join('\n  ') || '没有请求'}`)
}
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null
if (out) writeFileSync(out, JSON.stringify({ measuredAt: new Date().toISOString(), results }, null, 2))
await browser.close()
