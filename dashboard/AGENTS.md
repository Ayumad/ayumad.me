# AGENTS.md — dashboard scope

The root `AGENTS.md` is the entry point. All paths are repo-root relative.

## Read first

- `/status` (ops): `dashboard/BRIEF.md`
- `/dashboard` (life): `dashboard/LIFE.md`
- Colors and type: `dashboard/tokens.css`, the only source.

## Scope

Allowed:
- `dashboard/**`
- `scripts/build-dashboard.mjs`
- `server/dashboard/**` (built pages, public projection, auth)

Not allowed without asking:
- `src/**`, `vercel.json`, `package.json` dependencies, other public pages.
- New npm packages, frameworks, webfonts, images, analytics, or network calls other than the dashboard JSON endpoints.

## Build

```bash
node scripts/build-dashboard.mjs
```

Inlines `dashboard/src/` → `server/dashboard/status.html` and `dashboard/life/` → `server/dashboard/overview.html`. Commit the built files with their sources.

## Rules

- Vanilla HTML/CSS/ES2022. No dependencies.
- Tokens only; 1px borders, 2px radius max, no shadows/gradients/glows.
- Render only from the payload. Missing key → `—`, never an invented value. Every panel has empty and error states.
- Public output goes through `server/dashboard/public.ts`. Add a field there only if it carries no names, addresses or personal text, and extend `public.test.ts` when you do.
- `npm run validate` must pass before any commit. Stage explicit paths; never `git add -A`.

## Verification

- `/status`: `node dashboard/verify.mjs` (needs `~/.hermes/state/dashboard_live.json`).
- `/dashboard`: `node dashboard/life/verify.mjs`.
