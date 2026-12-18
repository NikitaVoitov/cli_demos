"""Claude Code adapter.

Claude Code writes one JSONL log per session: ~/.claude/projects/<workspace path, non-alphanumerics as "-">/<id>.jsonl.
Each line is one entry. An assistant turn is split into one entry per content block (text, tool_use, thinking), and
each tool_use's result comes back in a later `user` entry as a tool_result block with the same id. Result text is
complete even where the TUI collapsed it. A command the person ran in shell mode (`!`) is two plain user entries:
`<bash-input>` and then `<bash-stdout>` / `<bash-stderr>` (HTML-escaped; seen in a real take).

The shapes below were checked against real takes; the one marked UNVERIFIED was not seen yet.
"""

import html
import json
import re
from datetime import datetime
from pathlib import Path

from . import Event

# How the TUI shows the client is working (for the capture driver). Seen in a real session: the footer reads
# "bypass permissions on (shift+tab to cycle)" and adds " · esc to interrupt" only while a turn runs. The launch beat's
# `waitFor` is that footer text (scenario.yaml); "? for shortcuts" never appears in bypass mode.
TURN_STARTED = "esc to interrupt"
SCREEN_CLOCK = False   # times come from the log instead (LOG_CLOCK)
# Claude Code folds a run of tool calls into "Ran N shell commands", so most entries' text is never on screen to be
# found. Every log entry has a timestamp instead: pipeline.transcript places events with it (LogClock).
LOG_CLOCK = True
# A `!` command's output goes to the agent, which answers it (seen on a real take and in isolation), so the driver
# waits for that turn to end before typing again or quitting.
SHELL_STARTS_TURN = True
# Two Ctrl+C presses 0.8 s apart did not quit (its double-press window is shorter); /exit does.
QUIT = [{"type": "/exit"}, {"sleep": 0.5}, {"key": "enter"}]

# Entries whose user text is the client's own plumbing, not something the person typed.
_PLUMBING = re.compile(r"^\s*<(?:system-reminder|command-name|command-message|command-args|local-command-\w+|"
                       r"user-prompt-submit-hook)\b")
_BASH_INPUT = re.compile(r"<bash-input>(.*?)</bash-input>", re.S)
_BASH_STDOUT = re.compile(r"<bash-stdout>(.*?)</bash-stdout>", re.S)
_BASH_STDERR = re.compile(r"<bash-stderr>(.*?)</bash-stderr>", re.S)
# A failed Bash call's result may start with this line (UNVERIFIED wording; real refusals arrived with is_error).
_EXIT = re.compile(r"^Exit code (\d+)\n?")
# The Read tool numbers every line: "N<TAB>text" in the log (2.1.349), "     N→text" on the screen.
_NUMBERED = re.compile(r"^\s*\d+[\t\u2192]")


def find_store(capture_home: Path, prompt: str) -> Path:
    """The session whose user messages contain the scenario prompt; newest wins."""
    logs = sorted((capture_home / ".claude/projects").glob("*/*.jsonl"), key=lambda p: p.stat().st_mtime, reverse=True)
    # Claude Code writes raw UTF-8 (a real log has "…", never "\u2026"), so don't escape non-ASCII; quotes and newlines
    # are still JSON-escaped inside the log's strings.
    needle = json.dumps(prompt[:80], ensure_ascii=False)[1:-1]
    for log in logs:
        if needle in log.read_text(errors="replace"):
            return log
    raise FileNotFoundError(f"no Claude Code session in {capture_home} contains the prompt")


def _epoch(entry: dict) -> float:
    """The entry's ISO timestamp (UTC, 'Z') as epoch seconds; 0 when it has none."""
    stamp = entry.get("timestamp")
    return datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp() if stamp else 0.0


def _text(content) -> str:
    """Joined text of a message's content: a string, or a list of blocks."""
    if isinstance(content, str):
        return content
    return "\n".join(p.get("text", "") for p in content if isinstance(p, dict) and p.get("type") == "text")


def _result(content) -> str:
    """A tool_result's content is a string or a list of text blocks."""
    return _text(content) if content is not None else ""


