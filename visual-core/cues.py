"""Ephemeral, session-scoped review of synthetic cues. No media or API inputs.

Pipe a JSON list of {id, startMs, endMs, text} to python3 cues.py for WebVTT.
The embedding service must derive session IDs from authenticated identity.
"""
from contextlib import closing
from html import escape
import json
from pathlib import Path
import re
import secrets
import sqlite3
import sys
import unicodedata


_SCHEMA = """
CREATE TABLE job (
    video_id INTEGER PRIMARY KEY REFERENCES video(id),
    session TEXT NOT NULL, token TEXT UNIQUE NOT NULL
);
CREATE TABLE cue (
    video_id INTEGER NOT NULL REFERENCES job(video_id),
    name TEXT NOT NULL, revision INTEGER NOT NULL,
    start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, body TEXT NOT NULL,
    current INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (video_id, name, revision)
);
CREATE UNIQUE INDEX head ON cue(video_id, name) WHERE current=1;
CREATE INDEX timeline ON cue(video_id, start_ms) WHERE current=1;
"""


def _identifier(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,128}", value):
        raise ValueError("invalid identifier")
    return value


def _validate(cue):
    if not isinstance(cue, dict) or set(cue) != {"id", "startMs", "endMs", "text"}:
        raise ValueError("expected id, startMs, endMs and text")
    name = _identifier(cue["id"])
    # FFmpeg may silently drop IDs beginning with WebVTT control words.
    if name.startswith(("NOTE", "STYLE", "REGION", "WEBVTT")):
        raise ValueError("reserved WebVTT identifier prefix")
    start, end, body = cue["startMs"], cue["endMs"], cue["text"]
    if type(start) is not int or type(end) is not int or not 0 <= start < end <= 2**53 - 1:
        raise ValueError("expected increasing nonnegative integer milliseconds")
    if (not isinstance(body, str) or not body.strip() or len(body) > 2000 or
            any(unicodedata.category(c) in {"Cc", "Cs", "Zl", "Zp"} for c in body)):
        raise ValueError("expected one plain text line of 1–2000 characters")
    return name, start, end, body.strip()


def _timestamp(ms):
    hours, ms = divmod(ms, 3600000)
    minutes, ms = divmod(ms, 60000)
    seconds, ms = divmod(ms, 1000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}.{ms:03d}"


class CueStore:
    """Append revisions to the narrator schema. Windows are half-open [start,end)."""

    def __init__(self):
        self._db = sqlite3.connect(":memory:")
        self._db.execute("PRAGMA foreign_keys=ON")
        self._db.execute("PRAGMA temp_store=MEMORY")
        schema = Path(__file__).with_name("narrator.sql").read_text(encoding="utf-8")
        self._db.executescript(schema + "\n" + _SCHEMA)

    def close(self):
        self._db.close()

    def create_job(self, session):
        _identifier(session)
        token = secrets.token_hex(16)
        with self._db as db:
            # Legacy NOT NULL columns hold synthetic labels, never file locations.
            video_id = db.execute(
                "INSERT INTO video(filename,original_filename,status) VALUES (?,?,'review')",
                (token, "synthetic"),
            ).lastrowid
            db.execute("INSERT INTO job VALUES (?,?,?)", (video_id, session, token))
        return token

    def _lookup(self, session, job):
        row = self._db.execute(
            "SELECT video_id FROM job WHERE session=? AND token=?",
            (_identifier(session), _identifier(job)),
        ).fetchone()
        if not row:
            raise LookupError("unknown job")
        return row[0]

    def save(self, session, job, cue, *, expected_revision=0):
        """Insert at revision 0 or replace a cue at its last observed revision."""
        video = self._lookup(session, job)
        name, start, end, body = _validate(cue)
        if type(expected_revision) is not int or expected_revision < 0:
            raise ValueError("invalid revision")
        with self._db as db:
            row = db.execute(
                "SELECT revision FROM cue WHERE video_id=? AND name=? AND current=1",
                (video, name),
            ).fetchone()
            if expected_revision != (row[0] if row else 0):
                raise ValueError("stale or duplicate cue")
            # Hide the old version before checking. A conflict rolls back both changes.
            if row:
                db.execute(
                    "UPDATE cue SET current=0 WHERE video_id=? AND name=? AND current=1",
                    (video, name),
                )
            if db.execute(
                "SELECT 1 FROM cue WHERE video_id=? AND current=1 "
                "AND start_ms<? AND end_ms>? LIMIT 1", (video, end, start),
            ).fetchone():
                raise ValueError("overlapping cues")
            revision = expected_revision + 1
            db.execute(
                "INSERT INTO cue(video_id,name,revision,start_ms,end_ms,body) "
                "VALUES (?,?,?,?,?,?)", (video, name, revision, start, end, body),
            )
        return revision

    def webvtt(self, session, job):
        video = self._lookup(session, job)
        rows = self._db.execute(
            "SELECT name,start_ms,end_ms,body FROM cue "
            "WHERE video_id=? AND current=1 ORDER BY start_ms", (video,),
        )
        return "WEBVTT\n\n" + "".join(
            f"{name}\n{_timestamp(start)} --> {_timestamp(end)}\n{escape(body, quote=False)}\n\n"
            for name, start, end, body in rows
        )


def _unique_keys(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("duplicate JSON key")
    return obj


def main():
    limit = 2 * 1024 * 1024
    try:
        raw = sys.stdin.buffer.read(limit + 1)
        if len(raw) > limit:
            raise ValueError("input exceeds 2 MiB")
        cues = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique_keys)
        if not isinstance(cues, list) or len(cues) > 5000:
            raise ValueError("expected a list of up to 5000 cues")
        with closing(CueStore()) as store:
            job = store.create_job("local")
            for cue in cues:
                store.save("local", job, cue)
            sys.stdout.buffer.write(store.webvtt("local", job).encode("utf-8"))
        return 0
    except (ValueError, RecursionError) as error:
        print(f"invalid cue input: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
