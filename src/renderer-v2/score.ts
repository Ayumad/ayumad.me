export const shapes = {
  bloom: "Bloom", orbit: "Orbit", rose: "Rose", knot: "Torus knot",
  circle: "Circle", figure8: "Figure 8", lissajous: "Lissajous", spiral: "Spiral",
  star: "Star", hex: "Hexagon", square: "Square", triangle: "Triangle",
  wave: "Wave", mobius: "Möbius", octahedron: "Octahedron", icosahedron: "Icosahedron",
  custom: "Drawing", synth: "Radial",
};

export type Shape = keyof typeof shapes;
export type Point = [number, number];
export interface Step {
  shape: Shape;
  midi: number;
  rest: boolean;
  spatial: boolean;
  level: number;
  gate: number;
  spin: number;
  angle: number;
  copies: number;
  x: number;
  y: number;
  phase: number;
  path?: Point[];
  tone?: Point;
  sweep?: Point;
}

export interface Song {
  version: 1;
  bpm: number;
  steps: Step[];
}

export const barSize = 8;
export const maxBars = 8;
export const storageKey = "ayumad-xy-v1";
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
export const pitch = (midi: number) =>
  ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][midi % 12] + (Math.floor(midi / 12) - 1);
export const pad = (n: number) => String(n).padStart(2, "0");

export function voice(shape: Shape, midi: number): Step {
  return {
    shape, midi, rest: false, spatial: true, tone: shape === "synth" ? defaultTone : undefined,
    level: 94, gate: 94, spin: 24, angle: 0, copies: 1, x: 3, y: 2, phase: 45,
  };
}

// Previous versions saved their examples even if the visitor made no edits.
const phrases = {
  "Night bloom": {
    bpm: 96, notes: [33, 40, 45, 48, 43, 40, 38, 40],
    shapes: ["bloom", "orbit", "knot", "rose", "bloom", "orbit", "figure8", "knot"],
  },
  "Glass house": {
    bpm: 118, notes: [38, 50, 0, 53, 45, 48, 41, 0],
    shapes: ["square", "triangle", "star", "hex", "square", "triangle", "star", "hex"],
  },
  "Slow drift": {
    bpm: 72, notes: [36, 43, 48, 50, 51, 55, 50, 43],
    shapes: ["circle", "figure8", "lissajous", "circle", "knot", "circle", "figure8", "spiral"],
  },
} as const;
const examples = Object.keys(phrases) as Array<keyof typeof phrases>;

function legacyExample(name: keyof typeof phrases): Song {
  const phrase = phrases[name];
  return {
    version: 1, bpm: phrase.bpm,
    steps: phrase.shapes.map((shape, i) => ({
      ...voice(shape, phrase.notes[i] || 45),
      rest: !phrase.notes[i], gate: [98, 78, 93, 72, 98, 89, 96, 70][i],
      level: [96, 85, 90, 79, 96, 87, 95, 82][i],
    })),
  };
}

export function isOldExample(json: string) {
  return examples.some(name => {
    const song = legacyExample(name);
    song.steps.forEach(s => { s.spatial = false; });
    return json === JSON.stringify(song);
  });
}

export const sectors = (x: number) => 4 + 2 * Math.round(x * 4);
export const defaultTone: Point = [0.5, 0.78];

// Keep the original values in saved scores. Older named shapes use the
// nearest radial outline when displayed, played or exported.
const previous: Partial<Record<Shape, Point>> = {
  circle: [0.5, 0.4], square: [0, 0], hex: [0.25, 0], star: [0.75, 1],
  triangle: [0.25, 0.85], orbit: [0.25, 0.4], knot: [0.75, 0.65], wave: [0, 0.5],
  figure8: [0, 0.76], spiral: [1, 0.4], mobius: [0.25, 0.72], icosahedron: [1, 0],
  octahedron: [0.5, 0], rose: [0.5, 1], bloom: [1, 0.88],
};

