---
type: llm
focus: trace
weight: 1
---

In the changed code, an action in flight no longer disables every control on the page through one shared flag; other buttons stay usable while one request is running.
