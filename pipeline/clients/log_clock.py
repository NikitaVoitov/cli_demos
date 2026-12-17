"""Times transcript entries from a client log's own timestamps (Claude Code), through pipeline.post's retime points."""

import json
from bisect import bisect_right
from pathlib import Path

from . import Event


class LogClock:
    """Places each event by the timestamp the client's own log gave it, for clients whose TUI folds tool calls away.

    A log time becomes a raw cast time (minus the take's start, clock.json t0), then a published time through the
    points pipeline.post saved (retime.json). Times never run backwards."""

    def __init__(self, take: Path):
        for name in ("clock.json", "retime.json"):
            if not (take / name).exists():
                raise SystemExit(f"{take / name} is missing: record the take and run pipeline.post on it first")
        self.t0 = json.loads((take / "clock.json").read_text())["t0"]
        self.points = json.loads((take / "retime.json").read_text())
        self.raw = [p[0] for p in self.points]
        self.last = 0.0
        self.event = None

    def use(self, event: Event) -> None:
        self.event = event

    def at(self, needle: str) -> float:
        if self.event is not None and self.event.ts:
            i = bisect_right(self.raw, self.event.ts - self.t0) - 1
            self.last = max(self.last, round(self.points[max(i, 0)][1], 1))
        return self.last
