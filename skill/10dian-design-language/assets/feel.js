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
  return { ms: Math.round(settle * 1000), easing: 'linear(' + stops.join(', ') + ')', at: share => share >= 1 ? 1 : at(settle * Math.max(0, share)) }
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
let press = { x: null, y: null, target: null, at: 0 }, tracking = false
/** Remember where each press lands, so that whatever it opens can grow out of that spot. Installed on first use. */
export function trackPress() {
  if (tracking || typeof addEventListener !== 'function') return
  tracking = true
  addEventListener('pointerdown', event => { press = { x: event.clientX, y: event.clientY, target: event.target, at: performance.now() } }, true)
  addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') press = { x: null, y: null, target: document.activeElement } }, true)
}
/** The control a press belongs to: the button, link or [data-dl-opens] element around whatever was actually hit. */
export function originOf(target = press.target) {
  return target instanceof Element ? target.closest('[data-dl-opens], button, a, summary, label, [role=button], [role=menuitem], [role=tab]') || target : null
}

/* ---------- Opening out of the pressed element, and going back into it ---------- */
// A container transform, the same on every device. The surface that opens IS the pressed thing in its first frame
// (its place, its size, its face), grows into the dialog, and on the way back shrinks until it IS the pressed thing
// again; only then is the real one shown. The surface is solid all the way: it never fades in beside the button or
// fades out near it. `at` runs from 0 (the pressed thing) to 1 (the dialog) and everything drawn is a function of
// `at` alone, so the way back is the way out, and turning round half-way needs nothing special. It is drawn here,
// frame by frame, with no browser easing or transition feature in between, so every browser shows the same thing.
const morphs = new WeakMap()
const within = value => Math.min(1, Math.max(0, value))
const easeInOut = share => share < 0.5 ? 4 * share ** 3 : 1 - (-2 * share + 2) ** 3 / 2
function boxOf(node) {
  const rect = node?.isConnected ? node.getBoundingClientRect() : null
  if (!rect || rect.width < 2 || rect.height < 2 || rect.bottom < 0 || rect.top > innerHeight) return null
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, radius: parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0 }
}
const FACE_STYLES = ['backgroundColor', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat', 'backgroundClip', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'borderTopStyle', 'borderRightStyle', 'borderBottomStyle', 'borderLeftStyle', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'borderTopLeftRadius', 'borderTopRightRadius',
  'borderBottomLeftRadius', 'borderBottomRightRadius', 'color', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign', 'textTransform', 'whiteSpace', 'paddingTop', 'paddingRight',
  'paddingBottom', 'paddingLeft', 'display', 'flexDirection', 'alignItems', 'justifyContent', 'gap', 'boxShadow']
