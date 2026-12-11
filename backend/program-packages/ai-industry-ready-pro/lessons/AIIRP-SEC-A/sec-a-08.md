---

id: sec-a-08
title: Detection engineering
minutes: 90
prerequisites:

- Reading structured logs
- Basic SQL

outcomes:

- Write a Sigma-style rule with a log source, selections, filters and a condition
- Analyse events to decide which a rule matches and why
- Calculate precision and recall to compare versions of a rule
- Design tuning and testing practice that lowers false positives without hiding attacks

---

## Core explanation

### Sigma-style rules and SIEM queries

A **SIEM** (security information and event management) system collects logs and runs searches and alerts over them. **Detection engineering** treats those alerts as software: designed from a threat behaviour, versioned, tested, reviewed and retired.

**Sigma** is an open, vendor-neutral rule format in YAML. Converters turn a Sigma rule into the query language of a particular SIEM, using the log source and a field mapping. The core parts:

- `title`, `logsource` and `detection` are the required parts; the condition sits inside `detection`.
- `logsource` says which data: `category`, `product`, `service`.
- `detection` holds named **selections** (field and value maps) and a `condition` combining them with `and`, `or`, `not`, parentheses, and forms such as `1 of selection*`.
- In a map, different fields are joined by AND; a list of values for one field is joined by OR.
- **Modifiers** after a pipe change matching: `|contains`, `|startswith`, `|endswith`, and `|all` to require every listed value.
- `level` ranges `informational`, `low`, `medium`, `high`, `critical`; `status` includes `experimental`, `test`, `stable`. `falsepositives` documents expected benign causes.

A rule describes **one event** pattern. Detections over several events, such as "20 failures then a success", need aggregation or correlation, which you can write directly in the SIEM query (Sigma also has a correlation format).

A good detection starts from a behaviour (an ATT&CK technique), states its data source, and records what an analyst should do next. An alert without a next step is noise.

### Tuning false positives

Classify outcomes: **true positive** (alert, real), **false positive** (alert, benign), **false negative** (real, no alert), **true negative**. Two measures:

- **Precision** = TP / (TP + FP): of the alerts, how many were real.
- **Recall** = TP / (TP + FN): of the real events, how many were caught.

Because real attacks are rare among millions of events, even a very accurate rule can produce mostly false alarms. This is the **base rate** effect.

Tune in this order. First understand the benign cause. Then filter as **narrowly** as possible, using several fields together: the specific account **and** the specific parent program **and** the specific host group, not the account alone. Prefer adding context (asset criticality, user role) to dropping events. Give every exclusion an owner, a reason and a review date. After each change, replay test events: the known bad ones must still fire. An exclusion on a field the adversary controls, such as a file name, is an invitation.

Also test that the data still arrives. A rule over a log source that stopped sending is silent and looks healthy; monitor event volume per source.

### Rules as code

Store each rule in version control with its test events beside it: at least one that must fire and one that must not. A pull request that changes a rule then shows what changed, who reviewed it and whether the known bad events still fire. Record for each rule the behaviour it detects, the data source it needs, the expected benign causes and what the analyst should do first. Review rules on a schedule and retire those whose data source or threat no longer exists. A smaller set of understood rules is usually worth more than a large set that nobody maintains.

Measure over a labelled period before and after tuning, and keep the numbers. Without them, a quieter rule looks like a better rule even when it has stopped seeing the events that mattered. Ask analysts which alerts they could not act on, and improve the context those alerts carry.

Write down who owns each rule. A rule without an owner is not tuned when it becomes noisy, and analysts learn to close its alerts without reading them, which is worse than having no rule.

## Worked example

Behaviour: an office document application starts a script interpreter, a common sign of a malicious document (ATT&CK: command and scripting interpreter).

```yaml
title: Office application starts a script interpreter
status: experimental
logsource:
  category: process_creation
  product: windows
detection:
  selection:
    ParentImage|endswith:
      - '\winword.exe'
      - '\excel.exe'
    Image|endswith:
      - '\powershell.exe'
      - '\wscript.exe'
  filter_finance_macro:
    User: 'CORP\svc-finance'
    CommandLine|contains: '\\finance-share\month-end\'
  condition: selection and not filter_finance_macro
falsepositives:
  - Approved finance month-end automation
level: high
```

