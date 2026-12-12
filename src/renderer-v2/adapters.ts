import type { RenderMode } from "../renderMode";
import type { Stereo } from "./signal";

export interface Palette {
  beam: string;
  line: string;
  faint: string;
  accent: string;
  surface: string;
  mono: string;
}

export function palette(el: HTMLElement): Palette {
  const style = getComputedStyle(el);
  const token = (name: string) => style.getPropertyValue("--" + name).trim();
  return { beam: token("cyan"), line: token("line"), faint: token("fine"),
    accent: token("violet"), surface: token("surface"), mono: token("mono") };
}

function walk(pcm: Stereo, radius: number, emit: (x: number, y: number, i: number) => void) {
  const { left, right } = pcm;
  for (let i = 1; i < left.length; i++) {
    const x = left[i - 1], y = right[i - 1];
    const dx = left[i] - x, dy = right[i] - y;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * radius));
    for (let j = 0; j < n; j++) emit(x + dx * j / n, y + dy * j / n, i);
  }
}

// Fractional coverage keeps diagonal strokes intact between character cells.
export function characters(frames: Stereo[], w: number, h: number, units: number) {
  const font = Math.max(4, Math.min(14, w / (units * 0.6)));
  const cols = Math.floor(w / (font * 0.6)), rows = Math.floor(h / (font * 0.96));
  const ink = new Float32Array(cols * rows);
  const radius = Math.min(w, h) * 0.455 / (font * 0.6);
  frames.forEach((frame, age) => {
    const intensity = [1, 0.47, 0.26, 0.14][age] ?? 0;
    walk(frame, radius * 2, (px, py) => {
      const x = (cols - 1) / 2 + px * radius, y = (rows - 1) / 2 - py * radius / 1.6;
      const left = Math.floor(x), top = Math.floor(y);
      for (let row = top; row <= top + 1; row++) {
        for (let col = left; col <= left + 1; col++) {
          const index = row * cols + col;
          const weight = Math.max(0, 1.16 - Math.hypot(col - x, row - y));
          ink[index] = Math.max(ink[index], weight * intensity);
        }
      }
    });
  });
  const ramp = " .:;-+*x%#@";
  const lines = [];
  for (let y = 0; y < rows; y++) {
    let line = "";
    for (let x = 0; x < cols; x++) line += ramp[Math.min(10, Math.round(ink[y * cols + x] * 10))];
    lines.push(line);
  }
  return { font, lines };
}

type Ctx = CanvasRenderingContext2D;

function graticule(ctx: Ctx, w: number, h: number, colors: Palette) {
  const cx = Math.round(w / 2), cy = Math.round(h / 2);
  const division = Math.max(24, Math.round(Math.min(w, h) / 8));
  ctx.fillStyle = colors.faint;
  for (let x = cx % division; x < w; x += division) {
    for (let y = cy % division; y < h; y += division) {
      ctx.fillRect(x - 2, y, 5, 1);
      ctx.fillRect(x, y - 2, 1, 5);
    }
  }
  ctx.fillStyle = colors.line;
  ctx.fillRect(0, cy, w, 1);
  ctx.fillRect(cx, 0, 1, h);
  for (let i = 0; i < Math.max(w, h) / division * 2.5; i++) {
    const d = Math.round(i * division / 5), length = i % 5 ? 2 : 5;
    for (const sign of [-1, 1]) {
      ctx.fillRect(cx - length, cy + d * sign, length * 2 + 1, 1);
      ctx.fillRect(cx + d * sign, cy - length, 1, length * 2 + 1);
    }
  }
}

function channel(ctx: Ctx, values: Float32Array, x: number, y: number, width: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < values.length; i++) {
    ctx.lineTo(x + width * i / values.length, y - values[i] * 11);
  }
  ctx.stroke();
}

export function paint(ctx: Ctx, w: number, h: number, frames: Stereo[], mode: RenderMode,
  colors: Palette, units: number, pre?: HTMLPreElement | null, clean = false) {
  ctx.fillStyle = colors.surface;
  ctx.fillRect(0, 0, w, h);
  if (!clean) graticule(ctx, w, h, colors);
  const cx = w / 2, cy = h / 2, r = Math.min(cx, cy) * 0.91;
  if (mode === "ascii") {
    const { font, lines } = characters(frames, w, h, units);
    if (pre) {
      pre.style.fontSize = font + "px";
      pre.textContent = lines.join("\n");
    } else {
      ctx.fillStyle = colors.beam;
      ctx.font = "700 " + font + "px " + colors.mono;
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      lines.forEach((line, i) => ctx.fillText(line, cx, cy + (i - (lines.length - 1) / 2) * font * 0.96));
    }
  } else {
    for (let age = frames.length - 1; age >= 0; age--) {
      const frame = frames[age];
      ctx.globalAlpha = [1, 0.38, 0.2, 0.1][age];
      ctx.fillStyle = colors.beam;
      if (mode === "crt" || mode === "glitch") {
        for (const offset of mode === "glitch" ? [4, 0] : [0]) {
          ctx.beginPath();
          ctx.strokeStyle = offset ? colors.accent : colors.beam;
          ctx.lineWidth = Math.max(1.2, r / 140) * (age ? 0.75 : 1.45);
          ctx.lineJoin = "round";
          for (let i = 0; i < frame.left.length; i++) {
            const y = cy - frame.right[i] * r;
            const shift = offset && Math.floor(y / 8) % 7 === 0 ? 12 : offset;
            ctx.lineTo(cx + frame.left[i] * r + shift, y);
          }
          ctx.stroke();
        }
      } else if (mode === "particles") {
        for (let i = 0; i < frame.left.length; i += 2) {
          const size = (0.7 + (i * 13 % 17) / 11) * Math.max(1, r / 180);
          ctx.beginPath();
          ctx.arc(cx + frame.left[i] * r, cy - frame.right[i] * r, size, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const pixel = Math.max(2, Math.round(w / units * 0.65));
        walk(frame, r, (x, y) => {
          const ix = Math.round((cx + x * r) / pixel), iy = Math.round((cy - y * r) / pixel);
          ctx.fillRect(ix * pixel, iy * pixel, pixel, pixel);
          for (const d of [-1, 1]) {
            if ((ix + iy) % 2) ctx.fillRect((ix + d) * pixel, (iy + d) * pixel, pixel, pixel);
          }
        });
      }
    }
    ctx.globalAlpha = 1;
    if (mode === "crt") {
      ctx.fillStyle = colors.surface;
      ctx.globalAlpha = 0.45;
      for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
      ctx.globalAlpha = 1;
    }
  }
  if (!clean) {
    const width = Math.min(100, w * 0.18);
    channel(ctx, frames[0].left, 18, h - 23, width, colors.beam);
    channel(ctx, frames[0].right, w - 18 - width, h - 23, width, colors.accent);
  }
}
