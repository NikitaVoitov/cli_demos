"""Same-length replacements for stack hostnames, instance IDs, home paths, private IPs, and Jira identities (§6.3).

Replacements keep the original length so TUI boxes and columns in a cast stay aligned.
"""

import json
import re
from pathlib import Path
from urllib.parse import urlparse

STACKS = Path(__file__).resolve().parent.parent / ".captures/ce01/stacks"
DOTENV = Path(__file__).resolve().parent.parent / ".env"


def _github_owner() -> str:
    """The demo repo's owner (DAC_DEMO_REPO=<owner>/<repo> in .env), a personal account name."""
    if DOTENV.exists():
        for line in DOTENV.read_text().splitlines():
            if line.startswith("DAC_DEMO_REPO="):
                return line.split("=", 1)[1].strip().strip("\"'").split("/")[0]
    return ""


def _stack_web_hosts() -> list[str]:
    """Hosts (or bare IPs) of the captured stacks' Splunk Web, which a client prints in URLs it opens."""
    hosts = []
    for base in STACKS.glob("*/secrets/web_base"):
        host = urlparse(base.read_text().strip()).hostname or ""
        if len(host) >= 5 and not host.endswith(".splunkcloud.com"):
            hosts.append(host)
    return hosts


CLAUDE_STATE = Path("/Users/Shared/splunk-demo/.claude.json")   # the capture home's Claude Code state


def _claude_identity() -> dict[str, str]:
    """The account Claude Code is signed in to in the capture home (read from its state at run time, never stored):
    email, names, organization, and the account and organization UUIDs. Short values are skipped, as they would match
    ordinary words."""
    try:
        account = json.loads(CLAUDE_STATE.read_text()).get("oauthAccount") or {}
    except (OSError, ValueError):
        return {}
    found = {}
    for key in ("emailAddress", "displayName", "fullName", "organizationName", "accountUuid", "organizationUuid"):
        value = account.get(key)
        if isinstance(value, str) and len(value) >= 5:
            found[key] = value
    return found


