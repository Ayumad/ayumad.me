# Life Dashboard Spec — `/dashboard`

> **Status:** shipped 2026-11-18. The workspace centers on the Hermes phosphor trace (2026-12-14).
> Source of truth for design iterations.
> Ops spec moved to `BRIEF.md` and `/status`. Do not reintroduce dense ops tables here.

## Goal

One screen that answers: **what time is it, what is the weather, what is on today, and what is next** — for a 1920×1080 display and a phone. No scroll, no controls, no ops density.

The ops dashboard (jobs, containers, services, media, timeline) lives at **`/status`**. This page only keeps a single footer pulse that links there.

## Layout

At 1920×1080, the signed-in and wall layouts use three horizontal bands below the masthead. The masthead shows the next timed event or tomorrow’s first entry, plus an overdue count or countdown to the next timed task. A delayed feed replaces the countdown with a freshness warning.

- Clock, current focus and weather sit above the agenda, Hermes and priorities.
- The bottom row aligns project continuity, playback and machine history. The footer links to service health and reports sample age.
- The large layout starts at 1500×950 CSS pixels. Between 10 PM and 6 AM Pacific the display dims and the renderer slows down. Reduced motion keeps the dial static.
- For the local kiosk, serve the generated overview.html with dashboard.json, spotify-playback.json and machine-resources.json in the same directory on the private wall server. Keep these feeds private. The signed-in /dashboard route uses the web snapshot instead.

The compact layout uses these zones:

| Zone | Contents |
|---|---|
| Hero left | date, oversized clock, seconds, seconds bar |
| Hero center | `CURRENT FOCUS`: kicker (`NOW` / `DUE TONIGHT` / `OVERDUE` / etc.), two-line maximum focus title, deadline/detail |
| Hero right | Fremont weather, current conditions, and the next three days |
| Workspace left | `TODAY`/`NEXT UP` schedule (up to 3 dated events; no separate week list), `PROJECT PULSE`, private `ACTIVE MACHINE` |
| Workspace center | Phosphor trace of the last 15 minutes of ecosystem activity, with the Hermes status readout in its top-left corner |
| Workspace right | up to 3 near-term tasks, school deadlines on weekdays or `PROJECTS` on Fri–Sun, `NOW LISTENING` |
| Footer | Mac mini/Hermes and P520 resource status, VM activity, and freshness |

Public desktop panels pair aggregate counts with wireframe glyphs. The masthead holds the single sign-in link. Timed focus windows display a progress line, and the Spotify equalizer runs only during playback.

The hero is a three-column band above the schedule, phosphor trace, and actions. The footer takes one row. On phones, focus and the phosphor trace go full-width, the schedule and actions use two columns, and the footer compresses to host stats. The page fits 1920×1080 and 390×844 without scrolling.

## Visual hierarchy

- The clock is the largest element; `CURRENT FOCUS` is the largest *meaningful* element after it.
- The central canvas fills its panel with the phosphor trace.
- Rails are capped: 3 agenda rows, 3 near-term task rows, 2 school rows, 3 forecast days. `+N more` carries the rest; tasks due more than 7 days out are not rendered.
- Long titles are reduced to course/project + action; no two-line paragraphs in the action rails.
- Use one accent per state: cyan live/info, violet secondary, amber warning/due-soon, red overdue/bad. Color is never the only encoding.

## Type

The dashboard uses the homepage wordmark, IBM Plex Sans and IBM Plex Mono. The build embeds the existing site font files and their licenses so the kiosk can run offline. On the web, the page reads `ayumad-theme` at load and falls back to the system preference. The standalone wall page always uses the dark palette.

- Clock: mono, `clamp(...)`, tabular, tight tracking.
- Focus title: `clamp(27px, 3.2vw, 62px)`; hero kicker/detail `clamp(14px…22px)`.
- Rail titles: `clamp(15px, 1.1vw, 21px)` at 1920; metadata 11–15px.
- Labels: mono uppercase, cyan; secondary text uses `--soft` and sufficient contrast for wall distance.
- Page chrome uses hairlines and a 2px maximum radius. The phosphor trace uses native Canvas rendering.

## Ecosystem trace

The center panel uses the phosphor style of the homepage journal card: an 8×8 ordered-dither stipple on a 40px hairline grid.

