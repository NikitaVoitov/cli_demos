# Stack side of SO-12: what must exist before recording

SO-12 runs on the MDL stack (the `mdl` capture profile, Splunk Cloud 10.8). It needs the Splunk AI Toolkit, Python
for Scientific Computing, and the Splunk MCP Server app, all already installed there. No values belong in this file.

## 1. Data

`fixtures/data/*.ndjson.gz` is the Fraud MCP workshop's v1 dataset (eight files, 6,744 events), rebuilt with
`fixtures/build_data.py "<workshop>/AI Generated Datasets"` if the workshop changes. It drops `risk_role` from the
account entities, because that field names the culprit accounts, and moves two address ranges the cast sanitizer would
zero out (customer homes to 100.64.x.x, the Toronto proxy pool to 198.18.0.6x).

The workshop's props app (`fraud_workshop_cloud_app`) isn't needed: HEC sends each event with its time, and JSON fields
extract at search time by default.

## 2. Indexes and HEC token

`python3 scripts/seed_fraud_ato.py setup` creates, through ACS (the REST token works as the ACS token):

- indexes `fraud_kpi`, `fraud_ops`, `fraud_sec`, `fraud_net`, 120 days searchable;
- HEC token `demo_fraud_ato_mdl`, default index `fraud_ops`, allowed only those four. Its value goes into `.env` as
  `SPLUNK_HEC_TOKEN_FRAUD_MDL`.

New indexes take a minute or two to appear, and ACS refuses the token until they do; rerun `setup`, which skips what
exists. The token answered HEC within a minute.

## 3. Seed

1. `python3 scripts/seed_fraud_ato.py dry-run` prints the shifted dates.
2. `python3 scripts/seed_fraud_ato.py seed` moves the story so its last day is yesterday (UTC) and sends it. It refuses
   if the indexes hold any events: the REST user can't delete, and a second seed would add a shifted copy.
3. `python3 scripts/seed_fraud_ato.py check` prints the counts per sourcetype and `story present` (about a minute after
   the send).

Seed once and record within about three days: `check` fails once the KPI's last day is more than three days old,
because the prompts say "the last 90 days" and "the last 10 days". To start over after that, use new index names.

Checked on the seeded data: DensityFunction with `dist=norm` flags exactly the last four days, every run (4.3% to 5.5%
against a baseline near 1.9%). With default settings it picks the distribution itself, and some runs flag none.
By channel, web_portal rises from about 3.4% to 8.1% while call_center stays near 1.2%.

## 4. Between takes

The fixture refuses to record over a dashboard from an earlier take. Remove it with
`python3 scripts/with_stack.py mdl splunkctl --insecure --yes dashboard remove demo_fraud_investigation --app search`.

## 5. Claude Code

`claude setup-token`, signed in with the account that has the Claude subscription, prints a long-lived token. Put it in
`.env` as `CLAUDE_CODE_OAUTH_TOKEN`; the capture home's launcher reads it, so no login happens in the capture home.