export function coordinates(step: Step): Point {
  if (step.shape === "lissajous") return [(step.x - 1) / 11, (step.y - 1) / 11];
  return step.tone ?? previous[step.shape] ?? defaultTone;
}

export function synth(step: Step, tone: Point, sweep?: Point): Step {
  return { ...step, rest: false, shape: "synth", tone, sweep, path: undefined,
    spatial: step.shape === "synth" ? step.spatial : true };
}

// Height also plays a two-octave minor pentatonic scale in bar mode.
export function melody(y: number, root: number) {
  const degrees = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24];
  return Math.min(root, 48) + degrees[Math.round(y * (degrees.length - 1))];
}

export type MotionPoint = { tone: Point; time: number };
export function sweepBar(bar: Step[], points: MotionPoint[], root: number) {
  const duration = points.at(-1)!.time - points[0].time;
  let i = 0;
  function at(t: number): Point {
    const time = t * duration + points[0].time;
    while (i + 1 < points.length && points[i + 1].time <= time) i++;
    const a = points[i], b = points[i + 1];
    if (!b) return a.tone;
    const u = (time - a.time) / (b.time - a.time);
    return [a.tone[0] * (1 - u) + b.tone[0] * u, a.tone[1] * (1 - u) + b.tone[1] * u];
  }
  return bar.map((s, index) => {
    const tone = at(index / barSize);
    const end = at((index + 1) / barSize);
    return { ...synth(s, tone, end), midi: melody(tone[1], root) };
  });
}

export function example(): Song {
  const steps = [33, 40, 45, 48, 43, 40, 38, 40].map((midi, i) => {
    const t = Math.PI * i / 4;
    const tone: Point = [0.5 + 0.39 * Math.sin(t), 0.6 + 0.4 * Math.cos(t * 3)];
    return { ...synth(voice("synth", midi), tone), gate: i % 2 ? 80 : 98, level: i % 2 ? 80 : 96 };
  });
  return { version: 1, bpm: 96, steps };
}

export function shuffle(bar: Step[]) {
  const motion = Array.from({ length: 5 }, (_, time): MotionPoint => ({
    time, tone: [Math.random(), Math.random() * 0.9 + 0.05],
  }));
  return sweepBar(bar.map(step => voice("synth", step.midi)), motion, 28 + Math.floor(Math.random() * 12));
}

function validTone(p: unknown) {
  return Array.isArray(p) && p.length === 2 && p.every(n => Number.isFinite(n) && n >= 0 && n <= 1);
}

function inRange(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
}

// Limit both the audio allocation and the cost of resampling an imported path.
function validStep(s: Step) {
  return s && typeof s.shape === "string" && Object.hasOwn(shapes, s.shape)
    && (s.tone === undefined ? s.shape !== "synth" : validTone(s.tone))
    && (s.sweep === undefined || validTone(s.sweep))
    && typeof s.rest === "boolean" && typeof s.spatial === "boolean"
    && inRange(s.midi, 21, 72) && inRange(s.level, 1, 100) && inRange(s.gate, 10, 100)
    && inRange(s.spin, -180, 180) && inRange(s.angle, -180, 180) && [1, 2, 4, 8].includes(s.copies)
    && inRange(s.x, 1, 12) && inRange(s.y, 1, 12) && inRange(s.phase, 0, 360)
    && (s.path === undefined ? s.shape !== "custom" :
      Array.isArray(s.path) && inRange(s.path.length, 2, 512)
      && s.path.every(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isFinite(n) && Math.abs(n) <= 1)));
}

export function parseSong(json: string): Song {
  const data = JSON.parse(json);
  if (data?.version !== 1 || !inRange(data.bpm, 40, 240)
    || !Array.isArray(data.steps) || !inRange(data.steps.length, barSize, barSize * maxBars)
    || data.steps.length % barSize || !data.steps.every(validStep)) {
    throw new Error("Invalid XY project");
  }
  return { version: 1, bpm: data.bpm, steps: data.steps };
}
