---

id: pbi-a-06
title: Governance for BI
minutes: 90
prerequisites:

- Workspaces, sharing and row-level security
- Microsoft Fabric overview

outcomes:

- Explain what sensitivity labels protect and what they do not control
- Design endorsement, ownership and lineage practices for shared semantic models
- Calculate capacity use with smoothing and predict the throttling stage
- Evaluate cost and performance options before scaling a capacity

---

## Core explanation

### Sensitivity labels, endorsement and lineage

**Governance** is the set of rules and evidence that make data trustworthy: who owns it, who may see it, how it is labelled and where it came from.

**Sensitivity labels** come from Microsoft Purview Information Protection and can be applied to semantic models, reports, dashboards and dataflows. The point students miss: **a label does not control who can open content in the Power BI service.** Access there is decided by permissions (workspace roles, app audience, build permission, row-level security). A label's protection applies when data **leaves** through supported paths, such as export to Excel, PowerPoint or PDF, or downloading a `.pbix`. Export to CSV and other unsupported paths gets no label. Labels can flow downstream from a model to the reports built on it when downstream inheritance is enabled.

**Endorsement** marks trustworthy items:

| Badge       | Meaning                              | Who applies it                  |
| ----------- | ------------------------------------ | ------------------------------- |
| Promoted    | Creator says it is ready to reuse    | Anyone with write permission    |
| Certified   | Authorised reviewer approves quality | Users named by an administrator |
| Master data | Authoritative source of core data    | Users named by an administrator |

**Lineage** shows how data flows from sources through items to reports. Use it before a change to see what depends on a table or model (impact analysis), and after an incident to find who consumed wrong numbers.

Row-level security (RLS) restricts rows per role in the model, and **a report viewer with access to a report has access to the underlying model data allowed by RLS**; hiding a visual or page is not security.

### Capacity and cost

A Fabric **capacity** is a pool of compute measured in **capacity units** (CU). An F2 SKU has 2 CU, an F64 has 64 CU. Several workspaces share it, so one heavy job can affect others.

Fabric uses **bursting** (an operation may use more than the capacity for a short time) and **smoothing** (the usage is spread over later 30-second **timepoints**). Interactive operations (user queries) are smoothed over at least 5 and up to 64 minutes; background operations (such as scheduled refresh) over 24 hours. When the borrowed future capacity grows, **throttling** applies in stages (as of December 2026):

| Future capacity already used | Effect                                  |
| ---------------------------- | --------------------------------------- |
| Up to 10 minutes             | Overage protection, no effect           |
| 10 to 60 minutes             | Interactive requests delayed 20 seconds |
| 60 minutes to 24 hours       | Interactive requests rejected           |
| Over 24 hours                | All requests rejected, background too   |

The Fabric Capacity Metrics app shows the usage and the throttling events. Scaling is not the first lever: optimise models, remove unused refreshes, move heavy jobs, and then size.

Direct Lake models also have SKU-dependent guardrails and memory limits, and Copilot requires a paid capacity, so cost choices affect features as well as speed.

### Ownership in practice

A label or a badge is only as good as the person behind it. Give every shared semantic model a named owner and a named deputy, and write down what the owner must do: answer access requests, review the model when a source changes, and withdraw the certification when the checks no longer pass. Record where requests go, so that people do not solve a delay by copying the data into a spreadsheet. Review unused items on a fixed schedule. An orphan report that still refreshes uses capacity and may show figures that nobody checks.

Access should also be reviewed, not only granted. Ask each owner to confirm the list of people with build or edit rights, remove those who have changed role, and prefer groups to individual grants so that a change in the team is made in one place. Keep a short record of each review with the date and the person who did it, because evidence of a control matters as much as the control itself when an auditor or a customer asks.

## Worked example

A background job on an F2 consumes 1 CU hour. Over 24 hours the F2 offers 2 x 24 = 48 CU hours. The job's contribution is calculated per timepoint:

```python runnable
cu_capacity = 2          # F2
job_cu_seconds = 3600    # one CU hour
timepoints = 24 * 60 * 2 # 30-second points in 24 hours
per_point = job_cu_seconds / timepoints
point_capacity = cu_capacity * 30
print("timepoints:", timepoints)
print("CU-seconds per timepoint:", per_point)
print(f"share of one timepoint: {per_point / point_capacity:.1%}")

jobs = 40
share = jobs * per_point / point_capacity
print(f"{jobs} such jobs a day use {share:.0%} of the F2 on average")
```

Output:

```text
timepoints: 2880
CU-seconds per timepoint: 1.25
share of one timepoint: 2.1%
40 such jobs a day use 83% of the F2 on average
```

So a single job is harmless, but forty of them leave little room for users, and interactive queries stacked on top push into the delay stage.

A governance design for Kaveri Retail: one certified `Sales` semantic model owned by a named analyst; thin reports connect to it; a "Confidential" label on the model, with downstream inheritance; workspace roles (viewers get an app, only developers are contributors); RLS by store manager; a monthly review of lineage for orphan reports and of export activity in the audit log.

## Common mistakes

- Treating a sensitivity label as access control.
- Granting workspace Contributor to viewers: contributors can edit and are not restricted by RLS.
- Certifying everything. If every item is certified, the badge carries no signal.
- Buying a larger SKU before finding which operations consume the capacity.
- Assuming a scheduled refresh "at night" costs nothing the next day; background usage is spread over 24 hours.

## How this is done in industry

A BI centre of excellence (even if it is two people) defines workspace naming, who may certify, how access is requested and how long unused content lives. Data owners are named. Reviews use the lineage view, activity and audit logs and the capacity metrics app. Surge protection and capacity alerts reduce surprises. Cost discussion uses the team's own measured usage, not vendor claims: measure the CU of the top operations, fix the worst, then size.

Failure patterns: an ungoverned copy of a certified model that grows its own definitions; a report shared by a public link; and a capacity where one data-science workload starves the finance dashboard on month-end, which is solved by separate capacities or scheduling. Remember India's Digital Personal Data Protection Act, 2023: collect and expose only the personal data needed, and ask your organisation's legal team what applies.

## Check yourself

1. A user has Viewer access to a report with a "Highly Confidential" label. Can the label stop them opening it?
2. Who can certify an item?
3. At what point are interactive requests delayed rather than rejected?
4. Why is a Contributor role a risk for RLS?

### Answers

1. No. Service access follows permissions; the label protects supported exports.
2. Only users authorised by a Fabric administrator.
3. When future capacity used is between 10 and 60 minutes.
4. Contributors can edit content and RLS restrictions do not apply to them as they do to viewers.

## Do this now

For one report you know, list owner, audience, label, certification status and its upstream sources. You know it worked if every blank is either filled or listed as an action with a name.

## Practise it

Use the Power BI and Data Analytics lab, "Project check", then write the governance plan in the Data Analytics with Power BI Advanced assignment.

## Further study

- Microsoft Learn: Sensitivity labels in Power BI
- Microsoft Learn: Endorsement overview
- Microsoft Learn: Understand capacity throttling and smoothing
