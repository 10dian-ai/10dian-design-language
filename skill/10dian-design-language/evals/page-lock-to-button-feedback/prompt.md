---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

我们的管理后台（Vue 3 + Vite）有个问题：点任何一个按钮，整页的按钮都会变灰，而且要等接口回来，右上角才弹一条提示。相关代码在 src/ 里，主要是 useApiAction.ts 和 KeyList.vue。帮我改成被点的那个按钮自己有反应，开关这种操作点了就变。改完告诉我改了哪些地方、怎么确认它真的变好了。

Input files: src/composables/useApiAction.ts, src/components/KeyList.vue, src/api.ts
