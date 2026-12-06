/* 10dian design language: the moving parts. An ES module with no dependencies; needs tokens.css and feel.css.
   Every function does the right thing by itself when motion is reduced or the level is "lite": things still open,
   close, appear and disappear, they just do not travel.
   Client only: import it from code that runs in the browser. */

const media = query => typeof matchMedia === 'function' ? matchMedia(query) : { matches: false }
const reduce = media('(prefers-reduced-motion: reduce)')
const finePointer = media('(hover: hover) and (pointer: fine)')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
// A duration token in milliseconds. A build may rewrite `260ms` as `.26s`, so the unit is read, not assumed.
const cssNumber = (name, fallback) => {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim(), value = parseFloat(raw)
  return !Number.isFinite(value) ? fallback : /ms$/i.test(raw) ? value : /s$/i.test(raw) ? value * 1000 : value
}

/** Runtime settings. level: 'lite' | 'standard' | 'rich'. tilt: degrees a card leans towards the pointer (0 to 10). */
export const feel = {
  get level() { return document.documentElement.dataset.dlLevel || 'rich' },
  set level(value) { document.documentElement.dataset.dlLevel = value; writeSpring() },
  tilt: 5,
  /** Stretches every duration, like --dl-k in CSS. Set both through slow(). */
  k: 1,
}
/** Slow everything down to study it: slow(2.5), slow(6); slow(1) is normal speed. */
export function slow(factor = 1) { feel.k = factor; document.documentElement.style.setProperty('--dl-k', factor) }
/** True when nothing should travel: the person asked for reduced motion, or the level is "lite". */
export const still = () => reduce.matches || feel.level === 'lite'

/* ---------- Springs ---------- */
/** A spring given as (duration in seconds, bounce 0..0.4), as a CSS linear() easing plus the time it takes to settle. */
export function springCurve(duration = 0.42, bounce = 0.18, points = 28) {
  const zeta = 1 - bounce, w0 = (2 * Math.PI) / duration, wd = w0 * Math.sqrt(Math.max(0, 1 - zeta * zeta))
  const at = t => zeta >= 1 ? 1 - Math.exp(-w0 * t) * (1 + w0 * t) : 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t))
  let settle = duration
  for (let t = 0; t < 4; t += 0.002) if (Math.abs(at(t) - 1) > 0.001) settle = t + 0.002
  const stops = Array.from({ length: points + 1 }, (_, i) => i === points ? 1 : +at(settle * i / points).toFixed(4))
  return { ms: Math.round(settle * 1000), easing: 'linear(' + stops.join(', ') + ')' }
}
const canLinear = () => typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', 'linear(0, 1)')
let soft = springCurve(0.42, 0.18), flat = springCurve(0.42, 0), custom = false
/** Once the bounce has been changed from code, CSS follows through --dl-spring / --dl-spring-t (no overshoot at "standard"). */
function writeSpring() {
  if (!custom || !canLinear()) return
  const curve = feel.level === 'standard' ? flat : soft
  document.documentElement.style.setProperty('--dl-spring', curve.easing); document.documentElement.style.setProperty('--dl-spring-t', curve.ms + 'ms')
}
/** Change how bouncy the main spring is (0 to about 0.35; the default is 0.18). */
export function setBounce(bounce = 0.18, duration = 0.42) {
  soft = springCurve(duration, bounce); flat = springCurve(duration, 0); custom = true
  writeSpring()
  return soft
}
/** The spring to use for a movement right now: no overshoot at the "standard" level. */
export function spring() {
  const curve = feel.level === 'standard' ? flat : soft
  return { duration: curve.ms * feel.k, easing: canLinear() ? curve.easing : feel.level === 'standard' ? 'cubic-bezier(.22, 1, .36, 1)' : 'cubic-bezier(.34, 1.36, .64, 1)' }
}

/* ---------- Where the last press landed ---------- */
let press = { x: null, y: null, target: null }, tracking = false
/** Remember where each press lands, so that whatever it opens can grow out of that spot. Installed on first use. */
export function trackPress() {
  if (tracking || typeof addEventListener !== 'function') return
  tracking = true
  addEventListener('pointerdown', event => { press = { x: event.clientX, y: event.clientY, target: event.target } }, true)
  addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') press = { x: null, y: null, target: document.activeElement } }, true)
}
/** The control a press belongs to: the button, link or [data-dl-opens] element around whatever was actually hit. */
export function originOf(target = press.target) {
  return target instanceof Element ? target.closest('[data-dl-opens], button, a, summary, label, [role=button], [role=menuitem], [role=tab]') || target : null
}

