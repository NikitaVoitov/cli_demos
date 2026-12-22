#!/usr/bin/env python3
"""Seed SO-12's fraud account-takeover story (the Fraud MCP workshop data) into the MDL stack.

    python3 scripts/seed_fraud_ato.py setup        # create the four indexes and the HEC token through ACS (once)
    python3 scripts/seed_fraud_ato.py seed         # shift the story to end yesterday and send it over HEC
    python3 scripts/seed_fraud_ato.py check        # print counts; "story present" when complete and recent
    python3 scripts/seed_fraud_ato.py alert-day    # the day the KPI alert fired, for recording.vars
    python3 scripts/seed_fraud_ato.py dry-run      # print the shifted dates and counts; send nothing

The data is scenarios/so-12-fraud-ato-investigation/fixtures/data (see build_data.py there). Its workshop dates run
from 2026-01-01 to 2026-03-31; `seed` moves every timestamp, and the KPI's `date` field, by whole days so that
2026-03-31 becomes yesterday (UTC). The alert day is three days before that, the first day the AI Toolkit's DensityFunction flags the rate
(the workshop's own alert came on 2026-03-26, two days earlier, which the data doesn't flag).

Indexes fraud_kpi, fraud_ops, fraud_sec and fraud_net keep 120 days. The REST user cannot delete events, so a second
`seed` would add a second, shifted copy: it refuses when any of the indexes holds events. Seed once, then record
within about three days, while the spike is still the last days of the KPI (`check` says when it is too old).

Reads the `mdl` stack profile (python3 scripts/stack_profile.py init mdl) for the REST host, token, and stack name;
ACS (admin.splunk.com) accepts the same token. HEC goes to SPLUNK_HEC_URL_MDL, or https://http-inputs-<web host>,
with SPLUNK_HEC_TOKEN_FRAUD_MDL, which `setup` writes to .env. Prints no values.
"""

import argparse
import datetime as dt
import gzip
import json
import re
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "scenarios/so-12-fraud-ato-investigation/fixtures/data"
PROFILE = ROOT / ".captures/ce01/stacks/mdl"
HEC_KEY = "SPLUNK_HEC_TOKEN_FRAUD_MDL"
HEC_NAME = "demo_fraud_ato_mdl"
RETENTION_DAYS = 120
WORKSHOP_END = dt.date(2026, 3, 31)
ALERT_OFFSET = 3  # the first outlier day; the agent can then confirm the alert instead of finding it early
TIME_FORMAT = "%Y-%m-%d %H:%M:%S %z"
CTX = ssl._create_unverified_context()

# file -> (index, sourcetype, expected events)
FILES = {
    "suspicious_disbursement_activity_rate_v1": ("fraud_kpi", "fraud:kpi:disbursement_rate", 360),
    "fraud_account_entities_v1": ("fraud_ops", "fraud:entity", 36),
    "fraud_disbursement_events_v1": ("fraud_ops", "fraud:disbursement", 738),
    "fraud_session_events_v1": ("fraud_ops", "fraud:session", 2545),
    "fraud_auth_events_v1": ("fraud_sec", "fraud:auth", 851),
    "fraud_duo_events_v1": ("fraud_sec", "fraud:cisco:duo", 738),
    "fraud_ise_events_v1": ("fraud_sec", "fraud:cisco:ise", 738),
    "fraud_network_access_v1": ("fraud_net", "fraud:cisco:network:access", 738),
}
INDEXES = sorted({index for index, _, _ in FILES.values()})


def dotenv() -> dict[str, str]:
    env = {}
    for line in (ROOT / ".env").read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def profile() -> tuple[str, str, str, str]:
    if not (PROFILE / "splunkctl.yaml").exists():
        raise SystemExit("no mdl profile; run: python3 scripts/stack_profile.py init mdl")
    values = dict(re.findall(r"^(host|token):\s*(\S+)", (PROFILE / "splunkctl.yaml").read_text(), re.M))
    web = (PROFILE / "secrets/web_base").read_text().strip().rstrip("/")
    return values["host"].rstrip("/"), values["token"], (PROFILE / "stack_id").read_text().strip(), web


