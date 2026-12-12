import { copyLayout, scenes, type Point3D } from "./geometry";
import { defaultTone, harmonic, hz, type Point, type Song, type Step } from "./score";

export const rate = 48_000;
const tau = Math.PI * 2;
const rad = Math.PI / 180;
const size = 1024;
const { cos, sin } = Math;

export interface Stereo {
  left: Float32Array;
  right: Float32Array;
}

export function stereo(length: number): Stereo {
  return { left: new Float32Array(length), right: new Float32Array(length) };
}

// Trace open paths back along themselves. A jump at the end of a cycle
// would produce a bright closing line and a click on every period.
function curve(step: Step, t: number): Point3D {
  const a = tau * t;
  const u = 1 - Math.abs(2 * t - 1);
  let x: number, y: number;
  switch (step.shape) {
    case "synth": {
      // Phase-locked quadrature oscillators. Crossfade adjacent integer
      // partials so every mouse position closes exactly at the cycle seam.
      const [horizontal, amount] = step.tone ?? defaultTone;
      const ratio = harmonic(horizontal);
      const n = Math.floor(ratio), blend = ratio - n;
      const phase = tau * (horizontal + amount * 0.5);
      const third = 0.84 * amount * amount;
      const fundamental = 1 - third;
      const partial = (k: number) => (k * a + phase);
      const sum = (fn: (angle: number) => number) =>
        (1 - blend) * fn(partial(n)) + blend * fn(partial(n + 1));
      return {
        x: fundamental * cos(a) + 0.62 * amount * sum(cos) + third * cos(3 * a),
        y: fundamental * sin(a) - 0.62 * amount * sum(sin) + third * sin(3 * a),
        z: 0.59 * amount * ((1 - blend) * sin((n + 3) * a + phase) + blend * sin((n + 4) * a + phase)),
      };
    }
    case "bloom":
      x = 0.64 * cos(3 * a) + 0.36 * cos(13 * a);
      y = 0.64 * sin(3 * a) + 0.36 * sin(13 * a);
      break;
    case "orbit":
      x = 0.54 * cos(2 * a) + 0.46 * cos(3 * a);
      y = 0.54 * sin(2 * a) - 0.46 * sin(3 * a);
      break;
    case "rose":
      x = cos(4 * a) * cos(a);
      y = cos(4 * a) * sin(a);
      break;
    case "knot":
      x = (0.68 + 0.32 * cos(3 * a)) * cos(2 * a);
      y = (0.68 + 0.32 * cos(3 * a)) * sin(2 * a);
      break;
    case "wave":
      x = u * 2 - 1;
      y = 0.55 * sin(2 * tau * u);
      break;
    case "spiral":
      x = u * cos(3 * tau * u);
      y = u * sin(3 * tau * u);
      break;
    case "circle":
      x = cos(a);
      y = sin(a);
      break;
    case "figure8":
      x = sin(a);
      y = 0.65 * sin(2 * a);
      break;
    case "lissajous":
      x = sin(step.x * a + step.phase * rad);
      y = sin(step.y * a);
      break;
    case "mobius":
      x = cos(a) * (0.68 + 0.32 * cos(5 * a));
      y = sin(2 * a);
      break;
    default: {
      const star = step.shape === "star" || step.shape === "icosahedron";
      const sides = star ? 10 : step.shape === "hex" ? 6 : step.shape === "triangle" ? 3 : 4;
      const position = t * sides;
      const index = Math.floor(position);
      const rotation = step.shape === "square" ? Math.PI / 4 : Math.PI / 2;
      const edge = (f: (n: number) => number, i: number) =>
        f(rotation + tau * i / sides) * (star && i % 2 ? 0.38 : 1);
      const coord = (f: (n: number) => number) =>
        edge(f, index) * (1 - (position - index)) + edge(f, index + 1) * (position - index);
      x = coord(cos);
      y = coord(sin);
    }
  }
  // Lift the analytic shapes into closed spatial curves. Use a different
  // harmonic from the planar axes so the figure eight crosses at two depths.
  const z = step.shape === "figure8" ? 0.42 * cos(a)
    : step.shape === "rose" ? 0.38 * sin(4 * a)
    : step.shape === "bloom" ? 0.4 * sin(10 * a)
    : 0.4 * sin((Math.max(step.x, step.y) + 1) * a);
  return { x, y, z };
}

