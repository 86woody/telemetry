---
name: code-review
description: Review local unstaged changes when asked for a read-only review.
---

1. Inspect unstaged changes with `git diff`. If there are none, report that and stop.
2. Read affected files to confirm the context of each change.
3. Summarize actionable findings with file locations and evidence. Mention any missing context.

Do not change files, commit or push. If a command fails, explain what is missing and stop.