- Time runs left to right across 15 minutes, newest at the right edge, with ticks at −10m and −5m and a dotted cursor at the latest sample. The axis labels read `−15m`, `−10m`, `−5m`, `Latest`.
- The trace rises and thickens with recorded load, and a light stipple fills the area under it. Load per 20-second strip keeps the existing weighting: the first 8% of each hardware reading is background, the busiest device contributes up to 84 points and the others up to 12 each, each running job adds 12 points up to four jobs, and recent input adds at most 6 points that fade over 90 seconds. The total caps at 100. Strips are smoothed across their neighbours so the trace reads as one line.
- An echo band under the trace brightens with running jobs and with playback. Ridge drift speeds up with compute load and concurrency.
- The damped wave simulation (145 × 45 grid, fixed 1/60-second steps, three sources under the Mac mini, P520 and workstation positions) ripples the trace. Successful receipts send an impulse through it. Motion is simulated and does not imply new measurements.
- Strips with a hardware or service warning render amber. Flagged jobs tint the newest part of the trace amber. Missing intervals keep a dim baseline.
- The readout over the top-left corner shows the Hermes label, the status (`Working` cyan, `Needs attention` amber with `!`, `Idle`, or muted for stale, unavailable and empty), counts, sample age, the running or flagged job, and the last result. Dots thin behind the readout and axis labels. Phones omit the sample age and keep the job and receipt visible.
- Stale data freezes motion and dims the trace. Reduced motion repaints only on data changes. Renderer preference: `ascii` draws the stipple as glyphs, `glitch` slips rows, `crt` adds scanlines, and the rest use square dots.

## Active layer

- **Focus engine** recalculates every 15 seconds. A commitment happening now or imminently beats agent work. Live agent work beats stale backlog. Task deadlines use Pacific dates and semantic deadline times. School tasks and deadlines are ignored on Fri–Sun.
- **Day-aware schedule:** if no timed calendar event remains today, the left panel becomes `NEXT UP` (next dated events, starting tomorrow) and hides the 24h timeline; there is no separate week list.
- Fri–Sun replaces school deadlines with projects and removes school calendar and deadline items from the agenda. Classes and deadlines resume Monday.
- **Project pulse** ranks active and in-progress projects by the newest dated record, matching project note, agent session (including Hermes), completed task (requires `completed_at`), commit or PR. It uses explicit project or repo names first and otherwise requires an unambiguous whole-name match. The card shows the source and age. Only the count is public.
- **GitHub** contributes public main-branch commits and updated pull requests for `Ayumad/ayumad.me`, matched to Personal Website or Ayumad.me. Private snapshot reads share a three-minute cache per server instance. Anonymous reads skip GitHub. The server drops bot activity, automated snapshot updates and nightly journal exports. GitHub outages leave the last successful activity in memory or fall back to snapshot data. The local wall only sees these events if its private feed supplies `website_activity` with `repo`, `title`, `source` and `updated_at`.
- **Now listening:** album art, track, artist, playing/recent state, and progress from `/api/spotify`. During an outage the last known track is marked stale.
- **Active machine:** shows the most recently used, unlocked workstation and its CPU, GPU, and RAM over 15 minutes. Recent input qualifies for five minutes. A new machine must lead for 30 seconds before the panel switches. Inactive machines are labeled last used when the feed is fresh. A sample over 95 seconds old shows its age. Missing samples and unsupported metrics stay blank in the plots. The compact phone view shows the latest percentages.
- **Agent focus** uses `agents.recent` when it is an array. Older snapshots use `codex.tasks`, `codex.recent`, `codex.remote` and `claude.recent`. Both paths use the same scoring, one candidate per focus refresh, and newest timestamp as the tie-breaker. The client computes age from `updated_at` and drops future rows. Legacy rows can use their snapshot-relative age. The hero prefers `label` and limits the title to 44 characters. Its details show the surface when useful, project, model label, state or age, and the number of other running rows when present.
- **Claude sessions:** `dashboard_claude_feed.py` scans `~/.claude/projects/*/*.jsonl` on the Mac mini and over SSH on the other workstations listed in `REMOTE_HOSTS`. It reads Claude Desktop Code sessions (`entrypoint=claude-desktop`), CLI sessions and other interactive runs; `sdk-cli` and `t3-code` one-shots are skipped. Titles come from `customTitle` or the first prompt; each row carries surface, host and timestamp. Sessions are kept for 12 hours and at most 12 rows are attached as private `claude.recent`.
- **Windows Codex sync:** the Windows scheduled task `Ayumad Dashboard - Codex Desktop Sync` runs `dashboard/telemetry/export-codex.mjs` every minute under the desktop user. It reads Codex databases in read-only mode and sends the latest named thread's title and update time over SSH to `~/.hermes/scripts/dashboard_codex_feed.py` on the Mac mini. The receiver writes `~/.hermes/state/dashboard_codex_desktop.json` with owner-only permissions. Hermes merges that title into the existing private `codex.recent` list during its usual refresh.
- A successful Hermes live refresh calls `dashboard_codex_feed.py --publish-if-changed`. A change in the desktop Codex title or T3 Code title or status triggers the existing encrypted snapshot publisher. Timestamps within the same thread update through the regular feed, with up to 24 additional snapshot publishes in a rolling day.
- **Host footer:** Mac mini CPU/RAM, P520 load/RAM/GPU owner, and the live Hermes running-run count; links to `/status` for detail. No vague warning summary.
- **VM activity:** shows a confirmed high-load job when available. The regular Proxmox collector reports the running VM count and measured usage for the most active guest. Resource samples expire after eight minutes and job labels from the five-minute collector expire after six minutes. The signed-in website can show older resource readings with their sample age.
- **Clock/day rail:** seconds tick every second; seconds bar and 24h now marker advance continuously.