def request(url: str, token: str, body: bytes | None = None, method: str | None = None,
            headers: dict | None = None, scheme: str = "Bearer", timeout: int = 120) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=body, method=method,
                                 headers={"Authorization": f"{scheme} {token}", **(headers or {})})
    try:
        with urllib.request.urlopen(req, context=CTX, timeout=timeout) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()


def search(spl: str) -> list[dict]:
    host, token, _, _ = profile()
    body = urllib.parse.urlencode({"search": spl, "output_mode": "json", "exec_mode": "oneshot", "count": 0}).encode()
    for attempt in range(3):
        status, raw = request(f"{host}/services/search/jobs", token, body)
        if status == 200:
            return json.loads(raw).get("results", [])
        time.sleep(5 * (attempt + 1))
    raise SystemExit(f"search failed: HTTP {status} {raw.decode()[:300]}")


def counts() -> dict[tuple[str, str], int]:
    rows = search(f"| tstats count WHERE ({' OR '.join(f'index={i}' for i in INDEXES)}) earliest=0 latest=+1d "
                  "BY index sourcetype")
    return {(r["index"], r["sourcetype"]): int(r["count"]) for r in rows}


def setup() -> None:
    _, token, stack, _ = profile()
    acs = f"https://admin.splunk.com/{stack}/adminconfig/v2"
    json_headers = {"Content-Type": "application/json"}
    for index in INDEXES:
        status, raw = request(f"{acs}/indexes/{index}", token)
        if status == 200:
            print(f"index {index} exists")
            continue
        body = json.dumps({"name": index, "datatype": "event", "searchableDays": RETENTION_DAYS}).encode()
        status, raw = request(f"{acs}/indexes", token, body, headers=json_headers)
        if status not in (200, 201, 202):
            raise SystemExit(f"ACS refused index {index}: HTTP {status} {raw.decode()[:300]}")
        print(f"index {index} requested ({RETENTION_DAYS} days)")
    status, raw = request(f"{acs}/inputs/http-event-collectors/{HEC_NAME}", token)
    if status == 200:
        print(f"HEC token {HEC_NAME} exists")
    else:
        # ACS checks allowedIndexes against live indexes, and new indexes take a minute or two to appear.
        body = json.dumps({"name": HEC_NAME, "defaultIndex": "fraud_ops", "allowedIndexes": INDEXES}).encode()
        status, raw = request(f"{acs}/inputs/http-event-collectors", token, body, headers=json_headers)
        if status not in (200, 201, 202):
            raise SystemExit(f"ACS refused HEC token {HEC_NAME}: HTTP {status} {raw.decode()[:300]}; "
                             "if an index is 'not valid', wait for the indexes and rerun setup")
        print(f"HEC token {HEC_NAME} created; ACS deploys it in a few minutes")
        status, raw = request(f"{acs}/inputs/http-event-collectors/{HEC_NAME}", token)
    if dotenv().get(HEC_KEY):
        return
    value = json.loads(raw).get("http-event-collector", {}).get("token") if status == 200 else None
    if not value:
        raise SystemExit(f"could not read the value of {HEC_NAME}; copy it into .env as {HEC_KEY}")
    env_file = ROOT / ".env"
    text = env_file.read_text()
    env_file.write_text(text + ("" if text.endswith("\n") else "\n") + f"{HEC_KEY}={value}\n")
    print(f"its value is in .env as {HEC_KEY}")


def anchor(now: dt.datetime | None = None) -> dt.date:
    # The last events fall at 22:08 -0400, 02:08 UTC the next day; three hours of margin keeps them in the past.
    now = now or dt.datetime.now(dt.timezone.utc)
    return (now - dt.timedelta(hours=3)).date() - dt.timedelta(days=1)


def shifted_rows(days: int):
    delta = dt.timedelta(days=days)
    for name, (index, sourcetype, expected) in FILES.items():
        with gzip.open(DATA / f"{name}.ndjson.gz", "rt") as fh:
            rows = [json.loads(line) for line in fh if line.strip()]
        if len(rows) != expected:
            raise SystemExit(f"{name}: {len(rows)} rows, expected {expected}")
        for row in rows:
            when = dt.datetime.strptime(row["time"], TIME_FORMAT) + delta
            row["time"] = when.strftime(TIME_FORMAT)
            if "date" in row:
                row["date"] = (dt.date.fromisoformat(row["date"]) + delta).isoformat()
            yield {"time": when.timestamp(), "index": index, "sourcetype": sourcetype, "source": f"{name}.ndjson",
                   "host": "fraud-workshop", "event": row}