def load_session(store: Path) -> list[Event]:
    events: list[Event] = []
    calls: dict[str, Event] = {}
    shell_mode: Event | None = None   # a `!` command waiting for its output
    for line in store.read_text().splitlines():
        if not line.strip():
            continue
        entry = json.loads(line)
        kind = entry.get("type")
        if kind not in ("user", "assistant") or entry.get("isSidechain") or entry.get("isMeta"):
            continue
        content = (entry.get("message") or {}).get("content")
        if kind == "assistant":
            for part in content if isinstance(content, list) else []:
                if part.get("type") == "text" and part.get("text", "").strip():
                    events.append(Event("agent", text=part["text"].strip(), ts=_epoch(entry)))
                elif part.get("type") == "tool_use":
                    call = Event("call", tool=part.get("name", ""), args=part.get("input") or {}, ts=_epoch(entry))
                    calls[part["id"]] = call
                    events.append(call)
            continue
        # user entries: a typed prompt, a shell-mode command, or tool results
        if isinstance(content, list):
            for part in content:
                if part.get("type") == "tool_result":
                    call = calls.get(part.get("tool_use_id"))
                    if call is not None:
                        call.result = _result(part.get("content"))
                        if part.get("is_error"):
                            call.args = {**call.args, "__error": True}
            text = _text([p for p in content if p.get("type") == "text"])
        else:
            text = content or ""
        if not text.strip():
            continue
        shell_in = _BASH_INPUT.search(text)
        if shell_in:
            shell_mode = Event("call", tool="Bash", args={"command": shell_in.group(1).strip()}, by_user=True,
                               ts=_epoch(entry))
            events.append(shell_mode)
            continue
        if shell_mode is not None and (_BASH_STDOUT.search(text) or _BASH_STDERR.search(text)):
            out, err = _BASH_STDOUT.search(text), _BASH_STDERR.search(text)
            parts = (m.group(1).strip() for m in (out, err) if m and m.group(1).strip())
            shell_mode.result = html.unescape("\n".join(parts))
            shell_mode = None
            continue
        if _PLUMBING.match(text):
            continue
        events.append(Event("user", text=text.strip(), ts=_epoch(entry)))
    return events


def gate_seen(store: Path, evidence: str) -> bool:
    """Whether `evidence` appears in a tool result in the log. Claude Code folds tool output on screen, so the
    capture's `require: gate` check reads the log; prompt and instruction text can't match, only results."""
    if not evidence:
        return True
    for line in store.read_text(errors="replace").splitlines():
        entry = json.loads(line) if line.strip() else {}
        content = (entry.get("message") or {}).get("content")
        if entry.get("type") == "user" and isinstance(content, list):
            if any(p.get("type") == "tool_result" and evidence in _result(p.get("content")) for p in content):
                return True
    return False


def normalize_call(call: Event) -> tuple[str, dict]:
    """Map a Claude Code tool call to a neutral action: shell, mcp, read, skill, write, or plumbing."""
    if call.tool == "Bash":
        output = shell_output(call.result, bool(call.args.get("__error")))
        return "shell", {"command": call.args.get("command", ""), "output": output}
    if call.tool.startswith("mcp__"):
        _, server, tool = (call.tool.split("__", 2) + ["", ""])[:3]
        return "mcp", {"server": server, "tool": tool, "args": call.args, "output": call.result}
    if call.tool == "Read":
        return "read", {"path": call.args.get("file_path", ""), "output": strip_line_numbers(call.result)}
    if call.tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        return "write", {"path": call.args.get("file_path") or call.args.get("notebook_path", "")}
    if call.tool == "Skill":
        return "skill", {"name": call.args.get("skill") or call.args.get("command", "")}
    return "plumbing", {}


def strip_line_numbers(text: str) -> str:
    """Drop the Read tool's line-number prefix, so a file reads as the file (and front matter starts a line).
    Only when every non-empty line has one: a file that merely contains a number and a tab is left alone."""
    lines = text.split("\n")
    if not text or not all(_NUMBERED.match(line) for line in lines if line.strip()):
        return text
    return "\n".join(_NUMBERED.sub("", line, count=1) for line in lines)


def shell_output(result: str, is_error: bool = False) -> dict:
    """A failed command's text starts 'Exit code N'; a successful one has no status line."""
    code = _EXIT.match(result)
    if code:
        return {"exit": int(code.group(1)), "text": result[code.end():].strip()}
    return {"exit": 1 if is_error else 0, "text": result.strip()}


def mcp_label(server: str, tool: str) -> str:
    """The text the capture-time clocks search for to place an MCP call. Part of the adapter interface; Claude Code's
    LogClock places a call by its log timestamp and only searches for this text when an entry has none."""
    return tool
