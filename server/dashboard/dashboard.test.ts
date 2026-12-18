import { scryptSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../../api/dashboard";
import { createSession, dashboardAccount, readSession } from "./auth";
import * as snapshot from "./snapshot";

const origin = "https://example.test";
const salt = Buffer.alloc(16, 1);
const password = "test password for this fixture";
const hash = scryptSync(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
const config = {
  DASHBOARD_USERNAME: "owner",
  DASHBOARD_PASSWORD_HASH: salt.toString("hex") + ":" + hash.toString("hex"),
  DASHBOARD_SESSION_SECRET: "02".repeat(32),
};

function request(view: string, cookie?: string) {
  return new Request(origin + "/api/dashboard?view=" + encodeURIComponent(view), {
    headers: cookie ? { Cookie: cookie } : {},
  });
}

function form(view: string, values: Record<string, string>, requestOrigin = origin, fetchSite?: string) {
  return new Request(origin + "/api/dashboard?view=" + view, {
    method: "POST",
    headers: { Origin: requestOrigin, ...(fetchSite ? { "Sec-Fetch-Site": fetchSite } : {}) },
    body: new URLSearchParams(values),
  });
}

describe("dashboard access", () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(config)) vi.stubEnv(key, value);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("serves the public life and status pages, keeping full data behind login", async () => {
    const life = await GET(request("/dashboard"));
    expect(life.status).toBe(200);
    expect(await life.text()).toContain("LIFE");

    const status = await GET(request("/status"));
    expect(status.status).toBe(200);
    expect(await status.text()).toContain("STATUS");

    // No snapshot key in this test env: the projections cannot read the encrypted file.
    for (const dataView of ["data", "status-data"]) {
      const data = await GET(request(dataView));
      expect(data.status).toBe(503);
      expect(data.headers.get("cache-control")).toContain("no-store");
    }
  });

  it("serves redacted status data unsigned and the original snapshot signed in", async () => {
    const full = {
      hermes: { tokens: { month_calls: 42 } },
      homelab: {
        host: { proxmox: "test-version", cpu: "test-model", failed_units: 2, failed_list: ["foo.service", "bar.service"] },
        backups: { destination: "/test/backup", offsite_detail: "test site", offsite: true },
      },
    };
    const reader = vi.spyOn(snapshot, "readSnapshot").mockResolvedValue(JSON.stringify(full));
    try {
      const anon = await GET(request("status-data"));
      expect(anon.status).toBe(200);
      const projected = await anon.json();
      expect(projected.public).toBe(true);
      expect(projected.hermes).not.toHaveProperty("tokens");
      expect(projected.homelab.host).not.toHaveProperty("proxmox");
      expect(projected.homelab.host).not.toHaveProperty("cpu");
      expect(projected.homelab.host.failed_list).toEqual(["foo.service", "bar.service"]);
      expect(projected.homelab.backups).not.toHaveProperty("destination");
      expect(projected.homelab.backups).not.toHaveProperty("offsite_detail");

      const cookie = createSession(dashboardAccount(config)!).split(";")[0];
      const signedIn = await GET(request("status-data", cookie));
      expect(signedIn.status).toBe(200);
      expect(await signedIn.json()).toEqual(full);
    } finally {
      reader.mockRestore();
    }
  });

  it("accepts only the configured owner, rejects other origins, and limits redirect targets", async () => {
    expect((await POST(form("login", { username: "guest", password }))).status).toBe(401);
    expect((await POST(form("login", { username: "owner", password }, "https://other.test"))).status).toBe(403);
    const response = await POST(form("login", { username: "owner", password, next: "//other.test" }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/dashboard");
    const statusLogin = await POST(form("login", { username: "owner", password, next: "/status" }));
    expect(statusLogin.headers.get("location")).toBe("/status");
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect((await GET(request("/dashboard", cookie.split(";")[0]))).status).toBe(200);
  });

  it("keeps AI allowance in the authenticated snapshot only", async () => {
    const allowance = { provider: "codex", windows: { session: {
      remaining_pct: 17, sampled_at: "2026-12-18T08:00:00Z", resets_at: "2026-12-18T10:00:00Z",
    } } };
    const reader = vi.spyOn(snapshot, "readSnapshot").mockResolvedValue(JSON.stringify({ agents: { allowance } }));
    try {
      const cookie = createSession(dashboardAccount(config)!).split(";")[0];
      for (const view of ["data", "status-data"]) {
        const anonymous = await GET(request(view));
        expect(anonymous.status).toBe(200);
        const projected = await anonymous.json();
        expect(projected.public).toBe(true);
        expect(projected.agents).toBeNull();
        expect(JSON.stringify(projected)).not.toMatch(/allowance|remaining_pct|2026-12-18T10:00:00Z/);
        const signedIn = await GET(request(view, cookie));
        expect((await signedIn.json()).agents.allowance).toEqual(allowance);
      }
    } finally {
      reader.mockRestore();
    }
  });

  it("accepts opaque form origins only when the browser confirms same-origin navigation", async () => {
    const credentials = { username: "owner", password };
    expect((await POST(form("login", credentials, "null"))).status).toBe(403);
    expect((await POST(form("login", credentials, "null", "same-site"))).status).toBe(403);
    expect((await POST(form("login", credentials, "null", "cross-site"))).status).toBe(403);
    expect((await POST(form("login", credentials, "https://other.test", "same-origin"))).status).toBe(403);
    expect((await POST(form("login", credentials, "null", "same-origin"))).status).toBe(303);
    expect((await GET(request("login"))).headers.get("referrer-policy")).toBe("same-origin");
  });

  it("rejects expired and modified sessions and clears the cookie on sign-out", async () => {
    const account = dashboardAccount(config)!;
    const now = Date.now();
    const cookie = createSession(account, now).split(";")[0];
    expect(readSession(request("data", cookie), account, now)).toBe(true);
    const altered = cookie.slice(0, -1) + (cookie.endsWith("A") ? "B" : "A");
    expect(readSession(request("data", altered), account, now)).toBe(false);
    expect(readSession(request("data", cookie), account, now + 8 * 60 * 60 * 1000)).toBe(false);
    const logout = await POST(form("logout", {}));
    expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
  });
});
