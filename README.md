# 10dian 设计语言

一套关于界面「摸起来怎么样」的规则、参数和现成代码：点下去有没有回应，东西从哪里出现、回到哪里去，等待的时候看到什么，光和材质怎么用。

它是从一次真实的后台改造里量出来的，所以每一条都能量、能验收。版本 0.2，2026-12-13。

## 十条规则

1. **先回应，再等待。** 按下的下一帧就有变化；只有被按的那个控件表示「正在处理」；能先变的状态先变。能按的东西按下去都要有反应，不只是按钮。
2. **从哪来，回哪去。** 打开的东西第一帧就是被按的那个东西（位置、大小重合，穿着它的样子，不透明），长成新东西；关掉时原路变回去，最后一帧又落在它身上。不许在旁边淡入，不许缩到附近就消失。没有例外。
3. **光跟着光标走。** 卡片有柔光、边缘提亮、倾斜和浮起；密排的行只有柔光。
4. **用弹簧。** 时长加回弹两个参数；关闭和收回不回弹。
5. **幅度看得见。** 展开至少变 10%；高频的回应小而快。
6. **随时能打断，也能关掉；每台设备是同一套。** 不让人等动画；三档强度；核心动作的路径由脚本算，不依赖新浏览器特性；触屏有和悬停对应的反馈；系统的辅助设置要不要压过面板的选择，由使用方明确决定并写在界面上。
7. **等待要看得见进度。** 上传有百分比；东西一放下就出现在列表里。
8. **玻璃只用在浮起来的东西上。** 内容是纸，卡片是厚玻璃，弹窗和提示才是会模糊的玻璃。
9. **任何变化都要有过程。** 页面上的东西不在一帧之内出现、消失或变高变矮：新的淡入落定，旧的原位淡出，容器滑到新高度，换页交叠。没有例外。
10. **按下去的那一刻不卡。** 大动作的路径预先算好交给合成器，逐帧只变 transform 和 opacity；不用视图过渡冻住画面；点击过程中不读样式、不写会被继承的变量；同样的操作改前改后各量一遍。

完整的说明、理由和出处在 [docs/design-language.md](docs/design-language.md)。

## 仓库里有什么

| 路径 | 是什么 |
|---|---|
| `docs/design-language.md` | 设计语言全文：怎么量、十条规则、参数、材质、性能预算、验收清单、来源 |
| `skill/10dian-design-language/` | 给编码助手用的 skill，也是所有代码的家 |
| `skill/10dian-design-language/assets/` | `tokens.css`（参数）、`feel.css`（样式）、`feel.js`（行为），没有依赖；`demo.html` 是把它们拼在一起的样板页 |
| `skill/10dian-design-language/scripts/` | `spring.mjs` 算弹簧曲线；`audit.mjs` 读源码做审计；`measure.mjs` 在浏览器里量等待；`abrupt-probe.js` 数一帧之内出现或消失的元素；`build-demo.mjs` 和 `check-demo.mjs` 生成并检查样板页 |
| `skill/10dian-design-language/references/` | 规则、参数、落地写法、审计流程、来源 |
| `skill/10dian-design-language/evals/` | 三个测试用例，用来检验 skill 好不好用 |
| `dist/10dian-design-language.skill` | 打包好的 skill |

## 先看样板

用浏览器直接打开 `skill/10dian-design-language/assets/demo.html`。顶上的滑块改的是 `tokens.css` 里的同名参数：强度、倾斜、光斑、玻璃、弹性，还有慢放。

## 在项目里用

把 `assets/` 里的 `tokens.css`、`feel.css`、`feel.js` 复制进项目：

```html
<link rel="stylesheet" href="tokens.css">
<link rel="stylesheet" href="feel.css">
<script type="module">
  import { trackPress, pointerLight, act, openFrom, closeTo } from './feel.js'
  trackPress(); pointerLight()
</script>
```

已有的项目不用给每个元素加类名：把自己的选择器加到 `.dl-*` 旁边，或者传给 `pointerLight()`。各框架的接法、每个函数的用法和踩过的坑在 [references/recipes.md](skill/10dian-design-language/references/recipes.md)。

改造已有的界面之前先量：

```sh
node skill/10dian-design-language/scripts/audit.mjs <前端源码目录>
node skill/10dian-design-language/scripts/measure.mjs <场景文件> --out before.json     # 需要 playwright
```

## 作为 skill 使用

`dist/10dian-design-language.skill` 是打包好的文件，导入到支持 skill 的编码助手里即可。也可以把 `skill/10dian-design-language/` 整个文件夹放进它的 skills 目录。之后做界面、改界面、审查界面，或者提到动效、手感、反馈、磨砂玻璃时，它会按这套语言来做。

## 改这套语言本身

参数只在 `assets/tokens.css` 里改。改完以后：

```sh
cd skill/10dian-design-language
node scripts/spring.mjs                 # 换了弹簧参数时，重新算 linear() 并贴回 tokens.css
node scripts/build-demo.mjs             # 重新生成 assets/demo.html
node scripts/check-demo.mjs             # 在无头浏览器里把样板页上的每一种回应点一遍（需要 playwright）
cd .. && rm -f ../dist/10dian-design-language.skill && zip -r ../dist/10dian-design-language.skill 10dian-design-language -x '10dian-design-language/evals/*'
```

规则有变化时，`docs/design-language.md` 和 `references/` 里对应的几处要一起改；数值以 `tokens.css` 为准。
