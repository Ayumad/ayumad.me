import { describe, expect, it } from "vitest";
import { particles } from "./adapters";
import { example, hz, parseSong, shuffle, sweepBar, synth, voice, type Point } from "./score";
import { rate, renderSong, trace, wav, windowAt } from "./signal";

describe("gesture synthesis", () => {
  it("starts in 3D, generates from both axes and closes each stereo cycle", () => {
    const song = example();
    expect([...song.steps, ...shuffle(song.steps)].every(s => s.shape === "synth" && s.spatial)).toBe(true);
    const render = (tone: Point) => trace(synth(song.steps[0], tone), 1025, 0);
    const base = render([0.216, 0.62]);
    const right = render([0.8, 0.62]);
    const up = render([0.216, 0.85]);
    for (const axis of ["left", "right"] as const) {
      expect(base[axis][0]).toBeCloseTo(base[axis][1024], 6);
      expect(base[axis].some((v, i) => Math.abs(v - right[axis][i]) > 0.2)).toBe(true);
      expect(base[axis].some((v, i) => Math.abs(v - up[axis][i]) > 0.1)).toBe(true);
    }
  });

  it("samples the gesture by time, writes notes and interpolates within notes in the exported PCM", () => {
    const song = example();
    song.steps = sweepBar(song.steps, [
      { tone: [0, 0], time: 100 }, { tone: [0.5, 1], time: 300 }, { tone: [1, 0], time: 900 },
    ], 33);
    expect(song.steps[0].midi).toBe(33);
    expect(song.steps[2].midi).toBe(57);
    expect(song.steps[2].tone).toEqual([0.5, 1]);
    expect(song.steps[7].sweep).toEqual([1, 0]);
    expect(song.steps[0].sweep).toEqual(song.steps[1].tone);
    expect(parseSong(JSON.stringify(song))).toEqual(song);
    const swept = renderSong(song);
    const held = renderSong({ ...song, steps: song.steps.map(s => ({ ...s, sweep: undefined })) });
    expect(swept.right.some((v, i) => Math.abs(v - held.right[i]) > 0.1)).toBe(true);
    const data = new DataView(wav(swept));
    expect(data.getInt16(44 + 4000 * 4, true)).toBe(Math.round(swept.left[4000] * 32767));
    song.steps[0].tone = [1.05, 0];
    expect(() => parseSong(JSON.stringify(song))).toThrow();
  });

  it("keeps particle spacing independent of pitch and animates a stationary tone", () => {
    function points(midi: number, t: number) {
      const step = { ...voice("synth", midi), spin: 0 };
      const frame = trace(step, Math.ceil(rate / hz(midi)) + 1, 0);
      const result: number[] = [];
      particles(frame, t, x => result.push(x));
      return result;
    }
    const bass = points(21, 0);
    const high = points(72, 0);
    expect(high.length).toBeGreaterThan(0.85 * bass.length);
    expect(high.length).toBeGreaterThan(100);
    expect(points(72, 0.5)).not.toEqual(high);
  });

  it("does not carry samples into a rest", () => {
    const song = example();
    song.steps[1].rest = true;
    const pcm = renderSong(song);
    const first = Math.round(rate * 30 / song.bpm);
    const window = windowAt(pcm, first + 5, 21, first);
    expect(window.left.length).toBe(6);
    expect(window.right.every(v => v === 0)).toBe(true);
    let count = 0;
    particles(window, 1, () => count++);
    expect(count).toBe(0);
  });
});
