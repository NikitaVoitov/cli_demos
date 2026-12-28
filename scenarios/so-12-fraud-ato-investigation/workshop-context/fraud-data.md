## Fraud investigation data

The workshop's data is in four indexes. Every event is JSON, so fields extract at search time. Flags are the strings `true` and `false`. The indexes, sourcetypes, and fields:

- `fraud_kpi`, sourcetype `fraud:kpi:disbursement_rate`: one row per day and channel. `date` (YYYY-MM-DD), `channel` (web_portal, mobile_app, call_center, partner_services), `risk_linked_disbursement_events`, `total_disbursement_events`, `suspicious_disbursement_activity_rate` (a fraction for one channel and day), `high_conf_signal_count`, `recent_payout_change_count`.
- `fraud_ops`, sourcetype `fraud:disbursement`: `account_id`, `amount`, `channel`, `ip_address`, `session_id`, `cluster_id`, `servicing_user_id`, `payout_change_within_24h`, `risk_severity` (high, medium, low).
- `fraud_ops`, sourcetype `fraud:session`: `session_id`, `account_id`, `page_name`, `is_direct_to_sensitive_workflow`, `language`, `user_agent`.
- `fraud_ops`, sourcetype `fraud:entity`: one row per entity, by `entity_type` (customer_account, servicing_user, network_cluster). Accounts carry `baseline_ip`, `baseline_language`, `home_city`; clusters carry `cluster_id`, `city`, `asn`.
- `fraud_sec`, sourcetype `fraud:auth`: logins. `account_id`, `session_id`, `ip_address`, `geo_city`, `geo_country`, `is_new_ip_for_user`, `is_new_user_agent_for_user`, `language_mismatch_flag`, `geo_velocity_flag`, `shared_infrastructure_flag`, `risk_score`.
- `fraud_sec`, sourcetype `fraud:cisco:duo`: MFA. `account_id`, `session_id`, `push_attempts`, `reason` (normal_step_up, abnormal_approval_timing).
- `fraud_sec`, sourcetype `fraud:cisco:ise`: device posture. `account_id`, `session_id`, `device_posture` (trusted, unknown), `trust_score`.
- `fraud_net`, sourcetype `fraud:cisco:network:access`: `account_id`, `session_id`, `src_ip`, `src_city`, `asn`, `cluster_id`.

`session_id` and `account_id` join the indexes. The alert day is __ALERT_DAY__ (__ALERT_DATE__).

The KPI covers the last 90 days, logins and sessions the last 30, and payouts the last 10, all ending yesterday.
