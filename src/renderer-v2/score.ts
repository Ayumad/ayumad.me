export const shapes = {
  bloom: "Bloom", orbit: "Orbit", rose: "Rose", knot: "Torus knot",
  circle: "Circle", figure8: "Figure 8", lissajous: "Lissajous", spiral: "Spiral",
  star: "Star", hex: "Hexagon", square: "Square", triangle: "Triangle",
  wave: "Wave", mobius: "Möbius", octahedron: "Octahedron", icosahedron: "Icosahedron",
  custom: "Drawing",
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
    shape, midi, rest: false, spatial: ["mobius", "octahedron", "icosahedron"].includes(shape),
    level: 94, gate: 94, spin: 24, angle: 0, copies: 1, x: 3, y: 2, phase: 45,
  };
}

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
export const examples = Object.keys(phrases) as Array<keyof typeof phrases>;

export function example(name: keyof typeof phrases = "Night bloom"): Song {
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

export function shuffle(bar: Step[]) {
  const palette: Shape[] = ["bloom", "circle", "orbit", "knot", "triangle", "rose", "star", "figure8", "spiral", "lissajous"];
  const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];
  const root = pick([31, 33, 36, 38, 40]);
  return bar.map((_, i) => ({
    ...voice(pick(palette), root + (i === 0 ? 0 : pick([3, 5, 7, 10, 12, 15]))),
    gate: pick([62, 85, 94, 99]), spin: pick([-42, 16, 32, 60]), level: pick([78, 88, 95]),
  }));
}

function inRange(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
}

// Limit both the audio allocation and the cost of resampling an imported path.
function validStep(s: Step) {
  return s && typeof s.shape === "string" && Object.hasOwn(shapes, s.shape)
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
