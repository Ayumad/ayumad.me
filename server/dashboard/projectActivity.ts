// Only public repository metadata goes into this cache. Never send snapshot
// contents, session cookies, or dashboard credentials to GitHub.
const repo = "Ayumad/ayumad.me";
const base = "https://api.github.com/repos/" + repo;
type Activity = { repo: string; source: string; title: string; updated_at: string };
type Entry = {
  commit?: { message?: string; committer?: { date?: string } };
  author?: { type?: string };
  user?: { type?: string };
  title?: string;
  number?: number;
  updated_at?: string;
};

async function latest(path: string): Promise<Activity | null> {
  const response = await fetch(base + path, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "ayumad-dashboard" },
    signal: AbortSignal.timeout(2200),
    redirect: "error",
  });
  if (!response.ok) throw new Error("GitHub unavailable");
  const entries: Entry[] = await response.json();
  for (const entry of entries) {
    const title = (entry.commit?.message ?? entry.title ?? "").split("\n")[0].trim();
    const stamp = entry.commit?.committer?.date ?? entry.updated_at;
    if (!title || !stamp || !Number.isFinite(Date.parse(stamp)) || Date.parse(stamp) > Date.now()) continue;
    if ((entry.author ?? entry.user)?.type === "Bot" ||
      /^(dashboard: refresh protected snapshot|journal: nightly update|merge pull request #)/i.test(title)) continue;
    return {
      repo, source: entry.number ? "PR #" + entry.number : "Commit",
      title: title.replace(/^(site|dashboard|status):\s*/i, "").slice(0, 160), updated_at: stamp,
    };
  }
  return null;
}

let cached: Activity[] = [];
let expires = 0;
let pending: Promise<Activity[]> | undefined;

export async function websiteActivity() {
  if (Date.now() < expires) return cached;
  if (!pending) {
    pending = Promise.allSettled([
      latest("/commits?sha=main&per_page=100"),
      latest("/pulls?state=all&sort=updated&direction=desc&per_page=10"),
    ]).then(results => {
      const previous = cached;
      cached = results.flatMap((result, index) => {
        if (result.status === "fulfilled") return result.value ? [result.value] : [];
        return previous.filter(item => (item.source === "Commit") === (index === 0));
      });
      expires = Date.now() + 180000;
      return cached;
    }).finally(() => { pending = undefined; });
  }
  return pending;
}
