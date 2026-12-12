import { describe, expect, it } from "vitest";
import { example, parseSong, shapes, voice, type Shape } from "./score";
import { rate, renderSong, stepFrames, trace, wav } from "./signal";

describe("XY music", () => {
  it("maps a 220 Hz reference tone to X on the left and Y on the right", () => {
    // A3 at 220 Hz completes 11 periods every 2,400 samples.
    const step = { ...voice("circle", 57), spatial: false, level: 100, spin: 0, gate: 100 };
    const pcm = trace(step, rate, 0, true);
    // Each eighth begins in the center. Halfway through a sector the
    // beam hits its rim, first at +X, then two sectors later at +Y.
    const rim = (sector: number) => 2400 + Math.round(sector * rate / (220 * 8)) + 14;
    expect(pcm.left[2400]).toBeCloseTo(0, 5);
    expect(pcm.right[2400]).toBeCloseTo(0, 5);
    expect(pcm.left[rim(0)]).toBeCloseTo(1, 2);
    expect(pcm.right[rim(0)]).toBeCloseTo(0, 1);
    expect(pcm.left[rim(2)]).toBeCloseTo(0, 1);
    expect(pcm.right[rim(2)]).toBeCloseTo(1, 2);
    const data = new DataView(wav(pcm));
    expect(data.getUint32(0)).toBe(0x52494646);
    expect(data.getUint16(20, true)).toBe(1);
    expect(data.getUint16(22, true)).toBe(2);
    expect(data.getUint32(24, true)).toBe(rate);
    expect(data.getUint16(34, true)).toBe(16);
    expect(data.getUint32(40, true)).toBe(rate * 4);
    for (const i of [0, 123, 2400, 2455, rate - 1]) {
      expect(data.getInt16(44 + i * 4, true)).toBe(Math.round(pcm.left[i] * 32767) || 0);
      expect(data.getInt16(46 + i * 4, true)).toBe(Math.round(pcm.right[i] * 32767) || 0);
    }
  });

  it("uses exact tempo boundaries, gates and rests even at fractional sample positions", () => {
    const song = example();
    song.bpm = 131;
    song.steps[0].gate = 50;
    song.steps[1].rest = true;
    const pcm = renderSong(song);
    const stride = stepFrames(song.bpm);
    for (const samples of [pcm.left, pcm.right]) {
      expect(samples.length).toBe(Math.round(stride * 8));
      expect(samples.slice(Math.round(stride / 2), Math.round(stride * 2)).every(v => v === 0)).toBe(true);
      for (let i = 0; i < 8; i++) {
        expect(Math.abs(samples[Math.round(stride * i)])).toBe(0);
        expect(Math.abs(samples[Math.round(stride * (i + 1)) - 1])).toBe(0);
      }
    }
  });

  it("renders every shape and depth as a bounded stereo signal", () => {
    for (const shape of Object.keys(shapes) as Shape[]) {
      for (const spatial of [false, true]) {
        const step = voice(shape, 45);
        step.spatial = spatial;
        if (shape === "custom") step.path = [[-1, -1], [0, 1], [1, -1]];
        for (const copies of [1, 8]) {
          const pcm = trace({ ...step, copies, level: 100 }, 1024, 0.25);
          for (const channel of [pcm.left, pcm.right]) {
            expect(channel.every(n => Number.isFinite(n) && Math.abs(n) <= 1)).toBe(true);
            expect(channel.some(n => Math.abs(n) > 0.05)).toBe(true);
          }
        }
      }
    }
  });

  it("renders an edited step exactly as a fresh export would", () => {
    const song = example();
    const pcm = renderSong(song);
    const edit = { ...song, steps: song.steps.slice() };
    edit.steps[1] = { ...edit.steps[1], shape: "circle", spatial: true, spin: 120 };
    const fresh = renderSong(edit);
    const live = renderSong(edit, { song, pcm });
    expect(live.left.every((value, i) => value === fresh.left[i])).toBe(true);
    expect(live.right.every((value, i) => value === fresh.right[i])).toBe(true);
    expect(live.right.some((value, i) => value !== pcm.right[i])).toBe(true);
  });

  it("accepts saved scores and rejects invalid or excessive inputs", () => {
    const song = example();
    expect(parseSong(JSON.stringify(song))).toEqual(song);
    for (const bad of [
      { ...song, bpm: 0 }, { ...song, version: 0 }, { ...song, steps: [] },
      { ...song, steps: Array(72).fill(song.steps[0]) },
      { ...song, steps: Array(8).fill({ ...song.steps[0], shape: "custom" }) },
      { ...song, steps: Array(8).fill({ ...song.steps[0], path: [[0, 1], [0, 3]] }) },
    ]) expect(() => parseSong(JSON.stringify(bad))).toThrow();
  });
});
