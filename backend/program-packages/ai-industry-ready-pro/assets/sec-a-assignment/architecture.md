## Tamarind Mutual claim assistant (fictional)

- A chat assistant answers policy-holder questions and can call tools: `get_policy(policy_id)`, `list_claims(policy_id)`, `send_email(to, subject, body)`.
- The model is a hosted service. Retrieved documents include policy wordings and e-mails that customers send in.
- The tool layer runs with one service account that can read every policy. The policy id comes from the model's tool call.
- Answers are rendered as Markdown in the web chat, including links and images.
- The service runs in Kubernetes (`deployment.txt`), built by the pipeline in `ci-pipeline.txt`.
- Cloud audit events are in `audit-events.csv`; the current detection rule is in `detection-rule.txt` and its last month of alerts in `alert-history.csv`.
