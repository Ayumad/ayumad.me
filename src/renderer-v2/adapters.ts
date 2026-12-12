import type { RenderMode } from "../renderMode";
import type { Stereo, Trace } from "./signal";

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

// Equal arc-length spacing decouples point density from the number of
// samples in a period. Anchor the pattern to the note's phase, not the window.
export function particles(frame: Trace, seconds: number,
  emit: (x: number, y: number, intensity: number) => void) {
  const { left, right, origin = 0 } = frame;
  const lengths = new Float32Array(left.length);
  let total = 0;
  for (let i = 1; i < left.length; i++) {
    total += Math.hypot(left[i] - left[i - 1], right[i] - right[i - 1]);
    lengths[i] = total;
  }
  if (total < 0.001) return;
  const count = Math.min(1400, 2 * Math.ceil(total * 16));
  const spacing = total / count;
  const anchor = lengths[origin] || 0;
  let end = 1;
  for (let i = 0; i < count; i++) {
    const d = ((anchor + seconds * 0.38) % spacing) + i * spacing;
    while (end < lengths.length - 1 && lengths[end] < d) end++;
    const t = (d - lengths[end - 1]) / (lengths[end] - lengths[end - 1] || 1);
    const x = left[end - 1] * (1 - t) + left[end] * t;
    const y = right[end - 1] * (1 - t) + right[end] * t;
    const p = (d - anchor) / total;
    const pulse = Math.cos(2 * Math.PI * (p * 6 - seconds * 0.8));
    emit(x, y, 0.5 + 0.34 * pulse + 0.16 * Math.sin(2 * Math.PI * (p * 36 + seconds)));
  }
}

function pointTrace(ctx: Ctx, frame: Trace, r: number, colors: Palette, seconds: number, age: number) {
  const dots = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
  particles(frame, seconds - age / 30, (x, y, intensity) => {
    const group = Math.min(3, Math.max(0, Math.floor(intensity * 4)));
    const size = Math.max(0.8, r / 165) * (0.8 + group * 0.38) * (age ? 0.8 : 1);
    dots[group].moveTo(x * r + size, -y * r);
    dots[group].arc(x * r, -y * r, size, 0, Math.PI * 2);
  });
  dots.forEach((path, i) => {
    ctx.fillStyle = i ? colors.beam : colors.accent;
    ctx.globalAlpha = [1, 0.32, 0.15, 0.07][age] * (0.58 + 0.14 * i);
    ctx.fill(path);
  });
}

// Clip separate horizontal slices of the actual trace. Shifting individual
// vertices would draw diagonal lines across the gaps in the signal.
function glitch(ctx: Ctx, frame: Trace, r: number, colors: Palette, seconds: number) {
  const path = new Path2D();
  let top = r, bottom = -r;
  for (let i = 0; i < frame.left.length; i++) {
    const y = -frame.right[i] * r;
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    path.lineTo(frame.left[i] * r, y);
  }
  if (bottom <= top) return;
  const unit = Math.max(0.8, r / 165);
  const tick = Math.floor(seconds * 9);
  const burst = tick % 23 >= 20;
  const bands = burst ? 4 : 2;
  const extent = Math.max(-top, bottom);
  const section = extent / bands;
  ctx.lineJoin = "round";
  const slice = (y: number, height: number, shift: number, sign: number) => {
    if (height <= 0) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-r * 1.3, y, r * 2.6, height);
    ctx.clip();
    const split = unit * (shift ? -Math.sign(shift) * 8 : sign * 2.5);
    ctx.translate(shift + split, 0);
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = unit * (shift ? 2.4 : 1.35);
    ctx.stroke(path);
    ctx.translate(-split, 0);
    ctx.strokeStyle = colors.beam;
    ctx.lineWidth = unit * (shift ? 2.6 : 1.7);
    ctx.stroke(path);
    ctx.restore();
  };
  // Apply the opposite displacement across the origin.
  function pair(y: number, height: number, shift: number) {
    slice(y, height, shift, 1);
    slice(-y - height, height, -shift, -1);
  }
  let last = 0;
  for (let i = 0; i < bands; i++) {
    const seed = (tick * 71 + i * 47 + i * tick * 3) % 101;
    const y = section * (i + 0.1 + 0.53 * seed / 101);
    const height = Math.min(section * 0.35, unit * (3 + seed % 9));
    const shift = (i % 2 ? 1 : -1) * unit * (7 + seed % 11) * (burst ? 1.65 : 1);
    pair(last, y - last, 0);
    pair(y, height, shift);
    last = y + height + unit;
  }
  pair(last, extent - last + 3 * unit, 0);
}

export function paint(ctx: Ctx, w: number, h: number, frames: Trace[], mode: RenderMode,
  colors: Palette, units: number, seconds: number, pre?: HTMLPreElement | null, clean = false) {
  ctx.fillStyle = colors.surface;
  ctx.fillRect(0, 0, w, h);
  if (!clean) {
    ctx.globalAlpha = mode === "particles" ? 0.55 : 1;
    graticule(ctx, w, h, colors);
    ctx.globalAlpha = 1;
  }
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
  } else if (mode === "glitch" || mode === "particles") {
    ctx.save();
    ctx.translate(cx, cy);
    if (mode === "glitch") glitch(ctx, frames[0], r, colors, seconds);
    else for (let age = frames.length - 1; age >= 0; age--) {
      pointTrace(ctx, frames[age], r, colors, seconds, age);
    }
    ctx.restore();
  } else {
    for (let age = frames.length - 1; age >= 0; age--) {
      const frame = frames[age];
      ctx.globalAlpha = [1, 0.38, 0.2, 0.1][age];
      ctx.fillStyle = colors.beam;
      if (mode === "crt") {
        ctx.beginPath();
        ctx.strokeStyle = colors.beam;
        ctx.lineWidth = Math.max(1.2, r / 140) * (age ? 0.75 : 1.45);
        ctx.lineJoin = "round";
        for (let i = 0; i < frame.left.length; i++) {
          ctx.lineTo(cx + frame.left[i] * r, cy - frame.right[i] * r);
        }
        ctx.stroke();
      } else {
        const pixel = Math.max(2, Math.round(w / units * 0.65));
        walk(frame, r, (x, y) => {
          const ix = Math.round(x * r / pixel), iy = Math.round(-y * r / pixel);
          const px = cx + (ix - 0.5) * pixel, py = cy + (iy - 0.5) * pixel;
          ctx.fillRect(px, py, pixel, pixel);
          for (const d of [-1, 1]) {
            if ((ix + iy) % 2) ctx.fillRect(px + d * pixel, py + d * pixel, pixel, pixel);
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
