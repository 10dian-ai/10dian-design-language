#!/usr/bin/env node
// Reads a frontend's source and counts the things the design language cares about: how large and how long its motion
// is, what answers a press, and what signs there are of waiting. Static only: it reads files, it runs nothing.
//   node audit.mjs <source-dir> [--json] [--lock busy,loading,pending,submitting]
// --lock: names of the flags that disable controls while something is in flight (to spot one lock for a whole page).
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, extname } from 'node:path'

const args = process.argv.slice(2), root = args.find(item => !item.startsWith('--'))
if (!root) { console.error('usage: node audit.mjs <source-dir> [--json] [--lock name,name]'); process.exit(2) }
const lockNames = (args.includes('--lock') ? args[args.indexOf('--lock') + 1] : 'busy,loading,pending,submitting,saving').split(',')
const SKIP = new Set(['node_modules', 'dist', 'build', '.output', '.nuxt', '.next', '.git', 'coverage', 'vendor'])
const STYLE = new Set(['.css', '.scss', '.sass', '.less', '.styl']), MARKUP = new Set(['.vue', '.svelte', '.html', '.astro']), CODE = new Set(['.js', '.mjs', '.ts', '.jsx', '.tsx'])
const files = []
;(function walk(dir) { for (const name of readdirSync(dir)) { if (SKIP.has(name)) continue; const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (STYLE.has(extname(name)) || MARKUP.has(extname(name)) || CODE.has(extname(name))) files.push(path) } })(root)

let css = '', markup = '', code = ''
for (const path of files) {
  const text = readFileSync(path, 'utf8'), kind = extname(path)
  if (STYLE.has(kind)) css += '\n' + text
  else if (MARKUP.has(kind)) { for (const block of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) css += '\n' + block[1]; markup += '\n' + text.replace(/<style[^>]*>[\s\S]*?<\/style>/g, ''); code += '\n' + text }
  else { code += '\n' + text; if (/\.(jsx|tsx)$/.test(path)) markup += '\n' + text }
}
css = css.replace(/\/\*[\s\S]*?\*\//g, '')
const count = (text, pattern) => (text.match(pattern) || []).length

// ---- custom properties, so that var(--duration) can be read as a number ----
const variables = {}
for (const found of css.matchAll(/(--[\w-]+)\s*:\s*([^;}\n]+)/g)) if (!(found[1] in variables)) variables[found[1]] = found[2].trim()
const resolve = value => { for (let pass = 0; pass < 3 && value.includes('var('); pass++) value = value.replace(/var\((--[\w-]+)(?:\s*,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, (_, name, fallback) => variables[name] ?? fallback ?? ''); return value }
const parts = value => { const out = []; let depth = 0, current = ''; for (const mark of value) { if (mark === '(') depth++; if (mark === ')') depth--; if (mark === ',' && depth === 0) { out.push(current); current = '' } else current += mark } out.push(current); return out }
const seconds = text => { const found = text.match(/(\d*\.?\d+)(ms|s)\b/); return found ? (found[2] === 'ms' ? +found[1] / 1000 : +found[1]) : null }

// ---- how long: every transition, per animated property ----
const durations = []; let declarations = 0, all = 0, easeIn = 0
for (const found of css.matchAll(/(?<![\w-])transition\s*:\s*([^;}\n]+)/g)) {
  const value = resolve(found[1]); if (/^\s*none/.test(value)) continue
  const list = parts(value).map(part => ({ part, time: seconds(part) })).filter(item => item.time !== null)
  if (!list.length) continue
  declarations++
  for (const item of list) { durations.push(item.time); if (/(^|\s)all(\s|$)/.test(item.part)) all++; if (/ease-in(?!-out)/.test(item.part)) easeIn++ }
}
for (const found of css.matchAll(/(?<![\w-])animation\s*:\s*([^;}\n]+)/g)) if (/ease-in(?!-out)/.test(resolve(found[1]))) easeIn++
const short = durations.filter(time => time <= 0.18).length
const histogram = Object.entries(durations.reduce((table, time) => { table[time] = (table[time] || 0) + 1; return table }, {})).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([time, times]) => `${time}s × ${times}`)

// ---- how large: scale and travel ----
const scales = [...css.matchAll(/scale(?:3d|X|Y)?\(\s*(-?\d*\.?\d+)/g), ...css.matchAll(/(?<![\w-])scale\s*:\s*(-?\d*\.?\d+)/g)].map(found => +found[1]).filter(value => Number.isFinite(value))
const fromNothing = scales.filter(value => value === 0).length
const deltas = scales.filter(value => value > 0).map(value => Math.abs(1 - value))
const travel = [...css.matchAll(/translate(?:3d|X|Y)?\(([^)]*)\)/g)].flatMap(found => [...found[1].matchAll(/(-?\d*\.?\d+)px/g)].map(px => Math.abs(+px[1])))