/** A picture of `source` to lay over a surface that starts out as it: a copy that carries its own look, scaled so that on screen it is `source` exactly while the surface is scaled by `scale`. */
function faceOf(source, box, scale) {
  const look = getComputedStyle(source), part = /^(TR|TD|TH|TBODY|THEAD|TABLE)$/.test(source.tagName)
  const face = part ? document.createElement('div') : source.cloneNode(true)      // a table row cannot live outside its table: a plain block in its colour
  for (const name of FACE_STYLES) face.style[name] = look[name]
  if (part) { face.style.display = 'block'; face.style.backgroundColor = getComputedStyle(source.querySelector('td, th') ?? source).backgroundColor }
  for (const item of [face, ...face.querySelectorAll('[id], [name], [data-dl-opened], [data-dl-state]')]) for (const name of ['id', 'name', 'data-dl-opened', 'data-dl-state', 'disabled']) item.removeAttribute(name)
  face.classList.add('dl-face'); face.setAttribute('aria-hidden', 'true'); face.inert = true
  Object.assign(face.style, { position: 'absolute', left: '0', top: '0', width: box.width + 'px', height: box.height + 'px', margin: '0', boxSizing: 'border-box', transformOrigin: '0 0', transform: `scale(${1 / scale})`, scale: 'none', translate: 'none', transition: 'none', animation: 'none', pointerEvents: 'none', zIndex: '9', opacity: '1' })
  owned.add(face)
  return face
}
/** Where the surface rests and how its start (lying exactly over `state.from`) differs from that. Leaves it at rest. */
function measure(surface, state) {
  const style = surface.style
  style.transform = style.height = style.borderRadius = ''
  const rest = surface.getBoundingClientRect(), high = surface.offsetHeight, round = parseFloat(getComputedStyle(surface).borderTopLeftRadius) || 0
  // One scale for both directions, so nothing inside is ever squeezed: widths match by scale, heights by the box's own height.
  const scale = Math.min(4, Math.max(0.04, state.from.width / (rest.width || 1))), low = Math.max(1, state.from.height / scale)
  style.height = low + 'px'                       // the layout decides where a box this low lies (a centred dialog moves down)
  const start = surface.getBoundingClientRect()
  style.height = ''
  state.geo = { x: state.from.left - start.left, y: state.from.top - start.top, scale, low, high, round }
}
function paint(surface, state) {
  const geo = state.geo, at = state.at, back = 1 - at, style = surface.style
  style.transform = `translate(${geo.x * back}px, ${geo.y * back}px) scale(${geo.scale + (1 - geo.scale) * at})`
  style.height = Math.max(1, geo.low + (geo.high - geo.low) * at) + 'px'
  style.borderRadius = Math.max(0, state.from.radius / geo.scale * back + geo.round * at) + 'px'
  // The pressed thing's face gives way to the content while the surface is still close to it.
  const content = String(within((at - 0.12) / 0.45)), face = String(within(1 - at / 0.3))
  for (const part of surface.children) part.style.opacity = part === state.face ? face : content
}
/** Get the surface ready to be drawn frame by frame (nothing of its own may ease in between), or let it go again. */
function hold(surface, state, on) {
  const style = surface.style
  Object.assign(style, on ? { transformOrigin: '0 0', overflow: 'hidden', willChange: 'transform, height', transition: 'none' } : { transformOrigin: '', overflow: '', willChange: '', transition: '', transform: '', height: '', borderRadius: '' })
  if (!on) { state.face?.remove(); state.face = null }
  for (const part of surface.children) { part.style.transition = on ? 'none' : ''; if (!on) part.style.opacity = '' }
}
/** Move `state.at` to 0 or 1 over `ms`, drawing every frame. The first frame drawn is the one it starts from. */
function travel(surface, state, to, ms, ease, arrived) {
  cancelAnimationFrame(state.frame)
  const start = state.at
  let began = 0
  const step = (now) => {
    began ||= now
    const share = ms > 0 ? Math.min(1, Math.max(0, (now - began) / ms)) : 1
    state.at = start + (to - start) * ease(share)
    if (share < 1) { paint(surface, state); state.frame = requestAnimationFrame(step) } else { state.frame = 0; state.at = to; arrived() }
  }
  paint(surface, state)
  state.frame = requestAnimationFrame(step)
}
/** Show the real thing again, at once: its face has just been lying exactly over it. */
function reveal(source) {
  if (!source?.hasAttribute('data-dl-opened')) return
  source.style.transition = 'none'; source.removeAttribute('data-dl-opened'); void source.offsetWidth; source.style.transition = ''
}
const middle = () => ({ left: innerWidth / 2 - 40, top: innerHeight / 2 - 24, width: 80, height: 48, radius: 16 })
/**
 * Open a <dialog> (or any element with show/showModal/close) out of what was pressed: in the first frame it lies
 * exactly over that thing and wears its face, then it grows into itself. Calling this on a dialog that is closing
 * turns it round from where it is.
 * trigger: the element it comes from; by default the control that was last pressed.
 * options.modal: showModal() rather than show() (default true).
 */
