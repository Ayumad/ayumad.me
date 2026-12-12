import { useRef, useState, type ComponentType } from "react";
import { Link } from "react-router-dom";
import { useRendererPreference } from "./preferences";
import { renderModes } from "./renderMode";
import { Editor, IconButton, Slider, Tempo, Thumbnail } from "./renderer-v2/Controls";
import ScopeDisplay from "./renderer-v2/ScopeDisplay";
import { download, useProject } from "./renderer-v2/project";
import { barSize, example, examples, maxBars, pad, parseSong, pitch, shapes, shuffle, type Song, type Step } from "./renderer-v2/score";
import { renderSong, wav } from "./renderer-v2/signal";
import { useScope } from "./renderer-v2/useScope";
import type { VideoProps } from "./renderer-v2/VideoExport";
import "./renderer-v2/scope.css";

export default function AsciiOscilloscope({ video: Video }: { video?: ComponentType<VideoProps> }) {
  const studio = !!Video;
  const { renderMode, setRenderMode } = useRendererPreference();
  const { song, selected, past, future, warning, dispatch } = useProject();
  const [drawing, setDrawing] = useState(false);
  const [units, setUnits] = useState(studio ? 192 : 144);
  const [notice, setNotice] = useState("");
  const audio = useScope(song);
  const upload = useRef<HTMLInputElement>(null);
  const step = song.steps[selected];
  const bars = song.steps.length / barSize;
  const bar = Math.floor(selected / barSize);
  const start = bar * barSize;
  const notes = song.steps.slice(start, start + barSize);
  const silent = song.steps.every(s => s.rest);
  const duration = song.steps.length * 30 / song.bpm;

  function select(index: number) {
    setDrawing(false);
    dispatch({ type: "select", index });
  }

  function edit(next: Song, index = selected, group?: string) {
    setNotice("");
    setDrawing(false);
    dispatch({ type: "edit", song: next, selected: index, group });
  }

  function patch(change: Partial<Step>, group?: string) {
    const steps = song.steps.slice();
    steps[selected] = { ...step, ...change };
    edit({ ...song, steps }, selected, group);
  }

  function replaceBar(next: Step[]) {
    const steps = song.steps.slice();
    steps.splice(start, barSize, ...next);
    edit({ ...song, steps }, Math.min(start, steps.length - barSize));
  }

  function append(empty: boolean) {
    const next = empty ? notes.map(s => ({ ...s, rest: true })) : notes;
    edit({ ...song, steps: [...song.steps, ...next] }, song.steps.length);
  }

  function load(next: Song) {
    audio.stop();
    edit(next, 0);
  }

  async function open(file: File) {
    try {
      if (file.size > 2_000_000) throw new Error();
      load(parseSong(await file.text()));
      setNotice("Project opened.");
    } catch {
      setNotice("Could not open this project. Choose an XY Vector JSON file under 2 MB.");
    }
  }

  function exportWav() {
    try {
      download(new Blob([wav(renderSong(song))], { type: "audio/wav" }), "wav");
      setNotice("WAV rendered · " + duration.toFixed(2) + " s · 48 kHz stereo");
    } catch {
      setNotice("WAV render failed. Try a shorter score.");
    }
  }

  const undo = <div className="xy-history">
    <IconButton name="Undo" disabled={!past.length} onClick={() => {
      setNotice(""); setDrawing(false); dispatch({ type: "undo" });
    }}><svg viewBox="0 0 20 20"><path d="m8 3-5 5 5 5M3 8h9a5 5 0 0 1 5 5v3"/></svg></IconButton>
    <IconButton name="Redo" disabled={!future.length} onClick={() => {
      setNotice(""); setDrawing(false); dispatch({ type: "redo" });
    }}><svg viewBox="0 0 20 20"><path d="m12 3 5 5-5 5m5-5H8a5 5 0 0 0-5 5v3"/></svg></IconButton>
  </div>;

  const random = <IconButton name="Randomize" onClick={() => replaceBar(shuffle(notes))}>
    <svg className="scope-icon-shuffle" viewBox="0 0 20 20">
      <path d="m14 2 3 3-3 3m0 4 3 3-3 3M2 5h2c4 0 7 10 10 10h3M2 15h2c4 0 7-10 10-10h3" />
    </svg>
  </IconButton>;

  return (
    <figure className={"xy " + (studio ? "xy-studio" : "hero-art oscilloscope")} aria-labelledby="oscilloscope-description">
      <figcaption id="oscilloscope-description" className="sr-only">
        An interactive real-time ASCII XY oscilloscope and music sequencer. Select a step to edit its note and shape.
        Press Play to listen. Stereo WAV files carry X on the left and Y on the right.
      </figcaption>
      {studio && <div className="xy-project">
        <label>Load example
          <select aria-label="Load example" value="" onChange={event => load(example(event.target.value as typeof examples[number]))}>
            <option disabled value="">Choose…</option>
            {examples.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => load({ ...song, steps: example().steps.map(s => ({ ...s, rest: true })) })}>New</button>
        <button type="button" onClick={() => upload.current?.click()}>Open</button>
        <input ref={upload} type="file" hidden aria-label="Open project" accept=".json,application/json" onChange={event => {
          const file = event.target.files?.[0];
          if (file) void open(file);
          event.target.value = "";
        }} />
        <button type="button" onClick={() => {
          download(new Blob([JSON.stringify(song)], { type: "application/json" }), "json");
          setNotice("Project saved as JSON.");
        }}>Save project</button>
        {undo}
        <span className="xy-saved">{warning ? "Session only" : "Autosaved locally"}</span>
      </div>}

      <div className="xy-screen">
        <div className="xy-title">
          <strong><svg viewBox="0 0 24 20"><path d="M0 10h5l3-8 5 16 4-12 2 4h5"/></svg>XY / Vector</strong>
          {studio ? <div className="xy-modes" role="group" aria-label="Display adapter">
            {renderModes.map(item => <button type="button" key={item.value} aria-pressed={item.value === renderMode}
              onClick={() => setRenderMode(item.value)}>{item.label}</button>)}
          </div> : <>
            <span>{renderModes.find(m => m.value === renderMode)?.label}</span>
            <Link to="/renderer">Open studio <span aria-hidden="true">↗</span></Link>
          </>}
        </div>
        <ScopeDisplay audio={audio} song={song} selected={selected} units={units} drawing={drawing}
          onDraw={path => patch({ shape: "custom", path, rest: false, spatial: false, angle: 0, spin: 0, copies: 1 })} />
      </div>

      <div className="xy-transport">
        <button className="xy-play" type="button" disabled={silent && !audio.playing}
          onClick={() => { setDrawing(false); audio.play(); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path fill="currentColor" d={audio.playing ? "M4 4h4v12H4zm8 0h4v12h-4z" : "M5 3v14l11-7z"} />
          </svg>
          {audio.playing ? "Pause" : audio.head >= 0 ? "Resume" : "Play"}
        </button>
        <IconButton name="Stop" onClick={() => audio.stop()}>
          <svg viewBox="0 0 20 20"><rect x="5" y="5" width="10" height="10" fill="currentColor"/></svg>
        </IconButton>
        <IconButton name="Loop" active={audio.loop} onClick={() => audio.setLoop(!audio.loop)}>
          <svg viewBox="0 0 20 20"><path d="M3 10V8a3 3 0 0 1 3-3h10m-3-3 3 3-3 3m4 2v2a3 3 0 0 1-3 3H4m3 3-3-3 3-3"/></svg>
        </IconButton>
        <Tempo bpm={song.bpm} change={bpm => { if (song.bpm !== bpm) edit({ ...song, bpm }, selected, "bpm"); }} />
        {studio && <Slider label="Monitor" min={0} max={100} unit="%" value={audio.volume} change={audio.setVolume} />}
        {studio && <span className="xy-duration">{duration.toFixed(2)} s</span>}
        {Video && <Video song={song} units={units} message={setNotice} />}
        <button className="xy-export" type="button" aria-label={studio ? "Render WAV" : "WAV"} disabled={silent} onClick={exportWav} title="Render stereo WAV">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v10m-4-4 4 4 4-4M3 13v4h14v-4"/></svg>
          {studio ? "Render WAV" : "WAV"}
        </button>
      </div>

      <div className="xy-sequence">
        <div className="xy-bar">
          <strong>Bar {pad(bar + 1)}{bars > 1 && " / " + pad(bars)}</strong>
          {bars > 1 && <>
            <IconButton name="Previous bar" disabled={!bar} onClick={() => select(start - barSize)}>‹</IconButton>
            <IconButton name="Next bar" disabled={bar === bars - 1} onClick={() => select(start + barSize)}>›</IconButton>
          </>}
          {studio && <div className="xy-bar-actions">
            <button type="button" disabled={bars >= maxBars} onClick={() => append(true)}>+ Bar</button>
            <button type="button" disabled={bars >= maxBars} onClick={() => append(false)}>Duplicate</button>
            <button type="button" disabled={bars === 1} onClick={() => replaceBar([])}>Remove</button>
          </div>}
          <span className="xy-beat">{audio.playing && audio.head >= 0 ?
            "Playing " + pad(Math.floor(audio.head / barSize) + 1) + "." + pad(audio.head % barSize + 1) : "1/8 steps"}</span>
          {!studio && undo}
          {random}
        </div>
        <div className="xy-steps" role="group" aria-label="Sequencer">
          {notes.map((s, i) => {
            const name = "Step " + (i + 1) + ", " + (s.rest ? "rest" : pitch(s.midi) + ", " + shapes[s.shape]);
            return <button type="button" key={i} aria-pressed={selected === start + i} aria-label={name}
              title={name} data-playing={audio.head === start + i} onClick={() => select(start + i)}>
              <Thumbnail step={s} />
              <span>{s.rest ? "—" : pitch(s.midi)}</span>
            </button>;
          })}
        </div>
      </div>

      <div className="xy-inspector">
        <div className="xy-step-title">
          <strong>Step {pad(selected % barSize + 1)}</strong>
          {studio && <button type="button" onClick={() => {
            const steps = song.steps.map((s, i) => i < start || i >= start + barSize ? s :
              { ...step, midi: s.midi, gate: s.gate, level: s.level, rest: s.rest });
            edit({ ...song, steps });
          }}>Apply shape to bar</button>}
        </div>
        <Editor step={step} studio={studio} patch={patch} drawing={drawing} units={units} setUnits={setUnits}
          preview={() => { setDrawing(false); audio.play(selected); }}
          draw={() => { audio.stop(); setDrawing(!drawing); }} />
      </div>
      <div className="xy-status" role="status">
        {audio.error || notice || warning || (silent ? "Set a pitch or switch off Rest to add sound." : "")}
      </div>
    </figure>
  );
}