The filter needs both the service account and the approved share path. Excluding the account alone would blind the rule to anyone who steals that account.

A SIEM-style query for the multi-event case, runnable in PostgreSQL:

```sql runnable
CREATE TEMP TABLE auth_log (ts timestamptz, username text, ip text, ok boolean);
INSERT INTO auth_log
SELECT timestamptz '2026-12-02 01:00:00+00' + g * interval '3 seconds', 'r.nair', '203.0.113.45', false
FROM generate_series(1, 12) g;
INSERT INTO auth_log VALUES
 ('2026-12-02 01:01:00+00', 'r.nair', '203.0.113.45', true),
 ('2026-12-02 01:02:00+00', 'a.iyer', '10.0.4.7', false),
 ('2026-12-02 01:02:05+00', 'a.iyer', '10.0.4.7', true);
SELECT s.username, s.ip, count(f.ts) AS failures_before_success
FROM auth_log s
JOIN auth_log f ON f.username = s.username AND f.ip = s.ip
  AND NOT f.ok AND f.ts BETWEEN s.ts - interval '5 minutes' AND s.ts
WHERE s.ok
GROUP BY s.username, s.ip, s.ts
HAVING count(f.ts) >= 10;
```

Output:

```text
username | ip           | failures_before_success
r.nair   | 203.0.113.45 | 12
```

Now compare two versions of a rule over one labelled week. Version 1 raised 200 alerts, 8 of them real, and missed 2 real events. Version 2 added a filter: 40 alerts, 7 real, 3 missed.

```python runnable
for name, alerts, tp, fn in [("v1", 200, 8, 2), ("v2", 40, 7, 3)]:
    fp = alerts - tp
    print(f"{name}: FP={fp} precision={tp/alerts:.1%} recall={tp/(tp+fn):.0%}")
```

Output:

```text
v1: FP=192 precision=4.0% recall=80%
v2: FP=33 precision=17.5% recall=70%
```

Precision rose and analyst load fell, but recall fell: the filter hid one real event. Look at that event before shipping. Perhaps the filter can be narrower.

## Common mistakes

- Writing a rule on a hash or one tool name and calling the technique covered.
- Excluding a whole user, host or folder to silence one alert.
- Reporting alert count as value.
- Never testing that a rule can still fire.
- Putting `high` on everything, so severity means nothing.

## How this is done in industry

Rules live in Git. A pull request carries the rule, sample events that must and must not match, and a response note; CI converts and runs the tests. Teams track precision per rule, time to triage and coverage against ATT&CK, and retire rules that never help. Detection engineers work with SOC analysts, whose closing notes are the best tuning input.

The trade-off is sensitivity against analyst time. The typical failure pattern is **alert fatigue**: analysts close a noisy rule's alerts without reading them, and the one real case is closed with the rest.

## Check yourself

1. In a selection, how are two fields combined, and two values of one field?
2. A rule has TP 6, FP 54, FN 2. Give precision and recall.
3. Why is a silent rule not proof of safety?

### Answers

1. Fields with AND, values in a list with OR (unless `|all`).
2. Precision 6/60 = 10 %, recall 6/8 = 75 %.
3. The log source may be missing or the rule broken; test events and volume monitoring show it can fire.

## Do this now

Write a Sigma-style rule for "a new administrator account is created outside working hours" with one narrow filter and a response note. It worked if you can write one event that matches and one that does not.

## Practise it

Do the Security Lab (SOC log analysis), then submit rules with test events in the Cyber Security Advanced assignment.

## Further study

- Sigma specification, SigmaHQ: [github.com](https://github.com/SigmaHQ/sigma-specification/blob/main/specification/sigma-rules-specification.md)
- MITRE ATT&CK data sources and techniques: [attack.mitre.org](https://attack.mitre.org/)
