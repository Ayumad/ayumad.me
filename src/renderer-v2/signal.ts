import { geometry, sampleRate as rate, samplesPerSector } from "./geometry";
import { hz, type Song, type Step } from "./score";

export { rate };
const rad = Math.PI / 180;
const { cos, sin } = Math;

export interface Stereo {
  left: Float32Array;
  right: Float32Array;
}

export function stereo(length: number): Stereo {
  return { left: new Float32Array(length), right: new Float32Array(length) };
}

const tables = new WeakMap<Step, ReturnType<typeof geometry>>();

function wavetable(step: Step) {
  const cached = tables.get(step);
  if (cached) return cached;
  const table = geometry(step);
  tables.set(step, table);
  return table;
}

export function cycle(step: Step, seconds: number) {
  return trace(step, wavetable(step).length + 1, seconds);
}

// The preview, note thumbnails and audio render all use this sampler.
// One turn of the table takes exactly 1 / hz seconds.
export function trace(step: Step, length: number, seconds: number, envelope = false) {
  const out = stereo(length);
  if (step.rest) return out;
  const table = wavetable(step);
  const target = envelope && step.shape === "synth" && step.sweep ? geometry(step, step.sweep) : null;
  const gain = step.level / 100;
  const size = table.length;
  const period = samplesPerSector(step);
  const span = Math.floor(period);
  const delta = size / Math.max(1, length - 1);
  const gate = length * step.gate / 100;
  const attack = Math.min(rate * 0.005, gate * 0.2);
  const release = Math.min(rate * 0.034, gate * 0.45);
  const end = !envelope ? length : Math.floor(gate);
  for (let i = 0; i < end; i++) {
    // Round from the absolute clock so pitch never drifts. A sector that
    // needs one extra sample spends it at the shared origin.
    const sector = Math.floor((i + 0.5) / period);
    const position = envelope ? sector * span + Math.max(0, i - Math.round(sector * period)) : i * delta;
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
    // View the stacked contours down their common axis. Perspective moves
    // the rear faces in depth without tilting one side away from the center.
    const angle = step.angle * rad + motion;
    let amp = gain / (1 + z * (0.48 + 0.28 * sin(2 * motion)));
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
