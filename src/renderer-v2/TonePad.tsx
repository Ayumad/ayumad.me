import { useEffect, useRef, type PointerEvent } from "react";
import { defaultTone, melody, synth, type MotionPoint, type Point, type Step } from "./score";
import type { Playback } from "./useScope";

export interface Preview { step: Step; held: boolean }

interface PadProps {
  audio: Playback;
  step: Step;
  bar: boolean;
  seconds: number;
  preview: (value: Preview | null) => void;
  write: (points: MotionPoint[]) => void;
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));

export default function TonePad({ audio, step, bar, seconds, preview, write }: PadProps) {
  const drag = useRef<MotionPoint[]>([]);
  const current = useRef<Point | null>(null);
  const tick = useRef(0);
  const { player } = audio;

  useEffect(() => {
    function cancel() {
      cancelAnimationFrame(tick.current);
      drag.current = [];
      player.current?.lift();
      preview(null);
    }
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      cancel();
    };
  }, [player, preview]);

  function show(tone: Point, held: boolean) {
    const next = synth(step, tone);
    if (bar) next.midi = melody(tone[1], step.midi);
    current.current = tone;
    preview({ step: next, held });
    if (held) player.current?.hold(next, seconds);
  }

  function sample(event: PointerEvent<HTMLDivElement>, begin = false) {
    const box = event.currentTarget.getBoundingClientRect();
    const tone: Point = [clamp((event.clientX - box.left) / box.width), clamp((box.bottom - event.clientY) / box.height)];
    const held = begin || drag.current.length > 0;
    if (held) drag.current.push({ tone, time: event.timeStamp });
    cancelAnimationFrame(tick.current);
    if (begin) show(tone, true);
    else tick.current = requestAnimationFrame(() => show(tone, held));
    return tone;
  }

  function end(commit: boolean) {
    cancelAnimationFrame(tick.current);
    player.current?.lift();
    const points = drag.current;
    drag.current = [];
    current.current = null;
    preview(null);
    if (commit && points.length) write(points);
  }

  return <div className="xy-tone-pad" tabIndex={0} role="group"
    aria-label="Play harmonics. Left and right change harmonics, up and down change depth. Press Enter to save."
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = [];
      audio.beginGesture();
      sample(event, true);
    }}
    onPointerMove={event => {
      if (!event.isPrimary || (!drag.current.length && (audio.playing || event.pointerType !== "mouse"))) return;
      sample(event);
    }}
    onPointerUp={event => {
      if (!event.isPrimary || !drag.current.length) return;
      sample(event);
      end(true);
    }}
    onPointerLeave={() => { if (!drag.current.length) end(false); }}
    onPointerCancel={() => end(false)}
    onLostPointerCapture={() => { if (drag.current.length) end(false); }}
    onBlur={() => end(false)}
    onKeyDown={event => {
      if (event.key === "Escape") return end(false);
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        const tone = current.current ?? step.tone ?? defaultTone;
        end(false);
        write([{ tone, time: 0 }]);
        return;
      }
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const [x, y] = current.current ?? step.tone ?? defaultTone;
      const dx = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      const dy = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
      audio.beginGesture();
      show([clamp(x + dx / 24), clamp(y + dy / 20)], true);
    }}
    onKeyUp={() => player.current?.lift()}
  />;
}
