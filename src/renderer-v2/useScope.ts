import { useEffect, useRef, useState } from "react";
import { rate, renderSong, renderStep, stepFrames, cycle, type Stereo } from "./signal";
import { hz, type Song, type Step } from "./score";

interface Voice {
  source: AudioBufferSourceNode;
  fade: GainNode;
  song: Song;
  pcm: Stereo;
  start: number;
  stride: number;
}

export function audioBuffer(context: AudioContext, pcm: Stereo) {
  const buffer = context.createBuffer(2, pcm.left.length, rate);
  buffer.getChannelData(0).set(pcm.left);
  buffer.getChannelData(1).set(pcm.right);
  return buffer;
}

function release(voice: Pick<Voice, "fade" | "source">, now: number) {
  voice.source.onended = null;
  voice.fade.gain.cancelScheduledValues(now);
  voice.fade.gain.setValueAtTime(voice.fade.gain.value, now);
  voice.fade.gain.linearRampToValueAtTime(0, now + 0.012);
  voice.source.stop(now + 0.013);
}

// Playback and display use the Web Audio clock, including after an edit.
// The monitor gain is deliberately downstream of the exported signal.
class Transport {
  context = new AudioContext();
  monitor = this.context.createGain();
  voice?: Voice;
  solo?: AudioBufferSourceNode;
  held?: Pick<Voice, "fade" | "source">;
  phase = 0;
  last = 0;
  pausedAt = 0;
  constructor() {
    this.monitor.gain.value = 0;
    this.monitor.connect(this.context.destination);
  }
  position() {
    const v = this.voice;
    if (!v) return this.pausedAt;
    const elapsed = Math.max(0, Math.floor((this.context.currentTime - v.start) * rate));
    return (elapsed % v.pcm.left.length) / v.stride;
  }
  // Loop one projected waveform at the note frequency. Keep phase continuous
  // and crossfade briefly when a drag changes the waveform or pitch.
  hold(step: Step, time: number) {
    const ctx = this.context;
    const pcm = cycle(step, time);
    const cycleSize = pcm.left.length - 1;
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer(ctx, { left: pcm.left.subarray(0, cycleSize), right: pcm.right.subarray(0, cycleSize) });
    source.loop = true;
    source.playbackRate.value = hz(step.midi) * cycleSize / rate;
    const fade = ctx.createGain();
    source.connect(fade).connect(this.monitor);
    const now = ctx.currentTime;
    if (this.held) {
      const previous = this.held.source;
      this.phase = (this.phase + (now - this.last) * previous.playbackRate.value / previous.buffer!.duration) % 1;
      release(this.held, now);
    } else this.phase = 0;
    this.last = now;
    fade.gain.setValueAtTime(0, now);
    fade.gain.linearRampToValueAtTime(1, now + 0.012);
    source.start(now, this.phase * source.buffer.duration);
    this.held = { source, fade };
  }
  lift() {
    if (this.held) release(this.held, this.context.currentTime);
    this.held = undefined;
  }
  preview(note: Stereo) {
    this.solo?.stop();
    const source = this.context.createBufferSource();
    source.buffer = audioBuffer(this.context, note);
    source.connect(this.monitor);
    source.start();
    this.solo = source;
  }
  play(song: Song, loop: boolean, end: () => void) {
    this.lift();
    this.solo?.stop();
    const pcm = renderSong(song, this.voice);
    const ctx = this.context;
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer(ctx, pcm);
    source.loop = loop;
    const fade = ctx.createGain();
    source.connect(fade).connect(this.monitor);
    const stride = stepFrames(song.bpm);
    const offset = Math.floor((this.position() % song.steps.length) * stride) / rate;
    const now = ctx.currentTime;
    if (this.voice) release(this.voice, now);
    fade.gain.setValueAtTime(0, now);
    fade.gain.linearRampToValueAtTime(1, now + 0.012);
    source.onended = () => {
      if (this.voice?.source !== source) return;
      this.voice = undefined;
      this.pausedAt = 0;
      end();
    };
    source.start(now, offset);
    this.voice = { source, fade, pcm, song, start: now - offset, stride };
  }
  stop(pause = false) {
    this.lift();
    this.solo?.stop();
    this.pausedAt = pause ? this.position() : 0;
    if (this.voice) release(this.voice, this.context.currentTime);
    this.voice = undefined;
  }
}

export function useScope(song: Song) {
  const player = useRef<Transport | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [volume, setVolume] = useState(18);
  const [error, setError] = useState("");
  const [head, setHead] = useState(-1);

  function stop(pause = false) {
    player.current?.stop(pause);
    setPlaying(false);
    if (!pause) setHead(-1);
  }

  function enable() {
    try {
      const transport = player.current ??= new Transport();
      void transport.context.resume().catch(() => {
        if (player.current !== transport) return;
        stop();
        setError("Audio blocked. Enable sound in your browser or render a WAV.");
      });
      setError("");
      transport.monitor.gain.setTargetAtTime(volume / 1000, transport.context.currentTime, 0.008);
      return transport;
    } catch {
      setError("Audio unavailable. You can still edit and render a WAV.");
    }
  }

  function play(solo?: number) {
    if (playing && solo === undefined) return stop(true);
    const transport = enable();
    if (!transport) return;
    if (solo !== undefined) {
      stop();
      transport.preview(renderStep(song, solo));
    } else setPlaying(true);
  }

  function beginGesture() {
    stop();
    enable();
  }

  useEffect(() => {
    const transport = player.current;
    if (!transport) return;
    transport.monitor.gain.setTargetAtTime(volume / 1000, transport.context.currentTime, 0.008);
    if (transport.voice) transport.voice.source.loop = loop;
  }, [volume, loop, playing]);

  useEffect(() => {
    const transport = player.current;
    if (!playing || !transport) return;
    try {
      transport.play(song, loop, () => {
        setPlaying(false);
        setHead(-1);
      });
    } catch {
      queueMicrotask(() => {
        if (player.current !== transport) return;
        stop();
        setError("Playback failed. You can still edit and render a WAV.");
      });
      return;
    }

    let id = 0, last = -1;
    const tick = () => {
      if (!transport.voice) return;
      const next = Math.min(song.steps.length - 1, Math.floor(transport.position()));
      if (next !== last) setHead(last = next);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [song, playing, loop]);

  useEffect(() => () => {
    const transport = player.current;
    if (!transport) return;
    transport.stop();
    void transport.context.close();
    player.current = null;
  }, []);

  return { player, playing, play, stop, beginGesture, head, loop, setLoop, volume, setVolume, error };
}

export type Playback = ReturnType<typeof useScope>;
