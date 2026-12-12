/* 10dian design language: the moving parts. An ES module with no dependencies; needs tokens.css and feel.css.
   Every function does the right thing by itself when motion is reduced or the level is "lite": things still open,
   close, appear and disappear, they just do not travel.
   Client only: import it from code that runs in the browser. */

const media = query => typeof matchMedia === 'function' ? matchMedia(query) : { matches: false }
const reduce = media('(prefers-reduced-motion: reduce)')
const finePointer = media('(hover: hover) and (pointer: fine)')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
// A token, read from CSS once and kept: reading a computed style in the middle of a click makes the browser work out
// every style first (rule ten). Read again when <html>'s own style or level changes. A duration is in milliseconds; a
// build may rewrite `260ms` as `.26s`, so the unit is read, not assumed.
const tokens = new Map()
let tokenWatch = null
const cssNumber = (name, fallback) => {
  if (!tokenWatch && typeof MutationObserver === 'function') { tokenWatch = new MutationObserver(() => tokens.clear()); tokenWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-dl-level'] }) }
  if (tokens.has(name)) return tokens.get(name)
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim(), number = parseFloat(raw)
  const value = !Number.isFinite(number) ? fallback : /ms$/i.test(raw) ? number : /s$/i.test(raw) ? number * 1000 : number
  tokens.set(name, value)
  return value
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
// fades out near it. Everything drawn is a function of one number, `at` (0: the pressed thing, 1: at rest), so the
// way back is the way out, and turning round half-way needs nothing special.
// The path is worked out here once, as keyframes, and the compositor plays it (rule ten): from frame to frame only
// transform and opacity change, so it keeps moving while the main thread is busy with what was just opened. The
// surface grows by two scales, its width's and its height's; what is inside is scaled back by their ratio, so nothing
// is ever squeezed; a second, small animation keeps its corners round. Being keyframes worked out here, it is the same
// in every browser.
const flights = new WeakMap(), flying = new Set()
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
/**
 * A picture of `source` to lay over a surface that starts out as it: a copy that carries its own look. It rides above
 * the surface in the top layer, not inside it: inside, it would have to be scaled up as much as the surface is scaled
 * down, and the browser would draw it that large.
 */
function faceOf(source, box) {
  const look = getComputedStyle(source), part = /^(TR|TD|TH|TBODY|THEAD|TABLE)$/.test(source.tagName)
  const face = part ? document.createElement('div') : source.cloneNode(true)      // a table row cannot live outside its table: a plain block in its colour
  for (const name of FACE_STYLES) face.style[name] = look[name]
  if (part) { face.style.display = 'block'; face.style.backgroundColor = getComputedStyle(source.querySelector('td, th') ?? source).backgroundColor }
  for (const item of [face, ...face.querySelectorAll('[id], [name], [data-dl-opened], [data-dl-state], .dl-glow, .dl-edge')]) {
    if (item !== face && item.matches('.dl-glow, .dl-edge')) { item.remove(); continue }
    for (const name of ['id', 'name', 'data-dl-opened', 'data-dl-state', 'disabled']) item.removeAttribute(name)
  }
  face.classList.add('dl-face'); face.classList.remove('dl-pressed', 'dl-lit', 'dl-tracking', 'dl-on', 'dl-near'); face.setAttribute('aria-hidden', 'true'); face.inert = true
  Object.assign(face.style, { position: 'fixed', inset: 'auto', left: '0', top: '0', width: box.width + 'px', height: box.height + 'px', maxWidth: 'none', maxHeight: 'none', margin: '0', overflow: 'hidden', boxSizing: 'border-box', transformOrigin: '0 0', transform: `translate(${box.left}px, ${box.top}px)`, scale: 'none', translate: 'none', rotate: 'none', transition: 'none', animation: 'none', pointerEvents: 'none', zIndex: '2147483000', opacity: '1' })
  owned.add(face)
  document.body.append(face)
  if (typeof face.showPopover === 'function') { face.popover = 'manual'; try { face.showPopover() } catch { /* a fixed box instead */ } }   // above the dialog too
  return face
}
/** A surface at rest, measured: where it lies and where, inside it, its parts lie. */
function flightOf(outer, from) {
  const rect = outer.getBoundingClientRect()
  const rest = { left: rect.left, top: rect.top, width: rect.width || 1, height: rect.height || 1, radius: parseFloat(getComputedStyle(outer).borderTopLeftRadius) || 0 }
  const parts = [...outer.children].filter(node => node instanceof HTMLElement && !node.classList.contains('dl-face'))
  const origins = parts.map((part) => { const box = part.getBoundingClientRect(); return `${rest.left - box.left}px ${rest.top - box.top}px` })
  return { outer, parts, origins, rest, from, source: null, face: null, motion: [], at0: 0, at1: 0, span: 0, curve: share => share, closing: null }
}
/** Where the surface is now, on its way. */
function flightAt(flight) {
  const lead = flight.motion[0]
  if (!lead || lead.playState === 'idle') return flight.at1
  const share = flight.span > 0 ? within(Number(lead.currentTime ?? 0) / flight.span) : 1
  return flight.at0 + (flight.at1 - flight.at0) * flight.curve(share)
}
/** Hold the surface for the compositor, or let it go again. While held, changes inside it are part of its movement: continuity() leaves them alone. */
function hold(flight, on) {
  if (on) flying.add(flight.outer); else flying.delete(flight.outer)
  const style = flight.outer.style
  style.transformOrigin = on ? '0 0' : ''; style.overflow = on ? 'hidden' : ''; style.transition = on ? 'none' : ''
  flight.parts.forEach((part, index) => { part.style.transformOrigin = on ? flight.origins[index] : ''; part.style.transition = on ? 'none' : '' })
  if (!on) { for (const animation of flight.motion) animation.cancel(); flight.motion = []; flight.face?.remove(); flight.face = null }
}
/** Send the surface from where it is to `to` (0: the pressed thing, 1: at rest) over `ms`. Resolves true when it arrived. */
function fly(flight, to, ms, curve) {
  const at0 = flightAt(flight), { from, rest } = flight
  for (const animation of flight.motion) animation.cancel()
  const steps = Math.max(12, Math.min(96, Math.round(ms / 8))), sx0 = from.width / rest.width
  const outer = [], round = [], inside = [], face = []
  for (let index = 0; index <= steps; index++) {
    const offset = index / steps, at = at0 + (to - at0) * curve(offset), home = index === steps && to === 1
    const sx = home ? 1 : sx0 + (1 - sx0) * at, sy = home ? 1 : Math.max(1e-4, (from.height + (rest.height - from.height) * at) / rest.height)
    const x = home ? 0 : (from.left - rest.left) * (1 - at), y = home ? 0 : (from.top - rest.top) * (1 - at)
    const radius = Math.max(0, from.radius + (rest.radius - from.radius) * within(at))
    outer.push({ offset, transform: home ? 'none' : `translate(${x}px, ${y}px) scale(${sx}, ${sy})` })
    round.push({ offset, borderRadius: `${radius / sx}px / ${radius / sy}px` })
    inside.push({ offset, transform: home ? 'none' : `scale(1, ${sx / sy})`, opacity: within((at - 0.12) / 0.45) })
    // the face rides on the surface's top left corner, as wide as the surface, in its own proportions; it is only seen
    // near the pressed thing (at < 0.3) and stays where it was then once it has faded out
    const seen = Math.min(at, 0.3), fx = sx0 + (1 - sx0) * seen
    face.push({ offset, transform: `translate(${rest.left + (from.left - rest.left) * (1 - seen)}px, ${rest.top + (from.top - rest.top) * (1 - seen)}px) scale(${fx / sx0})`, opacity: within(1 - at / 0.3) })
  }
  const timing = { duration: ms, easing: 'linear', fill: 'both' }
  flight.motion = [flight.outer.animate(outer, timing), flight.outer.animate(round, timing), ...flight.parts.map(part => part.animate(inside, timing)), ...(flight.face ? [flight.face.animate(face, timing)] : [])]
  flight.at0 = at0; flight.at1 = to; flight.span = ms; flight.curve = curve
  const lead = flight.motion[0]
  return lead.finished.then(() => flight.motion[0] === lead, () => false)
}
/** Show the real thing again, at once: its face has just been lying exactly over it. */
function reveal(source) {
  if (!source?.hasAttribute('data-dl-opened')) return
  source.style.transition = 'none'; source.removeAttribute('data-dl-opened'); void source.offsetWidth; source.style.transition = ''
}
/** Back where the pressed thing was when it set off. If that has moved meanwhile, the real one glides from there to its place. */
function land(source, was) {
  reveal(source)
  const now = boxOf(source)
  if (!source || !now || (Math.abs(now.left - was.left) < 1 && Math.abs(now.top - was.top) < 1)) return
  source.animate([{ translate: `${was.left - now.left}px ${was.top - now.top}px` }, { translate: '0 0' }], { duration: 240 * feel.k, easing: 'cubic-bezier(.22, 1, .36, 1)' })
}
const middle = () => ({ left: innerWidth / 2 - 40, top: innerHeight / 2 - 24, width: 80, height: 48, radius: 16 })
const pressBox = () => press.x !== null && press.y !== null && performance.now() - press.at < 10_000 ? { left: press.x - 22, top: press.y - 22, width: 44, height: 44, radius: 22 } : middle()
const isOpen = dialog => dialog.open ?? dialog.hasAttribute('open')
/** Wear the face of the pressed thing and hide the real one: from here on the surface is it. */
function wear(flight, source, box) {
  if (!source || !box) return
  flight.source = source; flight.from = box
  flight.face = faceOf(source, box)
  source.setAttribute('data-dl-opened', '')
}
/** The dialog keeps its size while it goes back, so what it shows may change inside it without the box jumping first. */
const keepSize = dialog => { if (!dialog.style.height) { dialog.style.boxSizing = 'border-box'; dialog.style.height = dialog.offsetHeight + 'px' } }
const letSize = dialog => { dialog.style.boxSizing = dialog.style.height = '' }
/**
 * Open a <dialog> (or any element with show/showModal/close) out of what was pressed: in the first frame it lies
 * exactly over that thing and wears its face, then it grows into itself. Calling this on a dialog that is closing
 * turns it round from where it is.
 * trigger: the element it comes from; by default the control that was last pressed.
 * options.modal: showModal() rather than show() (default true).
 */
export function openFrom(dialog, trigger = originOf(), { modal = true } = {}) {
  trackPress()
  let flight = flights.get(dialog)
  const turning = !!flight?.closing && isOpen(dialog) && flight.motion.length > 0
  if (flight && !turning) { hold(flight, false); reveal(flight.source); flights.delete(dialog); flight = undefined }
  if (!turning) letSize(dialog)
  dialog.classList.remove('dl-closing')
  if (!isOpen(dialog)) modal && dialog.showModal ? dialog.showModal() : dialog.show ? dialog.show() : dialog.setAttribute('open', '')
  if (still()) { dialog.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 * feel.k, easing: 'ease-out' }); return }   // nothing travels: it fades in where it rests
  if (!flight) {
    const source = trigger instanceof HTMLElement && !dialog.contains(trigger) ? trigger : null, box = boxOf(source)
    flight = flightOf(dialog, box ?? pressBox())
    wear(flight, source, box)
    hold(flight, true)
    flights.set(dialog, flight)
  }
  const current = flight, curve = feel.level === 'standard' ? flat : soft
  current.closing = null
  // The spring, entered a little more gently: the first frames stay near the pressed thing, where the eye is.
  fly(current, 1, curve.ms * 1.15 * feel.k, share => curve.at(share ** 1.3)).then((arrived) => { if (arrived) { hold(current, false); letSize(dialog) } })
}
/**
 * Close what openFrom() opened: it shrinks back until it lies exactly over what it came out of, wearing its face
 * again, and only then is gone. Call it before changing what the dialog shows. Safe while it is still opening (it
 * turns round from wherever it is). Resolves once it is closed.
 */