def _same_length(value: str, template: str) -> str:
    return (template * (len(value) // len(template) + 1))[: len(value)]


def find_replacements(text: str) -> dict[str, str]:
    reps: dict[str, str] = {}
    for host in set(re.findall(r"[a-z0-9-]+(?:\.[a-z0-9-]+)*\.splunkcloud\.com", text)):
        reps[host] = _same_length(host[: -len(".example.com")], "splunk-cloud-demo-stack-0001") + ".example.com"
    for stack in set(re.findall(r"fedsearch-demo-\d+", text)):
        reps[stack] = _same_length(stack, "acme-demo-stack1")
    # Stacks captured through a profile (scripts/stack_profile.py) record their bare name, which has no fixed pattern.
    for stack_id in STACKS.glob("*/stack_id"):
        stack = stack_id.read_text().strip()
        if len(stack) >= 5 and stack in text:
            reps[stack] = _same_length(stack, "acme-demo-stack1")
    for host in _stack_web_hosts():
        if host in text:
            reps[host] = re.sub(r"\d", "0", host) if re.fullmatch(r"[\d.]+", host) else _same_length(host, "acme-demo-web")
    for key, value in _claude_identity().items():
        if value in text:
            if key.endswith("Uuid"):
                reps[value] = re.sub(r"[0-9a-f]", "0", value)
            elif key == "emailAddress":
                reps[value] = _same_length("x" * max(len(value) - len("@example.com"), 1), "analyst") + "@example.com"
            else:
                reps[value] = _same_length(value, "Acme Demo Account")
    for inst in set(re.findall(r"\b(?:sh|idx|c0m)-?i-[0-9a-f]{8,17}\b", text)):
        prefix = inst.split("-i-")[0]
        reps[inst] = f"{prefix}-i-" + "0" * (len(inst) - len(prefix) - 3)
    # A client that truncates a long path on screen (Claude Code) draws /Users/S… for /Users/Shared; that is not a home.
    for home in set(re.findall(r"/Users/(?!Shared\b)(?!S(?:h(?:a(?:r(?:ed?)?)?)?)?\u2026)[A-Za-z0-9._-]+", text)):
        reps[home] = "/Users/" + _same_length(home[len("/Users/"):], "demo")
    for ip in set(re.findall(r"\b(?:10|172|192)\.\d{1,3}\.\d{1,3}\.\d{1,3}\b", text)):
        reps[ip] = re.sub(r"\d", "0", ip)
    for site in set(re.findall(r"[a-z0-9-]+\.atlassian\.net", text)):
        reps[site] = _same_length(site[: -len(".example.net")], "jirademosite") + ".example.net"
        # The site's bare name also appears on its own, such as the `name` in getAccessibleAtlassianResources.
        name = site.split(".")[0]
        if len(name) >= 5:
            reps[name] = _same_length(name, "jirademosite")
    for host in set(re.findall(r"[a-z0-9-]+\.app\.n8n\.cloud", text)):
        reps[host] = _same_length(host[: -len(".example.com")], "n8n-demo-instance") + ".example.com"
    owner = _github_owner()
    if len(owner) >= 3 and owner in text:
        reps[owner] = _same_length(owner, "acme-soc-engineering")
    for email in set(re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[a-z]{2,}", text)):
        # Seeded story data uses the reserved .example TLD (acme-corp.example) and must stay readable, also where
        # the terminal wraps an address mid-TLD (acme-corp.examp|le).
        if not re.search(r"@example\.(?:com|net|org)$|\.ex(?:a(?:m(?:p(?:le?)?)?)?)?$", email):
            local = max(len(email) - len("@example.com"), 1)
            reps[email] = _same_length("x" * local, "analyst") + "@example.com"
    # Microsoft Graph URLs carry the mailbox URL-encoded (users('name%40outlook.com')), and its opaque folder and
    # message IDs embed the mailbox.
    for email in set(re.findall(r"[A-Za-z0-9._+-]+%40[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[a-z]{2,}", text)):
        reps[email] = _same_length("x" * max(len(email) - len("%40example.com"), 1), "analyst") + "%40example.com"
    for graph_id in set(re.findall(r"\b(?:AQMkAD|AAkAL|AQQkAD)[A-Za-z0-9_=-]{20,}", text)):
        reps[graph_id] = graph_id[:6] + "0" * (len(graph_id) - 6)
    # Atlassian account IDs (new and legacy forms) and the site's cloudId.
    for account in set(re.findall(r"\b\d{6}:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|\b[0-9a-f]{24}\b", text)):
        reps[account] = re.sub(r"[0-9a-f]", "0", account)
    for cloud in set(re.findall(r"cloudId\W{1,6}([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})", text)):
        reps[cloud] = re.sub(r"[0-9a-f]", "0", cloud)
    # Atlassian user names; Microsoft Graph uses displayName for mail folders too, which must stay readable.
    names = re.findall(r'(?:\\?"displayName\\?": \\?")([^\\"]+)(?:\\?")', text) if "accountId" in text else []
    for name in set(names):
        if name not in {"Analyst", "admin"}:
            reps[name] = _same_length(name, "Analyst")
    return reps


def apply(text: str, reps: dict[str, str]) -> str:
    # Longest first, so a hostname is replaced before the stack name inside it.
    for old in sorted(reps, key=len, reverse=True):
        text = text.replace(old, reps[old])
    return text


LEFTOVER = re.compile(r"splunkcloud\.com|fedsearch|/Users/(?!Shared|demo|S(?:h(?:a(?:r(?:ed?)?)?)?)?\u2026)\w+|\b(?:sh|idx)-i-[1-9a-f]"
                      r"|\.atlassian\.net|(?:@|%40)(?:gmail|splunk|cisco|outlook)\.com|\.n8n\.cloud")


def leftovers(text: str) -> list[str]:
    found = set(LEFTOVER.findall(text))
    owner = _github_owner()
    if len(owner) >= 3 and owner in text:
        found.add(owner)
    found.update(host for host in _stack_web_hosts() if host in text)
    found.update(value for value in _claude_identity().values() if value in text)
    return sorted(found)