function distance(a: Point3D, b: Point3D) {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

// A stereo output has no beam blanking. Visit the nearest available end
// of each wire, then resample the entire connected route by arc length.
function pathFor(step: Step) {
  if (step.shape === "custom" && step.path) {
    return step.path.map(([x, y]) => ({ x, y, z: 0 }));
  }
  const scene = step.spatial && scenes[step.shape];
  if (!scene) return null;
  const remaining = scene.map(c => c.points.slice());
  const path = remaining.shift()!;
  while (remaining.length) {
    const end = path.at(-1)!;
    let best = Infinity, index = 0, reverse = false;
    remaining.forEach((points, i) => {
      const first = distance(end, points[0]);
      const last = distance(end, points.at(-1)!);
      if (Math.min(first, last) < best) {
        best = Math.min(first, last);
        index = i;
        reverse = last < first;
      }
    });
    const [next] = remaining.splice(index, 1);
    path.push(...(reverse ? next.reverse() : next));
  }
  return path;
}

function resample(path: Point3D[], count: number) {
  const points = [...path, path[0]];
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + distance(points[i - 1], points[i]));
  }
  let end = 1;
  return Array.from({ length: count }, (_, i) => {
    const d = lengths.at(-1)! * i / count;
    while (end < points.length - 1 && lengths[end] < d) end++;
    const from = points[end - 1], to = points[end];
    const f = (d - lengths[end - 1]) / (lengths[end] - lengths[end - 1] || 1);
    return { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, z: from.z + (to.z - from.z) * f };
  });
}

const tables = new WeakMap<Step, Point3D[]>();

function wavetable(step: Step, tone?: Point) {
  if (tone) return wavetable({ ...step, tone, sweep: undefined });
  const cached = tables.get(step);
  if (cached) return cached;
  const path = pathFor(step);
  const count = size / step.copies;
  const points = path ? resample(path, count) : Array.from({ length: count }, (_, i) => curve(step, i / count));
  if (step.spatial && step.shape === "custom") {
    // Give the closed stroke depth proportional to its own size, independent
    // of pointer speed, while retaining the original path for the 2D switch.
    const extent = Math.max(...points.map(p => distance(p, points[0])));
    points.forEach((p, i) => { p.z = 0.16 * extent * sin(2 * tau * i / count); });
  }
  // Remove DC before projecting. Use one scale for all axes to keep proportions.
  const center = { x: 0, y: 0, z: 0 };
  for (const p of points) {
    center.x += p.x / count;
    center.y += p.y / count;
    center.z += p.z / count;
  }
  let peak = 0.001;
  for (const p of points) {
    p.x -= center.x;
    p.y -= center.y;
    p.z = step.spatial ? p.z - center.z : 0;
    peak = Math.max(peak, Math.hypot(p.x, p.y, p.z));
  }
  const raw: Point3D[] = [];
  for (let i = 0; i < step.copies; i++) {
    const layout = copyLayout(i, step.copies);
    const scale = layout.scale / peak;
    for (const p of points) {
      raw.push({ x: layout.center.x + p.x * scale, y: layout.center.y + p.y * scale, z: p.z * scale });
    }
  }
  // Circular smoothing softens corners and copy transitions at higher pitches.
  const radius = Math.ceil(size * hz(step.midi) / rate);
  const table = raw.map((_, i) => {
    const p = { x: 0, y: 0, z: 0 };
    for (let j = -radius; j <= radius; j++) {
      const v = raw[(i + j + size) % size];
      const weight = (radius + 1 - Math.abs(j)) / (radius + 1) ** 2;
      p.x += v.x * weight;
      p.y += v.y * weight;
      p.z += v.z * weight;
    }
    return p;
  });
  const limit = Math.max(1, ...table.map(p => Math.hypot(p.x, p.y, p.z)));
  for (const p of table) {
    p.x /= limit;
    p.y /= limit;
    p.z /= limit;
  }
  tables.set(step, table);
  return table;
}

