#!/usr/bin/env node
// Turn a spring given as (duration, bounce) into a CSS linear() easing.
//   node spring.mjs 0.42 0.18          one curve
//   node spring.mjs                    the three curves of the design language, as CSS custom properties
// duration: the perceptual duration in seconds (how long it feels). bounce: 0 = no overshoot, 0.15 = brisk,
// 0.3 = visibly bouncy; above about 0.4 is too much for interface elements.
export function springCurve(duration = 0.42, bounce = 0.18, points = 28) {
  const zeta = 1 - bounce, w0 = (2 * Math.PI) / duration, wd = w0 * Math.sqrt(Math.max(0, 1 - zeta * zeta))
  const at = t => zeta >= 1 ? 1 - Math.exp(-w0 * t) * (1 + w0 * t) : 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t))
  let settle = duration, peak = 1
  for (let t = 0; t < 4; t += 0.002) { const value = at(t); if (Math.abs(value - 1) > 0.001) settle = t + 0.002; if (value > peak) peak = value }
  const stops = Array.from({ length: points + 1 }, (_, i) => i === points ? 1 : +at(settle * i / points).toFixed(4))
  return { ms: Math.round(settle * 1000), overshoot: +((peak - 1) * 100).toFixed(1), easing: 'linear(' + stops.join(', ') + ')' }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [duration, bounce] = process.argv.slice(2).map(Number)
  if (Number.isFinite(duration)) {
    const curve = springCurve(duration, Number.isFinite(bounce) ? bounce : 0)
    console.log(`settles in ${curve.ms} ms, overshoot ${curve.overshoot}%\n${curve.easing}`)
  } else {
    for (const [name, d, b] of [['-snappy', 0.30, 0], ['', 0.42, 0.18], ['-bouncy', 0.50, 0.30]]) {
      const curve = springCurve(d, b)
      console.log(`  /* duration ${d}s, bounce ${b}: settles in ${curve.ms} ms, overshoot ${curve.overshoot}% */\n  --dl-spring${name}: ${curve.easing};\n  --dl-spring${name}-t: ${curve.ms}ms;`)
    }
  }
}
