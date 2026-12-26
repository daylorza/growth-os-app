# Growth OS

A draft-only growth dashboard for creators: scripts to film, a publishing queue, engagement drafts and dated audience numbers. The API also has two AI roles (analyst and creative); the dashboard has no agents screen and claims no agent presence. If `private/AGENTS.md` exists, read it too: it holds the workspace owner's personal rules.

## Hard rules
- Creator-approved publishing only. Nothing reaches a platform without the creator approving that exact platform version. The one publish path is Buffer (`server/src/worker/buffer-connector.ts`): it schedules a content item's platform version at the time the creator approved, and nothing else. Agents can never approve, schedule or publish. No other code posts, publishes, replies, likes, follows or messages; the app never auto-acts. Campaign auto-send is a permit, not a send: the API issues the creative agent a single-use permit for one campaign's exact DM, only after the creator (signed in, never a key) switched that campaign on (`server/src/campaigns/`).
- Never invent numbers. Unknown values stay `UNKNOWN`; example records carry `demo: true`.
- No passwords or two-factor codes anywhere.
- **Privacy:** personal data lives only in `private/` (gitignored): profile, handles, brief, analytics exports, brand docs. Never commit it, never copy names, handles or numbers from it into tracked files. `pnpm test` fails if a tracked file contains an identifier from `private/workspace.json`.
- One branch per change, open a PR. Never merge or push to `main`.

## App (`app/`)
Next.js 16 (App Router) + React 19 + TypeScript + Tailwind v4. State lives in `src/lib/store.ts`: browser localStorage in local mode, the NestJS endpoint when `GROWTH_OS_API` is set (localStorage is then only a read-only offline cache).

Use **pnpm** (npm 10 crashes with an arborist `edgesOut` error on this dependency tree).

```
cd app
pnpm install
pnpm dev        # http://localhost:5173
pnpm test       # vitest: formulas, guards, privacy guard, parsers, sync diff
pnpm lint       # oxlint
pnpm build      # next typegen && tsc --noEmit && next build
```

Layout: `src/app/` (App Router: dashboard routes in `(dashboard)/`, `login/` + `auth/` for the in-app sign-in, `api/[...path]` pass-through to the endpoint), `src/proxy.ts` (page auth via the endpoint; redirects to `/login`, never a browser Basic prompt), `src/lib/session.server.ts` (encrypted session cookie), `src/lib/` (types, store, remote sync, seeds, metrics, rules/guards, connectors, TikTok parsing; `*.server.ts` is server-only), `src/components/` (`ui.tsx`, `Shell.tsx`), `src/modules/` (one client component per nav module).

## API (`server/`)
NestJS 12 + MongoDB driver. One module per domain, logic in services, DTOs from `@growth-os/contracts`, global auth guard driven by the contract route table. Services use the `Repository` interface (`src/db/store.ts`), never the driver. Tests run on the in-memory store. Roles in code are `creator`, `analyst`, `creative` (plus `worker` for the scheduler); agent names come from the profile and the host environment. Never add a route or client that posts, publishes, replies, likes, follows or messages on any platform. The only exception is the Buffer connector, which may call Buffer's GraphQL API (the one allowed host is pinned in the guard) to schedule, edit or cancel a creator-approved platform version and to read channels, post status and post metrics; `ci/no-platform-writes.sh` and `server/test/draft-only.spec.ts` enforce that. The Buffer key stays on the host, never in the browser or a tracked file.

pnpm workspace: run `pnpm install` once at the repo root (`app`, `server`, `packages/contracts`). From the root: `pnpm test`, `pnpm lint` (includes `ci/no-platform-writes.sh`), `pnpm build`; `ci/check.sh` is the CI pipeline (GitHub and GitLab).

## Contracts (`packages/contracts`)
`src/engine.ts` holds the growth rules both sides use (person matching, campaigns, stagger slots, grounding, checkpoints, hooks, next brief) as pure functions. The app imports it as `@growth-os/contracts/dist/src/engine`; keep it free of runtime imports so it stays out of the server-only bundle.

DTOs, domain types, the collection ownership table and the route table. Change a DTO or route here, then `pnpm openapi` and commit `openapi.json` (tests and the build fail if it is stale). The server's routes must equal the route table.

