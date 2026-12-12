import { useRef } from "react";
import { download } from "./project";
import { example, parseSong, type Song } from "./score";

export interface ProjectProps {
  song: Song;
  load: (song: Song) => void;
  message: (text: string) => void;
}

export default function ProjectFiles({ song, load, message }: ProjectProps) {
  const upload = useRef<HTMLInputElement>(null);

  async function open(file: File) {
    try {
      if (file.size > 2_000_000) throw new Error();
      load(parseSong(await file.text()));
      message("Project opened.");
    } catch {
      message("Could not open this project. Choose an XY Vector JSON file under 2 MB.");
    }
  }

  return <>
    <strong>Score</strong>
    <button type="button" onClick={() => load({ ...song, steps: example().steps.map(s => ({ ...s, rest: true })) })}>New</button>
    <button type="button" onClick={() => upload.current?.click()}>Open</button>
    <input ref={upload} type="file" hidden aria-label="Open project" accept=".json,application/json" onChange={event => {
      const file = event.target.files?.[0];
      if (file) void open(file);
      event.target.value = "";
    }} />
    <button type="button" onClick={() => {
      download(new Blob([JSON.stringify(song)], { type: "application/json" }), "json");
      message("Project saved as JSON.");
    }}>Save project</button>
  </>;
}