// ---- what a hover does ----
const COLOUR = /^(color|background|background-color|border|border-color|border-(top|right|bottom|left)-color|outline|outline-color|fill|stroke|opacity|text-decoration[\w-]*|cursor|filter)$/
const MOVES = /^(transform|scale|translate|rotate|box-shadow|width|height|padding|margin|top|left|right|bottom|inset)$/
let hoverColour = 0, hoverMoves = 0
for (const found of css.matchAll(/([^{}]*:hover[^{}]*)\{([^{}]*)\}/g)) {
  const names = [...found[2].matchAll(/(?:^|;)\s*([\w-]+)\s*:/g)].map(item => item[1]).filter(name => !name.startsWith('--'))
  if (!names.length) continue
  if (names.some(name => MOVES.test(name))) hoverMoves++; else if (names.every(name => COLOUR.test(name))) hoverColour++
}

// ---- what answers a press ----
const buttons = count(markup, /<button\b/g) + count(markup, /<(?:[A-Z]\w*Button|el-button|a-button|n-button|v-btn)\b/g)
const disabled = [...markup.matchAll(/(?<![\w:-]):?disabled\s*=\s*(?:"([^"]*)"|\{([^}]*)\})/g)].map(found => found[1] ?? found[2] ?? '')
const lockUse = Object.fromEntries(lockNames.map(name => [name, disabled.filter(text => new RegExp(`(?<![\\w.])${name}\\b`).test(text)).length]).filter(([, times]) => times))
const locked = disabled.filter(text => lockNames.some(name => new RegExp(`(?<![\\w.])${name}\\b`).test(text))).length
const spinners = count(markup, /class="[^"]*\b(spin|spinner|spinning|loading)\b/g) + count(markup, /<(?:Spinner|Loading|[A-Z]\w*Spinner)\b/g)