export function closeTo(dialog, returnValue) {
  if (!isOpen(dialog)) return Promise.resolve()
  let flight = flights.get(dialog)
  if (flight?.closing) return flight.closing
  dialog.classList.add('dl-closing')
  const finish = (current) => {
    if (current) { hold(current, false); land(current.source, current.from) }
    flights.delete(dialog)
    dialog.classList.remove('dl-closing'); dialog.close ? dialog.close(returnValue) : dialog.removeAttribute('open'); letSize(dialog)
  }
  if (still()) {
    const fading = dialog.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 * feel.k, easing: 'ease-in', fill: 'forwards' })
    const done = fading.finished.then(() => { finish(flight); fading.cancel() }, () => finish(flight))
    if (flight) flight.closing = done
    return done
  }
  if (!flight || flight.motion.length === 0) {
    // At rest: measured again, since the dialog may have changed its size and the pressed thing may have moved.
    const source = flight?.source ?? null, box = boxOf(source)
    if (flight) hold(flight, false)
    if (source && !box) reveal(source)
    keepSize(dialog)
    flight = flightOf(dialog, box ?? flight?.from ?? pressBox())
    wear(flight, box ? source : null, box)
    hold(flight, true)
    flights.set(dialog, flight)
  }
  const current = flight
  current.closing = fly(current, 0, cssNumber('--dl-exit-t', 260) * 1.35 * feel.k, easeInOut).then((arrived) => { if (arrived) finish(current) })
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
 * One listener for the whole page. The light is a soft spot drawn once by CSS and then only moved: each frame the
 * spot under the pointer gets a new transform, which the compositor applies without painting again, and nothing is
 * written into the card that its contents would inherit (rule ten). Returns a function that removes it again.
 * card: lit, lifted and tilted. row: lit only. group: cards in one group light each other's edges.
 * skip: anything matching this, or inside it, is left alone. A table row cannot hold the spot: one lies over it.
 */