## Look
Neutral surfaces in light and dark, tokens in `app/src/app/globals.css` (`glass` card, `well` recessed stage, `edge`, `orb`, `figure`, `spectrum`). Dark is the default token set, `[data-theme='light']` overrides it; `src/lib/theme.ts` holds the choice and `themeScript.ts` sets it before first paint. Never hardcode a colour in a component: use a token so both themes work. Text on every surface keeps WCAG AA in both.

Motion comes from the libraries at https://libraries.dev (MIT; read `https://libraries.dev/llms/<package>.md` before changing a prop). Each has one job, so an effect always means the same thing: `border-beam` the next thing that needs a yes and saves over 3 s, `thinking-orbs` waits over 2 s and, with no label, the logo (`LogoOrb`), `liquid-gooey` selection and quick actions, `voice-glow` dictation, `voice-ring` the briefing, `distortion-waves` an approval turning into its receipt, `metal-fx` the composer's send button only, `img-fx` the cover maker (loads `three` on demand). Wrappers are in `components/fx.tsx`. Never show an effect for work that is not happening, and never two on neighbouring elements. All of them respect reduced motion.

## Workspaces
- No `private/` folder: the app is empty and says `UNKNOWN`. The fictional sample is opt-in (`GROWTH_OS_SAMPLE=1`), always labelled SAMPLE, and never a fallback. A real workspace hides `demo` records.
- `private/workspace.json`: the owner's profile and starting data (an exported backup from Settings works).
- Snapshot files (`<platform>-snapshot-YYYY-MM-DD.md`, format in README "Daily stats") from `private/snapshots/` and `GROWTH_OS_SNAPSHOT_DIRS`, or `POST /api/audience/snapshot-file`. One parser for both: `packages/contracts/src/snapshotFile.ts`. Figures stay as displayed, missing is absent, an unreadable line is reported. Two counts for one day are both shown and never treated as growth. Stale after 14 days (`STALE_AFTER_DAYS`).
- `GROWTH_OS_IGNORE_PRIVATE=1 pnpm dev` shows the empty app even when `private/` exists.
- Scripts: the creator's folder of Markdown files, linked at `private/scripts` (or `GROWTH_OS_SCRIPTS_DIR`), read per request. The files are the source of truth. All changes go through `applyChange` in `src/lib/scripts.ts`, for the folder and for the server copy alike, and only on the creator's click; an edit or a redo keeps the replaced version. Never copy scripts into tracked files.
- `pnpm scripts:sync` (`src/lib/scriptsSync.ts`) syncs that folder with the endpoint's `scripts` collection, both ways, by file name. `folderRev` is the version the folder last had: if both sides moved away from it, that is a conflict and neither is touched. Its key (`GROWTH_OS_SCRIPTS_KEY`, scope `scripts`) reaches only `GET /api/scripts` and `PUT /api/scripts/file`.
- Names shown in the UI (creator, agents, brand, company, project) all come from the profile. Never hardcode them.

## Connectors (`src/lib/connectors.ts`, `src/lib/oauth.ts`)
- Export files (works now for TikTok): import CSVs in Settings, or use the vault below.
- OAuth: set `NEXT_PUBLIC_CONNECTOR_SERVER` to a server implementing the contract in `oauth.ts`. Tokens stay on that server; the browser only gets read-only normalised data.
- Adding a platform's export parser needs a real sample export first. Never guess a file format.

## TikTok vault (`private/vault/tiktok/`)
1. Download the four-role export from TikTok Studio (Overview, Content, Viewers, Followers) into `private/vault/tiktok/inbox/`.
2. `cd app && pnpm tiktok:ingest` copies new files into `raw/` (immutable, SHA-256 recorded), skips duplicates and regenerates `tiktok-snapshot.json` + `TIKTOK-STATS.md`. Re-runnable; never deletes sources.
3. `pnpm tiktok:ingest --from <folder>` imports from another folder (copied, not moved). `GROWTH_OS_VAULT` overrides the vault path.

- CSV dates have no year: inferred from the export time; video post year comes from the TikTok video ID.
- Lone `0` follower days in TikTok's FollowerHistory are export glitches and are dropped.

- Private files are read by the Next.js server at request time in local mode only; they are never bundled. Deployed dashboards run in endpoint mode with `GROWTH_OS_IGNORE_PRIVATE=1`.
- Agent names, handles and model names never go in tracked files: they come from the profile or the host environment.
- Client workspaces (`server/src/common/tenant.ts`): the credential picks the store. Services read `this.store.collection()` inside the request, never keep a repository in a field.
