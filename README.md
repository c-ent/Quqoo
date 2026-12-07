# Quqoo — Agent Context

Context and specification files for **Quqoo** (Next.js App Router + Tailwind CSS + PostgreSQL + `@google/genai` on Vercel), configured for Claude Code, Cursor, GitHub Copilot, Codex, Antigravity, and Gemini CLI.

## Files
| File | Loaded | Purpose |
| --- | --- | --- |
| `AGENTS.md` | Every session | Commands, stack rules, boundaries, workflow, and doc pointers |
| `CLAUDE.md` | Every session | One line, `@AGENTS.md` for Claude Code |
| `docs/agent/spec.md` | On demand | Product requirements (`R1`–`R9`) and acceptance criteria |
| `docs/agent/roadmap.md` | On demand | Ordered single-session task queue (`T1`–`T12`) |
| `docs/agent/architecture.md` | On demand | Module boundaries, data flow, storage model, and decisions |
| `docs/agent/conventions.md` | On demand | Coding, testing, and commit conventions |
| `docs/agent/ui.md` | On demand | UI status semantics, layout rules, and pending theme decisions |
| `docs/agent/progress.md` | Start of session | Current task state and open questions |
| `docs/agent/completed.md` | End of session | Completed task log |
| `.agents/skills/*` | On demand | Reusable multi-step procedures |