export function openFrom(dialog, trigger = originOf(), { modal = true } = {}) {
  trackPress()
  const previous = morphs.get(dialog), turning = !!previous?.closing && (dialog.open ?? dialog.hasAttribute('open'))
  let state = previous
  if (!state || !turning) {
    if (previous) { cancelAnimationFrame(previous.frame); hold(dialog, previous, false); reveal(previous.source) }
    const source = trigger instanceof HTMLElement && !dialog.contains(trigger) ? trigger : null, box = boxOf(source)
    // Nothing on screen to come out of (opened by code, or the control has gone): a small round box where the press was.
    const from = box ?? (press.x !== null && press.y !== null && performance.now() - press.at < 10_000 ? { left: press.x - 22, top: press.y - 22, width: 44, height: 44, radius: 22 } : middle())
    state = { source: box ? source : null, from, face: null, at: 0, frame: 0, geo: null, closing: null }
    morphs.set(dialog, state)
  }
  state.closing = null
  dialog.classList.remove('dl-closing')
  if (!(dialog.open ?? dialog.hasAttribute('open'))) modal && dialog.showModal ? dialog.showModal() : dialog.show ? dialog.show() : dialog.setAttribute('open', '')
  if (still()) { dialog.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 * feel.k, easing: 'ease-out' }); return }   // nothing travels: it fades in where it rests
  if (!turning) {
    measure(dialog, state)
    if (state.source) { state.face = faceOf(state.source, state.from, state.geo.scale); dialog.append(state.face); state.source.setAttribute('data-dl-opened', '') }
    hold(dialog, state, true)
  }
  const curve = feel.level === 'standard' ? flat : soft, current = state
  // The spring, entered a little more gently: the first frames stay near the pressed thing, where the eye is.
  travel(dialog, current, 1, curve.ms * 1.15 * feel.k, share => curve.at(share ** 1.3), () => hold(dialog, current, false))
}
/**
 * Close what openFrom() opened: it shrinks back until it lies exactly over what it came out of, wearing its face
 * again, and only then is gone. Safe while it is still opening (it turns round from wherever it is). Resolves once
 * it is closed.
 */
