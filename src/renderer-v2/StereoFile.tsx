import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useRendererPreference, useThemePreference } from "../preferences";
import { renderModes } from "../renderMode";
import { Slider } from "./Controls";
import { paint, palette } from "./adapters";
import { startClock } from "./clock";
import { recordingFrame } from "./recording";
import { rate } from "./signal";
import VideoExport from "./VideoExport";

interface Clip {
  name: string;
  buffer: AudioBuffer;
}

export default function StereoFile() {
  const { renderMode, setRenderMode } = useRendererPreference();
  const { theme } = useThemePreference();
  const reduced = useReducedMotion();
  const [clip, setClip] = useState<Clip>();
  const [span, setSpan] = useState(24);
  const [volume, setVolume] = useState(18);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const cursor = playing ? 0 : position;
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const voice = useRef<{ context: AudioContext; gain: GainNode; source: AudioBufferSourceNode; start: number } | null>(null);
  const offset = useRef(0);

  function stop(at: number) {
    const active = voice.current;
    if (active) {
      active.source.onended = null;
      active.source.stop();
      void active.context.close();
      voice.current = null;
    }
    offset.current = at;
    setPosition(at);
    setPlaying(false);
  }

  async function load(file: File) {
    stop(0);
    setLoading(true);
    setMessage("Decoding locally…");
    try {
      const context = new OfflineAudioContext(2, 1, rate);
      const buffer = await context.decodeAudioData(await file.arrayBuffer());
      if (buffer.numberOfChannels !== 2) {
        setMessage("Choose a stereo file with two channels for X and Y.");
        return;
      }
      setClip({ name: file.name, buffer });
      setMessage("");
    } catch {
      setMessage("Could not read this audio. Try a stereo PCM WAV.");
    } finally {
      setLoading(false);
    }
  }

  function play() {
    if (!clip) return;
    const active = voice.current;
    if (active) return stop(active.context.currentTime - active.start);
    try {
      const context = new AudioContext();
      const source = context.createBufferSource();
      source.buffer = clip.buffer;
      const gain = context.createGain();
      gain.gain.value = volume / 1000;
      source.connect(gain).connect(context.destination);
      const from = offset.current >= clip.buffer.duration ? 0 : offset.current;
      voice.current = { context, source, gain, start: context.currentTime - from };
      source.onended = () => stop(0);
      void context.resume().catch(() => {
        if (voice.current?.source === source) {
          stop(0);
          setMessage("Your browser blocked playback.");
        }
      });
      source.start(0, from);
      setPlaying(true);
    } catch {
      stop(0);
      setMessage("Audio playback is unavailable.");
    }
  }

  useEffect(() => () => {
    const active = voice.current;
    if (active) {
      active.source.onended = null;
      void active.context.close();
    }
  }, []);

  useEffect(() => {
    const screen = canvas.current;
    const ctx = screen?.getContext("2d");
    if (!clip || !screen || !ctx) return;
    const colors = palette(screen);
    const draw = () => {
      const active = voice.current;
      const now = active ? active.context.currentTime - active.start : cursor;
      const samples = recordingFrame({ buffer: clip.buffer, span }, Math.floor(now * rate));
      paint(ctx, screen.width, screen.height, [samples], renderMode, colors, 192, reduced ? 0 : now);
      if (active) setPosition(Math.floor(now * 10) / 10);
    };
    const resize = () => {
      screen.width = Math.round(screen.clientWidth * Math.min(devicePixelRatio, 2));
      screen.height = Math.round(screen.clientHeight * Math.min(devicePixelRatio, 2));
      draw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(screen);
    const cancel = startClock(screen, playing, draw);
    return () => { cancel(); observer.disconnect(); };
  }, [clip, span, playing, renderMode, reduced, theme, cursor]);

  return <section className="xy xy-file" aria-label="Stereo file renderer">
    <div className="xy-project">
      <button type="button" disabled={loading} onClick={() => input.current?.click()}>Open stereo file</button>
      <input type="file" ref={input} aria-label="Stereo recording" accept="audio/*,.wav,.flac" hidden
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) void load(file);
          e.target.value = "";
        }} />
      <span>{clip ? clip.name : "Choose a stereo WAV or FLAC. Audio stays in this browser."}</span>
      <div className="xy-modes">
        {renderModes.map(m => <button type="button" key={m.value} aria-pressed={renderMode === m.value}
          onClick={() => setRenderMode(m.value)}>{m.label}</button>)}
      </div>
    </div>
    <div className="xy-display">
      {clip ? <canvas ref={canvas} aria-label="X and Y signal from the recording" /> :
        <div className="xy-empty">Left → X &nbsp; / &nbsp; Right → Y</div>}
    </div>
    {clip && <>
      <div className="xy-transport">
        <button type="button" className="xy-play" onClick={play}>{playing ? "Pause" : "Play"}</button>
        <button type="button" onClick={() => stop(0)}>Stop</button>
        <Slider label="Time" value={position} min={0} max={clip.buffer.duration} step={0.01}
          formatted={position.toFixed(1) + " / " + clip.buffer.duration.toFixed(1) + " s"}
          change={n => stop(n)} />
        <VideoExport song={{ buffer: clip.buffer, span }} units={192} message={setMessage} />
      </div>
      <div className="xy-project">
        <Slider label="Window" value={span} min={4} max={60} unit=" ms" change={setSpan} />
        <Slider label="Monitor" value={volume} min={0} max={100} unit="%" change={v => {
          setVolume(v);
          const active = voice.current;
          if (active) active.gain.gain.setTargetAtTime(v / 1000, active.context.currentTime, 0.008);
        }} />
      </div>
    </>}
    <div className="xy-status" role="status">{message}</div>
  </section>;
}
