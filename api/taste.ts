import {
  getArtistsByIds,
  getRecentlyPlayedDetailed,
  getTopArtists,
  readSpotifyConfig,
  spotifyThumbnail,
  type SpotifyArtistFull,
} from "../server/spotify.js";
import { genresForArtist } from "../server/genres.js";

const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
};

const artistCache = new Map<string, { artist: SpotifyArtistFull; expires: number }>();
const artistTtl = 60 * 60 * 1000;

// Same quota story as /api/spotify: cache the computed taste payload and keep
// the last good one so a 429 window degrades to slightly stale data, not a 502.
const TASTE_TTL_MS = 15 * 60 * 1000;
const TASTE_STALE_TTL_MS = 24 * 60 * 60 * 1000;
let lastGoodTaste: { body: Record<string, unknown>; at: number } | null = null;

function tasteResponse(body: Record<string, unknown>, sMaxAge: number) {
  return Response.json(body, {
    headers: {
      ...jsonHeaders,
      "Cache-Control": `public, s-maxage=${sMaxAge}, stale-while-revalidate=86400`,
    },
  });
}

export async function GET() {
  const config = readSpotifyConfig();
  if (!config) {
    return Response.json(
      { configured: false, message: "Spotify is not connected yet." },
      { headers: { ...jsonHeaders, "Cache-Control": "public, s-maxage=60" } },
    );
  }

  if (lastGoodTaste && Date.now() - lastGoodTaste.at < TASTE_TTL_MS) {
    return tasteResponse(lastGoodTaste.body, 900);
  }

  try {
    const recent = await getRecentlyPlayedDetailed(config, 50);

    // Preferred source: the account's real long-term top artists (requires the
    // user-top-read scope). Falls back to counting the recent window when the
    // scope is missing or the call fails.
    let ranked: Array<{ artist: SpotifyArtistFull; weight: number }> = [];
    try {
      const top = await getTopArtists(config, "long_term", 50);
      ranked = top.map((artist, index) => ({ artist, weight: top.length - index }));
    } catch (error) {
      console.warn("Spotify top artists unavailable; falling back to recent plays", error);
    }

    let genres: Array<{ genre: string; weight: number; share: number }>;
    let topArtists: Array<{
      id: string;
      name: string;
      plays?: number;
      genres: string[];
      popularity: number;
      artwork: string | null;
    }>;

    if (ranked.length > 0) {
      // Weight each artist by rank in the long-term chart, then roll genres up.
      const genreCounts = new Map<string, number>();
      for (const { artist, weight } of ranked) {
        const list = artist.genres.length > 0 ? artist.genres : genresForArtist(artist.name);
        for (const genre of list) {
          genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + weight);
        }
      }
      const totalWeight = Array.from(genreCounts.values()).reduce((a, b) => a + b, 0);
      genres = Array.from(genreCounts.entries())
        .map(([genre, weight]) => ({
          genre,
          weight,
          share: totalWeight > 0 ? Math.round((weight / totalWeight) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 15);

      topArtists = ranked.slice(0, 20).map(({ artist }) => ({
        id: artist.id,
        name: artist.name,
        genres: artist.genres.length > 0 ? artist.genres : genresForArtist(artist.name),
        popularity: artist.popularity,
        artwork: spotifyThumbnail(artist.images),
      }));
    } else {
      // Count plays per artist across the window.
      const playCounts = new Map<string, number>();
      for (const track of recent) {
        for (const artist of track.artists) {
          playCounts.set(artist.id, (playCounts.get(artist.id) ?? 0) + 1);
        }
      }

      // Fetch genre metadata for the top artists from the public catalog
      // (single lookups — the batch endpoint 403s for this app).
      const topIds = Array.from(playCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 25)
        .map(([id]) => id);
      const now = Date.now();
      for (const [id, entry] of artistCache) {
        if (entry.expires <= now) artistCache.delete(id);
      }
      const missing = topIds.filter((id) => !artistCache.has(id));
      if (missing.length) {
        for (const artist of await getArtistsByIds(config, missing)) {
          artistCache.set(artist.id, { artist, expires: now + artistTtl });
        }
      }
      const byId = new Map(topIds.flatMap((id) => {
        const entry = artistCache.get(id);
        return entry ? [[id, entry.artist] as const] : [];
      }));

      // Aggregate genres weighted by actual plays. Spotify's dev tier strips
      // genres from catalog responses, so merge curated genres by name.
      const genreCounts = new Map<string, number>();
      for (const [artistId, plays] of Array.from(playCounts)) {
        const artist = byId.get(artistId);
        const artistGenres =
          artist && artist.genres.length > 0
            ? artist.genres
            : genresForArtist(artist?.name ?? artistId);
        for (const genre of artistGenres) {
          genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + plays);
        }
      }
      const totalWeight = Array.from(genreCounts.values()).reduce((a, b) => a + b, 0);
      genres = Array.from(genreCounts.entries())
        .map(([genre, weight]) => ({
          genre,
          weight,
          share: totalWeight > 0 ? Math.round((weight / totalWeight) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 15);

      topArtists = Array.from(playCounts.entries())
        .map(([artistId, plays]) => {
          const artist = byId.get(artistId);
          const apiGenres = artist?.genres ?? [];
          const curated = genresForArtist(artist?.name ?? artistId);
          return {
            id: artistId,
            name: artist?.name ?? artistId,
            plays,
            genres: apiGenres.length > 0 ? apiGenres : curated,
            popularity: artist?.popularity ?? 0,
            artwork: spotifyThumbnail(artist?.images),
          };
        })
        .filter((artist) => artist.name !== artist.id)
        .sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0))
        .slice(0, 20);
    }

    const albums = new Map<string, (typeof recent)[number]>();
    for (const track of recent) {
      if (track.album.id !== "unknown" && !albums.has(track.album.id)) {
        albums.set(track.album.id, track);
      }
    }
    const recentAlbums = [...albums.values()].slice(0, 8).map((track) => ({
      id: track.album.id,
      name: track.album.name,
      artist: track.artists.map((a) => a.name).join(", "),
      totalTracks: track.album.totalTracks,
      playedAt: track.playedAt.slice(0, 10),
      artwork: spotifyThumbnail(track.album.images),
      url: track.url,
    }));

    const body = {
      configured: true,
      generatedAt: new Date().toISOString(),
      genres,
      topArtists,
      recentAlbums,
    };
    lastGoodTaste = { body, at: Date.now() };

    return tasteResponse(body, 1800);
  } catch (error) {
    console.error("Unable to refresh Spotify Taste data", error);
    if (lastGoodTaste && Date.now() - lastGoodTaste.at < TASTE_STALE_TTL_MS) {
      return tasteResponse({ ...lastGoodTaste.body, stale: true }, 600);
    }
    return Response.json(
      {
        configured: true,
        error: "Listening history is temporarily unavailable.",
      },
      {
        status: 502,
        headers: {
          ...jsonHeaders,
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      },
    );
  }
}
