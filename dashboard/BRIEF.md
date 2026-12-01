# /status — ops page brief

> Rebuilt 2026-11-30. Replaces the 2026-11-18 Codex brief (tile grid, wall rotation, v2 fixture); that version is in git history.
> The life view at `/dashboard` is specified in `LIFE.md`. The P520 kiosk shows `/dashboard`, not this page.

## Job

One person runs this plant. The page answers, in this order:

1. **Does anything need me?** A verdict word and a ranked list of findings.
2. **What is slowly rotting?** Pool fill, scrub age, backup age, off-machine copy, drive temperature and age.
3. **What is running where?** Mac mini → P520 → guests → docker-vm → services.

Not here: tasks, school, calendar, journal, music (all on `/dashboard`). No numbers nobody acts on (skill counts, memory entries).

## Data

- `GET /status/data` (`api/dashboard.ts`): the full Hermes snapshot when signed in, otherwise `readPublicSnapshot()` from `server/dashboard/public.ts`. The page renders either one; the public projection just carries fewer names.
- Fallback `./dashboard.json` when the page is served by `~/.hermes/scripts/dashboard_serve.py` on the Mac mini.
- Shape: the Hermes v1 payload (`hermes`, `homelab`, `fleet`, `pihole`, `errors`, `generated_at`), built by `~/.hermes/scripts/dashboard_build.py`. `/status?fixture=1` uses the sanitized fixture, and `dashboard/verify.mjs` also checks the live snapshot when available.
- On failure the last good snapshot stays up; the verdict's age line carries the warning. With no data at all the verdict reads `NO DATA` with the reason.

## Findings (`findings()` in `src/app.js`)

Derived in the browser from numbers, one rule set for both views. The collector's `open_issues` text is not used.

| Severity | Rule |
|---|---|
| fault | P520 unreachable · pool not ONLINE or reporting errors · pool ≥ 90% · SMART not PASSED · drive ≥ 55°C · container unhealthy · service not answering · cron job with 0 ok runs · Mac disk ≥ 95% · backup > 50 h · guest memory ≥ 95% |
| warn | cron job failing some runs · failed systemd units · pool ≥ 80% · scrub > 35 d or never · no scrub timer · ≤ 1 snapshot · newest snapshot > 3 h · backup > 26 h · no off-machine copy, or one > 48 h old · drive ≥ 50°C · Mac disk ≥ 90% · host memory ≥ 90% · load ≥ threads · onboot guest stopped · guest memory ≥ 90% · containers down or restarting · NAS SMB down · Pi-hole not ok · collector error |
| info | Hermes ≥ 200 commits behind · guest memory ≥ 85% · off-machine copy on the same site · drives past 10 years powered on · queue waiting with nothing downloading |

Verdict: any fault → `FAULT`, any warning → `DEGRADED`, else `NOMINAL`. Info never moves the verdict. Snapshot age > 1.5 h turns the age line amber, > 24 h red.

The top container warns at 50% CPU or 2048 MB RAM. Prometheus warns when a target is down. The services panel shows cumulative Docker network counters where the signed-in snapshot includes them.

## Layout

- Header: `AYUMAD / STATUS`, Life link, Sign in (public only), source pill, theme toggle (dark default).
- Verdict band: word + summary + age + coverage on the left; "Needs you" list on the right.
- Three columns, each a stack of panels:
  - **Compute:** Mac mini, P520, guests, top containers
  - **Storage & protection:** pools, protection, disks
  - **Services & network:** services, network, media pipeline
- 2 columns under 1180 px, 1 under 760 px. No horizontal scroll at 390 px.
- Footer: snapshot and P520 check times, data source, refresh cadence.

## Public projection

`public.ts` keeps counts, health, latency and capacity. It never sends:

- hostnames, IPs or URLs
- service, container or tailnet peer names (guests become `vm-NN` / `lxc-NN`, peers `node-NN`)
- mount-path unit names, NIC names, dataset paths
- hypervisor version, CPU model, backup destination or site detail, Hermes token counts
- per-service traffic counters or Prometheus target addresses
- task, school or calendar text

Failed units with generic names are published. Top containers use `ctr-NN` identifiers and Prometheus shows target counts. `public.test.ts` checks the projection, and `verify.mjs` checks the rendered public page.

## Rules

Tokens only (`tokens.css`), 1px borders, 2px radius max, no shadows, gradients or glows. Color is state: cyan ok, amber warn, red fault, muted info or unknown. Missing value → `—`. Every panel has an empty state. Times are 12-hour.

## Check

```bash
node scripts/build-dashboard.mjs
node dashboard/verify.mjs      # signed-in, public, phone, and 503 renders; zero JS errors
npm run validate
```
