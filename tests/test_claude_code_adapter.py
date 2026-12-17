"""Checks the Claude Code adapter against a trimmed session log.  python3 tests/test_claude_code_adapter.py"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pipeline.clients import claude_code as cc  # noqa: E402

events = cc.load_session(ROOT / "tests/fixtures/claude_code_session.jsonl")
kinds = [e.kind for e in events]
assert kinds[:2] == ["user", "agent"], kinds
assert events[0].text.startswith("Fix the broken saved search"), events[0]
assert all("subagent" not in e.text and "system-reminder" not in e.text for e in events), "plumbing leaked"
assert events[-1].kind == "agent" and events[-1].text == "Done."

actions = [(e.tool, *cc.normalize_call(e)) for e in events if e.kind == "call"]
names = [a[1] for a in actions]
assert names == ["skill", "shell", "shell", "mcp", "write", "read", "plumbing", "shell"], names

skill = actions[0][2]
assert skill == {"name": "splunkctl"}, skill

listing = actions[1][2]["output"]
assert listing == {"exit": 0, "text": "demo_checkout_errors\ndemo_other"}, listing

refused = actions[2][2]["output"]
assert refused["exit"] == 1 and "CONFIRMATION_REQUIRED" in refused["text"] and not refused["text"].startswith("Exit"), refused

mcp = actions[3][2]
assert (mcp["server"], mcp["tool"]) == ("splunk", "splunk_run_query"), mcp
assert mcp["args"] == {"query": "index=main | head 1"} and '"results"' in mcp["output"], mcp

assert actions[4][2] == {"path": "/h/payments/fix.spl"}
assert actions[5][2]["path"].endswith("SKILL.md") and "splunkctl" in actions[5][2]["output"]

by_user = [e for e in events if e.kind == "call" and e.by_user]
assert len(by_user) == 1 and by_user[0].args["command"] == "splunkctl saved-search list", by_user
assert by_user[0].result == "demo_checkout_errors <nil>", by_user[0].result

assert cc.shell_output("plain failure", is_error=True) == {"exit": 1, "text": "plain failure"}
# The gate check reads tool results only, never the prompt or the agent's own words.
fixture = ROOT / "tests/fixtures/claude_code_session.jsonl"
assert cc.gate_seen(fixture, "CONFIRMATION_REQUIRED") and cc.gate_seen(fixture, "")
assert not cc.gate_seen(fixture, "Fix the broken saved search") and not cc.gate_seen(fixture, "I'll load the skill")
assert cc.SHELL_STARTS_TURN

# Log timestamps: an entry's time becomes a raw cast time (minus t0), then a published time through the retime points.
import json
import tempfile
from datetime import datetime, timezone

from pipeline.clients import Event  # noqa: E402
from pipeline.transcript import LogClock  # noqa: E402

stamp = cc._epoch({"timestamp": "2026-12-15T21:59:03.247Z"})
assert abs(stamp - datetime(2026, 12, 15, 21, 59, 3, 247000, tzinfo=timezone.utc).timestamp()) < 1e-6
assert cc._epoch({}) == 0.0 and cc.LOG_CLOCK
with tempfile.TemporaryDirectory() as tmp:
    take = Path(tmp)
    (take / "clock.json").write_text(json.dumps({"t0": 1000.0}))
    # Published time of the last point at or before the raw time; the 10 s wait between raw 10 and 20 was cut to 0.
    (take / "retime.json").write_text(json.dumps([[0, 0], [10, 5], [20, 5], [30, 15]]))
    clock = LogClock(take)
    got = []
    for ts in (1005.0, 1021.0, 1015.0, 0.0):   # raw 5, raw 21, then an earlier time and an event with no time
        clock.use(Event("agent", ts=ts))
        got.append(clock.at("ignored"))
    assert got == [0.0, 5.0, 5.0, 5.0], got   # never runs backwards; no time keeps the last
print("claude_code adapter: ok")
