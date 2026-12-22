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
assert names == ["skill", "shell", "shell", "mcp", "write", "read", "read", "read", "plumbing", "shell"], names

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

# Numbered Read results (a tab in the log, an arrow on screen) come back as the file, so the front matter is found.
from pipeline.transcript import _skill_name  # noqa: E402

for action, name in ((actions[6][2], "real-a"), (actions[7][2], "real-b")):
    assert action["output"].startswith("---\nname: real-"), action["output"]
    assert _skill_name(action["path"], action["output"]) == name, action
assert cc.strip_line_numbers("1\ta\n2\tb\n3\t") == "a\nb\n"
assert cc.strip_line_numbers("12\tnot numbered output\nplain") == "12\tnot numbered output\nplain"   # not every line
assert cc.strip_line_numbers("") == ""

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

# find_store matches a prompt with non-ASCII characters, quotes, and a newline against the raw UTF-8 log.
with tempfile.TemporaryDirectory() as tmp:
    home = Path(tmp)
    logdir = home / ".claude/projects/-w"
    logdir.mkdir(parents=True)
    prompt = 'Révise la recherche « errors » — "vite"\nmaintenant'
    (logdir / "other.jsonl").write_text(json.dumps({"type": "user", "message": {"content": "something else"}}) + "\n")
    (logdir / "mine.jsonl").write_text(json.dumps({"type": "user", "message": {"content": prompt}}, ensure_ascii=False) + "\n")
    assert cc.find_store(home, prompt).name == "mine.jsonl"

# Commands typed after a `leave` beat are not in the log. They are found on the cast, searching forward from the last
# logged event, so their times differ instead of all taking the last event's time.
from pipeline.transcript import CastClock, build_entries  # noqa: E402

with tempfile.TemporaryDirectory() as tmp:
    take = Path(tmp)
    (take / "clock.json").write_text(json.dumps({"t0": 1000.0}))
    (take / "retime.json").write_text(json.dumps([[0, 0], [10, 10], [20, 20], [30, 30]]))
    cast = take / "session.cast"
    cast.write_text("\n".join([json.dumps({"version": 2, "width": 80, "height": 24})] + [json.dumps(row) for row in (
        [1.0, "o", "$ splunkctl early\r\n"],       # the same text earlier on the screen must not win
        [9.0, "o", "agent: done\r\n"],
        [12.0, "o", "$ splunkctl early\r\n"],      # the leave command, typed after the client quit
        [25.0, "o", "$ splunkctl second\r\n"])]) + "\n")
    scenario = {"recording": {"beats": [{"leave": True}, {"run": "splunkctl early"}, {"run": "splunkctl second"}]}}
    entries = build_entries([Event("agent", text="done", ts=1011.0)], cc, scenario, LogClock(take, CastClock(cast)))
    times = [e["t"] for e in entries]
    assert times == [10.0, 12.0, 25.0], times
    assert len(set(times)) > 1, "post-leave commands all took the last event's time"

# The signed-in account never reaches a published file: its values are read from the capture home's state and replaced.
from pipeline import sanitize  # noqa: E402

with tempfile.TemporaryDirectory() as tmp:
    state = Path(tmp) / ".claude.json"
    state.write_text(json.dumps({"oauthAccount": {
        "emailAddress": "pat.example@corp.test", "displayName": "Patricia", "fullName": "Patricia Example",
        "organizationName": "Corp Test Org", "accountUuid": "0a1b2c3d-1111-2222-3333-444455556666",
        "organizationUuid": "9f8e7d6c-aaaa-bbbb-cccc-ddddeeeeffff"}}))
    original = sanitize.CLAUDE_STATE
    sanitize.CLAUDE_STATE = state
    try:
        screen = "Patricia Example · Corp Test Org · pat.example@corp.test · 0a1b2c3d-1111-2222-3333-444455556666"
        assert len(sanitize.leftovers(screen)) == 5, sanitize.leftovers(screen)
        clean = sanitize.apply(screen, sanitize.find_replacements(screen))
        assert len(clean) == len(screen) and not sanitize.leftovers(clean), clean
        assert "Patricia" not in clean and "Corp Test" not in clean and "corp.test" not in clean, clean
    finally:
        sanitize.CLAUDE_STATE = original
assert sanitize.find_replacements("Claude Enterprise") == {}   # the plan name is not an identity

# After a `leave` beat the client has quit: Claude Code's /exit must not be typed into the shell, while Cursor and
# Copilot keep the Ctrl+C presses they always sent. While the client runs, `exit` quits it as before.
from pipeline.capture import beat_commands  # noqa: E402
from pipeline.clients import copilot_cli, cursor_cli  # noqa: E402

typed = lambda cmds: [c.get("type") for c in cmds if "type" in c]
assert "/exit" in typed(beat_commands({"exit": True}, "", cc, True))
assert "/exit" not in typed(beat_commands({"exit": True}, "", cc, False)), "/exit typed into the shell after leave"
for other in (cursor_cli, copilot_cli):
    assert beat_commands({"exit": True}, "", other, False) == beat_commands({"exit": True}, "", other, True)
    assert {"key": "ctrl-c"} in beat_commands({"exit": True}, "", other, False)
print("claude_code adapter: ok")
