import { describe, expect, it, vi } from "vitest";



vi.mock("./snapshot", () => {
  const fixture = {
    generated_at: "2026-11-18T10:00:00-08:00",
    agents: { recent: [{ title: "secret agent title", label: "secret agent label" }] },
    hermes: {
      cron_total: 41,
      cron_active: 30,
      cron_no_agent: 31,
      cron_failing_count: 0,
      skills: 220,
      memory: { working: 1876, episodic: 720 },
      disk: { used_pct: 91, free_gb: 18.2, size_gb: 228 },
      tokens: { month_calls: 8912, month_out_m: 6.18, cache_share: 98, model: "secret-model" },
      flow: { runs: [{ job: "secret run" }], receipts: [{ job: "secret receipt" }] },
      live_sessions: 1,
      cron_running: 0,
    },
    homelab: {
      reachable: true,
      host: {
        name: "secret-host",
        proxmox: "secret-hypervisor-version",
        cpu: "secret-cpu-model",
        uptime_s: 79200,
        load: ["0.5", "0.4", "0.4"],
        cores: 12,
        mem_used_gb: 30.3,
        mem_total_gb: 62,
        failed_units: 2,
        failed_list: ["mnt-secret.mount", "/secret/path.service", "foo.service", 12,
          "bar.service", "foo.timer", "bar.socket", "extra.service"],
        pve_ui: "https://10.0.0.9:8006",
        nics: [{ name: "secret-nic", speed_mbps: 2500, state: "up" }],
      },
      services: [{ name: "secret-service", group: "media", up: true, ms: 30, url: "http://10.0.0.9:8096/",
        net_in_bytes: 8_000_000, net_out_bytes: 4_000_000 }],
      nas: { lan: "10.0.0.9", smb_lan: true, smb_tailnet: false, shares: ["secret-share"] },
      snapshot_newest: "tank/secret-dataset@autosnap_2026-11-30_21:00:15_hourly",
      guests: [
        { id: 200, name: "secret-vm", type: "qemu", status: "stopped", mem_mb: 24576 },
        { id: 100, name: "secret-nas", type: "lxc", status: "running", mem_mb: 1024 },
      ],
      pools: [{ name: "tank", size_gb: 18636, alloc_gb: 15462, free_gb: 3174, used_pct: 83, health: "ONLINE", scan: "secret scan" }],
      snapshots: 332,
      scrub_timers: 2,
      backups: { count: 115, newest_age_h: 5.2, schedule: "daily 03:30", offsite: true,
        destination: "/tank/backups", offsite_detail: "secret-backup-site", offsite_age_h: 8.2, offsite_gb: 42 },
      containers: { running: 49, total: 50, names: ["secret-container"], unhealthy: [], restarting: [], stats: [
        { name: "secret-container", cpu_pct: 202, mem_mb: 5900, anon_mb: 120, net_in_bytes: 0, net_out_bytes: 12_000_000 },
        { name: "secret-other-container", cpu_pct: 4, mem_mb: 1024, anon_mb: 900, net_in_bytes: null, net_out_bytes: 0 },
      ] },
      prom: { total: 4, up: 2, down: 2, down_targets: ["192.0.2.1:9100", "192.0.2.2:9100"] },
      media: { torrents: 109, torrents_active: 0, down_mbps: 0, jellyfin_movies: 220, jellyfin_series: 13, jellyfin_episodes: 401, sonarr_queue: 26, radarr_queue: 0 },
      services_up: 33,
      services_total: 33,
      gpu: { owner_vm: 200, owner_name: "secret-ai-vm", mode: "ai-vm" },
    },
    tasks: { open: 50, overdue: 9, items: [{ title: "secret task", list: "Tech" }] },
    school: { upcoming: 6, courses: ["CMPE-131"], next: [{ title: "secret quiz", course: "CMPE-131" }] },
    calendar: { count: 2, week_count: 1, week: [
      { time: "all-day", summary: "secret week", cal: "secret-cal", sort: "2026-11-19" },
    ], events: [
      { time: "all-day", summary: "secret birthday", cal: "secret-cal", sort: "2026-11-18" },
      { time: "10:30 AM", summary: "secret class", cal: "secret-cal", sort: "2026-11-18T10:30:00-08:00" },
    ] },
    fleet: [{ name: "secret-peer", os: "macOS", online: true }],
    recent: [{ label: "secret recent note", folder: "secret folder", age_min: 12 }],
    brain: {
      vault_notes: 662,
      top_hub: { label: "secret hub", folder: "secret folder", degree: 178 },
      nodes: [
        { id: "secret folder/secret note.md", label: "secret note", folder: "secret folder", group: "projects", activity: "projects", degree: 4, size: 3.1 },
      ],
      links: [],
    },
    now: {
      active_projects: 21,
      planned_projects: 7,
      open_tasks: 50,
      overdue_tasks: 9,
      assignments_upcoming: 6,
      jobs_failing: 0,
      jobs_total: 30,
      homelab_reachable: true,
      services_up: 33,
      services_total: 33,
      guests_running: 5,
      containers_running: 49,
      pools_online: 2,
      pools_total: 2,
      homelab_issues_bad: 0,
      homelab_issues_warn: 1,
    },
  };
  return { readSnapshot: vi.fn(async () => JSON.stringify(fixture)) };
});