/* ---------- Opening out of the pressed element, and going back into it ---------- */
const morphs = new WeakMap()
/** One axis of the place to grow from. A trigger larger than the box contributes only the part that was pressed, so nothing has to shrink. */
function span(start, size, restSize, point) {
  if (size <= restSize) return [start, size]
  const middle = Math.min(start + size - restSize / 2, Math.max(start + restSize / 2, point ?? start + size / 2))
  return [middle - restSize / 2, restSize]
}
/** The transform that lays a box (resting at `rest`) over the element it came from. Origin is the top left corner. */
function towards(rest, state) {
  const node = state.source, rect = node && node.isConnected ? node.getBoundingClientRect() : null
  if (!rect || (!rect.width && !rect.height)) return `translate(${rest.width * 0.05}px, ${rest.height * 0.05}px) scale(.9)`
  const [left, width] = span(rect.left, rect.width, rest.width, state.x), [top, height] = span(rect.top, rect.height, rest.height, state.y)
  return `translate(${left - rest.left}px, ${top - rest.top}px) scale(${Math.max(width / rest.width, 0.04)}, ${Math.max(height / rest.height, 0.04)})`
}
/**
 * Open a <dialog> (or any element with show/showModal/close) so that it grows out of what was pressed.
 * trigger: the element it comes from; by default the control that was last pressed.
 * options.content: the element inside whose contents fade in once the box has taken shape (default: first child).
 * options.modal: showModal() rather than show() (default true).
 */
export function openFrom(dialog, trigger = originOf(), { content = dialog.firstElementChild, modal = true } = {}) {
  trackPress()
  const previous = morphs.get(dialog)
  previous?.motion?.cancel(); previous?.source?.removeAttribute('data-dl-opened')
  const state = { source: trigger instanceof Element ? trigger : null, x: press.x, y: press.y, content, motion: null, closing: null }
  morphs.set(dialog, state)
  dialog.classList.remove('dl-closing')
  if (!dialog.open) modal && dialog.showModal ? dialog.showModal() : dialog.show ? dialog.show() : dialog.setAttribute('open', '')
  if (still()) return
  state.source?.setAttribute('data-dl-opened', '')
  const rest = dialog.getBoundingClientRect(), timing = spring()
  dialog.style.transformOrigin = '0 0'
  state.motion = dialog.animate([{ transform: towards(rest, state), opacity: 0.6 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1 }], timing)
  content?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.2 }, { opacity: 1, offset: 0.6 }, { opacity: 1 }], { duration: timing.duration, easing: 'linear' })
}
/**
 * Close what openFrom() opened: it shrinks back into where it came from. Safe to call while it is still opening; it turns
 * round from wherever it is. Resolves once it is closed.
 */