export function closeTo(dialog, returnValue) {
  let state = morphs.get(dialog)
  if (!state) morphs.set(dialog, state = { source: null, from: middle(), face: null, at: 1, frame: 0, geo: null, closing: null })
  if (!(dialog.open ?? dialog.hasAttribute('open'))) return Promise.resolve()
  if (state.closing) return state.closing
  const current = state
  const finish = () => {
    hold(dialog, current, false)
    dialog.classList.remove('dl-closing'); dialog.close ? dialog.close(returnValue) : dialog.removeAttribute('open')
    reveal(current.source); current.closing = null; current.at = 0
  }
  dialog.classList.add('dl-closing')
  if (still()) {
    current.closing = dialog.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 * feel.k, easing: 'ease-in', fill: 'forwards' }).finished.then((animation) => { finish(); animation.cancel() }, finish)
    return current.closing
  }
  // The thing it came out of may have moved, or gone; the dialog may have changed its size. Measure again.
  const flying = current.frame !== 0
  cancelAnimationFrame(current.frame); current.frame = 0
  if (!flying) current.at = 1
  const box = boxOf(current.source)
  if (box) current.from = box; else { reveal(current.source); current.source = null; current.face?.remove(); current.face = null }
  measure(dialog, current)
  if (current.source && !current.face) { current.face = faceOf(current.source, current.from, current.geo.scale); dialog.append(current.face); current.source.setAttribute('data-dl-opened', '') }
  hold(dialog, current, true)
  current.closing = new Promise((resolve) => { travel(dialog, current, 0, cssNumber('--dl-exit-t', 260) * 1.35 * feel.k, easeInOut, () => { finish(); resolve() }) })
  return current.closing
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
  owned.add(node)
  if (still()) return
  const height = node.offsetHeight
  node.animate([{ height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px', overflow: 'hidden' }, { height: height + 'px', opacity: 1, overflow: 'hidden' }], { duration: cssNumber('--dl-enter-t', 320) * feel.k, easing: 'cubic-bezier(.22, 1, .36, 1)' })
}
/** A row folds away and is then removed from the page. Resolves when it is gone. */
export async function shrink(node) {
  owned.add(node)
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
  const node = document.createElement('div'); node.className = className; node.setAttribute('role', 'status'); node.innerHTML = html; owned.add(node); document.body.append(node)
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
  const node = document.createElement('div'); node.className = 'dl-toast dl-glass'; node.append(text); owned.add(node)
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

/* ---------- Rule nine: nothing changes in a single frame ---------- */
const owned = new WeakSet()
/** Say that something else animates this node's arrival or departure, so that continuity() leaves it alone. */
export const own = node => { owned.add(node) }
const TABLE_PART = /^(TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|COLGROUP|COL)$/, NOT_SHOWN = /^(SCRIPT|STYLE|LINK|TEMPLATE|META|TITLE|NOSCRIPT)$/
const HEAVY = 'iframe, video, audio, canvas, object, embed'
/**
 * Watch everything under `scope` and give every change a short course of its own, whoever made it and however
 * (a framework's conditional, a list that got shorter, data that arrived, a tab):
 *   - what is added fades and settles in;
 *   - what is removed stays as a picture of itself for a moment and fades out where it was, so old and new cross;
 *   - the container whose height changed by it glides from the old height to the new one;
 *   - text that changed in place comes back up softly (not while it keeps changing).
 * Left alone: dialogs, anything passed to own(), anything inside [data-dl-own], elements whose class says a
 * framework transition is running (-enter- / -leave-), and whatever `self` matches. A flood of changes gets one fade
 * per container. With less motion asked for only the fades remain. Returns a function that stops it.
 *
 * How the old place of a removed element is known: the browser reports a change after it happened but before it
 * is painted. In that moment the new elements are hidden and the removed ones put back, which is the page as it
 * was; it is measured, and everything is set right again. Nothing of this is ever painted.
 */
export function continuity(scope = document.body, { self = '', quiet = '', flood = 36 } = {}) {
  const SELF = ['.dl-ghost, .dl-bubble, .dl-toast, .dl-toasts, .dl-drop-veil, dialog, [data-dl-own]', self].filter(Boolean).join(', ')
  const QUIET = ['[data-dl-own], .dl-ring, .dl-ghost, pre, code, textarea, [contenteditable]', quiet].filter(Boolean).join(', ')
  const pulsedAt = new WeakMap()
  scope.classList.add('dl-flow')                       // feel.css: colours, borders, shadows and opacity ease inside it
  const skip = (node, parent) => NOT_SHOWN.test(node.tagName) || owned.has(node) || node.matches(SELF)
    || !!parent?.closest('[data-dl-own], .dl-ghost') || /-(enter|leave)-/.test(typeof node.className === 'string' ? node.className : '')
  const pulse = (node, from = 0.35) => {
    const now = performance.now(), last = pulsedAt.get(node) ?? -1e9
    pulsedAt.set(node, now)
    if (now - last > 700) node.animate([{ opacity: from }, { opacity: 1 }], { duration: 240 * feel.k, easing: 'cubic-bezier(.22, 1, .36, 1)' })
  }
  const anchorOf = at => at.before?.parentNode === at.parent ? at.before : at.after?.parentNode === at.parent ? at.after.nextSibling : null
  function settle(records) {
    const added = new Map(), removed = new Map(), texts = new Set(), styles = new Map()
    for (const record of records) {
      const parent = record.target
      if (record.type === 'characterData') { if (parent.parentElement) texts.add(parent.parentElement); continue }
      if (!(parent instanceof Element)) continue
      for (const node of record.removedNodes) {
        if (!(node instanceof HTMLElement)) continue
        if (node instanceof HTMLStyleElement) { styles.set(parent, [...styles.get(parent) ?? [], node]); continue }
        if (added.has(node)) added.delete(node); else removed.set(node, { parent, before: record.nextSibling, after: record.previousSibling })
      }
      for (const node of record.addedNodes) {
        if (node.nodeType === 3) { if (node.nodeValue?.trim()) texts.add(parent); continue }
        if (!(node instanceof HTMLElement)) continue
        if (removed.has(node)) removed.delete(node); else added.set(node, parent)     // taken out and put back: a move, not a change
      }
    }
    for (const [node, parent] of added) if (!node.isConnected || skip(node, parent)) added.delete(node)
    for (const [node, at] of removed) if (node.isConnected || !at.parent.isConnected || skip(node, at.parent)) removed.delete(node)
    for (const node of [...added.keys()]) for (let up = node.parentElement; up; up = up.parentElement) if (added.has(up)) { added.delete(node); break }
    if (!added.size && !removed.size && !texts.size) return
    const quietly = still(), k = feel.k
    if (added.size + removed.size > flood) {
      for (const parent of new Set([...added.values(), ...[...removed.values()].map(at => at.parent)])) if (parent.isConnected) pulse(parent, 0.3)
      return
    }
    // The page as it was: new elements hidden, removed ones back in their places. Measured, then undone.
    const ghosts = [...removed].filter(([node, at]) => !TABLE_PART.test(node.tagName) && !TABLE_PART.test(at.parent.tagName) && !node.matches(HEAVY) && !node.querySelector(HEAVY))
    const parents = new Set([...added.values(), ...ghosts.map(([, at]) => at.parent)])
    const heights = new Map(), places = []
    const hidden = [...added.keys()].map(node => [node, node.style.display])
    for (const [node] of hidden) node.style.display = 'none'
    for (const [node, at] of [...ghosts].reverse()) at.parent.insertBefore(node, anchorOf(at))
    for (const [node] of ghosts) places.push({ rect: node.getBoundingClientRect(), width: node.offsetWidth, height: node.offsetHeight })
    for (const parent of parents) heights.set(parent, parent.offsetHeight)
    for (const [node] of ghosts) node.remove()
    for (const [node, display] of hidden) node.style.display = display
    // What was removed stays as a picture of itself, out of the flow, exactly where it was, and fades.
    const pictures = []
    ghosts.forEach(([node, at], index) => {
      const { rect, width, height } = places[index]
      if (width < 1 || height < 1 || rect.bottom < -80 || rect.top > innerHeight + 80) return
      const ghost = node.cloneNode(true), fields = node.querySelectorAll('input, textarea, select')
      ghost.querySelectorAll('input, textarea, select').forEach((field, i) => { const source = fields[i]; if (source) { field.value = source.value; field.checked = source.checked } })
      for (const part of [ghost, ...ghost.querySelectorAll('[id], [name], [autofocus], dialog, [popover]')]) { if (part !== ghost && part.matches('dialog, [popover]')) { part.remove(); continue } part.removeAttribute('id'); part.removeAttribute('name'); part.removeAttribute('autofocus') }
      for (const sheet of styles.get(at.parent) ?? []) ghost.append(sheet.cloneNode(true))
      ghost.classList.add('dl-ghost'); ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true
      Object.assign(ghost.style, { position: 'absolute', left: '0', top: '0', width: width + 'px', height: height + 'px', margin: '0', boxSizing: 'border-box', pointerEvents: 'none' })
      at.parent.insertBefore(ghost, anchorOf(at))
      pictures.push({ ghost, rect })
    })
    const offsets = pictures.map(({ ghost }) => ghost.getBoundingClientRect())
    pictures.forEach(({ ghost, rect }, index) => {
      ghost.style.translate = `${rect.left - offsets[index].left}px ${rect.top - offsets[index].top}px`
      const end = () => ghost.remove()
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: (quietly ? 120 : 170) * k, easing: 'ease-out', fill: 'forwards' }).finished.then(end, end)
    })
    // The innermost container whose height changed glides to the new height; what is around it follows by itself.
    if (!quietly) for (const parent of parents) {
      if (!parent.isConnected || parent === scope || parent === document.body || TABLE_PART.test(parent.tagName)) continue
      if ([...parents].some(other => other !== parent && parent.contains(other))) continue
      const from = heights.get(parent) ?? 0, to = parent.offsetHeight
      if (Math.abs(to - from) < 2 || (from < 2 && to < 2)) continue
      parent.animate([{ height: from + 'px', overflow: 'clip' }, { height: to + 'px', overflow: 'clip' }], { duration: Math.min(440, 220 + Math.abs(to - from) * 0.3) * k, easing: 'cubic-bezier(.22, 1, .36, 1)' })
    }
    // What is new fades and settles in. Small things grow a little, large ones rise a little.
    for (const node of added.keys()) {
      const table = TABLE_PART.test(node.tagName), high = node.offsetHeight
      if (!high && !node.offsetWidth) continue
      const frames = quietly || table ? [{ opacity: table ? 0.2 : 0 }, { opacity: 1 }] : high < 48 ? [{ opacity: 0, scale: '.94' }, { opacity: 1, scale: '1' }] : [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }]
      node.animate(frames, { duration: (quietly ? 160 : 260) * k, easing: 'cubic-bezier(.22, 1, .36, 1)' })
    }
    let pulses = 0
    for (const element of texts) {
      if (pulses >= 14) break
      if (!element.isConnected || element.closest(QUIET) || [...added.keys()].some(node => node.contains(element))) continue
      pulse(element); pulses++
    }
  }
  const observer = new MutationObserver((records) => {
    try { settle(records) } catch { /* A nicety must never break the page: the change simply shows as it is. */ }
    observer.takeRecords()                               // what settle() itself put in and took out
  })
  observer.observe(scope, { childList: true, subtree: true, characterData: true })
  return () => { observer.disconnect(); scope.classList.remove('dl-flow') }
}
