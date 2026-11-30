import { type PropsWithChildren, useEffect, useState } from "react";
import { isSpotifyPlayback, type SpotifyPlayback } from "./spotify";
import { SpotifyPlaybackContext } from "./useSpotifyPlayback";

const ACTIVE_POLL_INTERVAL_MS = 15_000;
const IDLE_POLL_INTERVAL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 7_000;

export function SpotifyPlaybackProvider({ children }: PropsWithChildren) {
  const [playback, setPlayback] = useState<SpotifyPlayback | null>(null);
  const [requestFailed, setRequestFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let pending: AbortController | null = null;
    let timer: number | undefined;

    const scheduleNext = (playing: boolean) => {
      if (!active) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(
        loadPlayback,
        playing ? ACTIVE_POLL_INTERVAL_MS : IDLE_POLL_INTERVAL_MS,
      );
    };

    const loadPlayback = async () => {
      if (document.visibilityState !== "visible" || pending) return;
      const controller = new AbortController();
      pending = controller;
      const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let isPlaying = false;
      try {
        const response = await fetch("/api/spotify", {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        const payload: unknown = await response.json();
        if (
          !response.ok || !isSpotifyPlayback(payload) ||
          (payload.configured && payload.state === "unavailable")
        ) {
          throw new Error("Spotify activity is unavailable");
        }
        isPlaying = Boolean(payload.isPlaying);
        if (active) {
          setPlayback(payload);
          setRequestFailed(false);
        }
      } catch {
        if (active) setRequestFailed(true);
      } finally {
        window.clearTimeout(timeout);
        pending = null;
        scheduleNext(isPlaying);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") void loadPlayback();
      else window.clearTimeout(timer);
    };

    void loadPlayback();
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      active = false;
      pending?.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return (
    <SpotifyPlaybackContext.Provider value={{ playback, requestFailed }}>
      {children}
    </SpotifyPlaybackContext.Provider>
  );
}
