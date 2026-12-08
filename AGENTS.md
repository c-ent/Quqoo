# Quqoo

Universal AI quota, rate-limit, and credit tracker web app built with Next.js (App Router), TypeScript, Tailwind CSS, PostgreSQL (Supabase/Neon), the Gemini API (for screenshots), and deterministic text extraction (for copied usage text), deployed on Vercel.

## Commands

- Install: `pnpm install`
- Dev server: `pnpm dev`
- Build (must pass before finishing any task): `pnpm build`
- Typecheck: `pnpm typecheck`
- Tests, all: `pnpm test`
- Test one file: `pnpm vitest run path/to/file.test.ts`
- Lint one file: `pnpm eslint path/to/file.ts`

## Traps and conventions the code does not show

- Never integrate unofficial provider OAuth flows, session cookie scraping, or inference traffic proxies; Quqoo must stay zero-ban-risk by relying on user-pasted screenshots/text, manual triggers, and explicit webhook pushes.
- Use the official `@google/genai` SDK (`GoogleGenAI`) on the server only for screenshot parsing (`POST /api/parse`); never install legacy `@google/generative-ai` or expose `GEMINI_API_KEY` to client bundles. Copied usage text sent to `/api/parse` is handled free via `src/domain/text-extractor.ts`.
- Always pass the client's current local ISO-8601 timestamp alongside any screenshot or text sent to `/api/parse` so relative strings (such as "resets in 3h 20m") resolve to an exact UTC `resets_at` timestamp.
- A single quota meter can belong to a shared pool linked to multiple surfaces (such as Claude Web and Claude Code); always update the underlying meter record rather than duplicating quota state per surface.
- All time-dependent quota status calculations (`Available`, `Low`, `Cooling Down`) must accept `now: Date` as an explicit parameter instead of calling `new Date()` inside pure domain logic.
- Vercel serverless functions run on a read-only filesystem and enforce a 4.5 MB request body limit: always use hosted PostgreSQL (`DATABASE_URL`) rather than local SQLite files, and compress pasted clipboard images client-side before uploading to `/api/parse`.

## Boundaries

- **Always:** Run the build, typecheck and tests before finishing a task; update `docs/agent/progress.md` before ending a session.
- **Ask first:** Adding dependencies, changing the database schema or stored data format, changing auth or security rules, changing CI, adding tracking or paid features.
- **Never:** Commit secrets or `.env` files, edit generated files (`.next/`, `dist/`, `node_modules/`), skip or delete a failing test to make a task pass, build a task that is not the current one.

## Workflow

One task per session. A session starts with a clean context and ends when its task is verified and written down.

1. Read `docs/agent/progress.md`. If it names a current task, continue that task. If not, take the first `Todo` row in `docs/agent/roadmap.md` whose dependencies are `Done`, and write it into `progress.md` as the current task.
2. Build only that task. Its requirement is in `docs/agent/spec.md` under the id the row names.
3. Verify it: run the row's Verify check, then the build, typecheck and tests. Add or update a test for the behaviour the task changes.
4. Write it down: set the row to `Done`, add one line to `docs/agent/completed.md`, update `spec.md` or `architecture.md` if behaviour or structure changed, and clear the current task in `progress.md` with anything the next session needs to know.
5. End the session there. The next task starts in a new session, not in this one.

- A task that cannot pass its Verify check is not done. Set the row to `Blocked`, write the reason in `progress.md`, and end the session.
- Do not invent product behaviour. If a requirement is missing or unclear, add it under Open questions in `progress.md` and ask before building.
- A task that turns out too big for one session is split into new rows in `roadmap.md` before any code is written.
- The handoff between sessions is `progress.md`, not conversation history. Write it so a session with no memory of this one can continue.

## Read when relevant

- Building or changing a feature, or checking what a requirement says: `docs/agent/spec.md`
- Picking the next task, planning, or asked what comes next: `docs/agent/roadmap.md`
- Changing data flow, storage, auth, or module boundaries: `docs/agent/architecture.md`
- Unsure about a convention: `docs/agent/conventions.md`
- Touching UI, styling, layout, theme or icons: `docs/agent/ui.md`

## Git and destructive actions

- Never run `git commit`, `git push`, `git reset --hard`, `git clean`, or force-push unless the owner explicitly asks in this conversation.
- Never delete files or folders, or drop, truncate or delete database data, without asking the owner first and showing exactly what will be affected.
- Commit messages use Conventional Commits types (`feat`, `fix`, `chore`, `docs`, `refactor`, `style`, `test`, `perf`); see Commits in `docs/agent/conventions.md`.
- Commit messages and PR descriptions never credit the agent: no `Co-Authored-By` trailer, no "Generated with" line, no agent name as author.
- Leave changes uncommitted in the working tree for the owner to review, unless the owner asks for a commit.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
