import { afterEach, expect, it, vi } from "vitest";
import { websiteActivity } from "./projectActivity";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps only useful public GitHub metadata and shares requests across private polls", async () => {
  vi.useFakeTimers();
  const date = "2025-01-01T00:00:00Z";
  const entry = (message: string) => ({ commit: { message, committer: { date, email: "hidden" } } });
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json([entry("dashboard: refresh protected snapshot"),
      entry("journal: nightly update"), entry("site: adjust waves\n\nMore details")]))
    .mockResolvedValueOnce(Response.json([{ title: "Improve kiosk", updated_at: date, number: 31, body: "extra" }]));
  vi.stubGlobal("fetch", request);
  const [activity, concurrent] = await Promise.all([websiteActivity(), websiteActivity()]);
  expect(activity).toEqual([
    { repo: "Ayumad/ayumad.me", title: "adjust waves", updated_at: date, source: "Commit" },
    { repo: "Ayumad/ayumad.me", title: "Improve kiosk", updated_at: date, source: "PR #31" },
  ]);
  expect(concurrent).toEqual(activity);
  expect(await websiteActivity()).toEqual(activity);
  expect(request).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(181000);
  request.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(new Response(null, { status: 403 }));
  expect(await websiteActivity()).toEqual(activity);
  expect(request).toHaveBeenCalledTimes(4);
});
