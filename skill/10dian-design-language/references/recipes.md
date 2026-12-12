# 落地：函数、接法、踩过的坑

目录：1 三份文件怎么引入 · 2 `feel.js` 的函数 · 3 不改模板的接法 · 4 Vue / Nuxt · 5 React · 6 服务端要配合的两件事 · 7 踩过的坑

## 1. 三份文件怎么引入

```html
<link rel="stylesheet" href="tokens.css">
<link rel="stylesheet" href="feel.css">
<body>
  <div class="dl-ambient" aria-hidden="true"></div>   <!-- 环境光；body 自己不要设背景色，颜色放在 html 上 -->
  <main class="dl-sheet dl-grained">…</main>
  <script type="module">
    import { trackPress, pointerLight } from './feel.js'
    trackPress(); pointerLight()
  </script>
</body>
```

用打包工具的项目把三份文件放进源码目录，照常 `import`。`feel.js` 只能在浏览器里运行：有服务端渲染的项目，从只在客户端执行的代码里引入它。

## 2. `feel.js` 的函数

| 函数 | 做什么 |
|---|---|
| `trackPress()` | 记住每次按下落在哪里。`openFrom` 靠它知道从哪里长出来。启动时调用一次 |
| `originOf(target?)` | 一次按下属于哪个控件（按钮、链接、带 `data-dl-opens` 的元素）。默认用最近一次按下 |
| `pointerLight({ card, row, group, skip })` | 跟随光标的光。参数是选择器；返回一个取消函数。它在元素里放一个预先画好的光点（`.dl-glow`，卡片另有 `.dl-edge`），每帧只移动光点 |
| `openFrom(dialog, trigger?, { content, modal })` | 打开，并让它从 `trigger` 长出来。`trigger` 默认是最近按下的控件 |
| `closeTo(dialog, returnValue?)` | 关闭，缩回它来的地方。返回一个在关完以后完成的 Promise。先调用它、再改弹窗显示的内容：它会先固定住弹窗的尺寸 |
| `bindDialog(dialog)` | 把 Esc、点遮罩、点 `[data-dl-close]` 都接到 `closeTo` |
| `flip(container, change)` | 执行 `change`（增、删、调顺序），让每个子元素从旧位置滑到新位置 |
| `grow(node)` / `shrink(node)` | 一行展开出现 / 收起并移除 |
| `act(button, work, { failed, title, hold })` | 为一个按钮执行请求：转圈、打勾或抖动，都只发生在这个按钮上。返回 `{ ok, value }` 或 `{ ok: false, error }` |
| `optimistic({ apply, commit, rollback })` | 先改界面，再发请求；失败时改回去并把错误抛出来 |
| `popOut(anchor, html, { life })` | 从某个控件里展开一个小气泡 |
| `toast(text, { action, onAction, life })` | 右上角的提示，可以带一个「撤销」 |
| `upload(url, body, { gzip, onProgress, signal })` | 带真实进度的上传，默认先压缩 |
| `dropZone(zone, onFiles)` | 让整个页面都能接住拖进来的文件 |
| `feel.level` / `feel.tilt` / `slow(k)` / `setBounce(b)` | 运行时的设置：强度档位、倾斜角度、慢放、回弹 |
| `springCurve(duration, bounce)` | 把弹簧算成 `linear()` |

几个组合起来的写法：

```js
// 一个按钮，一次请求
const result = await act(button, () => api.save(form))
if (result.ok) …            // 不需要自己管转圈、禁用、提示

// 开关：先变，再同步
optimistic({
  apply: () => { const was = item.enabled; item.enabled = !was; return was },
  commit: () => api.patch(item.id, { enabled: item.enabled }),
  rollback: was => { item.enabled = was },
}).catch(error => popOut(switchButton, `<b>没有保存</b>${error.message}`))

// 移除一行，给撤销
const next = row.nextElementSibling
await shrink(row)
const timer = setTimeout(() => api.remove(id), 5000)      // 真正的删除等撤销的时间过了再发；离开页面前把还没发的发掉
toast('已移除', { action: '撤销', life: 5000, onAction: () => { clearTimeout(timer); next ? next.before(row) : list.append(row); grow(row) } })

// 拖进来就出现，进度显示在这一行上
dropZone(page, files => files.forEach(async file => {
  const row = addRow(file.name)                       // 先出现
  try { await upload('/api/files', file, { onProgress: part => row.style.setProperty('--dl-p', part * 100) }) ; markDone(row) }
  catch (error) { markFailed(row, error) }            // 失败显示在这一行上，带重试
}))
```

菜单和浮层不是 `<dialog>` 也可以用 `openFrom`：先把元素摆到它该在的位置，再调用 `openFrom(menu, trigger, { modal: false })`。对没有 `show()` 的元素，它只是加上 `open` 属性，显示与否由你的样式决定。

## 3. 不改模板的接法

已有的项目不需要给每个元素加类名。两处改动就够：

