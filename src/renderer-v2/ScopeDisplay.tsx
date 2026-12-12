import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useReducedMotion } from "motion/react";
import { useRenderMode } from "../renderMode";
import { useThemePreference } from "../preferences";
import { characters, paint, palette } from "./adapters";
import { startClock } from "./clock";
import { hz, pitch, shapes, type Point, type Song } from "./score";
import { rate, trace, windowAt, type Stereo } from "./signal";
import type { Playback } from "./useScope";

interface Props {
  song: Song;
  selected: number;
  audio: Playback;
  units: number;
  drawing: boolean;
  onDraw: (path: Point[]) => void;
}

export default function ScopeDisplay({ song, selected, audio, units, drawing, onDraw }: Props) {
  const { player, head, playing } = audio;
  const mode = useRenderMode();
  const { theme } = useThemePreference();
  const reduced = useReducedMotion();
  const [frozen, setFrozen] = useState(false);
  const [full, setFull] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pre = useRef<HTMLPreElement>(null);
  const time = useRef(0);
  const stroke = useRef<Point[]>([]);
  const pen = useRef<SVGPolylineElement>(null);
  const step = song.steps[playing && head >= 0 ? head : selected] ?? song.steps[0];

  useEffect(() => {
    const host = stage.current, screen = canvas.current, grid = pre.current;
    if (!host || !screen) return;
    const ctx = typeof CanvasRenderingContext2D === "undefined" ? null : screen.getContext("2d");
    const colors = palette(host);
    let w = 0, h = 0;
    let frames: Stereo[] = [];
    let lastIndex = -1;
    const draw = (dt: number) => {
      const transport = player.current;
      const voice = transport?.voice;
      let pcm: Stereo;
      if (playing && voice && !drawing) {
        const position = transport.position();
        const idx = Math.min(song.steps.length - 1, Math.floor(position));
        const frame = Math.floor(position * voice.stride);
        if (idx !== lastIndex) frames = [];
        lastIndex = idx;
        pcm = windowAt(voice.pcm, frame, song.steps[idx].midi);
      } else {
        if (!drawing && !reduced && !frozen) time.current += dt;
        pcm = trace(song.steps[selected], Math.ceil(rate / hz(song.steps[selected].midi)), time.current);
      }
      frames.unshift(pcm);
      frames.length = Math.min(frames.length, reduced ? 1 : 4);
      if (ctx) paint(ctx, w, h, frames, mode, colors, units, grid);
      else if (grid) grid.textContent = characters(frames, w, h, units).lines.join("\n");
    };
    const measure = () => {
      w = host.clientWidth || 600;
      h = host.clientHeight || 360;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      screen.width = Math.round(w * ratio);
      screen.height = Math.round(h * ratio);
      ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(0);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(host);
    const moving = !reduced && !frozen && step.spin !== 0 && !step.rest;
    const stop = startClock(host, !drawing && (playing || moving), draw);
    return () => {
      stop();
      observer?.disconnect();
    };
  }, [song, selected, mode, theme, units, drawing, reduced, frozen, player, playing, step]);

  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === stage.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  function point(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const extent = Math.min(box.width, box.height) * 0.455;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v / extent));
    const x = clamp(event.clientX - box.left - box.width / 2);
    const y = clamp(box.top + box.height / 2 - event.clientY);
    const last = stroke.current.at(-1);
    if (last && (stroke.current.length >= 512 || Math.hypot(last[0] - x, last[1] - y) < 0.009)) return;
    stroke.current.push([x, y]);
    pen.current?.setAttribute("points", stroke.current.map(([x, y]) => x * 91 + "," + -y * 91).join(" "));
  }

  return (
    <div ref={stage} className="xy-display" data-mode={mode}>
      <canvas ref={canvas} aria-hidden="true" />
      {mode === "ascii" && <pre ref={pre} className="oscilloscope-grid" aria-hidden="true"
        data-dimension={step.spatial ? "3d" : "2d"} />}
      <div className="xy-readout" aria-hidden="true">
        <span>{step.rest ? "Rest" : shapes[step.shape]} / {step.spatial ? "3D" : "2D"}</span>
        <span>{step.rest ? "—" : pitch(step.midi) + " · " + Number(hz(step.midi).toFixed(2)) + " Hz"}</span>
      </div>
      {drawing && <svg className="xy-pad" aria-label="Draw a continuous path" viewBox="-100 -100 200 200"
        onPointerDown={event => {
          if (!event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          stroke.current = [];
          point(event);
        }}
        onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event); }}
        onPointerUp={event => {
          if (!event.isPrimary) return;
          point(event);
          if (stroke.current.length > 1) onDraw(stroke.current);
          stroke.current = [];
          pen.current?.removeAttribute("points");
        }}
        onPointerCancel={() => { stroke.current = []; pen.current?.removeAttribute("points"); }}>
        <polyline ref={pen} stroke="currentColor" strokeWidth="1" fill="none" />
      </svg>}
      {drawing && <span className="xy-hint">Draw one stroke · ends connect</span>}
      {step.rest && !drawing && <span className="xy-hint">Rest</span>}
      <div className="xy-channels" aria-hidden="true"><span>X / L</span><span>Y / R</span></div>
      <div className="xy-overlay">
        {!playing && !drawing && <button className="xy-freeze" type="button" aria-label={frozen ? "Run animation" : "Pause animation"}
          title={frozen ? "Run animation" : "Pause animation"} onClick={() => setFrozen(!frozen)}>
          {frozen ? "▶" : "Ⅱ"}
        </button>}
        {!drawing && <button type="button" aria-label={full ? "Exit fullscreen" : "Fullscreen"} title="Fullscreen"
          onClick={() => {
            if (full) void document.exitFullscreen();
            else void stage.current?.requestFullscreen?.();
          }}>
          <svg viewBox="0 0 20 20"><path d="M3 8V3h5m4 0h5v5M3 12v5h5m4 0h5v-5"/></svg>
        </button>}
      </div>
    </div>
  );
}
