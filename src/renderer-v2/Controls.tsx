import { useState, type ReactNode } from "react";
import { useRenderMode } from "../renderMode";
import { defaultTone, harmonic, hz, pitch, synth, type Step } from "./score";
import { trace } from "./signal";

export function IconButton({ name, onClick, active, children, disabled }: {
  name: string; onClick: () => void; active?: boolean; children: ReactNode; disabled?: boolean;
}) {
  return <button type="button" title={name} aria-label={name} aria-pressed={active}
    disabled={disabled} onClick={onClick}>{children}</button>;
}

export function Tempo({ bpm, change }: { bpm: number; change: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <label className="xy-tempo">
    <input type="number" inputMode="numeric" min="40" max="240" aria-label="Tempo in BPM" value={draft ?? bpm}
      onChange={event => {
        const value = event.target.value;
        setDraft(value);
        if (event.target.validity.valid && value) change(Number(value));
      }}
      onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
      onBlur={() => {
        if (draft) change(Math.max(40, Math.min(240, Math.round(Number(draft)))));
        setDraft(null);
      }} />
    BPM
  </label>;
}

export function Thumbnail({ step }: { step: Step }) {
  const { left, right } = trace(step, 161, 0);
  const points = Array.from(left, (x, i) => (x * 18).toFixed(1) + "," + (-right[i] * 18).toFixed(1));
  return <svg viewBox="-20 -20 40 40" aria-hidden="true">
    {step.rest ? <path d="M-7 0H7" /> : <polygon points={points.join(" ")} />}
  </svg>;
}

export function Slider({ label, name = label, value, min, max, unit = "", step = 1, change, valueText, formatted }: {
  label: string; name?: string; value: number; min: number; max: number; unit?: string; step?: number;
  change: (value: number) => void; valueText?: string; formatted?: string;
}) {
  return <label className="xy-slider">
    <span>{label}</span>
    <input aria-label={name} type="range" min={min} max={max} step={step} value={value}
      aria-valuetext={valueText ?? formatted ?? value + unit}
      onChange={event => change(Number(event.target.value))} />
    <output>{formatted ?? value + unit}</output>
  </label>;
}

interface EditorProps {
  step: Step;
  studio: boolean;
  patch: (patch: Partial<Step>, group?: string) => void;
  drawing: boolean;
  draw: () => void;
  bar: boolean;
  toggleBar: () => void;
  preview: () => void;
  units: number;
  setUnits: (value: number) => void;
}

export function Editor({ step, studio, patch, drawing, draw, bar, toggleBar, preview, units, setUnits }: EditorProps) {
  const mode = useRenderMode();
  function slider(key: "level" | "spin" | "angle" | "gate" | "x" | "y" | "phase",
    label: string, min: number, max: number, unit = "") {
    return <Slider label={label} min={min} max={max} unit={unit} value={step[key]}
      change={n => patch({ [key]: n, rest: false }, key)} />;
  }
  const [x, y] = step.tone ?? defaultTone;
  return <div className="xy-editor">
    <div className="xy-voice">
      <button type="button" className="xy-write" aria-pressed={bar} onClick={toggleBar}
        title="Drag on the scope to write eight notes">{bar ? "Cancel sweep" : "Sweep bar"}</button>
      <IconButton name={step.spatial ? "Show 2D geometry" : "Show 3D geometry"} active={step.spatial}
        onClick={() => patch({ spatial: !step.spatial, rest: false })}>3D</IconButton>
      <IconButton name="Rest" active={step.rest} onClick={() => patch({ rest: !step.rest })}>Rest</IconButton>
    </div>
    <Slider label="Pitch" name="Frequency" min={21} max={72} value={step.midi}
      formatted={pitch(step.midi)}
      valueText={pitch(step.midi) + ", " + Number(hz(step.midi).toFixed(2)) + " hertz"}
      change={midi => patch({ midi, rest: false }, "midi")} />
    {studio && <>
      <div className="xy-draw">
        <button type="button" aria-pressed={drawing} onClick={draw}>
          <svg viewBox="0 0 20 20"><path d="m3 17 1-4L14 3l3 3L7 16zM12 5l3 3" /></svg>
          {drawing ? "Cancel drawing" : "Draw shape"}
        </button>
        <button type="button" onClick={preview} disabled={step.rest} title="Hear this step on its own">
          <svg viewBox="0 0 20 20"><path d="M3 7h3l5-4v14l-5-4H3zM14 7q3 3 0 6M16 4q6 6 0 12"/></svg>
          Hear note
        </button>
        <select aria-label="Note" value={step.midi} onChange={e => patch({ midi: Number(e.target.value), rest: false })}>
          {Array.from({ length: 52 }, (_, i) => <option key={i} value={i + 21}>{pitch(i + 21)}</option>)}
        </select>
      </div>
      {step.shape === "synth" && <div className="xy-ratios">
        <Slider label="Harmonic" value={Math.round(1000 * x)} min={0} max={1000}
          formatted={harmonic(x).toFixed(2)}
          change={n => patch(synth(step, [n / 1000, y], step.sweep), "harmonic")} />
        <Slider label="Depth" value={Math.round(y * 100)} min={0} max={100} unit="%"
          change={n => patch(synth(step, [x, n / 100], step.sweep), "depth")} />
      </div>}
      {step.shape === "lissajous" && <div className="xy-ratios">
        {slider("x", "X ratio", 1, 12)}
        {slider("y", "Y ratio", 1, 12)}
        {slider("phase", "Phase", 0, 360, "°")}
      </div>}
      {slider("gate", "Gate", 10, 100, "%")}
    </>}
    {slider("level", "Level", 1, 100, "%")}
    {slider("spin", "Spin", -180, 180, "°/s")}
    {studio && <>
      {slider("angle", "Angle", -180, 180, "°")}
      <Slider label="Copies" name="Multiplier" value={Math.log2(step.copies)} min={0} max={3}
        formatted={step.copies + "×"} change={n => patch({ copies: 2 ** n, rest: false }, "copies")} />
      {(mode === "ascii" || mode === "dither") &&
        <Slider label="Grid" name="Render units" value={units} min={72} max={240} step={24}
          unit=" u" change={setUnits} />}
    </>}
  </div>;
}