- The footer shows Mac mini and P520 resource readings and links to /status for the full breakdown.
- **Motion budget:** canvas paints capped at ~21 fps; focus/header at 15s; reduced motion draws a single static frame and stops the loop; hidden tabs pause.
- **Staleness:** wall data stale after 15m, web snapshots after 8h; failed refresh keeps the last good values and flags stale.

### Focus scores

| Candidate | Score |
|---|---:|
| Calendar event in progress | 120 |
| Next calendar event within 15 minutes | 115 |
| Timed task due within 60 minutes | 114 minus minutes remaining ÷ 60 |
| Task overdue earlier today, or flagged overdue with no date | 112 |
| Agent waiting for input, updated within 12 hours | 111 |
| Agent running, updated within 2 hours | 110 |
| Idle agent session updated within 15 minutes | 104 |
| Due tonight | 94 |
| Idle agent session updated within 60 minutes | 93 |
| Project or area note edited within 20 minutes | 92 |
| Overdue task dated before today | 89 |
| Due today | 85 |
| Next calendar event in 16–120 minutes | 85 minus minutes remaining ÷ 10 |
| Project or area note edited within 60 minutes | 80 |
| Idle agent session updated within 120 minutes | 72 |
| Project or area note edited within 3 hours | 70 |
| School deadline | 65 within 3 days, otherwise 50 |
| Time-of-day fallback | 10 |

Each row uses its highest applicable age tier. Agent rows beyond their status window are ineligible for focus.

### Agent palette and marks

| Agent | Mark | Dark | Light |
|---|---|---|---|
| Hermes | Diamond | `var(--cyan)` | `var(--cyan)` |
| T3 Code | Square | `#f472b6` | `#b0287a` |
| Claude | Eight-point burst | `#e8845c` | `#a84a22` |
| Codex | Hexagon | `#e6edf5` | `#2b3440` |
| Antigravity | Up triangle | `#6aa6ff` | `#1d5fc4` |
| OpenCode | Bracket | `#b8e05c` | `#557a12` |

The kicker includes the agent’s mark and name and uses the same token as the 2px top rule. T3 Code adds a chip for its engine when available. Running work shows `LIVE` and pulses the primary mark unless reduced motion is enabled. Waiting work shows `NEEDS INPUT` with a steady mark. Public views carry no agent identity attributes.

## Refresh

- Clock: every second.
- Focus recompute: every 15 seconds.
- Weather: every 15 minutes (Open-Meteo, Fremont, no key).
- Spotify: once a minute while visible, with an immediate refresh after becoming visible if a minute has passed. The wall reads `spotify-playback.json`. Hermes runs `dashboard/telemetry/wall-spotify.mjs` to query Spotify once a minute, reuse the access token and recent playback, and honor Spotify's retry interval. The website uses `/api/spotify`. During an outage, the private dashboard can show a Spotify media session from Creekwood with the device and play or pause state. The hidden `Ayumad Dashboard - Spotify Desktop Playback` task reads Creekwood's Spotify media session once a minute independently of the resource sampler.
- Page data: every 10 seconds on the wall (`/dashboard.json`) and every 30 seconds on the web (`/dashboard/data`), with a refresh when the tab becomes visible. Readings and their age reflect the latest sample from the feed.
- Workstation data: samplers read CPU, GPU, RAM, lock state, and last input time every 30 seconds. Creekwood runs `sample-machine-windows.ps1` under the interactive scheduled task `Ayumad Dashboard - Active Machine Sampler`. On macOS, run `sample_machine_mac.py` from a user LaunchAgent every 30 seconds. The Mac mini submits locally. On Ayumacpro, use `sample_machine_mac.py ayumacpro --hub ayumad@ayumacmini` with authenticated tailnet SSH. Missing GPU counters are allowed on either platform.
- `machine_resource_feed.py` stores the rolling history in the Mac mini's private Hermes state and mirrors `machine-resources.json` to the wall server. The kiosk polls that file every 10 seconds. The signed-in website shows the same history as of its protected snapshot, including the sample age. The public projection omits workstation telemetry.
- Service trend: samples from the page data poll.

## Data contract

`/dashboard/data` returns the v1 dashboard snapshot.