export function closeTo(dialog, returnValue) {
  let state = morphs.get(dialog)
  if (!state) morphs.set(dialog, state = { source: null })
  if (!(dialog.open ?? dialog.hasAttribute('open'))) return Promise.resolve()
  if (state.closing) return state.closing
  const finish = () => {
    state.motion?.cancel(); state.motion = null; state.closing = null
    dialog.classList.remove('dl-closing'); dialog.close ? dialog.close(returnValue) : dialog.removeAttribute('open')
    state.source?.removeAttribute('data-dl-opened')
  }
  if (still()) { finish(); return Promise.resolve() }
  const style = getComputedStyle(dialog), from = { transform: style.transform, opacity: style.opacity }
  state.motion?.cancel()                          // now the box is measured where it rests, not where the opening had got to
  const rest = dialog.getBoundingClientRect(), duration = cssNumber('--dl-exit-t', 260) * feel.k
  dialog.style.transformOrigin = '0 0'; dialog.classList.add('dl-closing')
  const motion = state.motion = dialog.animate([from, { opacity: 1, offset: 0.55 }, { transform: towards(rest, state), opacity: 0 }], { duration, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' })
  const content = state.content
  content?.animate([{ opacity: getComputedStyle(content).opacity }, { opacity: 0, offset: 0.4 }, { opacity: 0 }], { duration, easing: 'linear', fill: 'forwards' }).finished.then(animation => animation.cancel(), () => {})
  state.closing = motion.finished.then(() => { if (state.motion === motion) finish() }, () => {})
  return state.closing
}
/** Wire the usual ways out of a dialog to closeTo(): Esc, a press on the veil, and any [data-dl-close] inside it. */
export function bindDialog(dialog) {
  dialog.addEventListener('cancel', event => { event.preventDefault(); closeTo(dialog) })
  dialog.addEventListener('click', event => { if (event.target === dialog || event.target.closest('[data-dl-close]')) closeTo(dialog) })
  return dialog
}

/* ---------- Light that follows the pointer ---------- */
/**
 * One listener for the whole page. Each frame it writes the pointer's position into the card or row under it as
 * --dl-mx / --dl-my; the light itself is drawn by CSS. Returns a function that removes it again.
 * card: lit, lifted and tilted. row: lit only. group: cards in one group light each other's edges.
 * skip: anything matching this, or inside it, is left alone.
 */
export function pointerLight({ card = '.dl-lift', row = '.dl-row', group = '.dl-light-group', skip = '[data-dl-still]' } = {}) {
  let generation = 0, lit = null, litGroup = null, queued = 0, pointer = null
  const boxes = new WeakMap(), targets = `${card}, ${row}`
  const boxOf = node => { let entry = boxes.get(node); if (!entry || entry.generation !== generation) { entry = { generation, rect: node.getBoundingClientRect() }; boxes.set(node, entry) } return entry.rect }
  const stale = () => { generation++ }
  const release = node => { node.classList.remove('dl-tracking', 'dl-lit', 'dl-on'); for (const name of ['--dl-on', '--dl-near', '--dl-rx', '--dl-ry']) node.style.removeProperty(name) }
  const dim = from => { for (const item of from.querySelectorAll(card)) item.style.removeProperty('--dl-near') }
  function paint() {
    queued = 0
    const active = finePointer.matches && !still() && pointer?.target instanceof Element
    let node = active ? pointer.target.closest(targets) : null, around = active ? pointer.target.closest(group) : null
    if (skip && node?.closest(skip)) node = null
    if (skip && around?.closest(skip)) around = null
    if (lit && lit !== node) release(lit)
    if (litGroup && litGroup !== around) dim(litGroup)
    lit = node; litGroup = around
    if (around) for (const item of around.querySelectorAll(card)) { const rect = boxOf(item); item.style.setProperty('--dl-mx', (pointer.clientX - rect.left) + 'px'); item.style.setProperty('--dl-my', (pointer.clientY - rect.top) + 'px'); item.style.setProperty('--dl-near', '1') }
    if (!node) return
    const rect = boxOf(node), x = pointer.clientX - rect.left, y = pointer.clientY - rect.top
    node.style.setProperty('--dl-mx', x + 'px'); node.style.setProperty('--dl-my', y + 'px'); node.style.setProperty('--dl-on', '1')
    if (!node.matches(card)) {                      // a row; table rows are lit through their cells, in viewport coordinates
      node.classList.add('dl-on'); node.style.setProperty('--dl-vx', pointer.clientX + 'px'); node.style.setProperty('--dl-vy', pointer.clientY + 'px')
      return
    }
    node.classList.add('dl-lit'); node.style.setProperty('--dl-near', '1')
    if (feel.level !== 'rich' || !(feel.tilt > 0)) { node.classList.remove('dl-tracking'); return }
    node.classList.add('dl-tracking')
    node.style.setProperty('--dl-ry', ((x / rect.width - 0.5) * 2 * feel.tilt).toFixed(2) + 'deg')
    node.style.setProperty('--dl-rx', ((0.5 - y / rect.height) * 2 * feel.tilt).toFixed(2) + 'deg')
  }
  const move = event => { pointer = event; if (!queued) queued = requestAnimationFrame(paint) }
  const leave = () => { if (lit) release(lit); if (litGroup) dim(litGroup); lit = litGroup = null }
  addEventListener('scroll', stale, { passive: true, capture: true }); addEventListener('resize', stale)
  document.addEventListener('pointermove', move, { passive: true }); document.documentElement.addEventListener('pointerleave', leave)
  return () => { removeEventListener('scroll', stale, { capture: true }); removeEventListener('resize', stale); document.removeEventListener('pointermove', move); document.documentElement.removeEventListener('pointerleave', leave); leave() }
}

/* ---------- Lists: things move to their new places instead of jumping ---------- */
/** Run `change` (reorder, insert, remove children of `container`) and slide every child from where it was to where it is. */
export function flip(container, change) {
  const before = new Map([...container.children].map(node => [node, node.getBoundingClientRect()]))
  change()
  if (still()) return
  const timing = spring()
  for (const node of container.children) {
    const from = before.get(node); if (!from) continue
    const to = node.getBoundingClientRect(), dx = from.left - to.left, dy = from.top - to.top
    if (dx || dy) node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], timing)
  }
}
/** A row that has just been added unfolds to its height and fades in. Call it right after inserting the row. */
export function grow(node) {
  if (still()) return
  const height = node.offsetHeight
  node.animate([{ height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px', overflow: 'hidden' }, { height: height + 'px', opacity: 1, overflow: 'hidden' }], { duration: cssNumber('--dl-enter-t', 320) * feel.k, easing: 'cubic-bezier(.22, 1, .36, 1)' })
}
/** A row folds away and is then removed from the page. Resolves when it is gone. */
export async function shrink(node) {
  if (!still()) await node.animate([{ height: node.offsetHeight + 'px', opacity: 1, overflow: 'hidden' }, { height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px', overflow: 'hidden' }], { duration: cssNumber('--dl-exit-t', 260) * feel.k, easing: 'cubic-bezier(.4, 0, .2, 1)' }).finished.catch(() => {})
  node.remove()
}

/* ---------- Buttons: the one that was pressed answers ---------- */
/**
 * Run `work` for a button. Only this button waits: a spinner after --dl-wait-show (150 ms) that then stays at least
 * --dl-wait-min (350 ms), then a tick, or a shake with the reason opening out of the button. Other buttons stay usable.
 * Returns { ok, value } or { ok: false, error }. A second press while it is busy is ignored.
 * options.failed: text or a function (error) => text for the bubble; false for no bubble. options.title: its heading.
 */
export async function act(button, work, { failed = error => error?.message || '再试一次', title = '没有成功', hold = 1000 } = {}) {
  if (button.dataset.dlState) return { ok: false, error: new Error('busy') }
  const show = cssNumber('--dl-wait-show', 150), least = cssNumber('--dl-wait-min', 350), started = performance.now()
  button.style.minWidth = button.offsetWidth + 'px'; button.dataset.dlState = 'pending'; button.setAttribute('aria-busy', 'true')
  const spinner = setTimeout(() => { if (button.dataset.dlState === 'pending') button.dataset.dlState = 'loading' }, show)
  let result
  try { result = { ok: true, value: await work() } } catch (error) { result = { ok: false, error } }
  clearTimeout(spinner)
  const shown = performance.now() - started - show
  if (button.dataset.dlState === 'loading' && shown < least) await wait(least - shown)
  button.removeAttribute('aria-busy'); button.dataset.dlState = result.ok ? 'done' : 'error'
  if (!result.ok && failed !== false) popOut(button, `<b>${escapeHtml(title)}</b>${escapeHtml(typeof failed === 'function' ? failed(result.error) : failed)}`)
  wait(result.ok ? hold : hold + 300).then(() => { delete button.dataset.dlState; button.style.minWidth = '' })
  return result
}
const escapeHtml = text => String(text).replace(/[&<>"]/g, mark => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[mark]))

/* ---------- Notes ---------- */
/** A small note that opens out of the control it is about and goes back into it. Returns the note; press it to dismiss. */
export function popOut(anchor, html, { life = 4200, className = 'dl-bubble dl-glass' } = {}) {
  const node = document.createElement('div'); node.className = className; node.setAttribute('role', 'status'); node.innerHTML = html; document.body.append(node)
  const rect = anchor.getBoundingClientRect(), width = node.offsetWidth, height = node.offsetHeight
  const left = Math.max(8, Math.min(innerWidth - width - 8, rect.left + rect.width / 2 - width / 2)), below = rect.bottom + 8 + height < innerHeight, top = below ? rect.bottom + 8 : rect.top - 8 - height
  node.style.left = left + 'px'; node.style.top = top + 'px'
  node.style.transformOrigin = `${rect.left + rect.width / 2 - left}px ${below ? -8 : height + 8}px`
  const frames = [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'none', opacity: 1 }]
  if (!still()) node.animate(frames, spring())
  let gone = false
  const dismiss = () => { if (gone) return; gone = true; const end = () => node.remove(); still() ? end() : node.animate([frames[1], frames[0]], { duration: 200 * feel.k, easing: 'cubic-bezier(.4, 0, .2, 1)' }).finished.then(end, end) }
  setTimeout(dismiss, life); addEventListener('scroll', dismiss, { capture: true, passive: true, once: true }); node.addEventListener('click', dismiss)
  return node
}
/** A toast in the corner, for results that have no place of their own on the page. options.action adds a button (e.g. 撤销). */
export function toast(text, { action, onAction, life = 3200, container = document.querySelector('.dl-toasts') } = {}) {
  if (!container) { container = document.createElement('div'); container.className = 'dl-toasts'; container.setAttribute('aria-live', 'polite'); document.body.append(container) }
  const node = document.createElement('div'); node.className = 'dl-toast dl-glass'; node.append(text)
  let gone = false
  const dismiss = () => { if (gone) return; gone = true; const end = () => node.remove(); still() ? end() : node.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateX(16px)' }], { duration: 180 * feel.k, easing: 'cubic-bezier(.4, 0, .2, 1)' }).finished.then(end, end) }
  if (action) { const button = document.createElement('button'); button.textContent = action; button.onclick = () => { onAction?.(); dismiss() }; node.append(button) }
  container.append(node)
  if (!still()) node.animate([{ opacity: 0, transform: 'translateX(24px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 300 * feel.k, easing: 'cubic-bezier(.22, 1, .36, 1)' })
  setTimeout(dismiss, life)
  return dismiss
}

/* ---------- Waiting ---------- */
/**
 * Change the screen first, tell the server after. apply() makes the change and returns whatever rollback() will need;
 * commit() is the request. If it fails the change is undone and the error is thrown on, for the caller to show in place.
 */
export async function optimistic({ apply, commit, rollback }) {
  const memo = apply()
  try { return await commit() } catch (error) { rollback?.(memo); throw error }
}
/**
 * Send a body and report real upload progress (0 to 1) as it goes. With gzip the body is compressed in the browser first;
 * prompt-like text shrinks to about two fifths. The server must then accept `Content-Encoding: gzip` on requests.
 * Resolves with the XMLHttpRequest; rejects with an Error carrying .status and .body.
 */
export async function upload(url, body, { method = 'POST', headers = {}, gzip = true, onProgress, signal } = {}) {
  const raw = typeof body === 'string' || body instanceof Blob
  let payload = raw ? body : JSON.stringify(body)
  const sent = { ...(raw ? (body instanceof Blob && body.type ? { 'content-type': body.type } : {}) : { 'content-type': 'application/json' }), ...headers }
  if (gzip && typeof CompressionStream === 'function') { payload = await new Response(new Blob([payload]).stream().pipeThrough(new CompressionStream('gzip'))).blob(); sent['content-encoding'] = 'gzip' }
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open(method, url)
    for (const [name, value] of Object.entries(sent)) request.setRequestHeader(name, value)
    request.upload.onprogress = event => { if (event.lengthComputable) onProgress?.(event.loaded / event.total) }
    request.onload = () => request.status >= 200 && request.status < 300 ? (onProgress?.(1), resolve(request)) : reject(Object.assign(new Error('HTTP ' + request.status), { status: request.status, body: request.responseText }))
    request.onerror = () => reject(Object.assign(new Error('network'), { status: 0 }))
    request.onabort = () => reject(new DOMException('aborted', 'AbortError'))
    signal?.addEventListener('abort', () => request.abort(), { once: true })
    request.send(payload)
  })
}
/**
 * Let files be dropped anywhere on the page. While files are being dragged over the window, `zone` gets .dl-over
 * (show its .dl-drop-veil); on drop, onFiles(files, event) is called. Returns a function that removes it again.
 */
export function dropZone(zone, onFiles) {
  let depth = 0
  const carries = event => [...(event.dataTransfer?.types || [])].includes('Files')
  const enter = event => { if (!carries(event)) return; event.preventDefault(); depth++; zone.classList.add('dl-over') }
  const over = event => { if (carries(event)) event.preventDefault() }
  const leave = event => { if (!carries(event)) return; depth = Math.max(0, depth - 1); if (!depth) zone.classList.remove('dl-over') }
  const drop = event => { if (!carries(event)) return; event.preventDefault(); depth = 0; zone.classList.remove('dl-over'); onFiles([...event.dataTransfer.files], event) }
  addEventListener('dragenter', enter); addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', drop)
  return () => { removeEventListener('dragenter', enter); removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop); zone.classList.remove('dl-over') }
}