def send(events: list[dict]) -> None:
    env = dotenv()
    token = env.get(HEC_KEY) or sys.exit(f"{HEC_KEY} missing from .env; run setup first")
    _, _, _, web = profile()
    url = (env.get("SPLUNK_HEC_URL_MDL") or f"https://http-inputs-{urllib.parse.urlparse(web).netloc}").rstrip("/")
    for start in range(0, len(events), 500):
        body = "".join(json.dumps(e) + "\n" for e in events[start:start + 500]).encode()
        for attempt in range(5):
            status, raw = request(f"{url}/services/collector/event", token, body, scheme="Splunk", timeout=60)
            if status == 200:
                break
            # The Splunk Cloud HEC gateway sometimes answers 5xx under load; the batch was not accepted, so resend.
            if status < 500:
                raise SystemExit(f"HEC rejected the batch at event {start:,}: HTTP {status} {raw.decode()[:200]}")
            time.sleep(3 * (attempt + 1))
        else:
            raise SystemExit(f"HEC failed at event {start:,}: HTTP {status}")
    print(f"sent {len(events):,} events")


def seed(dry_run: bool) -> None:
    end = anchor()
    days = (end - WORKSHOP_END).days
    events = list(shifted_rows(days))
    print(f"story: KPI {WORKSHOP_END - dt.timedelta(days=89) + dt.timedelta(days=days)} to {end}; "
          f"alert day {end - dt.timedelta(days=ALERT_OFFSET)}; {len(events):,} events")
    if dry_run:
        return
    existing = counts()
    if existing:
        raise SystemExit(f"the fraud indexes already hold {sum(existing.values()):,} events; a second seed would "
                         "add a shifted copy")
    send(events)


def kpi_end() -> dt.date | None:
    rows = search("search index=fraud_kpi sourcetype=fraud:kpi:disbursement_rate earliest=0 latest=+1d "
                  "| stats max(date) AS last")
    return dt.date.fromisoformat(rows[0]["last"]) if rows and rows[0].get("last") else None


def check() -> int:
    found = counts()
    ok = True
    for name, (index, sourcetype, expected) in FILES.items():
        got = found.get((index, sourcetype), 0)
        ok &= got == expected
        print(f"{'ok     ' if got == expected else 'MISSING'} {index:10} {sourcetype:28} {got:>5} / {expected}")
    end = kpi_end()
    if not end:
        print("no KPI rows")
        return 1
    age = (anchor() - end).days
    rows = search(f"search index=fraud_kpi sourcetype=fraud:kpi:disbursement_rate date>=\"{end - dt.timedelta(days=3)}\" "
                  "earliest=0 latest=+1d | stats sum(risk_linked_disbursement_events) AS s "
                  "sum(total_disbursement_events) AS t | eval rate=round(s/t, 4)")
    rate = float(rows[0]["rate"]) if rows else 0.0
    print(f"KPI ends {end} ({age} days before the current anchor); last four days' rate {rate:.2%}")
    if age > 3:
        print("too old: the spike is no longer the last days of the KPI")
        ok = False
    if ok and rate > 0.04:
        print("story present")
        return 0
    return 1


def alert_day() -> int:
    end = kpi_end() or sys.exit("no KPI rows; seed first")
    day = end - dt.timedelta(days=ALERT_OFFSET)
    print(f"{day:%B} {day.day}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=["setup", "seed", "check", "alert-day", "dry-run"])
    args = parser.parse_args()
    if args.command == "setup":
        setup()
    elif args.command in ("seed", "dry-run"):
        seed(args.command == "dry-run")
    elif args.command == "check":
        return check()
    elif args.command == "alert-day":
        return alert_day()
    return 0


if __name__ == "__main__":
    sys.exit(main())