import { readPublicSnapshot } from "./public";
import { readSnapshot } from "./snapshot";

describe("public dashboard projection", () => {
  it("keeps counts and health, strips names, addresses, tasks and school detail", async () => {
    const text = await readPublicSnapshot({});
    expect(text).toBeTruthy();
    expect(readSnapshot).toHaveBeenCalledWith({}, false);
    const out = JSON.parse(text!);
    expect(out.public).toBe(true);
    expect(out.hermes.cron_total).toBe(41);
    expect(out.homelab.pools[0].used_pct).toBe(83);
    expect(out.homelab.guests).toHaveLength(2);
    expect(out.homelab.guests[0].name).toBe("vm-01");
    expect(out.homelab.guests[1].name).toBe("lxc-02");
    expect(out.homelab.gpu).toEqual({ owner_vm: 200, owner_name: "vm-01", mode: "ai" });
    expect(text).not.toContain("ai-vm");
    expect(out.homelab.containers.names).toEqual([]);
    expect(out.homelab.services).toEqual([{ group: "media", up: true, ms: 30 }]);
    expect(out.homelab.nas).toEqual({ smb_lan: true, smb_tailnet: false });
    expect(out.homelab.host.nics).toEqual([{ speed_mbps: 2500, state: "up" }]);
    expect(out.homelab.snapshot_newest).toBe("@autosnap_2026-11-30_21:00:15");
    expect(out.tasks.items).toEqual([]);
    expect(out.school.next).toEqual([]);
    expect(out.calendar.count).toBe(2);
    expect(out.calendar.events[1]).toEqual({ time: "10:30 AM", all_day: false });
    expect(out.calendar.week_days).toEqual([{ date: "2026-11-19", count: 1 }]);
    expect(out.brain.count).toBe(1);
    expect(out.brain.notes).toBe(662);
    expect(out.brain.nodes[0]).toEqual({ id: "n0", group: "projects", activity: "projects", degree: 4, size: 3.1 });
    expect(out.brain.top_hub).toBeUndefined();
    expect(out.recent).toEqual([]);
    // Fleet peers stay useful (online ratio, OS mix) but hostnames are replaced.
    expect(out.fleet).toEqual([{ name: "node-01", os: "macOS", online: true, self: false }]);
    for (const secret of ["secret-host", "secret-service", "secret-nic", "secret-share", "secret-dataset", "secret-vm", "secret-nas", "secret-container", "secret task", "secret quiz", "secret-peer", "secret birthday", "secret class", "secret week", "secret-cal", "10.0.0.9", "secret-model", "secret hub", "secret folder", "secret note", "secret recent note"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("publishes sanitized ops signals and omits private keys and identifiers", async () => {
    const text = (await readPublicSnapshot({}))!;
    const out = JSON.parse(text);
    expect(out.homelab.host.failed_units).toBe(2);
    expect(out.homelab.host.failed_list).toEqual(["foo.service", "bar.service", "foo.timer", "bar.socket"]);
    expect(out.homelab.containers.stats).toEqual([
      { name: "ctr-01", cpu_pct: 202, mem_mb: 5900, anon_mb: 120, net_in_bytes: 0, net_out_bytes: 12_000_000 },
      { name: "ctr-02", cpu_pct: 4, mem_mb: 1024, anon_mb: 900, net_in_bytes: null, net_out_bytes: 0 },
    ]);
    expect(out.homelab.prom).toEqual({ total: 4, up: 2, down: 2, down_expected: null });
    expect(out.homelab.backups).toEqual({ count: 115, newest_age_h: 5.2, schedule: "daily 03:30",
      offsite: true, offsite_age_h: 8.2, offsite_gb: 42 });
    expect(out.homelab.services).toEqual([{ group: "media", up: true, ms: 30 }]);
    for (const secret of ['"proxmox"', '"cpu"', '"destination"', '"offsite_detail"', '"tokens"',
      "secret-hypervisor-version", "secret-cpu-model", "/tank/backups", "secret-backup-site",
      "mnt-secret.mount", "/secret/path.service", "secret-other-container", "192.0.2.1", "192.0.2.2"]) {
      expect(text).not.toContain(secret);
    }
  });

  it.each([
    ["ai (ai-vm)", "ai", "ai-vm"],
    ["dashboard (kiosk-vm)", "dashboard", "kiosk-vm"],
    ["render (private-render-vm)", null, "private-render-vm"],
  ])("projects GPU mode %s as %s", async (mode, role, privateName) => {
    vi.mocked(readSnapshot).mockResolvedValueOnce(JSON.stringify({ homelab: { gpu: { mode } } }));
    const text = (await readPublicSnapshot({}))!;
    expect(JSON.parse(text).homelab.gpu.mode).toBe(role);
    expect(text).not.toContain(privateName);
  });

  it("omits private agent activity and Hermes flow details", async () => {
    const text = (await readPublicSnapshot({}))!;
    const out = JSON.parse(text);
    expect(out.agents).toBeNull();
    expect(out.claude).toBeNull();
    expect(out.codex).toBeNull();
    for (const key of ["flow", "live_sessions", "cron_running"]) {
      expect(out.hermes).not.toHaveProperty(key);
    }
    for (const secret of ["secret agent title", "secret agent label", "secret run", "secret receipt"]) {
      expect(text).not.toContain(secret);
    }
  });
});
