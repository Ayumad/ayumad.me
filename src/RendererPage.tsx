import { useState } from "react";
import StereoFile from "./renderer-v2/StereoFile";
import { Link } from "react-router-dom";
import ProjectFiles from "./renderer-v2/ProjectFiles";
import VideoExport from "./renderer-v2/VideoExport";
import AsciiOscilloscope from "./AsciiOscilloscope";

export default function RendererPage() {
  const [file, setFile] = useState(false);
  return (
    <section className="section-shell page-section renderer-page">
      <header className="xy-heading">
        <h1>Oscilloscope music</h1>
        <div className="xy-source" role="group" aria-label="Signal source">
          <button type="button" aria-pressed={!file} onClick={() => setFile(false)}>Generator</button>
          <button type="button" aria-pressed={file} onClick={() => setFile(true)}>Stereo file</button>
        </div>
        <Link to="/">← Home</Link>
      </header>
      {file ? <StereoFile /> : <AsciiOscilloscope video={VideoExport} project={ProjectFiles} />}
      <details className="xy-guide">
        <summary>How to compose and render</summary>
        <p>Choose a step, then move over the scope to preview a tone. Press and drag to hear it. Move right for more sectors.
          Move up to turn straight edges into arcs, then points. For a square, set Sectors to 4 and Contour to 0%.
          Set Contour to 40% for a circle. Release to save. The arrow keys and Enter also work.</p>
        <p>Choose Sweep bar and drag once to write eight notes. The timing of your gesture controls how the sound changes.
          Height also plays a minor pentatonic scale from the selected pitch. Undo restores your previous bar.</p>
        <p>Each sector runs out from the center and back. The left and right channels trace the horizontal and vertical
          coordinates. Pitch sets the number of complete figures per second. In 3D, the inner ring moves in depth.</p>
        <p>Draw shape mirrors your stroke around the center. Use Layers for nested outlines. At high pitches, fewer layers fit into each cycle. Gate sets note length, level changes loudness and size, and spin turns the curve.
          Copy tone to bar keeps each step’s pitch, rest, level and gate.</p>
        <p>Play starts the score. Pause keeps your place and Stop rewinds. Monitor changes listening volume only.
          Render WAV saves one pass through all bars as 48 kHz, 16-bit stereo PCM. Plot left on X and right on Y.
          Display modes and grid density leave the WAV unchanged.</p>
        <p>Video + audio records the selected mode as a square 1080p WebM in real time. Keep this tab visible until it finishes.
          The video uses compressed audio. Use WAV for playback on an XY display.</p>
        <p>Use Stereo file to play an existing recording. The scope plots the original channel pair, decoded locally at
          48 kHz. Change Window to adjust how much of the trace stays on screen. Video renders the entire recording.</p>
        <p>This browser remembers one draft. Save project downloads an editable JSON file you can reopen here.</p>
      </details>
    </section>
  );
}
