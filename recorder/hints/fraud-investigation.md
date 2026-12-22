## Fraud investigation data

The fraud team's data is in four indexes. Every event is JSON, so fields extract at search time. Flags are the strings `true` and `false`. The fields, so no search is needed to discover them:

- `fraud_kpi`, sourcetype `fraud:kpi:disbursement_rate`: one row per day and channel. `date` (YYYY-MM-DD), `channel` (web_portal, mobile_app, call_center, partner_services), `risk_linked_disbursement_events`, `total_disbursement_events`, `suspicious_disbursement_activity_rate`, `high_conf_signal_count`, `recent_payout_change_count`.
- `fraud_ops`, sourcetype `fraud:disbursement`: `account_id`, `amount`, `channel`, `ip_address`, `session_id`, `cluster_id`, `servicing_user_id`, `payout_change_within_24h`, `risk_severity` (high, medium, low).
- `fraud_ops`, sourcetype `fraud:session`: `session_id`, `account_id`, `page_name`, `is_direct_to_sensitive_workflow`, `language`, `user_agent`.
- `fraud_ops`, sourcetype `fraud:entity`: one row per entity, by `entity_type` (customer_account, servicing_user, network_cluster). Accounts carry `baseline_ip`, `baseline_language`, `home_city`; clusters carry `cluster_id`, `city`, `asn`.
- `fraud_sec`, sourcetype `fraud:auth`: logins. `account_id`, `session_id`, `ip_address`, `geo_city`, `geo_country`, `is_new_ip_for_user`, `is_new_user_agent_for_user`, `language_mismatch_flag`, `geo_velocity_flag`, `shared_infrastructure_flag`, `risk_score`.
- `fraud_sec`, sourcetype `fraud:cisco:duo`: MFA. `account_id`, `session_id`, `push_attempts`, `reason` (normal_step_up, abnormal_approval_timing).
- `fraud_sec`, sourcetype `fraud:cisco:ise`: device posture. `account_id`, `session_id`, `device_posture` (trusted, unknown), `trust_score`.
- `fraud_net`, sourcetype `fraud:cisco:network:access`: `account_id`, `session_id`, `src_ip`, `src_city`, `asn`, `cluster_id`.

`session_id` and `account_id` join the indexes.

Run every search with the Splunk MCP `splunk_run_query` tool. `splunkctl search` asks for confirmation on every search, and the only approval in this investigation is the dashboard deploy. Use the AI Toolkit's `fit` without `into`, so no model is saved.

The gateway in front of Splunk MCP rejects `eval` assignments written without spaces around the equals sign (`eval rate=round(a/b,2)` returns 406 Not Acceptable) and accepts the same search with spaces (`eval rate = round(a / b, 2)`). Write every `eval` that way, and don't reword a search that gets a 406 beyond adding those spaces.

Every search result prints in full in the terminal, so shape results in SPL before they come back: aggregate, pivot (one row per day, channels as columns), and filter (for example, keep only the outlier days after `fit`), so each search returns at most about 15 rows. Reuse what earlier searches returned instead of running them again.

`fit DensityFunction rate` adds a column named `IsOutlier(rate)`; keep the outlier days with `| where 'IsOutlier(rate)' = 1`. The first question's outlier check is the point of that turn: run it as the first search, before the channel split.

Keep every turn short. Use at most three searches per question (five for the first), and don't run a search to double-check a result you already have. For the dashboard, reuse the searches you already ran as panel searches, except that Splunk Web blocks `fit` in dashboard searches: for the outlier panel use `eventstats avg(rate) as mu, stdev(rate) as sd | where rate > mu + 2 * sd` instead. Write the JSON and the XML wrapper once each, and deploy; don't re-run every panel's search first, and don't explain the panels at length afterwards.

Answer each question in a few lines: lead with the finding, then one small table (at most 8 rows) with the numbers that support it. The terminal is narrow, so keep tables to a few columns. Don't mention who owns or shared an object. Splunk Web signs in with SSO, which this session can't use; check a dashboard by running each panel's search through Splunk MCP.