export function pointerLight({ card = '.dl-lift', row = '.dl-row', group = '.dl-light-group', skip = '[data-dl-still]' } = {}) {
  let generation = 0, lit = null, litGroup = null, queued = 0, pointer = null, near = []
  const boxes = new WeakMap(), spots = new WeakMap(), targets = `${card}, ${row}`
  const rectOf = node => { let entry = boxes.get(node); if (!entry || entry.generation !== generation) { entry = { generation, rect: node.getBoundingClientRect() }; boxes.set(node, entry) } return entry.rect }
  const make = (into, name, first = true) => { const box = document.createElement('span'); box.className = name; box.setAttribute('aria-hidden', 'true'); box.append(document.createElement('i')); owned.add(box); if (first) into.prepend(box); else into.append(box); return box }
  const spotsOf = (node, edge) => {
    let entry = spots.get(node)
    if (!entry || entry.glow.parentNode !== node) entry = { glow: make(node, edge ? 'dl-glow dl-glow-card' : 'dl-glow dl-glow-row'), edge: null }
    if (edge && (!entry.edge || entry.edge.parentNode !== node)) entry.edge = make(node, 'dl-edge')
    spots.set(node, entry)
    return entry
  }
  const place = (box, x, y) => { const spot = box?.firstElementChild; if (spot) spot.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)` }
  let tableSpot = null, tableRow = null, tableGeneration = -1, tableAt = { left: 0, top: 0 }
  function lay(tr, rect) {
    const holder = tr.closest('dialog') ?? document.body
    if (!tableSpot) tableSpot = make(holder, 'dl-row-glow', false); else if (tableSpot.parentNode !== holder) holder.append(tableSpot)
    const frame = tr.closest('table')?.parentElement?.getBoundingClientRect()
    const left = Math.max(rect.left, frame?.left ?? -Infinity), right = Math.min(rect.right, frame?.right ?? Infinity)
    Object.assign(tableSpot.style, { left: left + 'px', top: rect.top + 'px', width: Math.max(0, right - left) + 'px', height: rect.height + 'px' })
    const now = tableSpot.getBoundingClientRect()              // something between may place fixed boxes itself (a blurred dialog does)
    if (Math.abs(now.left - left) > 0.5 || Math.abs(now.top - rect.top) > 0.5) { tableSpot.style.left = 2 * left - now.left + 'px'; tableSpot.style.top = 2 * rect.top - now.top + 'px' }
    tableAt = { left, top: rect.top }
  }
  const release = node => { node.classList.remove('dl-tracking', 'dl-lit', 'dl-on'); if (!near.includes(node)) node.classList.remove('dl-near'); node.style.transform = '' }
  const dim = () => { for (const item of near) item.classList.remove('dl-near'); near = [] }
  function paint() {
    queued = 0
    const active = finePointer.matches && !still() && pointer?.target instanceof Element
    let node = active ? pointer.target.closest(targets) : null, around = active ? pointer.target.closest(group) : null
    if (skip && node?.closest(skip)) node = null
    if (skip && around?.closest(skip)) around = null
    if (node !== lit || around !== litGroup) generation++              // measured again when the pointer reaches something else
    if (litGroup !== around) { dim(); if (around) { near = [...around.querySelectorAll(card)]; for (const item of near) { spotsOf(item, true); item.classList.add('dl-near') } } }
    if (lit && lit !== node) release(lit)
    lit = node; litGroup = around
    const tr = node?.tagName === 'TR' ? node : null
    if (!tr) tableSpot?.classList.remove('dl-on')
    if (!pointer) return
    for (const item of near) { const rect = rectOf(item); place(spots.get(item)?.edge, pointer.clientX - rect.left, pointer.clientY - rect.top) }
    if (!node) return
    const rect = rectOf(node), x = pointer.clientX - rect.left, y = pointer.clientY - rect.top
    if (tr) {
      if (tableRow !== tr || tableGeneration !== generation) { lay(tr, rect); tableRow = tr; tableGeneration = generation }
      place(tableSpot, pointer.clientX - tableAt.left, pointer.clientY - tableAt.top); tableSpot.classList.add('dl-on')
      return
    }
    const entry = spotsOf(node, node.matches(card))
    place(entry.glow, x, y)
    if (!node.matches(card)) { node.classList.add('dl-on'); return }
    place(entry.edge, x, y)
    node.classList.add('dl-lit', 'dl-near')
    if (feel.level !== 'rich' || !(feel.tilt > 0)) { node.classList.remove('dl-tracking'); node.style.transform = ''; return }
    node.classList.add('dl-tracking')
    node.style.transform = `perspective(900px) rotateX(${((0.5 - y / rect.height) * 2 * feel.tilt).toFixed(2)}deg) rotateY(${((x / rect.width - 0.5) * 2 * feel.tilt).toFixed(2)}deg)`
  }
  const move = event => { pointer = event; if (!queued) queued = requestAnimationFrame(paint) }
  const leave = () => { if (lit) release(lit); dim(); tableSpot?.classList.remove('dl-on'); lit = litGroup = null }
  const scrolled = () => { generation++; if (lit || tableSpot?.classList.contains('dl-on')) leave() }
  const resized = () => { generation++ }
  addEventListener('scroll', scrolled, { passive: true, capture: true }); addEventListener('resize', resized)
  document.addEventListener('pointermove', move, { passive: true }); document.documentElement.addEventListener('pointerleave', leave)
  return () => { removeEventListener('scroll', scrolled, { capture: true }); removeEventListener('resize', resized); document.removeEventListener('pointermove', move); document.documentElement.removeEventListener('pointerleave', leave); leave() }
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
 * was; it is measured, and everything is set right again. Nothing of this is ever painted. What was removed then
 * simply stays as itself, out of the flow, where it was, and fades.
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
    for (const [node, at] of removed) if (node.isConnected || node.parentNode || !at.parent.isConnected || skip(node, at.parent)) removed.delete(node)   // still has a parent: put away to come back, not removed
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
    // What was removed stays as itself where it is now, out of the flow, and fades: the browser has just worked out
    // how it looks, and a copy would make it do that again (rule ten).
    const pictures = []
    ghosts.forEach(([ghost, at], index) => {
      const { rect, width, height } = places[index]
      if (width < 1 || height < 1 || rect.bottom < -80 || rect.top > innerHeight + 80) { ghost.remove(); return }
      for (const part of [ghost, ...ghost.querySelectorAll('[id], [name], [autofocus], dialog, [popover]')]) { if (part !== ghost && part.matches('dialog, [popover]')) { part.remove(); continue } part.removeAttribute('id'); part.removeAttribute('name'); part.removeAttribute('autofocus') }
      for (const sheet of styles.get(at.parent) ?? []) ghost.append(sheet.cloneNode(true))
      ghost.classList.add('dl-ghost'); ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true
      Object.assign(ghost.style, { position: 'absolute', left: '0', top: '0', width: width + 'px', height: height + 'px', margin: '0', boxSizing: 'border-box', pointerEvents: 'none', transition: 'none' })
      pictures.push({ ghost, rect })
    })
    for (const [node, display] of hidden) node.style.display = display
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
  const observer = new MutationObserver((all) => {
    const moving = [...flying], records = moving.length ? all.filter(record => !moving.some(surface => surface.contains(record.target))) : all   // a surface in flight moves its contents itself
    if (!records.length) return
    try { settle(records) } catch { /* A nicety must never break the page: the change simply shows as it is. */ }
    observer.takeRecords()                               // what settle() itself put in and took out
  })
  observer.observe(scope, { childList: true, subtree: true, characterData: true })
  return () => { observer.disconnect(); scope.classList.remove('dl-flow') }
}
