import { useEffect, useReducer } from "react";
import { example, isOldExample, parseSong, storageKey, type Song } from "./score";

interface Draft {
  song: Song;
  selected: number;
}
interface State extends Draft {
  past: Draft[];
  future: Draft[];
  loaded: boolean;
  warning: string;
  group?: string;
}
type Action =
  | { type: "load"; draft?: Draft; warning?: string }
  | { type: "select"; index: number }
  | { type: "undo" | "redo" | "storageError" }
  | { type: "edit"; song: Song; selected?: number; group?: string };

const initial: State = { song: example(), selected: 0, past: [], future: [], loaded: false, warning: "" };
let memory: Draft | undefined;
function reducer(state: State, action: Action): State {
  const current = { song: state.song, selected: state.selected };
  switch (action.type) {
    case "load":
      return { ...initial, ...action.draft, loaded: true, warning: action.warning ?? "" };
    case "storageError":
      return { ...state, warning: "Local storage unavailable. Save a project file to keep your edits." };
    case "select":
      return { ...state, selected: action.index, group: undefined };
    case "undo":
      return state.past.length ? { ...state, ...state.past.at(-1), group: undefined,
        past: state.past.slice(0, -1), future: [...state.future, current] } : state;
    case "redo":
      return state.future.length ? { ...state, ...state.future.at(-1), group: undefined,
        past: [...state.past, current], future: state.future.slice(0, -1) } : state;
    case "edit":
      return {
        ...state, song: action.song, selected: action.selected ?? state.selected,
        group: action.group, future: [],
        past: action.group && action.group === state.group ? state.past : [...state.past.slice(-49), current],
      };
  }
}

export function useProject() {
  const [state, dispatch] = useReducer(reducer, initial);
  const { loaded, song, selected } = state;
  useEffect(() => {
    try {
      if (memory) return dispatch({ type: "load", draft: memory });
      const json = localStorage.getItem(storageKey);
      if (!json) return dispatch({ type: "load" });
      let song = parseSong(json);
      // The previous build autosaved its untouched 2D examples on first visit.
      // Upgrade those once without changing custom scores or file imports.
      if (!localStorage.getItem(storageKey + "-synth") && isOldExample(json)) song = example();
      const index = Number(localStorage.getItem(storageKey + "-step"));
      const selected = Number.isInteger(index) && index >= 0 && index < song.steps.length ? index : 0;
      dispatch({ type: "load", draft: { song, selected } });
    } catch {
      dispatch({ type: "load", draft: memory, warning: "Could not restore the saved score. Save a project file to keep your edits." });
    }
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(song));
      localStorage.setItem(storageKey + "-step", String(selected));
      localStorage.setItem(storageKey + "-synth", "1");
      memory = undefined;
    } catch {
      memory = { song, selected };
      dispatch({ type: "storageError" });
    }
  }, [loaded, song, selected]);

  return { ...state, dispatch };
}

export function download(blob: Blob, extension: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "xy-vector." + extension;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