`recent` is populated only in the full/signed-in snapshot (recently edited project/area notes, max 6h); the public projection returns `recent: []`. `calendar.events[].end_time` is used by the focus engine and is stripped from public events along with titles.

For VM activity, `p520_vm_activity.py` reports CPU and RAM for running QEMU guests and labels active Proxmox tasks with an explicit VM ID. It also reports observed torrent downloads on the media VM and GPU utilization if that VM owns the GPU and its NVIDIA probe succeeds. Keep the telemetry and job labels in the signed-in and wall feeds.

```jsonc
{
  "generated_at": "2026-11-18T11:44:14-08:00",
  "public": true,                       // only on the sanitized projection
  "calendar": {
    "count": 2,
    "events": [{ "time": "10:30 AM", "summary": "POLS 15", "cal": "Class", "sort": "..." }],
    "week_count": 17,
    "week":   [{ "time": "all-day", "summary": "Project 4", "cal": "Canvas", "sort": "..." }]
  },
  "tasks":  { "open": 50, "overdue": 0, "items": [{ "title": "...", "due": "2026-11-30", "overdue": false }] },
  "school": { "upcoming": 6, "next": [{ "title": "...", "course": "CMPE-131", "due": "2026-11-19" }] },
  "now":    { "jobs_failing": 0, "jobs_total": 30, "containers_running": 49,
              "devices_online": 9, "devices_total": 21,
              "homelab_issues_bad": 0, "homelab_issues_warn": 1 }
}
```

- **Public projection:** `calendar.events` keeps `time` and `all_day`; `tasks.items` and `school.next` are empty; `week_count` is a number. `agents`, `codex`, and `claude` are null. `hermes.flow`, `hermes.live_sessions`, and `hermes.cron_running` are omitted. The page shows aggregate schedule, task, school, and project counts with one sign-in link in the header.
- **Full snapshot (signed in):** all titles present.
- `agents.recent` contains up to 16 private rows with `agent`, `engine` (T3 Code only), `id`, `title`, `label`, `surface`, `model`, `model_label`, `project`, `status`, `outcome`, `updated_at` and `age_min`. Supported statuses are `running`, `waiting` and `session`. `agents.live` counts running rows, and `agents.sources` reports collector availability and counts.
- `hermes.flow.runs` lists running chat turns first, followed by running cron executions across profiles. Each row includes `run_id`, `job`, `phase`, `kind` and `started_at`, plus `surface` for chat or `profile` for cron. The Hermes field counts this array when `flow` is present and falls back to `hermes.active_runs` for legacy snapshots. The readout displays the first job, includes its surface for chat, and appends `+N more` when other runs are active.
- `hermes.flow.receipts` contains up to eight newest-first results with `run_id`, `job`, `outcome`, `at` and `profile`. The latest result appears below the job. A newly received `succeeded` or `delivered` receipt sends a ripple through the trace. Snapshot freshness rules apply to the readout and trace.
- **Wall:** `http://10.0.0.54:8795/dashboard.json` is the live v1 payload, served beside `dashboard.html`; the page detects `.html` and fetches `./dashboard.json` first. It shows the full view.
- Calendar labels: map `Canvas` → `CANVAS`, raw emails → `PERSONAL` / `SCHOOL`, `Class` → `CLASS`.
- Weather: Open-Meteo, Fremont (`37.5483, -121.9886`), °F, `America/Los_Angeles`, client-side. No key.

## Build and routes

- Source files live in dashboard/life/.
- Build: `node scripts/build-dashboard.mjs` → `server/dashboard/overview.html` (life) and `server/dashboard/status.html` (ops).
- Route: `/dashboard` → `api/dashboard.ts` → `overview.html`; `/status` → `status.html`.
- Data: `/dashboard/data` and `/status/data`, full when the session cookie is valid, sanitized otherwise.
- Login: `/dashboard/login?next=/dashboard` or `?next=/status`.

## Acceptance

After building, run `node dashboard/life/smoke.mjs` for offline browser checks with synthetic data. Set `CHROMIUM_PATH` to use a system Chromium. The full `verify.mjs` suite also requires a local `.life-payload.json` at the repository root.

- 1920×1080 and 390×844: `document.documentElement.scrollHeight === innerHeight`, 0 console errors.
- Public: one project summary and one `SIGN IN` link visible; no event/task/school titles or calendar emails in the HTML or JSON.
- Signed in / wall: titles visible, `THIS WEEK` grouped by day, no clipping; after the last event the left panel reads `NEXT UP` instead of `TODAY`.
- Fri–Sun: school deadlines and their rows are omitted. Signed-in and wall views use the school slot for recent projects.
- Footer pulse links to `/status` and shows the reported service count on large private displays when available.
