## Outlier detection with the AI Toolkit

- The daily rate is `sum(risk_linked_disbursement_events) / sum(total_disbursement_events)` by `date`, across channels. An average of the per-channel rates gives a different number.
- `fit DensityFunction rate dist=norm` adds a column named `IsOutlier(rate)`, which is 1 on outlier days. Without `into`, no model is saved.
- Without `dist`, DensityFunction picks a distribution itself, and the pick can change between runs of the same search: some runs flag the outlier days and others flag none. With `dist=norm` the result is the same every time.

Outlier days in the daily rate, over the last 90 days:

```spl
index=fraud_kpi sourcetype="fraud:kpi:disbursement_rate" | stats sum(risk_linked_disbursement_events) as risk, sum(total_disbursement_events) as total by date | eval rate = round(risk / total * 100, 2) | sort 0 date | fit DensityFunction rate dist=norm | where 'IsOutlier(rate)' = 1 | table date rate
```

The rate by channel, over the last 10 days:

```spl
index=fraud_kpi sourcetype="fraud:kpi:disbursement_rate" | eval rate = round(risk_linked_disbursement_events / total_disbursement_events * 100, 2) | chart max(rate) over date by channel | sort 0 date
```