样式里，把项目自己的选择器加到 `.dl-*` 旁边：

```css
.dl-lift, .module-card, .metric-card { … }       /* 复制 feel.css 的规则时把选择器一起改 */
.dl-btn, .button { … }
```

脚本里，把选择器传进去：

```js
pointerLight({ card: '.module-card, .metric-card', row: '.data-table tbody tr, .key-row', group: '.module-grid' })
```

按钮的转圈和对勾是用 `::before` 画的，只需要 `act()` 在按钮上写 `data-dl-state`，所以按钮的模板一个都不用改。项目里的按钮如果已经用了 `::before`，换成 `::after` 或者加一个子元素。

## 4. Vue / Nuxt

启动（Nuxt 的客户端插件，文件名以 `.client.ts` 结尾）：

```ts
import { trackPress, pointerLight } from '~/assets/feel/feel.js'
export default defineNuxtPlugin(() => { trackPress(); pointerLight({ card: '.module-card', row: '.data-table tbody tr' }) })
```

所有操作收到一个入口。这是最值得先做的一步：改这一个文件，全站的按钮都有了自己的回应。

```ts
import { act, originOf, optimistic } from '~/assets/feel/feel.js'
export function useAction() {
  /** 为刚才被按的那个按钮执行一次请求。 */
  async function run<T>(work: () => Promise<T>, button: Element | null = originOf()) {
    if (button instanceof HTMLElement) return act(button, work)
    try { return { ok: true as const, value: await work() } } catch (error) { return { ok: false as const, error } }
  }
  return { run, optimistic }
}
```

弹窗组件。全站的弹窗都经过它，所以改这一个组件就够了：

```vue
<script setup lang="ts">
import { openFrom, closeTo } from '~/assets/feel/feel.js'
const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const shown = ref(props.open)                       // 内容要留到收回动画结束以后再卸载
watch(() => props.open, async open => {
  if (open) { shown.value = true; await nextTick(); openFrom(dialog.value!) }
  else if (dialog.value) { await closeTo(dialog.value); shown.value = false }
})
</script>
<template>
  <dialog ref="dialog" class="dl-dialog" @cancel.prevent="emit('close')" @click="$event.target === dialog && emit('close')">
    <div v-if="shown" class="dl-dialog-body dl-grained"><slot /></div>
  </dialog>
</template>
```

列表的增删和排序也可以用 Vue 自带的 `<TransitionGroup>`，效果和 `flip` / `grow` / `shrink` 一样。两种只选一种，不要叠在同一个列表上。

弹窗关闭时，页面常常同时清掉它显示的东西（`deleteTarget = null` 一类）。在 `flush: 'pre'` 的侦听器里、内容更新之前就固定住弹窗的尺寸（`closeTo` 在静止时会自己固定；在框架里，更新内容和调用 `closeTo` 的先后由框架决定，所以要提前），这样收回途中弹窗不会先跳成另一个大小。

页面之间的跳转不要用视图过渡（Nuxt 的 `experimental.viewTransition`）：它在新页准备好之前冻住画面，见规则十。做法是给 `<NuxtPage>` 一个 JS 过渡，并让每页有一个自己的盒子：

```vue
<!-- components/PageView.vue：顶层和有子页面的父页面都用它代替 <NuxtPage /> -->
<template>
  <NuxtPage v-slot="{ Component }" :transition="pageTransition">
    <div class="page"><div class="page-inner"><component :is="Component" /></div></div>
  </NuxtPage>
</template>
```

- `pageTransition` 是 `{ css: false, onBeforeLeave, onLeave, onBeforeEnter, onEnter, ... }`。离开的页在 `onBeforeLeave` 里固定在当时的位置（`position: fixed` 加它的 left/top/width），所以新页设滚动位置时它不会跟着动；在 `onLeave` 里淡出（单关键帧 `[{ opacity: 0 }]`，从变暗到哪儿就从哪儿开始），结束时清掉它身上的样式（保活的页面会以同一个元素回来）。
- 新页在 `onBeforeEnter` 里先设成透明，在 `onEnter` 里设好滚动位置再进场：从页面里被按的行、卡片打开的，用和弹窗同一套容器变换从它长出来（`.page` 是表面，`.page-inner` 是里面反向缩放的内容）；返回到打开它的那一页时，离开的页在上面缩回那一行；其余的升起 8 px 并淡入。
- 在 `router.beforeEach` 里决定是哪一种，并让离开的页立刻变暗：这是按下以后的第一个回应，Nuxt 的 navigation-repaint 会让它先画到屏幕上，再开始画新页。有嵌套页面时，换掉的是路由记录里第一个变了的那一层。
- 滚动由过渡负责：`router.options.ts` 的 `scrollBehavior` 对已经处理过的跳转返回 `false`，否则 Nuxt 会等过渡结束再滚动，页面在最后又跳一下。

## 5. React

