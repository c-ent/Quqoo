# Conventions

Read this when unsure how something is done here. Only rules that the linter, formatter and compiler do not enforce. A rule that a tool can enforce belongs in that tool's config, not here. Rules every session needs are in `AGENTS.md`.

## Next.js and Gemini SDK

- Keep all `@google/genai` client instantiation and `process.env.GEMINI_API_KEY` access strictly inside server-only modules (`src/app/api/` or `server-only` helpers).
- Client components handle clipboard text/image events, image compression, and 1-second timer ticks; fetch initial dashboard state in Server Components and mutate via Route Handlers or Server Actions.

## Time and quota calculations

- Store all timestamps in UTC ISO-8601 format (`resets_at`, `logged_at`, `updated_at`).
- Always pass the client's local ISO timestamp (including timezone offset) when parsing screenshots so relative durations ("resets in 4h 10m") resolve accurately.
- Pure functions in `src/domain/` that check expiration, status buckets, or remaining time must accept `now: Date` as an explicit argument so tests can control time deterministically.

## Data and errors

- Validate all external inputs—vision model JSON responses, `/api/parse` text payloads, `POST /api/usage` payloads, and form submissions—with Zod at the API boundary before passing data to `src/data/`.
- Never silently swallow vision parsing failures; return a structured error code so the UI opens the Quick-Edit toast in manual fallback mode.

## Tests

- Unit tests sit beside the module they test (`*.test.ts`).
- Every bug fix in quota math, reset rollover, or parser response normalization must include a regression test that fails without the fix.

## Commits

- Commit messages follow Conventional Commits: `<type>: <short summary>`, or `<type>(<scope>): <short summary>`, in the imperative mood and lowercase after the colon (`feat: add clipboard screenshot paste handler`, `fix(domain): handle expired rolling window rollover`).
- Use one of these types:

| Type | Used for |
| :--- | :--- |
| `feat` | Adding a new feature |
| `fix` | Fixing a bug |
| `chore` | Maintenance, dependencies, build tasks or config updates (no production code change) |
| `docs` | Documentation updates (README, comments) |
| `refactor` | Code restructuring that neither fixes a bug nor adds a feature |
| `style` | Formatting, missing semicolons, whitespace (no code logic change) |
| `test` | Adding or updating tests |
| `perf` | Performance improvements |

- One kind of change per commit. If a change needs two types, split it into two commits.

## Comments and docs

- A comment says why the code is the way it is, not what a standard API does.
- No history in code comments: no dated notes, "used to", "was removed" or commit ids.
- Docs state facts plainly. Who decided what, and when, is in git history. A date stays only where it is part of the fact.
- Remove leftover code (unused files, exports, constants) instead of leaving a note that it is unused.
- A rule goes here after the same mistake has been corrected twice.
