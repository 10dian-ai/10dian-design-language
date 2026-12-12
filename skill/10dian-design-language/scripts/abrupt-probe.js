// Counts what appears or disappears in a single frame. Add it to a page before its own scripts run (Playwright:
// context.addInitScript({ path })), set window.__label to the name of the action about to be performed, perform it,
// wait about a second, then read window.__log: one entry per element that was on screen a frame after it was added
// with nothing animating on it or above it ("appeared"), or that was removed without having just been animated and
// without leaving a picture of itself behind ("gone"). The aim after a retrofit is an empty log.
window.__log = []; window.__label = ''; window.__vt = 0
{
  const animate = Element.prototype.animate
  Element.prototype.animate = function (frames, options) { const ms = typeof options === 'number' ? options : (options?.duration || 0) + (options?.delay || 0); this.__until = performance.now() + ms; return animate.call(this, frames, options) }
  for (const type of ['transitionend', 'animationend', 'transitionrun', 'animationstart']) document.addEventListener(type, (event) => { if (event.target instanceof Element) event.target.__until = performance.now() + (type.endsWith('end') ? 0 : 400) }, true)
  const start = document.startViewTransition?.bind(document)
  if (start) document.startViewTransition = (update) => { window.__vt++; const transition = start(update); transition.finished.finally(() => setTimeout(() => { window.__vt-- }, 0)); return transition }
  // Moving: an animation runs on it or above it, or script is drawing it or something above it frame by frame (will-change is set for exactly that long).
  const moving = (node) => { for (let at = node; at && at.nodeType === 1; at = at.parentElement) if (at.style.willChange || at.getAnimations().some(item => item.playState === 'running')) return true; return false }
  const name = node => node.tagName.toLowerCase() + '.' + [...node.classList].slice(0, 2).join('.') + ' "' + (node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28) + '"'
  const shown = (node) => { const rect = node.getBoundingClientRect(), style = getComputedStyle(node); return rect.width * rect.height > 40 && rect.bottom > 0 && rect.top < innerHeight && style.visibility !== 'hidden' && +style.opacity > 0.01 }
  const watch = () => new MutationObserver((records) => {
    if (!window.__label) return
    const label = window.__label, added = new Set(), removed = new Map()
    for (const record of records) {
      for (const node of record.addedNodes) if (node.nodeType === 1 && !node.classList.contains('dl-ghost') && !node.classList.contains('dl-face')) { if (removed.has(node)) removed.delete(node); else added.add(node) }
      for (const node of record.removedNodes) if (node.nodeType === 1 && !node.classList.contains('dl-ghost') && !node.classList.contains('dl-face') && !/^(STYLE|SCRIPT|LINK)$/.test(node.tagName)) { if (added.has(node)) added.delete(node); else removed.set(node, { parent: record.target, at: performance.now(), until: node.__until || 0, leaving: /leave/.test(String(node.className)) }) }
    }
    const transition = window.__vt > 0
    for (const [node, info] of removed) {
      if (transition || info.leaving || info.at - info.until < 120 || !((node.textContent || '').trim() || node.querySelector?.('img, input, svg'))) continue
      requestAnimationFrame(() => { if (info.parent.isConnected && !info.parent.querySelector(':scope > .dl-ghost') && !info.parent.parentElement?.querySelector(':scope > .dl-ghost') && !document.querySelector('body > .dl-ghost')) window.__log.push({ label, kind: 'gone', what: name(node) }) })
    }
    requestAnimationFrame(() => requestAnimationFrame(() => { for (const node of added) if (node.isConnected && shown(node) && !moving(node) && !transition && !(window.__vt > 0)) window.__log.push({ label, kind: 'appeared', what: name(node) }) }))
  }).observe(document.documentElement, { childList: true, subtree: true })
  document.documentElement ? watch() : document.addEventListener('DOMContentLoaded', watch)
}
