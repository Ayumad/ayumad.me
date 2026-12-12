import { useEffect, useRef, useState } from "react";
import { useRenderMode } from "../renderMode";
import { paint, palette, type Palette } from "./adapters";
import { download } from "./project";
import type { Song } from "./score";
import { recordingFrame, type Recording } from "./recording";
import { rate, renderSong, stepFrames, windowAt, type Trace } from "./signal";
import { audioBuffer } from "./useScope";
import type { RenderMode } from "../renderMode";

export interface VideoProps {
  song: Song | Recording;
  units: number;
  message: (text: string) => void;
}

// Record a clean square canvas on the audio clock. The stream never routes
// to the speakers or captures the screen, microphone or other page audio.
async function record(song: Song | Recording, mode: RenderMode, units: number, colors: Palette,
  signal: AbortSignal, progress: (percent: number) => void) {
  const dimension = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = dimension;
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.captureStream || typeof MediaRecorder === "undefined") throw new Error();
  const mimeType = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
    .find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) throw new Error();
  const audio = new AudioContext({ sampleRate: rate });
  let stream: MediaStream | undefined;
  let id = 0;
  try {
    await audio.resume();
    if (signal.aborted) return;
    const destination = audio.createMediaStreamDestination();
    const source = audio.createBufferSource();
    const pcm = "steps" in song ? renderSong(song) : null;
    const buffer = "buffer" in song ? song.buffer : audioBuffer(audio, pcm!);
    source.buffer = buffer;
    source.connect(destination);
    stream = canvas.captureStream(30);
    stream.addTrack(destination.stream.getAudioTracks()[0]);
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 192_000 });
    const chunks: Blob[] = [];
    const stride = "steps" in song ? stepFrames(song.bpm) : 0;
    const result = await new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = reject;
      recorder.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
      const end = () => { if (recorder.state !== "inactive") recorder.stop(); };
      signal.addEventListener("abort", end, { once: true });
      source.onended = end;
      let previous = -1, lastDraw = -Infinity;
      const frames: Trace[] = [];
      const start = audio.currentTime;
      const tick = () => {
        if (recorder.state === "inactive") return;
        const elapsed = audio.currentTime - start;
        if (elapsed - lastDraw >= 1 / 32) {
          const frame = Math.min(buffer.length - 1, Math.floor(elapsed * rate));
          if ("buffer" in song) {
            frames[0] = recordingFrame(song, frame);
          } else if (pcm) {
            const index = Math.min(song.steps.length - 1, Math.floor(frame / stride));
            if (previous !== index) frames.length = 0;
            frames.unshift(windowAt(pcm, frame, song.steps[index].midi, Math.round(index * stride)));
            if (frames.length > 4) frames.pop();
            previous = index;
          }
          paint(ctx, dimension, dimension, frames, mode, colors, units, frame / rate, null, true);
          progress(Math.floor(100 * frame / buffer.length));
          lastDraw = elapsed;
        }
        id = requestAnimationFrame(tick);
      };
      recorder.start();
      source.start(start);
      tick();
    });
    if (!result.size) throw new Error();
    return result;
  } finally {
    cancelAnimationFrame(id);
    stream?.getTracks().forEach(track => track.stop());
    void audio.close();
  }
}

export default function VideoExport({ song, units, message }: VideoProps) {
  const mode = useRenderMode();
  const job = useRef<AbortController | null>(null);
  const [percent, setPercent] = useState<number | null>(null);

  useEffect(() => {
    const hide = () => {
      if (document.hidden) job.current?.abort();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      job.current?.abort();
      job.current = null;
    };
  }, []);

  async function toggle(button: HTMLButtonElement) {
    if (job.current) return job.current.abort();
    const controller = job.current = new AbortController();
    setPercent(0);
    message("Rendering video with stereo audio. Keep this tab visible.");
    try {
      const blob = await record(song, mode, units, palette(button), controller.signal, setPercent);
      if (blob && !controller.signal.aborted) {
        download(blob, "webm");
        message("Rendered 1080 × 1080 WebM with stereo audio.");
      }
    } catch {
      message("WebM recording unavailable. Try a browser with VP8 or VP9 and Opus support.");
    } finally {
      if (job.current === controller) {
        if (controller.signal.aborted) message("Video render cancelled.");
        job.current = null;
        setPercent(null);
      }
    }
  }

  return <button className="xy-video" type="button" disabled={percent === null && "steps" in song && song.steps.every(s => s.rest)}
    title="Render one pass with audio as WebM" onClick={event => void toggle(event.currentTarget)}>
    {percent === null ? "Video + audio" : "Cancel " + percent + "%"}
  </button>;
}
