import { rate, type Trace } from "./signal";

export interface Recording {
  buffer: AudioBuffer;
  span: number;
}

// A stereo recording already contains the drawing. Keep its channels
// unmodified and expose the same trailing time window to preview and video.
export function recordingFrame({ buffer, span }: Recording, frame: number): Trace {
  const count = Math.round(rate * span / 1000);
  const end = Math.min(buffer.length, Math.max(count, frame + 1));
  const start = Math.max(0, end - count);
  return {
    left: buffer.getChannelData(0).subarray(start, end),
    right: buffer.getChannelData(1).subarray(start, end),
  };
}
