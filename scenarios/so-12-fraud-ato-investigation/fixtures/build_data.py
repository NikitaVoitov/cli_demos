#!/usr/bin/env python3
"""Build this demo's seed data from the Fraud MCP workshop datasets (v1, eight NDJSON files).

    python3 scenarios/so-12-fraud-ato-investigation/fixtures/build_data.py "<workshop>/AI Generated Datasets"

Writes fixtures/data/<name>.ndjson.gz, unchanged except for three things:

- `risk_role` is dropped from the account entities. It names the culprit accounts, so an agent that read it would
  rank them from a label instead of from evidence.
- Customer home addresses 10.42.N.M become 100.64.N.M, and the Toronto proxy pool 192.0.2.6x becomes 198.18.0.6x.
  pipeline/sanitize.py zeroes every 10.*, 172.* and 192.* address on screen, which would hide the evidence.
- Nothing else: times stay as in the workshop (2026-01-01 to 2026-03-31, -0400); scripts/seed_fraud_ato.py shifts
  them to the seeding day.
"""

import gzip
import json
import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent / "data"
FILES = [
    "suspicious_disbursement_activity_rate_v1",
    "fraud_account_entities_v1",
    "fraud_disbursement_events_v1",
    "fraud_session_events_v1",
    "fraud_auth_events_v1",
    "fraud_duo_events_v1",
    "fraud_ise_events_v1",
    "fraud_network_access_v1",
]


def remap(text: str) -> str:
    text = re.sub(r"\b10\.42\.(\d{1,3})\.(\d{1,3})\b", r"100.64.\1.\2", text)
    return re.sub(r"\b192\.0\.2\.(6\d)\b", r"198.18.0.\1", text)


def main() -> int:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = Path(sys.argv[1])
    OUT.mkdir(exist_ok=True)
    for name in FILES:
        rows = [json.loads(remap(line)) for line in (src / f"{name}.ndjson").read_text().splitlines() if line.strip()]
        for row in rows:
            row.pop("risk_role", None)
        body = "".join(json.dumps(row, sort_keys=True) + "\n" for row in rows)
        with gzip.GzipFile(OUT / f"{name}.ndjson.gz", "wb", mtime=0) as fh:
            fh.write(body.encode())
        print(f"{name}: {len(rows)} rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