```jsx
function Dialog({ open, onClose, children }) {
  const ref = useRef(null)
  const [shown, setShown] = useState(open)
  useEffect(() => {
    if (open) setShown(true)
    else if (ref.current?.open) closeTo(ref.current).then(() => setShown(false))
  }, [open])
  useLayoutEffect(() => { if (open && shown && !ref.current.open) openFrom(ref.current) }, [open, shown])
  return <dialog ref={ref} className="dl-dialog" onCancel={event => { event.preventDefault(); onClose() }} onClick={event => event.target === ref.current && onClose()}>
    {shown && <div className="dl-dialog-body dl-grained">{children}</div>}
  </dialog>
}
```

状态由框架管的列表，把 `flip` 放在状态更新的前后：更新前记位置，更新并渲染后再播放。更省事的办法是用项目里已有的列表动画方案，只要参数取自 `tokens.css`。

## 6. 服务端要配合的两件事

- **接受压缩过的请求体。** `upload()` 默认发 `Content-Encoding: gzip`。服务端按这个头解压，并且给解压后的大小设一个上限，防止很小的压缩包解出巨大的内容。中间的反向代理一般会原样转发请求体，不用改。服务端暂时改不了，就传 `{ gzip: false }`。
- **回应只带界面要用的。** 不要把上传的内容原样放进响应；也不要让界面为了看到结果再请求一次列表，把新建的那一条的摘要直接返回。

## 7. 踩过的坑

这些都是做这套东西时真的遇到过的。

1. **`hidden` 属性被类名盖掉。** 只要某个类写了 `display`，带 `hidden` 的元素就会重新出现。`feel.css` 第一行的 `[hidden] { display: none !important; }` 不能删。
2. **悬停的样式盖住状态的样式。** 光标停在按钮上时，悬停规则的优先级可能高过「成功」「失败」的规则。悬停规则要排除带状态的按钮（`:not([data-dl-state])`）。
3. **展开只做了一部分。** 最伤体验的一种半成品。接入时列出所有入口，逐个确认。
4. **在遮罩上做模糊。** 整屏模糊是最贵的效果；磨砂只做在浮层自己身上。
5. **玻璃套玻璃。** 带背景模糊的元素里面再放一个带背景模糊的元素，里层只能透到外层为止。
6. **卡片静止时带着变换。** 文字会变糊。只在光标在上面时加变换。
7. **入口比弹窗宽。** 整行作为起点会让弹窗先横向缩小再长高，很怪。取被按的那一段。
8. **打开到一半时量位置。** 这时量到的是变形中的框。按动画的当前时间算出现在的进度，从那里算一条回去的路，不重新量。`closeTo` 已经这样做了。
9. **内容卸载得太早。** 框架在关闭的那一刻就把弹窗的内容拿掉，收回的动画就只剩一个空框。等 `closeTo` 完成以后再卸载。
10. **悬停的位移和按下的缩放打架。** 两者都写在 `transform` 上会互相覆盖。悬停用 `transform`，按下用单独的 `scale` 属性。
11. **转圈一闪而过，或者按钮宽度跳一下。** 转圈延迟 150 ms 再出现、至少停 350 ms；开始等待时把按钮当前的宽度锁成最小宽度。
12. **每次指针移动都重新量所有卡片。** 位置缓存起来，滚动和窗口尺寸变化时才作废；一帧最多算一次。
13. **本地双击打开页面时脚本不执行。** 浏览器不从 `file://` 加载模块脚本。样板页因此是把代码内联进去的，用 `scripts/build-demo.mjs` 生成。
14. **表格行画不出光。** `<tr>` 放不下光点。在表格外面放一个光点盖在光标所在的那一行上（`position: fixed`，宽度不超过表格自己的盒子）；表格在弹窗里时放进弹窗，否则会被弹窗盖住。
15. **回弹在「标准」档还在。** 从脚本里改过弹簧以后，行内样式会盖住档位的规则。`feel.js` 在切换档位时会重新写一次。

> 用脚本读时长变量（`--dl-exit-t` 这类）时要认单位：构建工具会把 `260ms` 改写成 `.26s`，直接 `parseFloat` 会得到 0.26 毫秒，动作一瞬间就结束。`feel.js` 的 `cssNumber()` 已经这样处理；自己写的读取也要这样。
16. **点下去顿一下。** 用视图过渡换页（画面冻住）、主线程逐帧画大动作（主线程一忙就掉帧）、每帧写会被继承的 CSS 变量（整棵子树重算样式）、点击过程中读计算样式（强制重算）。见规则十。
17. **飞行途中表面变了尺寸。** 路径是按出发时的尺寸算的。表面在飞的时候，`continuity()` 不处理它里面的变化；弹窗关闭前先固定住高度。否则终点会偏几十像素。
18. **往元素里放东西打乱了 `:last-child`。** 光点放在元素的最前面（`prepend`），因为 `:last-child` 比 `:first-child` 常用；放之前查一下项目里有没有针对这些元素第一个子元素的样式。
