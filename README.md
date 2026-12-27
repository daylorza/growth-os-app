# Growth OS

A growth dashboard for creators on TikTok, X and Threads. See what needs your approval, open the next script to film, and check one honest follower number per platform. Nothing goes out without your approval: approve a platform version and Buffer publishes it at the time you set, or publish it yourself. The app never replies, likes, follows or messages.

![Overview, showing the labelled fictional sample](docs/screenshots/overview.png)

## Try it

```
git clone https://github.com/daylorza/growth-os-app.git
cd growth-os-app/app
pnpm install
pnpm dev
```

Open http://localhost:5173. The app starts empty: unknown numbers say `UNKNOWN`. Choose **Set it up** to add your name, brand and handles. Your data stays in your browser. To look around with made-up data, run `GROWTH_OS_SAMPLE=1 pnpm dev`; every screen is then labelled SAMPLE.

Requires Node 22.18+ and [pnpm](https://pnpm.io). Without an endpoint the dashboard runs in local mode: data stays in your browser.

## What's inside

| Module | What it does |
|---|---|
| Overview | A box that turns a sentence (typed or spoken) into a post, what is waiting on you, one follower number per platform with its date and source, the Buffer gate, and the scripts to film |
| Audience | TikTok, X and Threads, never added together. Figures as the platform reported them, old numbers marked stale, TikTok exports day by day |
| Scripts | The scripts in your own folder: read, approve, reject, edit or ask for a redo, and copy the caption and first comment |
| Content Engine | The queue: title, platform, status, approve. Open a post for its brief, hook, script, captions and results |
| Inbox | One queue for TikTok, Threads, X and Instagram, including Buffer's Community inbox. Campaigns, resources and reply settings are folded underneath |
| Leads & Coupons | One code per video, redemptions, and a lead for each. Revenue only counts with evidence |
| Goals | 30-day plan, check-ins, tasks with "smallest next action" for anything overdue |
| Settings | Profile, accounts, approved brief, draft-only permissions, backup and restore |

![Audience, showing the labelled fictional sample](docs/screenshots/audience.png)

## Principles

- **Creator-approved publishing only.** Approval gates are built into the flow. Buffer publishes a platform version only after you approved that version and its time; agents can draft captions but never approve, schedule or publish. A post can't be logged as published without your approval and a live URL. Sensitive comments can only be escalated, never auto-answered. Keyword campaigns stay off until there's a real resource to deliver, and their automatic DMs stay off until you, signed in, read the exact DM and switch it on.
- **No invented numbers.** Unknown values stay `UNKNOWN`. Metrics show "Unavailable" rather than guessing. TikTok views and X impressions are never added together.
- **Private by default.** With no endpoint configured, everything lives in your browser's local storage. With the optional endpoint (below), one authenticated server you host is the single source of truth for you and your agents. No tracking, no third-party accounts.

## Connect your accounts

All data connectors are read-only. Set them up in **Settings → Accounts and connectors**. Publishing goes through Buffer only (see [Buffer connector](#deploy-tailnet-host) below).

- **Export files (works today for TikTok).** Download the Overview, Content, Viewers and Followers CSVs from TikTok Studio and import them. The parser fills in the year TikTok leaves out of its dates, takes post years from the video ID, and drops the occasional "0 followers" glitch day.
- **X, Instagram, YouTube, LinkedIn.** Connector slots are in place. Each parser is built from a real sample export, so the format is never guessed.
- **OAuth "Connect" buttons.** The client side is ready. Set `NEXT_PUBLIC_CONNECTOR_SERVER` to a server that implements the contract in [`app/src/lib/oauth.ts`](app/src/lib/oauth.ts). The server runs OAuth and keeps tokens; the browser only receives read-only, normalised data.

## Your own workspace on disk

For a permanent personal setup, create a `private/` folder at the repo root. It's gitignored.

```
private/
  workspace.json              # your profile and starting data (Settings → Export backup)
  vault/tiktok/inbox/         # drop TikTok Studio exports here
  scripts                     # link to your scripts folder (see Scripts folder)
  snapshots/*.md              # one dated snapshot per platform (see Daily stats)
  brand/MASTER_AGENT_PROMPT.md  # optional: your own agent system prompt
```

For the TikTok exports, run `cd app && pnpm tiktok:ingest`. New exports are copied into an immutable `raw/` folder with SHA-256 receipts, and the app's snapshot is regenerated. Re-running skips files it has already seen.

A test fails if any tracked file contains a name or handle from `private/workspace.json`. Private files are read by the Next.js server per request (local mode only) and are never bundled into a build. `GROWTH_OS_IGNORE_PRIVATE=1` shows the empty app and `GROWTH_OS_SAMPLE=1` the labelled sample, even when `private/` exists.

### Daily stats

One small Markdown file per platform and day. Overview and Audience show the latest one with its source and date. Drop the file in a folder, or send the same file in one API call. There is no import step and no database to edit.

```
threads-snapshot-2026-01-10.md      (tiktok-snapshot-…, threads-snapshot-… or x-snapshot-…)

# Threads snapshot, Jan 10, 2026

Source: Threads app, read-only

- Followers: 512
- Following: 31

## Last 7 days, Jan 3 to Jan 9
- Views: 9.9K
- Likes: 140
- Comments: UNKNOWN
- Shares: 6
- Net followers: +12
```

- **File drop (dashboard on this machine).** Files go in `private/snapshots/`, or in any folder listed in `GROWTH_OS_SNAPSHOT_DIRS` (in `app/.env.local`, separated by `:`). Only the top of each folder is read, and nothing in it is changed. A new file shows when you return to the tab, or within a minute.
- **One API call (deployed dashboard).** The creative agent may send TikTok and Threads, the analyst any platform. Sending the same day again replaces it, unless the creator verified it.

  ```
  f=threads-snapshot-2026-01-10.md
  jq -n --arg name "$f" --rawfile text "$f" '{name: $name, text: $text}' |
    curl -fsS -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' -d @- "$URL/api/audience/snapshot-file"
  ```

- **Required:** the platform and date in the file name, a `Source:` line (the part before the first comma is shown) and a `Followers:` line. Everything else is optional.
- **Totals**, above the first `##`: `Followers`, `Following`, `Posts`, `Total likes`.
- **Dated figures**, under a heading with a date range: `Views`, `Profile views`, `Likes`, `Comments`, `Shares`, `Net followers`. X's own words work too: `Impressions`, `Profile visits`, `Replies`, `Reposts`. Add a second section for another range, such as the last 28 days.
- **Missing** is `UNKNOWN`. Write `UNKNOWN` or leave the line out, never 0. If the newest file could not read the followers, the dashboard says UNKNOWN and gives the last known count with its date.
- **As displayed:** `9.9K` stays `9.9K`. Notes in brackets, such as `(+15%)`, are ignored. Other lines and sections are ignored too.
- **Two follower counts on one day:** two lines, `Followers: 200 (profile read)` and `Followers: 205 (accounts read)`. Both are shown and the gap never counts as growth.
- **Only the month is known:** `x-snapshot-2026-01.md` with `Followers: about 800`.
- **Stale:** older than 14 days gets a quiet Stale flag next to its date.
- **A file that cannot be read** is named at the top of Audience with the reason. The API refuses it with the same reason.

**Followers over time** (Audience) draws these snapshots with Chart.js, one small chart per platform. Only a day with a snapshot gets a point and only neighbouring days are joined, so a missing day stays a gap. A count known only by its month is named below the chart instead of drawn. Fewer than two days shows an empty state. A stale line ends at its last snapshot and says so.

TikTok Studio CSVs are extra detail (day by day, per video): import them in Settings, or put them in `private/vault/tiktok/inbox/` and run `pnpm tiktok:ingest`.

### Scripts folder

One folder of Markdown files is the source of truth. The dashboard on your Mac reads and writes it directly. The deployed dashboard reads a copy in its database, which one command keeps in sync, both ways.

```
your scripts folder ◀──link──▶ dashboard on your Mac
        ▲
        └──── pnpm scripts:sync ────▶ /api/scripts ──▶ MongoDB ◀──▶ deployed dashboard
```

**Link it once**, from the repo root:

```
ln -sfn "/path/to/your scripts folder" private/scripts
```

There is no copy and no import: a new file shows when you return to the tab, or within a minute. The link lives in the gitignored `private/` folder (or in `GROWTH_OS_PRIVATE_DIR`), so `pnpm install`, `pnpm dev` and `pnpm build` leave it alone and no script ends up in a build. `git clean -fdx` does remove it, and moving the folder breaks it: Scripts then says so, and the same command fixes it. `GROWTH_OS_SCRIPTS_DIR` names a folder outright and wins over the link.

- **Which files:** `.md` files at the top of the folder and in subfolders ending in `-series`, when the name contains script, outline or idea, or the text has a Hook line. A file anywhere one level down also counts once it has a `status`. Files left out are listed at the bottom of the Scripts screen.
- **Title:** the first `#` heading.
- **Status:** `idea`, `outline ready`, `approved`, `redo`, `filmed`, `posted` or `rejected`, in front matter:

  ```
  ---
  status: outline ready
  series: Bot tips
  order: 1
  ---
  # The title
  ```

  Without one, a file with beats is `outline ready`, and anything else (or an outline that says "Confirm first") is `idea`.
- **Several scripts in one file:** two or more `## 1. Title` headings. Each is its own script, with its own `Status: approved` line under the heading.
- **Copy buttons:** a `## Caption` or `## First comment` section, or a `- First comment: "…"` line.

**What you can do to a script.** Every change is written to the Markdown file. None of them posts, schedules or sends anything.

| Button | What it does to the file |
|---|---|
| Approve | Sets the status to `approved` |
| Reject | Sets `rejected` and remembers the old status in a `was` line. The script leaves the lists. Nothing is deleted: the **Rejected** filter has it, and **Put back** restores it exactly |
| Edit | Saves your text. In a file with several scripts, only that one changes |
| Redo | Sets `redo` and saves your note in a `redo` line. The script stays in the list, flagged. It messages nobody: whoever writes the new draft reads the note, replaces the text, sets the status back to `outline ready` and removes the `redo` line |

An edit or a redo first saves the old file in the hidden `.versions` folder next to your scripts. **Earlier versions**, at the bottom of an open script, shows them. A save is refused if the file changed since you opened it, and your text stays on screen.

#### Sync scripts to the deployed dashboard

1. Once: get the sync key from the host and put it in the Mac's Keychain. The installer creates it. It can only read and update script files, so it cannot approve or publish anything.

   ```
   ssh -t <host> "sudo sed -n 's/^Environment=GROWTH_OS_SCRIPTS_KEY=//p' /etc/systemd/system/growth-os-api.service"
   security add-generic-password -U -a "$USER" -s growth-os-scripts -w      # asks for the key: paste it, twice
   ```

2. Once: set `GROWTH_OS_SYNC_URL=http://<tailnet IP>:8766` in `app/.env.local`.
3. Whenever you like: `cd app && pnpm scripts:sync`. Add `--dry-run` to only see what it would do. The first run sends everything.

What happens when:

| Case | Result |
|---|---|
| Run twice | Files are matched by name. The second run changes nothing |
| Changed in the folder | Sent |
| Approved, rejected, edited or redo in the deployed dashboard | Saved in the database at once and marked "Not in your folder yet". The next sync writes it to the file |
| Changed in both places | A conflict: neither side is touched and the file is named. Pick one with `--keep mac <file>` or `--keep server <file>`; replaced words are kept as an earlier version |
| Two saves at once in the deployed dashboard | The second is refused |
| Deleted in the folder | Hidden in the deployed dashboard, kept in the database. A file with the same name brings it back |
| Renamed | The new name is added and the old one hidden. Earlier versions stay under the old name |
| Folder empty or missing | The sync stops. It never takes that for "everything was deleted" |
| Mac offline, or Tailscale off | The deployed dashboard keeps showing the last sync. Changes on both sides wait |

Limits:

- It runs when you run it. New files do not reach the deployed dashboard on their own.
- A file can be 300 KB and must be plain UTF-8 text. Anything else is left alone and named.
- Only scripts are sent. Other notes in the folder stay on the Mac.
- The server keeps the last 40 earlier versions of a file. The folder keeps all of them.
- Earlier versions are kept for changes made in the dashboard or by the sync. An editor or an agent that overwrites a file directly is outside that, except that a redo has already saved the version it was asked about.

Agents read the redo notes in the folder, or from `GET /api/scripts`: items with a `file` are script files, with the whole Markdown in `body`. Only the creator can change those.

## Central endpoint (one source of truth for you and your agents)

Without it, the dashboard, the creative agent and the analyst agent share nothing, and you copy text between them. The endpoint fixes that: everyone reads and writes the same store over one authenticated REST API. Agents never talk to each other directly; they talk through the endpoint, and the endpoint wakes them.

```
browser ──/login cookie──▶ Next.js dashboard :8766 ──(creator Basic header)──▶ NestJS API 127.0.0.1:8767 ──▶ MongoDB 127.0.0.1:27017
analyst agent  ──analyst key──▶ :8766/api/*  ◀── webhook (brief_created, daily_audit, post_published, measure_request, x_refresh)
creative agent ──creative key─▶ :8766/api/*      reads handoffs (analysis_created, experiment_logged, approval_given, weekly_refresh, engagement_sweep)
scheduler (systemd timers) ──worker key──▶ /api/dispatch/*   (no LLM call, no platform call)
```

- **Creator-approved publishing, enforced on the server.** No route posts, publishes, replies, likes, follows or messages anywhere. The only platform clients are the read-only TikTok connector (OAuth token endpoint and Display API reads), the read-only Threads connector (OAuth token endpoints, the creator's own post list and the replies under those posts) and the Buffer connector, which may only schedule, edit or cancel a platform version the creator approved; `ci/no-platform-writes.sh` and `test/draft-only.spec.ts` fail CI on anything else. Agents write drafts; only the creator approves, schedules, kills or logs something as published (with approval and a live URL). A platform version is locked once approved, and live once Buffer sends it. An agent may send one reply through its own connection only after the creator approved that exact queue item and told it to; it then marks the item `sent_by_agent` (Done), which the server accepts only from the creative agent, only on an approved item it was asked to send, and only with the approved text unchanged. Revenue needs evidence.
- **Auth on every call.** `GET /health` is the only public route and returns no data. The creator uses HTTP Basic; each role has its own bearer key. The dashboard never shows the browser's Basic prompt: `/login` checks the creator login with the API and keeps it in an encrypted HttpOnly cookie (key from `GROWTH_OS_SESSION_SECRET`, or a 0600 file created at `GROWTH_OS_SESSION_KEY_FILE`, default `~/.config/growth-os/session.key`). Every write records who wrote it, when and from where (`_meta`), and an append-only audit log keeps the history.
- **Collection ownership.** A write to another agent's collection returns 403 (`packages/contracts/src/ownership.ts`):

  | Collection | Writes |
  |---|---|
  | `audience_snapshots` | analyst, creator; creative for TikTok and Threads only |
  | `engagement_queue` | analyst, creator; creative for TikTok, Threads and Instagram only (Instagram is queue-only for now) |
  | `experiments`, `reports`, `leads` | analyst, creator |
  | `briefs`, `hooks`, `scripts`, `captions` | creative, creator |
  | `handoffs` | everyone, only as themselves; only the recipient acknowledges |
  | `content_items` | everyone creates; the API owns ids and status rules |
  | profile, brief, settings, keywords, resources, check-ins, migrations | creator |

- **No invented numbers.** Metrics are `number | "UNKNOWN"`, never 0 as a stand-in. TikTok, X and Threads are never added together: every audience query takes exactly one platform.

### How the agents talk (the handoff log)

A handoff is `{ id, contentItemId, from, to, type: analysis|brief|result|question|approval, body, refs[], createdAt, acknowledgedAt?, acknowledgedBy? }`. Every handoff hangs off a content item (or `AUDIT-YYYY-MM-DD` for a daily audit). `GET /api/content-items/:id/handoffs` returns the thread in order; `POST /api/handoffs/:id/ack` marks it read by its recipient. Anything unread after 24h is flagged in the dashboard.

Shared memory is enforced: an analysis must cite the snapshots or experiments it used, and a brief must cite the analysis handoff it builds on (`sourceHandoffId`). No citation, no write.

The loop, with no human step between a brief and an analysis:

1. The creative agent writes a brief (`POST /api/briefs`) → the API logs a `brief` handoff and sends `brief_created` to the analyst.
2. The analyst writes an analysis handoff citing its data → `analysis_created` to the creative agent.
3. The creator approves in the dashboard → a creator handoff and `approval_given`.
4. The creator publishes it herself and logs the URL → `post_published`; the scheduler sends `measure_request` at 24h and 72h.
5. The analyst logs the result in the experiment log → `experiment_logged`. The creative agent reads it before the next brief.

`GET /api/content-items/:id/next-step` merges the latest analysis, result and brief, what waits on the creator, and one recommended action with its owner. The dashboard shows one card per item (Agent Control) with **Approve**, **Request changes** and **Kill**.

### Webhooks

Each event is stored in an outbox (`GET /api/events`, id `<event>:<handoffId>:<recipient>`, so a repeat never duplicates work) and POSTed to the recipient's webhook: `{ "event", "contentItemId", "handoffId", "from", "at" }`, with `Idempotency-Key: <handoffId>`, `Authorization: Bearer <listener key>`, 3 retries with exponential backoff. A recipient without a webhook (the creator, or an agent that reads the API) is recorded as `no_listener`. Configure with `ANALYST_WEBHOOK_URL` / `ANALYST_WEBHOOK_KEY` (and `CREATIVE_…`) on the host only.

Events: `daily_audit`, `brief_created`, `analysis_created`, `post_published`, `measure_request`, `x_refresh`, `weekly_refresh`, `engagement_sweep`, `experiment_logged`, `approval_given`.

### MCP server (analyst)

`POST /mcp` on the tailnet listener (`http://<host>:8766/mcp`) is a stateless streamable-HTTP MCP server. Only analyst keys can connect, and it is never exposed through Funnel. Send `Authorization: Bearer <analyst key>`, or use the separate connector key (`GROWTH_OS_CONNECTOR_KEY`), which is limited to `/mcp` and may also be sent as `?key=` on the tailnet listener (port 8766). The dashboard host moves `?key=` into the header and strips `key` from every forwarded URL, so it never reaches the API, its logs or an error message; on `/api/*` it is ignored. Rotate the connector key alone with `sudo ROTATE_CONNECTOR_KEY=1 … ./deploy/install-atlas.sh`. Each tool wraps an existing service with the same DTO, so ownership, draft-only and `UNKNOWN` rules match the REST API: `get_snapshots`, `get_experiments`, `get_openapi`, `create_snapshot` (one platform, unverified), `create_engagement_items` (always drafts), `create_experiment`, `create_report`, `create_lead`, `create_handoff` (an analysis needs refs), `list_inbox`, `ack_handoff`. No tool posts, replies, likes, follows or messages, and there is no tool for the creative collections.

```
npx @modelcontextprotocol/inspector --cli http://<host>:8766/mcp --transport http --header "Authorization: Bearer $KEY" --method tools/list
```

### Contract first

All DTOs live in `packages/contracts` (`@growth-os/contracts`): domain types, class-validator DTOs, the ownership table and the route table. The API's routes must equal that table (tested), and the OpenAPI spec is generated from it and committed (`packages/contracts/openapi.json`, `pnpm openapi`; the build fails if it is stale). It is served at `GET /api/openapi.json`. Agents read it as the source of truth for field names.

### API

All routes need a credential except `/health`. See `packages/contracts/openapi.json` for every field.

| Route | Purpose |
|---|---|
| `GET /health` | Status only |
| `GET /api/openapi.json`, `GET /api/session`, `GET /api/state` | Spec; who is calling; everything the dashboard needs |
| `GET/PUT /api/profile`, `GET/PATCH /api/brief` | Profile and approved brief (value, verified, source; blank stays `UNKNOWN`) |
| `GET /api/audience/latest?platform=tiktok\|x` | Latest snapshot for one platform |
| `GET/POST /api/audience/snapshots` (`?platform=&since=`), `DELETE …/:id` | Snapshots: platform, date, source, metrics |
| `GET/PUT /api/audience/tiktok-vault`, `GET /api/analytics/catalog\|series\|summary` | Export data; lakehouse-style analytics |
| `GET/POST /api/content`, `GET/PATCH/DELETE /api/content/:id` | Content items (dashboard) |
| `GET/POST /api/content-items`, `GET …/:id`, `…/:id/handoffs`, `…/:id/next-step`, `POST …/:id/decision` | Content items (agents), thread, next step, creator decision |
| `GET/POST /api/handoffs` (`?acknowledged=false&to=&contentItemId=`), `POST /api/handoffs/:id/ack` | The handoff log |
| `PUT /api/scripts/file` | One file of the scripts folder, by name (creator and the sync key) |
| `/api/briefs`, `/api/hooks`, `/api/scripts`, `/api/captions` | Creative drafts (GET, POST, PATCH, DELETE) |
| `/api/experiments`, `/api/engagement-queue`, `/api/leads` | Analyst data |
| `/api/keywords`, `/api/tasks`, `/api/checkins`, `/api/reports`, `/api/settings` | The dashboard's planning data |
| `GET /api/events`, `POST /api/dispatch/daily-audit`, `POST /api/dispatch/measure-requests`, `POST /api/dispatch/x-refresh`, `POST /api/dispatch/weekly-refresh`, `POST /api/dispatch/engagement-sweep` | Outbox; scheduler entry points |
| `POST /api/migrations/import`, `GET /api/migrations` | One-time import with a receipt |

Example, as an agent:

```
curl -H "Authorization: Bearer $KEY" "http://<host>:8766/api/handoffs?acknowledged=false&to=creative"
curl -H "Authorization: Bearer $KEY" -H 'content-type: application/json' \
  -d '{"contentItemId":"C-001","sourceHandoffId":"H-012","objective":"Show the demo"}' http://<host>:8766/api/briefs
```

### Run it locally

```
pnpm install                      # once, at the repo root (pnpm workspace: app, server, packages/contracts)
cd server && pnpm build
GROWTH_OS_USER=me GROWTH_OS_PASS=<16+ chars> pnpm start          # in-memory store without GROWTH_OS_MONGO_URL
cd app && GROWTH_OS_API=http://127.0.0.1:8767 pnpm dev           # dashboard now reads/writes the endpoint
```

See `server/.env.example` for every setting. Secrets live only in the server environment, never in git.

### Dashboard modes

The Next.js dashboard picks its data source on the server, per request:

- **Local** (no `GROWTH_OS_API`): browser local storage, as before.
- **Endpoint**: the API is the source of truth. Edits become REST calls; the page polls for agent writes. Pages require a creator login.
- **Offline**: the endpoint is unreachable, so the last cached copy is shown read-only. The cache is never written back.

Server Components fetch data from the API (the root layout loads the workspace; Audience Growth and Content Studio render endpoint summaries on the server). Client Components handle the interactive parts.

### One-time migration

```
cd server
GROWTH_OS_API=http://<host>:8766 GROWTH_OS_USER=... GROWTH_OS_PASS=... node scripts/migrate.mts
```

Pushes `private/workspace.json`, `private/endpoint-seed.json` (extra verified records such as baseline snapshots), the TikTok vault snapshot and the master prompt. Existing ids are never overwritten, so it is safe to re-run. The receipt (what was inserted and skipped, SHA-256 of the payload) is stored on the endpoint and in `private/migrations/`.

### Scheduler and analyst

- **Scheduler** (`server/src/worker/dispatch-worker.ts`): `dispatch-worker.js daily` sends today's `daily_audit` to the analyst (idempotent per day); `dispatch-worker.js measure` sends `measure_request` 24h, 72h and 7 days after a post is published; `dispatch-worker.js discover` sends `target_discovery` to the creative agent (fresh Threads reply targets with grounded drafts, idempotent per day); `dispatch-worker.js x` sends `x_refresh` (one X snapshot request on today's audit thread, idempotent per 4-hour UTC window); `dispatch-worker.js weekly` sends `weekly_refresh` to the creative agent (TikTok and Threads snapshots after Sunday's stats, idempotent per week); `dispatch-worker.js sweep` sends `engagement_sweep` to the creative agent (new TikTok, Threads and Instagram engagement into the queue as drafts, idempotent per 4-hour UTC window). It contains no LLM call and no platform call, and its key can only call `/api/dispatch/*`. The analyst agent reads X and the creative agent reads TikTok and Threads, each through its own connection; the creative agent has no webhook, so it picks the request up on its own scheduled run.
- **Schedule:** TBD, to be filled in by the analyst agent once approved. The timers ship disabled (placeholder 08:00 daily, measurement hourly, X refresh every 4h plus a random 0-2h delay, TikTok and Threads refresh Sunday 8 PM US Eastern, engagement sweep every 4h plus a random 0-2h delay). Enable only after approval: `sudo systemctl enable --now growth-os-dispatch-daily.timer growth-os-dispatch-measure.timer growth-os-dispatch-x.timer growth-os-dispatch-weekly.timer growth-os-dispatch-sweep.timer`.
- **Paste-in mode:** Agent Control → "Paste reply" stores the analyst's reply as an analysis handoff for `AUDIT-<date>`.

### Deploy (tailnet host)

`deploy/install-atlas.sh` installs the systemd units (`growth-os-mongo`, `growth-os-api`, `growth-os-web`, the scheduler services and timers). It is additive: no reverse-proxy changes, no other services touched. Secrets are generated on the host, stored only in the root-owned unit files (chmod 600), and never printed.

| Port | Bound to | Service |
|---|---|---|
| 8766 | tailnet IP only | Next.js dashboard, `/api` and `/mcp` pass-through |
| 8767 | 127.0.0.1 | NestJS API |
| 27017 | 127.0.0.1 | MongoDB 7.0 (Docker). 8.x does not start on Linux 6.19+/7.0 kernels yet (MongoDB SERVER-121912) |

Run only one live dashboard. Once the endpoint is live, a local preview is a cold backup and stays stopped.

**Auto-deploy (pull-based).** `growth-os-deploy.timer` runs `deploy/update-atlas.sh` every 5 minutes. When `origin/main` has a new commit and every GitHub check on it passed, it fast-forwards the checkout, runs `pnpm install --frozen-lockfile` and `pnpm -r build`, re-runs the installer (secrets and webhook settings are kept) and waits for both `/health` checks. A red or failed commit is skipped until a newer one lands. Nothing is pushed to the host and GitHub holds no host secrets. Enable once: `sudo systemctl enable --now growth-os-deploy.timer`. Logs: `journalctl -u growth-os-deploy`. Redeploy the current commit: `sudo systemctl set-environment FORCE=1 && sudo systemctl start growth-os-deploy; sudo systemctl unset-environment FORCE`.

**TikTok connector (read-only).** `server/src/worker/tiktok-connector.ts` uses the creator's own TikTok developer app (Login Kit + Display API, scopes `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list`). It calls only TikTok's OAuth token endpoint, `/v2/user/info/` and `/v2/video/list/`; the CI guard and `test/draft-only.spec.ts` fail on any other TikTok path, so it can never post, upload, comment, like, follow or message. `growth-os-tiktok-pull.timer` (daily 07:30 UTC, before the audit) writes one verified `platform_api` TikTok snapshot per day (followers, following, posts; anything TikTok does not return stays UNKNOWN) and updates views, comments and shares on content items whose URL holds the video id. One-time setup on the host:

1. Put the app's credentials in `/etc/growth-os/tiktok.env` (root, mode 600) as `TIKTOK_CLIENT_KEY=…` and `TIKTOK_CLIENT_SECRET=…`. They are never printed, committed or sent to the browser.
2. Expose only the authorization page on the tailnet HTTPS name: `sudo tailscale serve --bg --set-path /growth-os/tiktok http://127.0.0.1:8768`, register `https://<host>.ts.net/growth-os/tiktok/callback/` as the redirect URI in the TikTok app, and re-run the installer once with `TIKTOK_REDIRECT_URI=` set to it (later runs keep it).
3. `sudo systemctl enable --now growth-os-tiktok.service`, open `https://<host>.ts.net/growth-os/tiktok/start` and approve. The token is stored in `/var/lib/growth-os/tiktok/` (connector user only) and refreshed automatically (the refresh token lasts 180 days and rotates).
4. `sudo systemctl enable --now growth-os-tiktok-pull.timer`. Logs: `journalctl -u growth-os-tiktok-pull`.

**Threads connector (read-only).** `server/src/worker/threads-connector.ts` uses the creator's own Meta app with the Threads use case and only the `threads_basic` and `threads_read_replies` permissions. It calls only the Threads OAuth endpoints (authorization, code exchange, long-lived token and its refresh), her own post list and `/conversation` on each of her posts; the CI guard and `test/draft-only.spec.ts` fail on any other Threads path, so it can never post, reply, hide, like, follow or message. `growth-os-threads-pull.timer` (every 4 hours, before each engagement sweep window) reads replies at any depth under her posts from the last 7 days (`THREADS_LOOKBACK_DAYS`) and adds each new one to the engagement queue as a `threads` comment item with no draft, noted "From the Threads connector (reply <id>)". Her own replies, hidden or restricted replies, and anything already in the queue (same reply, same link, or the same author and text from the agent's sweep) are skipped; a reply she already answered is added as dismissed with "Already replied by the creator", so nobody answers it twice. The creative agent then categorises and drafts as usual, and its sweep skips Threads replies once the connector has queued some in the last day (mentions and messages still come from the sweep). One-time setup on the host:

1. In the Meta app, add the Threads use case with `threads_basic` and `threads_read_replies`, and add the creator's Threads account under App roles → Roles → Threads Testers (then accept the invite on the Threads side). Put the app's Threads app id and secret in `/etc/growth-os/threads.env` (root, mode 600) as `THREADS_APP_ID=…` and `THREADS_APP_SECRET=…`. They are never printed, committed or sent to the browser.
2. Expose only the authorization page on the tailnet HTTPS name: `sudo tailscale serve --bg --set-path /growth-os/threads http://127.0.0.1:8769`, register `https://<host>.ts.net/growth-os/threads/callback/` as a redirect callback URL in the Meta app, and re-run the installer once with `THREADS_REDIRECT_URI=` set to it (later runs keep it).
3. `sudo systemctl enable --now growth-os-threads.service`, open `https://<host>.ts.net/growth-os/threads/start` and approve. The long-lived token (60 days) is stored in `/var/lib/growth-os/threads/` (connector user only) and refreshed by the pull once it has under 30 days left.
4. `sudo systemctl enable --now growth-os-threads-pull.timer`. Logs: `journalctl -u growth-os-threads-pull`.

**Buffer connector (the one publish path).** `server/src/worker/buffer-connector.ts` uses the creator's personal Buffer API key. Each content item can carry one version per platform (TikTok, Threads, X: caption, publish time, status). The creator approves each version in Content Studio; the API rejects approval from agents, before the item itself is approved, without a caption, less than 10 minutes ahead, or (TikTok) without a media link. `growth-os-buffer-sync.timer` runs every 5 minutes: for each approved version it calls Buffer's `createPost` with the approved time (`customScheduled`), the caption and the media link, then records Buffer's post id (`scheduled`) or Buffer's reason (`failed`); for each cancelled version still in Buffer it calls `deletePost`. A late version (its time passed before it reached Buffer) is marked failed, never sent late. Once a scheduled version's time has passed, the same run reads the post back from Buffer (`post` query, read-only): `sent` records the live link (`externalLink`), `error` marks the version failed with Buffer's reason, and anything else (still sending) is left for the next run. From a day after a version went out and for 30 days, it reads Buffer's post metrics at most twice a day and stores exactly what Buffer reported, with Buffer's `metricsUpdatedAt` and the read time. A metric Buffer does not report stays absent, never 0. Only the creator's key writes these metrics, never an agent. For an item published through Buffer, the analyst's 24h and 72h measure requests wait until the connector has read every live version's metrics past that age (or 12 more hours have passed), and they list Buffer's numbers per platform with units, Buffer's measurement time and the post's age then; anything Buffer did not report is marked UNKNOWN. The item moves to scheduled once Buffer holds a version and to published once every version that was not cancelled is live; a failed version keeps it open. The creator can retry a failed version: if Buffer still holds the failed post, the next run deletes it and returns the version to draft; otherwise it goes straight back to draft. Either way she picks a new time and approves it again. Buffer fetches media from a public URL at publish time, so the media link must be a stable public https file (not a Drive or Dropbox share page, not a signed link). One-time setup on the host:

1. Create a personal key in Buffer (Settings → API) and put it in `/etc/growth-os/buffer.env` (root, mode 600) as `BUFFER_API_KEY=…`. It is never printed, committed or sent to the browser. Connect the TikTok, Threads and X channels in Buffer.
2. `sudo systemctl start growth-os-buffer-channels && journalctl -u growth-os-buffer-channels -n 5` lists the organization and channels. With one channel per platform nothing else is needed; otherwise add `BUFFER_ORGANIZATION_ID=…` or `BUFFER_CHANNEL_TIKTOK=…` / `BUFFER_CHANNEL_THREADS=…` / `BUFFER_CHANNEL_X=…` to the same file.
3. `sudo systemctl enable --now growth-os-buffer-sync.timer`. Logs: `journalctl -u growth-os-buffer-sync`.


The same connector's `inbox` mode (`growth-os-buffer-inbox.timer`, every 30 minutes) reads comments and mentions from Buffer's Community inbox into the engagement queue. It only reads. Anything answered or dismissed in Buffer arrives as done, and a comment another connector already queued is skipped. Buffer marks this part of its API experimental, and it does not offer direct messages yet, so DMs still come from the creative agent's sweep.

**Checkpoints.** The first Buffer read inside each window (24 to 48h, 72 to 96h, 7 to 8 days after Buffer sent the post, by Buffer's own measuring time) is kept on the version and never changes, and neither does the hook the post opened with. Buffer sends 0 for a metric the platform left out, so a 0 is never kept as a number. X is compared on impressions, TikTok and Threads on views. A missed window stays UNKNOWN. `GET /api/insights/hooks?platform=threads&checkpoint=h72` answers which hook format wins; it needs three measured posts for each of two formats and says UNKNOWN until then. `/api/insights/weekly` and `/api/insights/next-brief` build on the same numbers.

**Threads reply targets.** Two sources, both read-only: the daily `target_discovery` request (`growth-os-dispatch-discover.timer`), and `threads-connector.js discover` (`growth-os-threads-discover.timer`), which calls Threads keyword search. Meta returns only your own posts from that search until it approves the app for `threads_keyword_search`; after approval set `THREADS_KEYWORD_SEARCH=1` in `/etc/growth-os/threads.env` and authorize again at `/start`. Search terms live in Inbox → Reply targets. The API refuses an outreach item for anyone who was ever in the queue, under any spelling.

**Campaign auto-send.** Growth OS contacts nobody itself. When a campaign's auto-send is on, the creative agent asks `POST /api/campaign-deliveries/permits` for one engagement item and gets a single-use permit with the exact DM, or a refusal. The API checks that the comment holds the keyword, the post is one of the campaign's, the text is the one the creator read, the person was never contacted, and a stagger slot is free. The agent reports back on `/api/campaign-deliveries/{id}/result`. Only the creator's own sign-in can switch it on, never a key, and any change to the campaign or its resource stops it.

**Stripe connector (read-only).** Put a restricted key with read access to Checkout Sessions, Coupons and Promotion Codes in `/etc/growth-os/stripe.env` as `STRIPE_RESTRICTED_KEY=…`, then `sudo systemctl enable --now growth-os-stripe-pull.timer`. Create the same code in Stripe and under Leads & Coupons, one per video. Each paid checkout that used it becomes one redemption and one lead.

**Client workspaces.** A second tenant is configuration. Add it to `/var/lib/growth-os/tenants.json` (readable by the app user only): `[{ "id": "client1", "env": { "GROWTH_OS_USER": "…", "GROWTH_OS_PASS": "…", "GROWTH_OS_CREATIVE_KEY": "…" } }]`, with the same names as the main workspace. It gets its own login on the same dashboard, its own keys and webhooks, and its own database (`growth_os_client1`). The credential decides the workspace, so no request can name another one, and signing out clears that browser's offline copy. Its connectors are the same workers run with that workspace's `GROWTH_OS_CREATOR_KEY` and its own Buffer, Threads and Stripe env files; the installer does not create those units yet.

### Stack mapping

Built in the same shape as a larger NestJS / Next.js / MongoDB product so it can move without a rewrite:

- **NestJS**: one module per domain (Profiles, Brief, Audience, Analytics, Content, Creative, Handoffs, Events, Experiments, Engagement, Leads, Workspace, State, OpenApi, Health), a global Auth guard driven by the contract route table, a global ValidationPipe with class-validator DTOs from `@growth-os/contracts`, services hold all logic. Express adapter underneath.
- **No CQRS.** Reads are GETs, writes are POST/PATCH/PUT/DELETE, services hold the rules. A command bus and separate read models would add moving parts without a benefit at this size. CQRS earns its keep when reads and writes scale or evolve independently (many read models, event sourcing, heavy fan-out).
- **MongoDB now, Postgres later.** Services only use the `Repository` interface in `server/src/db/store.ts` (list/get/insert/replace/remove by string `id`, equality filters). No `_id`, `ObjectId` or driver types reach the API. A Postgres repository is a new class behind the same interface; each collection maps to a table keyed by `id`.
- **Databricks (mirror).** `analytics_facts` is an append-only, long-format fact table: one row per observed metric, never updated; deleting a snapshot appends a `retract` row (later operation wins). `GET /api/analytics/catalog` publishes the Unity Catalog-style definition (`growth_os.audience.snapshot_facts`, typed columns, tags `contains_pii=false`, `platform_scoped=true`, `write_mode=append_only`, partitioned by platform). `series` and `summary` return their Spark SQL equivalent (`max_by`, `min_by`, `NOT EXISTS` retraction filter). Moving to Databricks means writing the same rows to a Delta table and running those queries.
- **AWS (mirror).** Stateless API and dashboard with environment-only config. Next.js → ECS Fargate or Amplify; NestJS → ECS Fargate behind an internal ALB; MongoDB → DocumentDB or MongoDB on EC2 (Postgres path → RDS); secrets → Secrets Manager; analyst worker → EventBridge Scheduler + ECS task or Lambda; tailnet-only access → private subnets with a VPN or Tailscale subnet router.
- **CI (GitHub and GitLab).** `.github/workflows/ci.yml` and `.gitlab-ci.yml` both run `ci/check.sh`: install, the no-platform-writes check, then lint, test and build for every workspace package.

## Development

```
pnpm install
pnpm test     # server: auth, draft-only, platforms never summed, UNKNOWN, privacy · app: formulas, guards, parsers, privacy guard, sync
pnpm lint
pnpm build
```

Dashboard: Next.js (App Router), React 19, TypeScript, Tailwind CSS v4. API: NestJS, MongoDB. Code layout and project rules are in [AGENTS.md](AGENTS.md). Changes go through a branch and a pull request.