// The preview, note thumbnails and audio render all use this sampler.
// One turn of the table takes exactly 1 / hz seconds.
export function trace(step: Step, length: number, seconds: number, envelope = false) {
  const out = stereo(length);
  if (step.rest) return out;
  const table = wavetable(step);
  const target = envelope && step.shape === "synth" && step.sweep ? wavetable(step, step.sweep) : null;
  const gain = step.level / 100;
  const delta = !envelope ? size / Math.max(1, length - 1) : size * hz(step.midi) / rate;
  const gate = length * step.gate / 100;
  const attack = Math.min(rate * 0.005, gate * 0.2);
  const release = Math.min(rate * 0.034, gate * 0.45);
  const end = !envelope ? length : Math.floor(gate);
  for (let i = 0; i < end; i++) {
    const position = i * delta;
    const index = Math.floor(position);
    const a = table[index % size], b = table[(index + 1) % size];
    const f = position - index;
    let x = a.x + (b.x - a.x) * f;
    let y = a.y + (b.y - a.y) * f;
    let z = a.z + (b.z - a.z) * f;
    if (target) {
      const c = target[index % size], d = target[(index + 1) % size];
      const u = i / length;
      x += (c.x + (d.x - c.x) * f - x) * u;
      y += (c.y + (d.y - c.y) * f - y) * u;
      z += (c.z + (d.z - c.z) * f - z) * u;
    }
    const time = seconds + (!envelope ? 0 : i / rate);
    const motion = time * step.spin * rad;
    if (step.spatial) {
      const isSynth = step.shape === "synth";
      const yaw = (isSynth ? 0.35 : 0.66) + motion;
      const pitch = (isSynth ? -0.3 : -0.48) + 0.43 * sin(motion);
      const depth = z * cos(yaw) - x * sin(yaw);
      x = x * cos(yaw) + z * sin(yaw);
      y = y * cos(pitch) - depth * sin(pitch);
    }
    const angle = step.angle * rad + motion * (step.spatial ? 0.25 : 1);
    let amp = gain;
    if (envelope) {
      const env = Math.min(1, i / attack, (end - 1 - i) / release);
      amp *= 0.5 - 0.5 * cos(Math.PI * env);
    }
    out.left[i] = (x * cos(angle) - y * sin(angle)) * amp;
    out.right[i] = (y * cos(angle) + x * sin(angle)) * amp;
  }
  return out;
}

export const stepFrames = (bpm: number) => rate * 30 / bpm;
export function renderStep(song: Song, index: number) {
  const stride = stepFrames(song.bpm);
  const offset = Math.round(index * stride);
  const count = Math.round((index + 1) * stride) - offset;
  return trace(song.steps[index], count, offset / rate, true);
}

// While editing, copy unchanged notes verbatim from the currently playing
// buffer. This keeps a slider drag from re-synthesizing up to 48 s of audio.
export function renderSong(song: Song, previous?: { song: Song; pcm: Stereo }) {
  const stride = stepFrames(song.bpm);
  const out = stereo(Math.round(stride * song.steps.length));
  song.steps.forEach((step, index) => {
    const offset = Math.round(index * stride);
    if (previous && previous.song.bpm === song.bpm && previous.song.steps[index] === step) {
      const end = Math.round((index + 1) * stride);
      out.left.set(previous.pcm.left.subarray(offset, end), offset);
      out.right.set(previous.pcm.right.subarray(offset, end), offset);
      return;
    }
    const note = renderStep(song, index);
    out.left.set(note.left, offset);
    out.right.set(note.right, offset);
  });
  return out;
}

export type Trace = Stereo & { origin?: number };

export function windowAt(buffer: Stereo, frame: number, midi: number, offset: number): Trace {
  const period = rate / hz(midi);
  const end = Math.min(buffer.left.length, frame + 1);
  const start = Math.max(offset, end - Math.ceil(period) - 1);
  // Anchor moving highlights to phase zero even though the audio window
  // starts at a different point on each frame. Never pull in a prior note.
  const origin = Math.round(offset + Math.floor((frame - offset) / period) * period) - start;
  return { left: buffer.left.subarray(start, end), right: buffer.right.subarray(start, end), origin };
}

export function wav({ left, right }: Stereo) {
  const bytes = new ArrayBuffer(44 + left.length * 4);
  const view = new DataView(bytes);
  const label = (offset: number, text: string) =>
    [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  label(0, "RIFF");
  view.setUint32(4, bytes.byteLength - 8, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, left.length * 4, true);
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + i * 4, Math.round(left[i] * 32767), true);
    view.setInt16(46 + i * 4, Math.round(right[i] * 32767), true);
  }
  return bytes;
}
