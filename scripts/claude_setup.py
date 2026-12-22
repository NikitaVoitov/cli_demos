"""The Claude Code half of the capture-home setup (called by ce01_capture.py when CAPTURE_CLIENT=claude-code).

Kept in its own file so the shared capture script carries no Claude-specific code beyond one call.
"""

import json
import os
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CLAUDE = ROOT / "recorder/clients/claude-code"
# The launcher runs with --permission-mode dontAsk: a tool outside this list is refused without a prompt.
CLAUDE_ALLOW = ["Bash", "Read", "Write", "Edit", "Glob", "Grep", "Skill", "TodoWrite", "mcp__splunk"]
# Denied on top of that: the Splunk MCP write tools; the AskUserQuestion form, which would otherwise answer AGENTS.md's
# "ask the user at a gate" with a modal instead of a message (the Copilot launcher does the same with --no-ask-user);
# subagents, whose steps land in a side log the transcript skips; and web tools, which have no place in these stories.
CLAUDE_DENY = ["mcp__splunk__search_create_splunk_alert", "mcp__splunk__search_record_containment_action",
               "AskUserQuestion", "Agent", "Task", "WebFetch", "WebSearch"]
# Claude Code's tool-call view: unset keeps its default, which folds a run of calls into "Ran N shell commands";
# "verbose" shows each call with its command or MCP arguments and its output (recording.viewMode in scenario.yaml).
VIEW_MODES = ("", "verbose")


def find_claude(tool_path: str) -> str:
    """The real `claude` binary: on the tool PATH (~/.local/bin, Homebrew, /usr/local/bin), else in npm's global bin."""
    searched = tool_path.split(os.pathsep)
    found = shutil.which("claude", path=tool_path)
    if not found and shutil.which("npm", path=tool_path):
        prefix = subprocess.run(["npm", "config", "get", "prefix"], capture_output=True, text=True,
                                env={**os.environ, "PATH": tool_path}).stdout.strip()
        if prefix:
            searched.append(f"{prefix}/bin")
            found = shutil.which("claude", path=f"{prefix}/bin")
    if not found:
        raise SystemExit("Claude Code is not installed in any of: " + ", ".join(searched)
                         + "\ninstall it (https://docs.claude.com/en/docs/claude-code/setup) or put its directory on the tool path"
                         + " (TOOL_PATH in scripts/ce01_capture.py), then rerun setup.")
    return found


def oauth_token() -> str:
    """CLAUDE_CODE_OAUTH_TOKEN from the repo's .env (a `claude setup-token` token), or "" to use the login keychain."""
    env = ROOT / ".env"
    for line in env.read_text().splitlines() if env.exists() else []:
        if line.startswith("CLAUDE_CODE_OAUTH_TOKEN="):
            return line.split("=", 1)[1].strip().strip("'\"")
    return ""


def setup(h: Path, installed_skills: Path, render, tool_path: str) -> None:
    """The Claude Code half of setup: skills, the MCP config, settings, a trusted workspace, CLAUDE.md, sign-in, and
    the launcher."""
    c = h / ".claude"
    skills = c / "skills"
    shutil.rmtree(skills, ignore_errors=True)
    # Same install as for Copilot: skills land where Cursor finds them; Claude Code reads ~/.claude/skills.
    shutil.copytree(installed_skills, skills)
    shutil.copytree(h / ".agents/skills", skills, dirs_exist_ok=True)
    for d in installed_skills.iterdir():
        shutil.rmtree(d)
    shutil.rmtree(h / ".agents/skills")
    render(CLAUDE / "mcp.json.tmpl", c / "mcp.json")
    view = os.environ.get("CAPTURE_CLAUDE_VIEW", "")
    if view not in VIEW_MODES:
        raise SystemExit(f"recording.viewMode must be one of {VIEW_MODES[1:]} or unset, not {view!r}")
    # Settings the capture pins: the allow and deny lists (the only stop is the wrappers' CONFIRMATION_REQUIRED), and
    # nothing that changes the screen between takes (tips, update notices, terminal title).
    settings = {
        "permissions": {"allow": CLAUDE_ALLOW, "deny": CLAUDE_DENY},
        "spinnerTipsEnabled": False,
        "autoUpdates": False,
        "includeCoAuthoredBy": False,
        "env": {"DISABLE_AUTOUPDATER": "1", "DISABLE_TELEMETRY": "1"},
    }
    if view:
        settings["viewMode"] = view
    (c / "settings.json").write_text(json.dumps(settings, indent=2) + "\n")
    # ~/.claude.json is CLI-managed state (sign-in metadata, onboarding, folder trust). Without onboarding done and the
    # workspace trusted, the first frames are the theme picker and a trust dialog. Keep what is there and set only these.
    state_path = h / ".claude.json"
    state = json.loads(state_path.read_text()) if state_path.exists() else {}
    workspace = str(h / "payments")
    state.update(hasCompletedOnboarding=True, hasAcknowledgedCostThreshold=True, autoUpdates=False)
    # The "make auto mode your default?" dialog shows once and swallows the first prompt; answering it sets this flag.
    state["hasSeenAutoDefaultNudge"] = True
    state.setdefault("theme", "dark")
    project = state.setdefault("projects", {}).setdefault(workspace, {})
    project.update(hasTrustDialogAccepted=True, hasCompletedProjectOnboarding=True, projectOnboardingSeenCount=1)
    for key, empty in (("allowedTools", []), ("mcpServers", {}), ("enabledMcpjsonServers", []), ("disabledMcpjsonServers", [])):
        project.setdefault(key, empty)
    state_path.write_text(json.dumps(state, indent=2) + "\n")
    state_path.chmod(0o600)
    # Claude Code reads CLAUDE.md, not AGENTS.md; the import keeps one set of instructions (and the hints) for all clients.
    (h / "payments/CLAUDE.md").write_text("@AGENTS.md\n")
    (h / ".config/claude-deny").unlink(missing_ok=True)   # an earlier version of the launcher read it
    token = oauth_token()
    env = h / ".config/claude-code.env"
    env.write_text(f"CLAUDE_CODE_OAUTH_TOKEN={token}\n" if token else "")
    env.chmod(0o600)
    real = find_claude(tool_path)
    launcher = h / "bin/claude"
    launcher.write_text((CLAUDE / "claude.tmpl").read_text().replace("__CLAUDE_BIN__", real))
    launcher.chmod(0o755)
    # A native install checks for itself at ~/.local/bin/claude and warns on screen when it is missing.
    native = h / ".local/bin/claude"
    native.parent.mkdir(parents=True, exist_ok=True)
    native.unlink(missing_ok=True)
    native.symlink_to(Path(real).resolve())
    print(f"capture home ready for Claude Code: {h}\n"
          + ("it signs in with CLAUDE_CODE_OAUTH_TOKEN from .env" if token
             else "no CLAUDE_CODE_OAUTH_TOKEN in .env, so it signs in through the shared login keychain")
          + "; check with: python3 scripts/ce01_capture.py shell, then claude -p 'say ok'")
