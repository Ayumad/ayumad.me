import {
  getSpotifyPlayback,
  readSpotifyConfig,
} from "../server/spotify.js";

const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
};

// Spotify's user-scoped endpoints run on a small quota in development mode and
// answer 429 QUOTA_EXCEEDED (with a multi-hour Retry-After) once it trips.
// Keep the last successful response and serve it as a "recent" card while the
// window resets instead of blanking the widget.
const STALE_TTL_MS = 6 * 60 * 60 * 1000;

type Playback = Awaited<ReturnType<typeof getSpotifyPlayback>>;
let lastGood: { playback: Playback; at: number } | null = null;

function payload(playback: Playback) {
  return {
    ...playback,
    playedAt: playback.playedAt?.slice(0, 10) ?? null,
  };
}

export function GET() {
  const config = readSpotifyConfig();
  if (!config) {
    return Response.json(
      {
        configured: false,
        state: "unavailable",
        message: "Spotify is not connected yet.",
      },
      {
        headers: {
          ...jsonHeaders,
          "Vercel-CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      },
    );
  }

  return getSpotifyPlayback(config).then((playback) => {
    if (playback.state === "unavailable") {
      // Degrade to the last known track rather than an error state.
      const stale =
        lastGood && Date.now() - lastGood.at < STALE_TTL_MS ? lastGood : null;
      if (stale) {
        console.error("Spotify playback unavailable; serving cached snapshot");
        return Response.json(
          {
            ...payload(stale.playback),
            state: "recent",
            isPlaying: false,
            stale: true,
          },
          {
            headers: {
              ...jsonHeaders,
              "Vercel-CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
            },
          },
        );
      }
      // No snapshot yet — slow the polling down so the quota can recover.
      return Response.json(payload(playback), {
        headers: {
          ...jsonHeaders,
          "Vercel-CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      });
    }

    // Only remember real tracks — an idle/blank response is not worth serving
    // back later as a "last played" card.
    if (playback.title) {
      lastGood = { playback, at: Date.now() };
    }
    // 30 s while a track plays keeps the CDN in front of the 15 s client poll
    // without spending the user quota on every request.
    const ttl = playback.isPlaying ? 30 : 60;
    return Response.json(payload(playback), {
      headers: {
        ...jsonHeaders,
        "Vercel-CDN-Cache-Control": `public, s-maxage=${ttl}, stale-while-revalidate=120`,
      },
    });
  });
}