// ---- signs of waiting ----
const refetch = count(code, /await\s+(?:Promise\.all\(\[\s*)?(?:refresh\w*|refetch\w*|reload\w*|fetch\w*List|load\w*)\(/g) + count(code, /invalidateQueries\(|\.refetch\(/g)
const optimistic = count(code, /optimistic|onMutate|setQueryData\(/gi)
const progress = count(code, /upload\.onprogress|onUploadProgress|\.upload\.addEventListener/g)
const dropTargets = count(code, /@drop\b|ondrop\b|onDrop\b|addEventListener\(\s*['"]drop['"]/g)

// ---- movement in lists and between views ----
const listMotion = count(code, /<Transition(?:Group)?\b|<transition(?:-group)?\b|AnimatePresence|<motion\.|v-auto-animate|useAutoAnimate|\.animate\(\s*\[/g)
const viewTransitions = count(code, /startViewTransition|viewTransition|view-transition-name/g)

// ---- cost and care ----
const blur = count(css, /backdrop-filter\s*:(?!\s*none)/g)
const veilBlur = [...css.matchAll(/([^{}]*)\{([^{}]*backdrop-filter\s*:(?!\s*none)[^{}]*)\}/g)].filter(found => /::backdrop|overlay|backdrop|scrim|mask|veil/i.test(found[1])).length
const reducedMotion = count(css + code, /prefers-reduced-motion/g), reducedGlass = count(css + code, /prefers-reduced-transparency|prefers-contrast/g), hoverGate = count(css + code, /\(\s*hover\s*:\s*hover\s*\)/g)

const percent = (part, whole) => whole ? Math.round(part / whole * 100) : 0
const report = {
  files: files.length,
  amplitude: { transitionDeclarations: declarations, animatedProperties: durations.length, at180msOrLess: short, shareShort: percent(short, durations.length), commonDurations: histogram, largestScaleChange: deltas.length ? +(Math.max(...deltas) * 100).toFixed(1) : 0, medianScaleChange: deltas.length ? +(deltas.sort((a, b) => a - b)[Math.floor(deltas.length / 2)] * 100).toFixed(1) : 0, scaleChangeNineInTen: deltas.length ? +(deltas[Math.floor(deltas.length * 0.9)] * 100).toFixed(1) : 0, largestTravelPx: travel.length ? Math.max(...travel) : 0, hoverRulesColourOnly: hoverColour, hoverRulesThatMove: hoverMoves },
  feedback: { buttons, disabledBindings: disabled.length, boundToAPageLock: locked, lockNames: lockUse, spinnerMarks: spinners },
  waiting: { refetchAfterAction: refetch, optimisticMarks: optimistic, uploadProgress: progress, dropTargets },
  movement: { listOrPresenceMotion: listMotion, viewTransitions },
  care: { transitionAll: all, easeIn, scaleFromZero: fromNothing, backdropBlurs: blur, blurOnAVeil: veilBlur, reducedMotion, reducedTransparencyOrContrast: reducedGlass, hoverGates: hoverGate },
}
if (args.includes('--json')) { console.log(JSON.stringify(report, null, 2)); process.exit(0) }

const a = report.amplitude, f = report.feedback, w = report.waiting, c = report.care, flags = []
if (a.animatedProperties && a.shareShort >= 70) flags.push(`幅度：${a.shareShort}% 的过渡不超过 0.18 秒，动效基本看不见`)
if (a.hoverRulesColourOnly > a.hoverRulesThatMove * 2) flags.push(`幅度：${a.hoverRulesColourOnly} 条悬停规则只换颜色，会动的只有 ${a.hoverRulesThatMove} 条`)
if (f.disabledBindings && f.boundToAPageLock / f.disabledBindings >= 0.5) flags.push(`反馈：${f.boundToAPageLock} 处禁用绑在同一类标志上（${Object.keys(f.lockNames).join('、')}），很可能是点一个按钮整页一起变灰`)
if (f.buttons && f.spinnerMarks < f.buttons * 0.2) flags.push(`反馈：${f.buttons} 个按钮，带转圈标记的只有 ${f.spinnerMarks} 处`)
if (w.refetchAfterAction >= 10 && w.optimisticMarks < w.refetchAfterAction / 4) flags.push(`等待：${w.refetchAfterAction} 处是操作后再拉一次数据，乐观更新的痕迹只有 ${w.optimisticMarks} 处`)
if (!w.dropTargets) flags.push('等待：没有任何拖放处理，上传只能点选文件')
if (!report.movement.listOrPresenceMotion) flags.push('幅度：列表增删和排序没有任何过渡')
if (c.blurOnAVeil) flags.push(`性能：${c.blurOnAVeil} 处在遮罩上做模糊，整屏模糊是最贵的效果`)
if (c.transitionAll) flags.push(`性能：${c.transitionAll} 处 transition: all`)
if (c.scaleFromZero) flags.push(`质感：${c.scaleFromZero} 处从 scale(0) 开始放大`)
if (c.easeIn) flags.push(`质感：${c.easeIn} 处用了 ease-in`)
if (a.animatedProperties && !c.reducedMotion) flags.push('无障碍：没有处理 prefers-reduced-motion')
console.log(`${relative(process.cwd(), root) || root}：${report.files} 个文件

幅度
  过渡：${a.transitionDeclarations} 条声明，作用在 ${a.animatedProperties} 项属性上；${a.at180msOrLess} 项（${a.shareShort}%）不超过 0.18 秒
  最常见的时长：${a.commonDurations.join('，') || '无'}
  缩放：变化的中位数 ${a.medianScaleChange}%，九成在 ${a.scaleChangeNineInTen}% 以内，最大 ${a.largestScaleChange}%；位移：最大 ${a.largestTravelPx} px
  悬停：只换颜色的规则 ${a.hoverRulesColourOnly} 条，会动的 ${a.hoverRulesThatMove} 条
反馈
  按钮 ${f.buttons} 个；禁用绑定 ${f.disabledBindings} 处，其中 ${f.boundToAPageLock} 处绑在 ${JSON.stringify(f.lockNames)} 上；转圈标记 ${f.spinnerMarks} 处
等待
  操作后重新拉数据 ${w.refetchAfterAction} 处；乐观更新痕迹 ${w.optimisticMarks} 处；上传进度 ${w.uploadProgress} 处；拖放 ${w.dropTargets} 处
移动
  列表或出现/消失的过渡 ${report.movement.listOrPresenceMotion} 处；视图过渡 ${report.movement.viewTransitions} 处
注意
  transition: all ${c.transitionAll}；ease-in ${c.easeIn}；scale(0) ${c.scaleFromZero}；背景模糊 ${c.backdropBlurs}（遮罩上 ${c.blurOnAVeil}）；减少动态效果 ${c.reducedMotion}；降低透明度或增强对比 ${c.reducedTransparencyOrContrast}；悬停门控 ${c.hoverGates}

${flags.length ? '值得先看的：\n' + flags.map(flag => '  - ' + flag).join('\n') : '没有发现明显的问题。'}
这些是读源码数出来的，只能指方向；点下去到看到结果要多久，用 measure.mjs 在浏览器里量。`)
