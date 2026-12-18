"""Times transcript entries from a client log's own timestamps (Claude Code), through pipeline.post's retime points."""

import json
from bisect import bisect_left, bisect_right
from pathlib import Path

from . import Event


class LogClock:
    """Places each event by the timestamp the client's own log gave it, for clients whose TUI folds tool calls away.

    A log time becomes a raw cast time (minus the take's start, clock.json t0), then a published time through the
    points pipeline.post saved (retime.json). Times never run backwards.

    Entries that are not log events (the commands typed after a `leave` beat) have no timestamp. For those, and for an
    event whose log entry has none, `fallback` (a CastClock on the published cast) searches forward for the text, from
    where the last timestamped event was placed."""

    def __init__(self, take: Path, fallback=None):
        for name in ("clock.json", "retime.json"):
            if not (take / name).exists():
                raise SystemExit(f"{take / name} is missing: record the take and run pipeline.post on it first")
        self.t0 = json.loads((take / "clock.json").read_text())["t0"]
        self.points = json.loads((take / "retime.json").read_text())
        self.raw = [p[0] for p in self.points]
        self.fallback = fallback
        self.last = 0.0
        self.event = None

    def use(self, event: Event | None) -> None:
        """The event the next at() calls belong to; None for entries that come from no log event."""
        self.event = event

    def at(self, needle: str) -> float:
        if self.event is not None and self.event.ts:
            i = bisect_right(self.raw, self.event.ts - self.t0) - 1
            self.last = max(self.last, round(self.points[max(i, 0)][1], 1))
            self._seek(self.last)
        elif self.fallback is not None:
            self.last = max(self.last, self.fallback.at(needle))
        return self.last

    def _seek(self, t: float) -> None:
        """Start the fallback's forward search at published time t, so an earlier match of the text can't win."""
        fb = self.fallback
        if fb is not None and fb.times:
            fb.cursor = max(fb.cursor, fb.offsets[min(bisect_left(fb.times, t), len(fb.offsets) - 1)])
