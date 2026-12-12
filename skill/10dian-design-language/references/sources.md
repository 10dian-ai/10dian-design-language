# 来源

每条规则背后的材料。用户质疑某条规则，或者要在两种做法之间取舍时，回到这里。引用时用自己的话转述，不要大段照抄原文。

## 苹果

| 材料 | 支撑什么 |
|---|---|
| [人机界面指南 · Motion](https://developer.apple.com/design/human-interface-guidelines/motion) | 规则六：动效要有目的、可以关、不让人等；经常发生的操作一般不加动效 |
| [人机界面指南 · Pointing devices](https://developer.apple.com/design/human-interface-guidelines/pointing-devices) | 规则三：「抬起」效果（视差、放大、投影、柔和的高光）用在四周有空间的元素上；密排的元素不放大 |
| [人机界面指南 · Materials](https://developer.apple.com/design/human-interface-guidelines/materials) | 规则八：玻璃属于控件和导航这一层，不要用在内容层，要省着用；内容层用更厚的普通材质；文字多的浮层用会模糊并调整亮度的那一种；材质上的文字要用为它设计的颜色 |
| [WWDC 2018 · Designing Fluid Interfaces](https://developer.apple.com/videos/play/wwdc2018/803/) | 规则一、二、六：按下的瞬间就响应；东西从哪条路出去就从哪条路回来；随时可以打断和改主意 |
| [WWDC 2023 · Animate with springs](https://developer.apple.com/videos/play/wwdc2023/10158/) | 规则四：弹簧用时长加回弹两个参数；各档回弹的观感 |
| [WWDC 2024 · Enhance your UI animations and transitions](https://developer.apple.com/videos/play/wwdc2024/10145/) | 规则二：缩放转场，被点的那一格变形成新页面，全程可打断 |
| [WWDC 2025 · Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/)、[Adopting Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass) | 规则八：玻璃最适合导航层；不要叠在别的玻璃上；不要滥用 |

## 其他

| 材料 | 支撑什么 |
|---|---|
| [尼尔森诺曼集团 · 响应时间的三个门槛](https://www.nngroup.com/articles/website-response-times/) | 0.1 秒、1 秒、10 秒 |
| [Vercel · Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines) | 规则一、七：加载时保留原文字；转圈延迟出现并至少停一会儿；成功率高的操作先更新界面；动效能被打断；不写 `transition: all` |
| [Emil Kowalski · 动效规范](https://github.com/emilkowalski/skills/blob/main/skills/review-animations/STANDARDS.md) | 规则五：按下 100 到 160 ms；不从 0 开始放大；界面上不用缓入；高频操作不加动画；悬停的位移只在有鼠标的设备上启用 |
| [Linear 为什么快](https://performance.dev/how-is-linear-so-fast-a-technical-breakdown) | 规则一：先改本地，再同步服务器 |
| [Chrome · Interactive Content Reveal](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/interactive-content-reveal) | 规则三的实现：脚本只写坐标，光由渐变画，边缘那一圈用遮罩抠出来 |
| [web.dev · 同文档视图过渡成为 Baseline](https://web.dev/blog/same-document-view-transitions-are-now-baseline-newly-available) | 视图过渡在新页准备好之前冻住画面，所以换页不用它（规则十） |
| [迈从 M HUB 网页驱动的公开镜像](https://github.com/tri2820/mchose-hub) | 规则五的参照：卡片悬停放大到 102%、0.4 秒；出现类的动效从 70% 到 85% 起步；时长集中在 0.2、0.3、0.5 秒；卡片用 16 到 20 px 的背景模糊 |
| 微软 Fluent 的「显现高光」 | 规则三：靠近光标的边框被照亮，包括相邻的元素 |

## 自己量出来的

| 数字 | 怎么来的 |
|---|---|
| 一个 41 页的后台面板：88% 的过渡不超过 0.18 秒；381 处禁用绑定里 336 处绑在同一个标志上；开关 283 到 365 ms 才变；导入 2.7 MB 要干等 3.3 到 9.2 秒 | 读源码计数，加上在限速网络下用浏览器自动化计时 |
| 遮罩整屏模糊：弹窗开合的 1.5 秒里 54 帧；去掉后 91 帧；只让弹窗自己模糊是 85 帧 | 没有显卡加速的无头浏览器。只能说明相对的代价，绝对数字要在目标机器上量 |
| 提示词类的中文文本 gzip 后约为原来的五分之二 | 用 15 份中文文档包装成 JSON 实测，2.54 分之一 |

## 和参考材料不一样的两处

- Emil Kowalski 的规范认为弹窗应该留在正中缩放，只有菜单、浮层这类才从触发位置放大。这里弹窗也从被按的元素展开：一致性更重要，一部分有、一部分没有的代价比偏离这条建议的代价大。
- 苹果说经常发生的操作一般不要加动效。这里保留了按下和悬停的回应，但做得小而快；展开和收回只发生在「出现新东西」的时候。
