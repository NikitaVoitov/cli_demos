## About

An insurer's fraud team watches one business KPI: the Suspicious Disbursement Activity Rate, the share of claim payouts linked to a risk signal. For months it sits near 1.9%. Then an alert fires. The KPI says something is wrong, but not who is behind it or why, and every flagged payout has already been released. The evidence is spread over four indexes: fraud operations, logins and MFA, device posture, and network access.

In this demo a fraud analyst asks Claude Code the same questions the Fraud MCP workshop asks live, one at a time. First, is the alert real? The agent builds the daily rate for the last 90 days and fits the AI Toolkit's DensityFunction to it. Only the last four days are outliers, and the split by channel shows the jump is in the web portal while the call center stays flat. Next, who is behind it? A handful of accounts carry most of the flagged payouts, all through three shared proxy clusters abroad. Their logins come from new IP addresses, in a language the customer never used, and they go straight to payout settings. MFA approvals arrive after repeated pushes, and the devices are unknown. Each account's home city is in the US, but its sessions come from Amsterdam, Mexico City, or Toronto.

That makes it account takeover, not normal business variation, and the agent names the accounts to freeze and review first. Finally the analyst asks for a dashboard that tracks these signals. Claude Code writes it in Dashboard Studio, and splunkctl holds the deploy until you approve.

### What it uses

Splunk MCP gives the agent read access to the indexes and to the AI Toolkit's `fit` command, without saving a model. splunkctl is the only way it can create the dashboard, and it waits for your approval. The data is the Fraud MCP workshop's synthetic dataset, moved forward in time so the spike falls in the last few days.

### Prerequisites

- **Splunk Cloud** stack with the **Splunk AI Toolkit** and **Python for Scientific Computing**
- **Splunk MCP** app and an MCP token
- **splunkctl** 0.1.2 or later, with a token
- **Claude Code** with a Claude subscription

### Learn more

- [DensityFunction (Splunk AI Toolkit docs)](https://help.splunk.com/en/splunk-cloud-platform/apply-machine-learning/use-ai-toolkit/6.2.0/algorithms-in-the-ai-toolkit/algorithms-in-the-ai-toolkit)
- [Splunk MCP on Splunkbase](https://splunkbase.splunk.com/app/7931)
- [splunkctl on GitHub](https://github.com/splunk/splunkctl)
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code/overview)
