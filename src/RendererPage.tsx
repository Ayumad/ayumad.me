import { Link } from "react-router-dom";
import VideoExport from "./renderer-v2/VideoExport";
import AsciiOscilloscope from "./AsciiOscilloscope";

export default function RendererPage() {
  return (
    <section className="section-shell page-section renderer-page">
      <header className="xy-heading">
        <h1>Oscilloscope music</h1>
        <Link to="/">← Home</Link>
      </header>
      <AsciiOscilloscope video={VideoExport} />
      <details className="xy-guide">
        <summary>How to compose and render</summary>
        <p>Pick a step to edit its pitch and shape. Each bar holds eight eighth notes. Gate controls how long a note sounds.
          Level controls both loudness and trace size. Spin rotates the signal as it plays. Select Rest for silence.</p>
        <p>Try Lissajous for independent X and Y harmonics. Draw shape records one continuous stroke and connects the ends.
          Apply shape to bar keeps the notes, rests, levels and gates. Duplicate a bar to create a variation.</p>
        <p>Play starts the score. Pause keeps your place and Stop rewinds. Monitor changes listening volume only.
          Render WAV saves one pass through all bars as 48 kHz, 16-bit stereo PCM. Plot left on X and right on Y.
          Display modes and grid density leave the WAV unchanged.</p>
        <p>Video + audio records the selected mode as a square 1080p WebM in real time. Keep this tab visible until it finishes.
          The video uses compressed audio. Use WAV for playback on an XY display.</p>
        <p>This browser remembers one draft. Save project downloads an editable JSON file you can reopen here.</p>
      </details>
    </section>
  );
}
