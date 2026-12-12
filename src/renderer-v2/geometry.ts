import { coordinates, hz, sectors, type Point, type Step } from "./score";

export const sampleRate = 48_000;

export function samplesPerSector(step: Step) {
  return sampleRate / hz(step.midi) / sectors(coordinates(step)[0]);
}

const tau = 2 * Math.PI;
const hub: Point = [0, 0];

interface Vertex { x: number; y: number; z: number }

// Sweep the rim from a chord through a circular arc to a pointed facet.
// Off the center of a division the two neighboring edges gradually part.
function rim([x, y]: Point, half: number): Point[] {
  const width = half * (1 - 0.42 * Math.sin(4 * Math.PI * x) ** 2);
  const round = Math.min(1, y / 0.4, (1 - y) / 0.6);
  const point = Math.max(0, (y - 0.4) / 0.6);
  const side = 1 - 0.48 * point;
  const edge = Math.cos(width);
  const tip = edge + (1 - edge) * point;
  return Array.from({ length: 33 }, (_, i) => {
    const u = i / 16 - 1;
    const flat = tip + (side * edge - tip) * Math.abs(u);
    return [
      flat * (1 - round) + Math.cos(width * u) * round,
      u * side * Math.sin(width) * (1 - round) + Math.sin(width * u) * round,
    ];
  });
}

// Fold the pen into the nearest half-sector, then reflect across its axis.
// Each mirrored pair starts and ends at the origin, including open strokes.
export function fold(path: Point[], count: number): Point[] {
  const turn = tau / count;
  const side: Point[] = path.map(([x, y]) => {
    const angle = Math.atan2(y, x);
    const a = Math.abs(angle - Math.round(angle / turn) * turn);
    const r = Math.min(1, Math.hypot(x, y));
    return [r * Math.cos(a), r * Math.sin(a)];
  });
  return [hub, ...side, hub, ...side.slice().reverse().map(([x, y]): Point => [x, -y]), hub];
}

// Follow each edge at constant speed so a short edge doesn't hold the beam
// longer than a long one. Resample one sector only, before rotating it.
function sample(path: Point[], length: number): Point[] {
  const distances = [0];
  for (let i = 1; i < path.length; i++) {
    distances.push(distances[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  }
  let j = 1;
  return Array.from({ length }, (_, i) => {
    const d = distances.at(-1)! * i / length;
    while (j < path.length - 1 && distances[j] < d) j++;
    const u = (d - distances[j - 1]) / (distances[j] - distances[j - 1] || 1);
    const a = path[j - 1], b = path[j];
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  });
}

// Reserve a sample for each corner. Extra samples follow the straight
// spokes and the rim instead of cutting across a vertex at high pitches.
function facet(edge: Point[], length: number): Point[] {
  const wing = Math.max(1, Math.min(Math.round(length * 0.32), Math.floor((length - 2) / 2)));
  const across = length - 2 * wing;
  const first = edge[0], last = edge.at(-1)!;
  const line = ([x, y]: Point, t: number): Point => [x * t, y * t];
  const points: Point[] = [];
  for (let i = 0; i < wing; i++) points.push(line(first, i / wing));
  const middle = Math.ceil(across / 2);
  for (let i = 0; i < across; i++) {
    const u = i < middle ? i / middle : 1 + (i - middle) / (across - middle);
    const index = u * (edge.length - 1) / 2;
    const k = Math.floor(index), f = index - k;
    const a = edge[k], b = edge[k + 1];
    points.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  for (let i = wing; i > 0; i--) points.push(line(last, i / wing));
  return points;
}

export function geometry(step: Step, tone = coordinates(step)): Vertex[] {
  // A sweep can change the opening and contour within a note. Changes in
  // sector count happen on the beat so opposite edges always stay paired.
  const count = sectors(coordinates(step)[0]);
  const span = Math.floor(samplesPerSector(step));
  const custom = step.shape === "custom" && step.path;
  const outline = custom ? fold(custom, count) : rim(tone, Math.PI / count);
  // At least three segments per layer, plus an outer tip. Keep the full
  // outer figure when there aren't enough samples for all the inner rims.
  const layers = Math.min(step.copies + Number(step.spatial), Math.floor((span - 1) / 3));
  const slice: Vertex[] = [];
  for (let layer = 0; layer < layers; layer++) {
    const depth = layer / Math.max(1, layers - 1);
    const scale = 1 - depth * (1 - (step.spatial ? 0.78 : 1) / step.copies);
    const length = Math.ceil(span * (layer + 1) / layers) - slice.length;
    const points = custom ? sample(outline, length) : facet(outline, length);
    for (const [x, y] of points) {
      slice.push({ x: x * scale, y: y * scale, z: step.spatial ? depth : 0 });
    }
  }
  const table: Vertex[] = [];
  for (let i = 0; i < count; i++) {
    const cos = Math.cos(tau * i / count), sin = Math.sin(tau * i / count);
    for (const p of slice) {
      table.push({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos, z: p.z });
    }
  }
  return table;
}
