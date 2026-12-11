/* /status — ops view of the Hermes snapshot.
   One question first: does anything need me? Every finding is derived here from
   the numbers in the payload, so the signed-in snapshot and the public projection
   share one rule set; the public one just carries fewer names. */

const AUTH_DATA = "/status/data"; // Vercel function: full snapshot when signed in, public projection otherwise
const WALL_DATA = "./dashboard.json"; // dashboard_serve.py on the Mac mini (tailnet/loopback)
const TIMEOUT_MS = 5000;
const REFRESH_MS = 60000;
const TICK_MS = 30000;
// The Dashboard Refresh cron publishes the sealed snapshot every 360 min, so a
// 1.5 h staleness bar made the page confess staleness for 4.5 of every 6 hours.
// Flag one missed cycle (+1 h), and call it dead after two.
const STALE_H = 7; // snapshot older than this: say the verdict may be out of date
const DEAD_H = 13;

const S = { data: null, source: "loading", error: null };
const app = document.getElementById("app");

/* ---------- formatting ---------- */

const DASH = "—";
const num = (v) => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const esc = (v) =>
  String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const show = (v) => (v === null || v === undefined || v === "" ? DASH : esc(v));
const arr = (v) => (Array.isArray(v) ? v : []);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function fixed(v, digits = 0) {
  const n = num(v);
  return n === null ? DASH : n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function pct(v) {
  const n = num(v);
  return n === null ? DASH : `${Math.round(n)}%`;
}

function trafficSize(bytes) {
  const value = num(bytes);
  if (value === null) return DASH;
  const [unit, scale] = [["GB", 1e9], ["MB", 1e6], ["kB", 1e3], ["B", 1]].find(([, scale]) => value >= scale) || ["B", 1];
  return `${(value / scale).toLocaleString("en-US", { maximumFractionDigits: 1 })} ${unit}`;
}

function dur(seconds) {
  const s = num(seconds);
  if (s === null || s < 0) return DASH;
  if (s < 90) return `${Math.round(s)}s`;
  if (s < 5400) return `${Math.round(s / 60)}m`;
  if (s < 172800) return `${(s / 3600).toFixed(s < 36000 ? 1 : 0)}h`;
  if (s < 31536000) return `${Math.round(s / 86400)}d`;
  return `${(s / 31536000).toFixed(1)}y`;
}

function toDate(v) {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

const ageS = (v) => {
  const d = toDate(v);
  return d ? (Date.now() - d.getTime()) / 1000 : null;
};

function time12(v) {
  const d = toDate(v);
  if (!d) return DASH;
  const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === new Date().toDateString()) return t;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${t}`;
}

const tib = (gb) => (num(gb) === null ? DASH : (num(gb) / 1024).toFixed(1));

/* "scrub repaired 0B in 4 days 09:22:50 with 0 errors on Thu Nov 12 09:46:52 2026" */
function parseScrub(scan) {
  if (typeof scan !== "string") return null;
  const when = scan.match(/on \w{3} (\w{3})\s+(\d{1,2}) (\d\d:\d\d:\d\d) (\d{4})/);
  const took = scan.match(/ in (.+?) with/);
  const errs = scan.match(/with (\d+) errors/);
  return {
    at: when ? toDate(`${when[1]} ${when[2]}, ${when[4]} ${when[3]}`) : null,
    took: took ? scrubDuration(took[1]) : null,
    errors: errs ? Number(errs[1]) : null,
  };
}

/* "4 days 09:22:50" or "00:12:59" → "4d 9h" / "13m" */
function scrubDuration(text) {
  const m = text.match(/(?:(\d+) days? )?(\d+):(\d\d):(\d\d)/);
  if (!m) return text;
  const days = Number(m[1] || 0);
  const secs = Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4]);
  if (days) return `${days}d ${Math.round(secs / 3600)}h`;
  return dur(secs);
}

/* sanoid names: "tank/shared@autosnap_2026-11-30_21:00:15_hourly" (UTC) */
function parseSnapshot(name) {
  const m = typeof name === "string" && name.match(/autosnap_(\d{4}-\d\d-\d\d)_(\d\d:\d\d:\d\d)/);
  return m ? toDate(`${m[1]}T${m[2]}Z`) : null;
}

/* ---------- findings ---------- */

const RANK = { bad: 0, warn: 1, info: 2 };
// The top-RAM container is a signal, not a fault — every stack has one, and a
// guest parks spare pages in page cache, so RAM alone reds the header forever
// (kamiyomu sat at 3.3 GB of a 16 GB guest). Warn only when one container is big
// enough to threaten the guest; CPU is a rate, visible on the VM's own tile.
// Measure RESIDENT memory, not docker stats' MemUsage: that figure folds in the
// page cache a container's own I/O pulls in (qbittorrent read 6.9 GB with a
// 12 MB working set), so a file-cache-heavy service would red the header on
// every build. anon_mb is the process footprint; mem_mb is the total.
const containerMem = (c) => num(c.anon_mb) ?? num(c.mem_mb);
const containerWarn = (c) => {
  const m = containerMem(c);
  return m !== null && m >= 6144;
};

function findings(d) {
  const out = [];
  const add = (sev, area, title, detail = "") => out.push({ sev, area, title, detail });
  const h = d.hermes || {};
  const hl = d.homelab || {};
  const host = hl.host || {};

  if (hl.reachable === false) add("bad", "P520", "Hypervisor unreachable", "Host panels show the last values it reported.");

  const failing = arr(h.cron_failing);
  if (failing.length) {
    for (const j of failing) {
      add(num(j.ok) === 0 ? "bad" : "warn", "Hermes", `Cron job ${show(j.name)} failing`,
        `${fixed(j.ok)}/${fixed(j.runs)} recent runs ok · last ${time12(j.last)}`);
    }
  } else if (num(h.cron_failing_count) > 0) {
    add("warn", "Hermes", `${plural(num(h.cron_failing_count), "cron job")} failing`);
  }

  const macDisk = num(h.disk?.used_pct);
  if (macDisk !== null && macDisk >= 90) {
    add(macDisk >= 95 ? "bad" : "warn", "Mac mini", `Disk ${macDisk}% full`, `${fixed(h.disk.free_gb, 1)} GB free`);
  }
  if (num(h.commits_behind) >= 200) add("info", "Hermes", `${fixed(h.commits_behind)} commits behind upstream`, `running ${show(h.version)}`);

  const failedUnits = num(host.failed_units);
  if (failedUnits > 0) {
    const names = arr(host.failed_list).slice(0, 3).map(esc).join(", ");
    add("warn", "P520", `${plural(failedUnits, "failed systemd unit")}`, names);
  }
  const memPct = num(host.mem_used_gb) !== null && num(host.mem_total_gb) ? (num(host.mem_used_gb) / num(host.mem_total_gb)) * 100 : null;
  if (memPct !== null && memPct >= 90) add("warn", "P520", `Host memory ${Math.round(memPct)}% used`);
  const load1 = num(arr(host.load)[0]);
  if (load1 !== null && num(host.cores) && load1 / num(host.cores) >= 1) {
    add("warn", "P520", `Load ${load1.toFixed(1)} on ${host.cores} threads`);
  }

  for (const g of arr(hl.guests)) {
    // A GPU guest that is stopped because the card is in the other GPU guest is a
    // handoff, not a failure to start: ai-vm and the kiosk take turns on the 3060.
    const handoff = g.gpu_capable === true && num(hl.gpu?.owner_vm) !== null && num(hl.gpu?.owner_vm) !== g.id;
    if (g.onboot === true && g.status !== "running" && !handoff) add("warn", "P520", `Guest ${show(g.name)} is ${show(g.status)}`, "set to start on boot");
    const gm = num(g.activity?.mem_pct);
    if (g.status === "running" && gm !== null && gm >= 85) {
      add(gm >= 95 ? "bad" : gm >= 90 ? "warn" : "info", "P520", `${show(g.name)} memory at ${Math.round(gm)}%`, `${fixed(num(g.mem_mb) / 1024, 0)} GB allocated`);
    }
  }

  for (const p of arr(hl.pools)) {
    if (p.health && p.health !== "ONLINE") add("bad", "Storage", `Pool ${show(p.name)} is ${show(p.health)}`);
    if (typeof p.errors === "string" && !/no known data errors/i.test(p.errors)) add("bad", "Storage", `Pool ${show(p.name)} reports errors`, show(p.errors));
    const used = num(p.used_pct);
    // tank runs near-full by design (media pool) — the standing policy is to page
    // only above 98%, so mirror the cron monitor's per-pool thresholds instead of
    // the generic 80/90 pair, which raised a permanent warning at 83%.
    const warnAt = p.name === "tank" ? 98 : 80;
    const badAt = p.name === "tank" ? 99 : 90;
    if (used !== null && used >= warnAt) add(used >= badAt ? "bad" : "warn", "Storage", `${show(p.name)} is ${used}% full`, `${tib(p.free_gb)} TiB free`);
    const scrub = parseScrub(p.scan);
    if (p.never_scrubbed) add("warn", "Storage", `${show(p.name)} has never been scrubbed`);
    else if (scrub?.at && ageS(scrub.at) > 35 * 86400) add("warn", "Storage", `${show(p.name)} last scrubbed ${dur(ageS(scrub.at))} ago`);
  }
  if (num(hl.scrub_timers) === 0) add("warn", "Storage", "No ZFS scrub timer on the host");
  if (num(hl.snapshots) !== null && num(hl.snapshots) <= 1) add("warn", "Storage", "No ZFS snapshot policy");
  // Judge sanoid at the moment the payload was built, not against the reader's
  // clock: this page is republished every 6 h, so a reader-clock age reds the
  // header for the back half of every window no matter how healthy the timers
  // are. Real payload staleness is already surfaced in the header ("as of …
  // · N ago"); this line should only fire when no snapshot was taken before
  // the build either.
  const snapAt = parseSnapshot(hl.snapshot_newest);
  const builtAt = toDate(d.generated_at) || toDate(hl.checked_at);
  const snapAge = snapAt && builtAt ? (builtAt.getTime() - snapAt.getTime()) / 1000 : null;
  if (snapAge !== null && snapAge > 3 * 3600) add("warn", "Storage", `Newest snapshot is ${dur(snapAge)} old`, "autosnap runs hourly");

  const b = hl.backups;
  if (b) {
    const age = num(b.newest_age_h);
    if (age !== null && age > 26) add(age > 50 ? "bad" : "warn", "Backups", `Newest backup is ${dur(age * 3600)} old`, show(b.schedule));
    if (b.offsite === false) add("warn", "Backups", "No off-machine copy of backups", b.destination ? show(b.destination) : "");
    else if (b.offsite === true) {
      const oAge = num(b.offsite_age_h);
      if (oAge !== null && oAge > 48) add("warn", "Backups", `Offsite copy is ${dur(oAge * 3600)} old`);
      if (/same site/i.test(b.offsite_detail || "")) {
        add("info", "Backups", "Off-machine copy is in the same building", `${show(b.offsite_detail)} · ${fixed(b.offsite_gb, 2)} GB`);
      }
    }
  }

  const smart = arr(hl.smart);
  for (const s of smart) {
    if (s.health && s.health !== "PASSED") add("bad", "Disks", `${show(s.device)} SMART ${show(s.health)}`, `pool ${show(s.pool)}`);
    const t = num(s.temp_c);
    if (t !== null && t >= 50) add(t >= 55 ? "bad" : "warn", "Disks", `${show(s.device)} at ${t}°C`, `pool ${show(s.pool)}`);
  }
  const old = smart.filter((s) => num(s.hours) >= 87600);
  if (old.length) {
    add("info", "Disks", `${plural(old.length, "drive")} past 10 years powered on`, old.map((s) => `${show(s.device)} ${dur(num(s.hours) * 3600)}`).join(" · "));
  }

  const c = hl.containers;
  if (c) {
    const unhealthy = arr(c.unhealthy);
    const unhealthyCount = num(c.unhealthy_count) ?? unhealthy.length;
    if (unhealthyCount > 0) add("bad", "docker-vm", `${plural(unhealthyCount, "container")} unhealthy`, unhealthy.slice(0, 4).map(esc).join(", "));
    const restarting = arr(c.restarting);
    if (restarting.length) add("warn", "docker-vm", `${plural(restarting.length, "container")} restarting`, restarting.slice(0, 4).map(esc).join(", "));
    const down = num(c.total) !== null && num(c.running) !== null ? num(c.total) - num(c.running) : 0;
    if (down > 0) add("warn", "docker-vm", `${plural(down, "container")} not running`);
    const top = arr(c.stats)[0];
    if (top && containerWarn(top)) {
      const ram = containerMem(top);
      add("warn", "docker-vm", `${show(top.name)} · ${trafficSize(ram === null ? null : ram * 1e6)} · ${pct(top.cpu_pct)} CPU`);
    }
  }

  const prom = hl.prom;
  // A stopped on-demand guest (ai-vm) is expected down, not an incident.
  const promDown = Math.max(0, (num(prom?.down) ?? 0) - (num(prom?.down_expected) ?? 0));
  if (promDown > 0) add("warn", "Services", `Prometheus: ${fixed(promDown)}/${fixed(prom.total)} node targets down`);

  const services = arr(hl.services);
  const downSvc = services.filter((s) => s.up === false);
  if (downSvc.length) {
    const named = downSvc.filter((s) => s.name);
    add("bad", "Services", `${plural(downSvc.length, "service")} not answering`,
      named.length ? named.slice(0, 6).map((s) => esc(s.name)).join(", ") : [...new Set(downSvc.map((s) => s.group))].map(esc).join(", "));
  }

  const nas = hl.nas;
  if (nas?.smb_lan === false) add("warn", "NAS", "SMB not reachable on the LAN");
  if (nas?.smb_tailnet === false) add("warn", "NAS", "SMB not reachable over the tailnet");
  if (d.pihole?.status && d.pihole.status !== "ok") add("warn", "DNS", `Pi-hole ${show(d.pihole.status)}`);

  const m = hl.media;
  const queued = (num(m?.sonarr_queue) || 0) + (num(m?.radarr_queue) || 0);
  if (m && queued > 0 && num(m.torrents_active) === 0) add("info", "Media", `${plural(queued, "item")} queued, nothing downloading`);

  for (const [k, v] of Object.entries(d.errors || {})) add("warn", "Collector", `${esc(k)} check failed`, esc(String(v).slice(0, 140)));

  return out.sort((a, b) => RANK[a.sev] - RANK[b.sev]);
}

/* ---------- small renderers ---------- */

function level(v, warnAt, badAt) {
  const n = num(v);
  if (n === null) return "none";
  return n >= badAt ? "bad" : n >= warnAt ? "warn" : "ok";
}

function meter(value, max, state = "ok") {
  const v = num(value);
  const m = num(max);
  if (v === null || !m) return `<span class="meter" data-state="none" aria-hidden="true"><i style="width:0"></i></span>`;
  const w = Math.max(0, Math.min(100, (v / m) * 100));
  return `<span class="meter" data-state="${state}" aria-hidden="true"><i style="width:${w.toFixed(1)}%"></i></span>`;
}

function gauge(label, value, max, state, text) {
  return `<div class="gauge"><span class="k">${label}</span>${meter(value, max, state)}<span class="v num" data-state="${state}">${text}</span></div>`;
}

const kv = (label, value, state = "") =>
  `<div class="kv"><span class="k">${label}</span><span class="v num"${state ? ` data-state="${state}"` : ""}>${value}</span></div>`;

const dot = (state, label) => `<span class="dot" data-state="${state}" role="img" aria-label="${esc(label)}"></span>`;

function panel(title, hint, body, opts = {}) {
  return `<section class="panel${opts.cls ? " " + opts.cls : ""}" aria-labelledby="p-${opts.id}">
    <header class="phead"><h2 id="p-${opts.id}">${title}</h2><span class="hint"${opts.hintState ? ` data-state="${opts.hintState}"` : ""}>${hint}</span></header>
    ${body}
  </section>`;
}

const empty = (text) => `<p class="empty">${text}</p>`;

/* ---------- header + verdict ---------- */

function headerHtml() {
  const src = {
    loading: ["mute", "loading"],
    auth: ["live", "signed in"],
    public: ["mute", "public"],
    wall: ["live", "tailnet"],
    fixture: ["mute", "fixture"],
    error: ["bad", "no data"],
  }[S.source] || ["mute", S.source];
  const signIn = S.source === "public" ? `<a class="hbtn" href="/dashboard/login?next=%2Fstatus">Sign in</a>` : "";
  return `<header class="top">
    <a class="brand" href="/">AYUMAD<span>/</span>STATUS</a>
    <nav class="hnav" aria-label="Pages">
      <a class="hbtn" href="/dashboard">Life</a>
      ${signIn}
      <span class="pill" data-state="${src[0]}">${src[1]}</span>
      <button class="hbtn" type="button" id="theme" aria-label="Switch color theme">${document.documentElement.dataset.theme === "light" ? "Dark" : "Light"}</button>
    </nav>
  </header>`;
}

function verdictHtml(list, d) {
  const genAge = d ? ageS(d.generated_at) : null;
  const bad = list.filter((f) => f.sev === "bad").length;
  const warn = list.filter((f) => f.sev === "warn").length;
  let word = "NOMINAL";
  let state = "ok";
  if (!d) {
    word = S.source === "error" ? "NO DATA" : "—";
    state = S.source === "error" ? "bad" : "none";
  } else if (bad) {
    word = "FAULT";
    state = "bad";
  } else if (warn) {
    word = "DEGRADED";
    state = "warn";
  }

  let sentence;
  if (!d && S.source === "error") sentence = `Couldn't read the snapshot${S.error ? ` (${esc(S.error)})` : ""}. Retrying every minute.`;
  else if (!d) sentence = "Loading snapshot…";
  else if (bad || warn) sentence = [bad ? plural(bad, "fault") : "", warn ? plural(warn, "warning") : ""].filter(Boolean).join(" · ");
  // Info rows are notes, not work — saying "nothing needs attention" above a
  // populated NEEDS YOU list reads as a contradiction.
  else sentence = list.length ? `No action required · ${plural(list.length, "note")}.` : "Nothing needs attention.";

  let fresh = "";
  if (genAge !== null) {
    const fs = genAge / 3600 > DEAD_H ? "bad" : genAge / 3600 > STALE_H ? "warn" : "ok";
    const note = fs === "ok" ? "" : " — verdict may be out of date";
    fresh = `<p class="fresh" data-state="${fs}">as of <b class="num">${time12(d.generated_at)}</b> · ${dur(genAge)} ago${note}</p>`;
  }

  const counted = d ? coverage(d) : "";
  const items = list.length
    ? `<ol class="finds">${list
        .map(
          (f) => `<li class="find" data-state="${f.sev}">
            <span class="sq" aria-hidden="true"></span>
            <span class="sev">${f.sev === "bad" ? "fault" : f.sev}</span>
            <span class="ftitle">${f.title}</span>
            <span class="area">${esc(f.area)}</span>
            ${f.detail ? `<span class="fdetail">${f.detail}</span>` : ""}
          </li>`,
        )
        .join("")}</ol>`
    : `<p class="empty">${d ? "Every check passed in this snapshot." : S.source === "error" ? "No findings without data." : "Waiting for the first snapshot."}</p>`;

  return `<section class="verdict" data-state="${state}" aria-labelledby="v-word">
    <div class="vmain">
      <span class="label">System</span>
      <h1 id="v-word" class="vword" aria-live="polite">${word}</h1>
      <p class="vsentence">${sentence}</p>
      ${fresh}
      ${counted ? `<p class="coverage">${counted}</p>` : ""}
    </div>
    <div class="vlist">
      <h2 class="label">Needs you</h2>
      ${items}
    </div>
  </section>`;
}

function coverage(d) {
  const hl = d.homelab || {};
  const parts = [
    [arr(hl.services).length || num(hl.services_total), "service"],
    [num(hl.containers?.total), "container"],
    [arr(hl.guests).length, "guest"],
    [arr(hl.smart).length, "drive"],
    [arr(hl.pools).length, "pool"],
    [num(d.hermes?.cron_active), "cron job"],
  ].filter(([n]) => n);
  return parts.length ? `checked ${parts.map(([n, w]) => plural(n, w)).join(" · ")}` : "";
}

/* ---------- compute ---------- */

function macPanel(d) {
  const h = d.hermes || {};
  const host = h.host;
  if (!host && !h.version) return panel("Mac mini", "Hermes host", empty("No Mac mini data in this snapshot."), { id: "mac" });
  const disk = h.disk || {};
  const load = arr(host?.load).map(num).filter((x) => x !== null);
  const t = h.tokens;
  const behind = num(h.commits_behind);
  const failing = num(h.cron_failing_count) ?? arr(h.cron_failing).length;
  const body = `
    <div class="gauges">
      ${gauge("CPU", host?.cpu_pct, 100, level(host?.cpu_pct, 85, 95), pct(host?.cpu_pct))}
      ${gauge("Memory", host?.mem_pct, 100, level(host?.mem_pct, 90, 95), `${fixed(host?.mem_used_gb, 1)} / ${fixed(host?.mem_total_gb, 0)} GB`)}
      ${gauge("Disk", disk.used_pct, 100, level(disk.used_pct, 90, 95), `${fixed(disk.free_gb, 0)} GB free`)}
    </div>
    <div class="kvs">
      ${kv("Load 1·5·15", load.length ? load.map((x) => x.toFixed(2)).join(" ") : DASH)}
      ${kv("Hermes", `${show(h.version)}${behind !== null ? ` <span class="muted">· ${fixed(behind)} behind</span>` : ""}`)}
      ${kv("Cron", `${fixed(h.cron_active)} active <span class="muted">/ ${fixed(h.cron_total)}</span>`)}
      ${kv("Failing", fixed(failing), failing > 0 ? "bad" : "")}
      ${kv("Running now", fixed(h.active_runs))}
      ${t ? kv("LLM · month", `${fixed(num(t.month_calls) / 1000, 1)}k calls · ${fixed(t.month_out_m, 1)}M out · ${pct(t.cache_share)} cached`) : ""}
    </div>`;
  return panel("Mac mini", "Hermes host · always on", body, { id: "mac" });
}

function p520Panel(d) {
  const hl = d.homelab || {};
  const host = hl.host;
  const checked = ageS(hl.checked_at);
  const hintState = checked !== null && checked / 3600 > STALE_H ? "warn" : "";
  const hint = hl.reachable === false ? "unreachable" : `checked ${checked === null ? DASH : dur(checked) + " ago"}`;
  if (!host) return panel("P520", hint, empty(hl.reachable === false ? "Host did not answer the last check." : "No host data in this snapshot."), { id: "p520", hintState: hl.reachable === false ? "bad" : hintState });
  const load = arr(host.load).map(num).filter((x) => x !== null);
  const cores = num(host.cores);
  const memPct = num(host.mem_used_gb) !== null && num(host.mem_total_gb) ? (num(host.mem_used_gb) / num(host.mem_total_gb)) * 100 : null;
  const nics = arr(host.nics).filter((n) => n.state === "up");
  const gpu = hl.gpu;
  const body = `
    <div class="gauges">
      ${gauge("Load", load[0], cores, load[0] !== undefined && cores ? level(load[0] / cores, 0.8, 1) : "none", load.length ? `${load[0].toFixed(1)} <span class="muted">/ ${fixed(cores)} thr</span>` : DASH)}
      ${gauge("Memory", host.mem_used_gb, host.mem_total_gb, level(memPct, 85, 95), `${fixed(host.mem_used_gb, 1)} / ${fixed(host.mem_total_gb, 0)} GB`)}
    </div>
    <div class="kvs">
      ${host.proxmox ? kv("Proxmox", show(host.proxmox)) : ""}
      ${host.cpu ? kv("CPU", show(host.cpu)) : ""}
      ${kv("Uptime", dur(host.uptime_s))}
      ${kv("Failed units", fixed(host.failed_units), num(host.failed_units) > 0 ? "warn" : "")}
      ${kv("Link", nics.length ? nics.map((n) => `${num(n.speed_mbps) >= 1000 ? (n.speed_mbps / 1000).toFixed(1).replace(/\.0$/, "") + "G" : fixed(n.speed_mbps) + "M"}`).join(" + ") + " up" : DASH)}
      ${gpu ? kv("GPU · 3060", `${show(gpu.owner_name)} <span class="muted">· ${show(gpu.mode)}</span>`) : ""}
    </div>`;
  return panel("P520", hint, body, { id: "p520", hintState });
}

function containersPanel(d) {
  const stats = arr(d.homelab?.containers?.stats);
  const rows = stats.map((c) => {
    const warn = containerWarn(c);
    const mem = containerMem(c);
    const label = `${dot(warn ? "warn" : "ok", warn ? "high resource use" : "ok")} ${show(c.name)}`;
    const metrics = `<span>${pct(c.cpu_pct)} CPU · ${mem === null ? DASH : `${fixed(mem)} MB`} RSS</span>
      <span class="ctr-net muted">RX ${trafficSize(c.net_in_bytes)} · TX ${trafficSize(c.net_out_bytes)}</span>`;
    return kv(`<span class="ctr-name">${label}</span>`, metrics, warn ? "warn" : "ok");
  }).join("");
  return panel("Top containers", "docker-vm", rows ? `<div class="kvs">${rows}</div>` : empty(DASH), { id: "containers" });
}

function guestsPanel(d) {
  const guests = arr(d.homelab?.guests);
  if (!guests.length) return panel("Guests", DASH, empty("No guests reported."), { id: "guests" });
  const running = guests.filter((g) => g.status === "running").sort((a, b) => num(a.id) - num(b.id));
  const stopped = guests.filter((g) => g.status !== "running").sort((a, b) => num(a.id) - num(b.id));
  const rows = running
    .map((g) => {
      const a = g.activity || {};
      const mem = num(a.mem_pct);
      return `<li class="grow">
        ${dot("ok", "running")}
        <span class="gid num">${show(g.id)}</span>
        <span class="gname">${show(g.name)}${g.gpu ? ' <span class="tag">gpu</span>' : ""}</span>
        <span class="gm" title="CPU">${meter(a.cpu_pct, 100, level(a.cpu_pct, 85, 95))}<span class="num">${pct(a.cpu_pct)}</span></span>
        <span class="gm" title="Memory">${meter(mem, 100, level(mem, 85, 95))}<span class="num">${pct(mem)}</span></span>
        <span class="galloc num muted">${num(g.mem_mb) === null ? DASH : `${fixed(g.mem_mb / 1024, 0)}G`}</span>
      </li>`;
    })
    .join("");
  const off = stopped.length
    ? `<p class="stopped"><span class="k">Stopped</span> ${stopped
        .map((g) => `<span class="${g.onboot === true ? "warnText" : ""}">${show(g.name)}</span>`)
        .join(", ")}</p>`
    : "";
  return panel(
    "Guests",
    `${running.length} running / ${guests.length}`,
    `<div class="ghead" aria-hidden="true"><span></span><span>id</span><span>name</span><span>cpu</span><span>mem</span><span>alloc</span></div>
     <ul class="grows">${rows || '<li class="empty">No guests running.</li>'}</ul>${off}`,
    { id: "guests" },
  );
}

/* ---------- storage + protection ---------- */

function poolsPanel(d) {
  const pools = arr(d.homelab?.pools);
  if (!pools.length) return panel("Pools", DASH, empty("No ZFS pools in this snapshot."), { id: "pools" });
  const body = pools
    .map((p) => {
      const used = num(p.used_pct);
      const st = p.health && p.health !== "ONLINE" ? "bad" : level(used, 80, 90);
      const scrub = parseScrub(p.scan);
      const scrubAge = scrub?.at ? ageS(scrub.at) : null;
      const scrubText = p.never_scrubbed
        ? `<span class="warnText">never scrubbed</span>`
        : scrubAge !== null
          ? `scrubbed ${dur(scrubAge)} ago${scrub.took ? ` · took ${esc(scrub.took)}` : ""}${scrub.errors !== null ? ` · ${plural(scrub.errors, "error")}` : ""}`
          : DASH;
      return `<div class="pool">
        <div class="pline"><span class="pname">${show(p.name)}</span><span class="pstate" data-state="${p.health === "ONLINE" ? "ok" : "bad"}">${show(p.health)}</span><span class="v num" data-state="${st}">${pct(used)}</span></div>
        ${meter(used, 100, st)}
        <div class="pmeta num">${tib(p.alloc_gb)} / ${tib(p.size_gb)} TiB · ${tib(p.free_gb)} TiB free</div>
        <div class="pmeta">${scrubText}</div>
      </div>`;
    })
    .join("");
  return panel("Pools", "ZFS · zpool list", body, { id: "pools" });
}

function protectionPanel(d) {
  const hl = d.homelab || {};
  const b = hl.backups;
  const snapAt = parseSnapshot(hl.snapshot_newest);
  if (!b && num(hl.snapshots) === null) return panel("Protection", DASH, empty("No backup or snapshot data in this snapshot."), { id: "protect" });
  const age = num(b?.newest_age_h);
  const ageState = age === null ? "none" : age > 50 ? "bad" : age > 26 ? "warn" : "ok";
  const offAge = num(b?.offsite_age_h);
  const offGb = num(b?.offsite_gb);
  const offText = typeof b?.offsite === "boolean" ? [
    b.offsite ? (b.offsite_detail ? show(b.offsite_detail) : "yes") : '<span class="warnText">no</span>',
    offAge === null ? "" : `${dur(offAge * 3600)} ago`,
    offGb === null ? "" : `${fixed(offGb, 2)} GB`,
  ].filter(Boolean).join(" · ") : DASH;
  const body = `
    <div class="gauges">
      ${gauge("Last backup", age === null ? null : Math.min(age, 26), 26, ageState, age === null ? DASH : `${dur(age * 3600)} ago`)}
    </div>
    <p class="note">Bar fills toward the 26 h limit for a daily job.</p>
    <div class="kvs">
      ${kv("Schedule", show(b?.schedule))}
      ${kv("Archives", fixed(b?.count))}
      ${b?.destination ? kv("Target", show(b.destination)) : ""}
      ${kv("Off-machine copy", offText, b?.offsite === false ? "warn" : "")}
      ${kv("Snapshots", `${fixed(hl.snapshots)}${snapAt ? ` <span class="muted">· newest ${dur(ageS(snapAt))} ago</span>` : ""}`)}
      ${kv("Scrub timers", fixed(hl.scrub_timers), num(hl.scrub_timers) === 0 ? "warn" : "")}
    </div>`;
  return panel("Protection", "backups · snapshots", body, { id: "protect" });
}

function disksPanel(d) {
  const smart = arr(d.homelab?.smart);
  if (!smart.length) return panel("Disks", DASH, empty("No SMART data in this snapshot."), { id: "disks" });
  const maxH = Math.max(...smart.map((s) => num(s.hours) || 0), 1);
  const rows = smart
    .slice()
    .sort((a, b) => String(a.pool).localeCompare(String(b.pool)) || String(a.device).localeCompare(String(b.device)))
    .map((s) => {
      const t = num(s.temp_c);
      const hrs = num(s.hours);
      const ok = s.health === "PASSED";
      return `<tr>
        <th scope="row">${dot(ok ? "ok" : s.health ? "bad" : "none", s.health || "unknown")}<span class="num">${show(s.device)}</span></th>
        <td class="muted">${show(s.pool)}</td>
        <td class="num" data-state="${level(t, 50, 55)}">${t === null ? DASH : `${t}°`}</td>
        <td class="agecell">${meter(hrs, maxH, hrs >= 87600 ? "warn" : "ok")}<span class="num">${hrs === null ? DASH : dur(hrs * 3600)}</span></td>
      </tr>`;
    })
    .join("");
  const passed = smart.filter((s) => s.health === "PASSED").length;
  return panel(
    "Disks",
    `SMART ${passed}/${smart.length} passed`,
    `<div class="tablewrap"><table class="disks">
      <thead><tr><th scope="col">Device</th><th scope="col">Pool</th><th scope="col">Temp</th><th scope="col">Powered on</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`,
    { id: "disks" },
  );
}

/* ---------- services + network ---------- */

const median = (xs) => {
  const s = xs.filter((x) => x !== null).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

function servicesPanel(d) {
  const hl = d.homelab || {};
  const services = arr(hl.services);
  const c = hl.containers;
  const containerLine = c
    ? `<p class="subline">${dot(num(c.running) === num(c.total) ? "ok" : "warn", "containers")}<span class="num">${fixed(c.running)} / ${fixed(c.total)}</span> containers running on docker-vm</p>`
    : "";
  const prom = hl.prom;
  const promDown = prom ? Math.max(0, (num(prom.down) ?? 0) - (num(prom.down_expected) ?? 0)) : 0;
  const promLine = prom
    ? `<p class="subline">${dot(promDown > 0 ? "warn" : "ok", "target health")}<span>Prometheus ${fixed(prom.up)}/${fixed(prom.total)} targets</span></p>`
    : "";
  if (!services.length) {
    const up = num(hl.services_up);
    const total = num(hl.services_total);
    const text = total ? `${fixed(up)} / ${fixed(total)} answering. Per-service checks aren't in this snapshot.` : "No service checks in this snapshot.";
    return panel("Services", DASH, empty(text) + containerLine + promLine, { id: "svc" });
  }
  const up = services.filter((s) => s.up).length;
  const p50 = median(services.map((s) => num(s.ms)));
  const groups = new Map();
  for (const s of services) {
    const key = s.group || "other";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  const named = services.some((s) => s.name);
  const blocks = [...groups.entries()]
    .map(([group, list]) => {
      const gUp = list.filter((s) => s.up).length;
      const head = `<div class="sghead"><span>${esc(group)}</span><span class="num ${gUp === list.length ? "muted" : "badText"}">${gUp}/${list.length}</span></div>`;
      if (!named) {
        const gp50 = median(list.map((s) => num(s.ms)));
        return `<div class="sgroup">${head}<p class="srow">${dot(gUp === list.length ? "ok" : "bad", "group health")}<span class="muted">p50</span><span class="ms num">${gp50 === null ? DASH : `${gp50} ms`}</span></p></div>`;
      }
      const rows = list
        .map((s) => {
          const ms = num(s.ms);
          const rx = num(s.net_in_bytes);
          const tx = num(s.net_out_bytes);
          const traffic = rx === null || tx === null ? null : rx + tx;
          return `<li class="srow">${dot(s.up ? (ms >= 1000 ? "warn" : "ok") : "bad", s.up ? "up" : "down")}<span class="sname">${show(s.name)}</span><span class="ms num ${s.up ? "" : "badText"}">${s.up ? (ms === null ? DASH : `${ms} ms`) : "down"}</span>${traffic === null ? "" : `<span class="service-traffic ms num">${traffic < 1e6 ? "idle" : trafficSize(traffic)}</span>`}</li>`;
        })
        .join("");
      return `<div class="sgroup">${head}<ul>${rows}</ul></div>`;
    })
    .join("");
  return panel(
    "Services",
    `${up}/${services.length} answering · p50 ${p50 === null ? DASH : `${p50} ms`}`,
    `${containerLine}${promLine}<div class="sgrid">${blocks}</div>`,
    { id: "svc" },
  );
}

function networkPanel(d) {
  const fleet = arr(d.fleet);
  const pi = d.pihole;
  const nas = d.homelab?.nas;
  if (!fleet.length && !pi && !nas) return panel("Network", DASH, empty("No network data in this snapshot."), { id: "net" });
  const online = fleet.filter((p) => p.online).length;
  const strip = fleet.length
    ? `<div class="fleet" role="img" aria-label="${online} of ${fleet.length} tailnet devices online">${fleet
        .slice()
        .sort((a, b) => Number(b.online) - Number(a.online))
        .map((p) => `<span class="node" data-state="${p.online ? "ok" : "off"}" title="${show(p.name)} · ${show(p.os)}"></span>`)
        .join("")}</div>`
    : "";
  const smb = (v) => (v === true ? "up" : v === false ? `<span class="warnText">down</span>` : DASH);
  const body = `
    ${fleet.length ? `<p class="subline"><span class="num">${online} / ${fleet.length}</span> tailnet devices online</p>${strip}` : ""}
    <div class="kvs">
      ${pi ? kv("Pi-hole", `${show(pi.status)} <span class="muted">· ${fixed(pi.queries_24h)} queries 24h · ${pct(pi.blocked_pct)} blocked</span>`, pi.status && pi.status !== "ok" ? "warn" : "") : ""}
      ${nas ? kv("NAS SMB", `LAN ${smb(nas.smb_lan)} · tailnet ${smb(nas.smb_tailnet)}`) : ""}
    </div>`;
  return panel("Network", "tailnet · DNS · shares", body, { id: "net" });
}

function mediaPanel(d) {
  const m = d.homelab?.media;
  if (!m) return panel("Media pipeline", DASH, empty("No media data in this snapshot."), { id: "media" });
  const body = `<div class="kvs">
    ${kv("Queue", `sonarr ${fixed(m.sonarr_queue)} · radarr ${fixed(m.radarr_queue)}`)}
    ${kv("Torrents", `${fixed(m.torrents_active)} active <span class="muted">/ ${fixed(m.torrents)}</span> · ${fixed(m.down_mbps, 1)} Mb/s`)}
    ${kv("Media mount", show(m.mount_free))}
    ${kv("Library", `${fixed(m.jellyfin_movies)} films · ${fixed(m.jellyfin_series)} series`)}
  </div>`;
  return panel("Media pipeline", "arr stack · behind VPN", body, { id: "media" });
}

/* ---------- page ---------- */

function footerHtml(d) {
  const src = {
    auth: "full snapshot (signed in)",
    public: "public projection — names, addresses and per-service detail are withheld",
    wall: "live payload from the Mac mini",
  }[S.source];
  return `<footer class="foot">
    <span>Hermes snapshot <b class="num">${d ? time12(d.generated_at) : DASH}</b></span>
    <span>P520 check <b class="num">${d ? time12(d.homelab?.checked_at) : DASH}</b></span>
    ${src ? `<span>${src}</span>` : ""}
    <span>refreshes every minute</span>
  </footer>`;
}

function render() {
  const d = S.data;
  const list = d ? findings(d) : [];
  const plant = d
    ? `<div class="plant">
        <div class="col" aria-label="Compute">
          <h2 class="colhead">Compute</h2>
          ${macPanel(d)}${p520Panel(d)}${guestsPanel(d)}${containersPanel(d)}
        </div>
        <div class="col" aria-label="Storage and protection">
          <h2 class="colhead">Storage &amp; protection</h2>
          ${poolsPanel(d)}${protectionPanel(d)}${disksPanel(d)}
        </div>
        <div class="col" aria-label="Services and network">
          <h2 class="colhead">Services &amp; network</h2>
          ${servicesPanel(d)}${networkPanel(d)}${mediaPanel(d)}
        </div>
      </div>`
    : "";
  app.innerHTML = `${headerHtml()}<main>${verdictHtml(list, d)}${plant}</main>${footerHtml(d)}`;
  document.getElementById("theme")?.addEventListener("click", toggleTheme);
  const worst = list[0]?.sev;
  document.title = `${!d ? "—" : worst === "bad" ? "Fault" : worst === "warn" ? "Degraded" : "Nominal"} · Status — Ayumad.me`;
}

/* ---------- theme ---------- */

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem("status-theme");
  } catch {
    saved = null; // storage blocked: fall back to the system preference
  }
  // Dark is the site default; light only when chosen here.
  document.documentElement.dataset.theme = saved === "light" ? "light" : "dark";
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("status-theme", next);
  } catch {
    // storage blocked: the choice lasts for this page view only
  }
  render();
  document.getElementById("theme")?.focus();
}

/* ---------- data ---------- */

async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { cache: "no-store", credentials: "same-origin", signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (!body || typeof body !== "object" || !body.generated_at) throw new Error("unexpected payload");
    return body;
  } finally {
    clearTimeout(timer);
  }
}

async function load() {
  try {
    const body = await fetchJson(AUTH_DATA);
    S.data = body;
    S.source = body.public ? "public" : "auth";
    S.error = null;
  } catch (authErr) {
    try {
      S.data = await fetchJson(WALL_DATA);
      S.source = S.data.public ? "public" : "wall";
      S.error = null;
    } catch {
      // Keep the last good snapshot on screen; its age drives the freshness warning.
      if (!S.data) S.source = "error";
      S.error = authErr.name === "AbortError" ? "timed out" : authErr.message;
    }
  }
  render();
}

initTheme();
if (new URLSearchParams(location.search).get("fixture") === "1") {
  S.data = JSON.parse(document.getElementById("status-fixture").content.textContent);
  S.source = "fixture";
  render();
} else {
  render();
  load().then(() => {
    setInterval(load, REFRESH_MS);
    setInterval(render, TICK_MS);
  });
}
