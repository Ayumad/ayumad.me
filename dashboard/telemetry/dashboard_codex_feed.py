"""Receive the latest desktop Codex title for the private Hermes dashboard."""

import datetime as dt
import fcntl
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path


FEED = Path.home() / ".hermes" / "state" / "dashboard_codex_desktop.json"
T3_DATABASE = Path.home() / ".t3" / "userdata" / "statev2.sqlite"
LIVE = FEED.with_name("dashboard_live.json")
PUBLISHED = FEED.with_name("dashboard_codex_published.json")
PUBLISHER = FEED.parent.parent / "scripts" / "dashboard_refresh.sh"
MAX_BYTES = 4096
MAX_DAILY_PUBLISHES = 24


def parse_thread(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError("Oversized desktop Codex update.")
    item = json.loads(raw)
    if item is None:
        return None
    if not isinstance(item, dict) or item.keys() != {"title", "updated_at"}:
        raise ValueError("Invalid desktop Codex update.")
    title, updated_at = item["title"], item["updated_at"]
    if not isinstance(title, str) or not 0 < len(title.strip()) <= 180 or not isinstance(updated_at, str):
        raise ValueError("Invalid desktop Codex metadata.")
    stamp = dt.datetime.fromisoformat(updated_at.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("Desktop Codex update needs a time zone.")
    return {"title": title.strip(), "updated_at": stamp.astimezone(dt.timezone.utc).isoformat(timespec="seconds")}


def read_desktop_thread():
    try:
        with FEED.open("rb") as handle:
            return parse_thread(handle.read(MAX_BYTES + 1))
    except (OSError, ValueError):
        return None


def read_t3_thread(database=T3_DATABASE):
    """Read only the title and activity metadata of a recent top-level T3 thread."""
    if not database.is_file():
        return None
    cutoff = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=12)
    with sqlite3.connect(f"{database.as_uri()}?mode=ro", uri=True, timeout=2) as connection:
        row = connection.execute(
            """SELECT t.title, t.updated_at,
                      COALESCE((SELECT r.status = 'running'
                                FROM orchestration_v2_projection_runs r
                                WHERE r.thread_id = t.thread_id
                                ORDER BY r.ordinal DESC LIMIT 1), 0) AS running
               FROM orchestration_v2_projection_threads t
               WHERE t.archived_at IS NULL AND t.deleted_at IS NULL
                 AND t.updated_at >= ?
                 AND json_extract(t.payload_json, '$.lineage.parentThreadId') IS NULL
                 AND trim(t.title) <> ''
                 AND lower(trim(t.title)) NOT LIKE 'reply with exactly%'
                 AND lower(trim(t.title)) NOT LIKE 'say exactly%'
                 AND lower(trim(t.title)) NOT LIKE 'do nothing%'
               ORDER BY running DESC, t.updated_at DESC, t.thread_id
               LIMIT 1""",
            (cutoff.isoformat(timespec="milliseconds").replace("+00:00", "Z"),),
        ).fetchone()
    if row is None:
        return None
    title, updated_at, running = row
    return {
        "title": " ".join(title.split())[:180],
        "updated_at": updated_at,
        "source": "t3",
        "status": "running" if running else "session",
    }


def replace_json(path, item):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf-8", delete=False) as handle:
        temporary = Path(handle.name)
        try:
            json.dump(item, handle, ensure_ascii=False)
            handle.close()
            os.replace(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)


def publish_if_changed():
    with PUBLISHED.with_suffix(".lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        with LIVE.open(encoding="utf-8") as handle:
            snapshot = json.load(handle)
        recent = snapshot.get("codex", {}).get("recent", [])
        focus = {item["source"]: [item["title"], item.get("status")]
                 for item in recent if item.get("source") in {"desktop", "t3"}}
        digest = hashlib.sha256(json.dumps(focus, sort_keys=True).encode("utf-8")).hexdigest() if focus else None
        state = json.loads(PUBLISHED.read_text()) if PUBLISHED.exists() else {}
        if state.get("digest") == digest:
            return
        now = dt.datetime.now(dt.timezone.utc).timestamp()
        recent_publishes = [when for when in state.get("publishes", []) if now - when < 86400]
        if len(recent_publishes) >= MAX_DAILY_PUBLISHES:
            return
        subprocess.run([str(PUBLISHER)], check=True, timeout=60)
        replace_json(PUBLISHED, {"digest": digest, "publishes": [*recent_publishes, now]})


if __name__ == "__main__":
    if sys.argv[1:] == ["--publish-if-changed"]:
        publish_if_changed()
    else:
        replace_json(FEED, parse_thread(sys.stdin.buffer.read(MAX_BYTES + 1)))
