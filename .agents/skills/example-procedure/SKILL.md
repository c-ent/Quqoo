---
name: example-procedure
description: Use when adding a new repeatable multi-step workflow to Quqoo. Replace this with a real procedure or delete this folder.
---

# Procedure template

Use this for multi-step procedures that are too long for AGENTS.md. It loads only when the task matches the description above.

1. Read `docs/agent/spec.md` and `docs/agent/architecture.md` for the relevant module boundaries.
2. Implement the change and add co-located unit tests.
3. Run `pnpm build`, `pnpm typecheck`, and `pnpm test`, then update `docs/agent/progress.md`.
