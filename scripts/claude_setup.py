"""The Claude Code half of the capture-home setup (called by ce01_capture.py when CAPTURE_CLIENT=claude-code).

Kept in its own file so the shared capture script carries no Claude-specific code beyond one call.
"""

import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CLAUDE = ROOT / "recorder/clients/claude-code"
# Claude Code's deny rules for the Splunk MCP write tools; the launcher reads them from ~/.config/claude-deny.
CLAUDE_DENY = ["mcp__splunk__search_create_splunk_alert", "mcp__splunk__search_record_containment_action"]


def setup(h: Path, installed_skills: Path, render, tool_path: str) -> None:
    """The Claude Code half of setup: skills, the MCP config, settings, a trusted workspace, CLAUDE.md, the launcher."""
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
    # Settings the capture pins: bypass mode (the only stop is the wrappers' CONFIRMATION_REQUIRED), the MCP write
    # tools denied, and nothing that changes the screen between takes (tips, update notices, terminal title).
    (c / "settings.json").write_text(json.dumps({
        "permissions": {"defaultMode": "bypassPermissions", "deny": CLAUDE_DENY},
        "skipDangerousModePermissionPrompt": True,
        "spinnerTipsEnabled": False,
        "autoUpdates": False,
        "includeCoAuthoredBy": False,
        "env": {"DISABLE_AUTOUPDATER": "1", "DISABLE_TELEMETRY": "1"},
    }, indent=2) + "\n")
    # ~/.claude.json is CLI-managed state (sign-in metadata, onboarding, folder trust). Without onboarding done and the
    # workspace trusted, the first prompt is a dialog. Keep what is there and set only these keys.
    state_path = h / ".claude.json"
    state = json.loads(state_path.read_text()) if state_path.exists() else {}
    workspace = str(h / "payments")
    state["hasCompletedOnboarding"] = True
    # The "make auto mode your default?" dialog shows once and swallows the first prompt; answering it sets this flag.
    state["hasSeenAutoDefaultNudge"] = True
    state.setdefault("theme", "dark")
    project = state.setdefault("projects", {}).setdefault(workspace, {})
    project.update(hasTrustDialogAccepted=True, hasCompletedProjectOnboarding=True)
    state_path.write_text(json.dumps(state, indent=2) + "\n")
    state_path.chmod(0o600)
    # Claude Code reads CLAUDE.md, not AGENTS.md; the import keeps one set of instructions (and the hints) for all clients.
    (h / "payments/CLAUDE.md").write_text("@AGENTS.md\n")
    (h / ".config/claude-deny").write_text("".join(f"{rule}\n" for rule in CLAUDE_DENY))
    real = shutil.which("claude", path=tool_path)
    if not real:
        raise SystemExit("Claude Code is not installed: https://docs.claude.com/en/docs/claude-code/setup")
    launcher = h / "bin/claude"
    launcher.write_text((CLAUDE / "claude.tmpl").read_text().replace("__CLAUDE_BIN__", real))
    launcher.chmod(0o755)
    print(f"capture home ready for Claude Code: {h}\n"
          "it signs in through the shared login keychain; check with: "
          "python3 scripts/ce01_capture.py shell, then claude -p 'say ok'")
