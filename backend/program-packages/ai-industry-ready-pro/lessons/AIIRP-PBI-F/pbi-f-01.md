---

id: pbi-f-01
title: The BI lifecycle and the analyst
minutes: 60
prerequisites:

- Comfort with tables and basic arithmetic

outcomes:

- Explain the stages of the business intelligence lifecycle and what each produces
- Compare the responsibilities of a data analyst with those of related data roles
- Write a measurable business question with a metric, grain, filter and time window
- Analyse a small request to find the data and definitions it needs

---

## Core explanation

### BI lifecycle

**Business intelligence** (BI) is the practice of turning data a business already produces into information that helps people decide. It is not one tool. It is a loop of stages, each with a concrete output.

| Stage           | What you do                        | Output           |
| --------------- | ---------------------------------- | ---------------- |
| Frame           | Agree on the decision and question | Written question |
| Acquire         | Find and connect to sources        | Connected data   |
| Prepare         | Clean, type and reshape            | Trusted tables   |
| Model           | Relate tables, define measures     | Semantic model   |
| Analyse         | Explore, compare, test             | Findings         |
| Share           | Publish and explain                | Report or app    |
| Act and monitor | Decide, then check the effect      | Updated question |

The loop matters. A report that shows South region sales fell will lead to a second question (which product, which week, why), which sends you back to Frame or Acquire. Treat the first version as a draft that earns feedback.

Two words you will meet often. A **metric** is a number that describes performance, such as net revenue or return rate. A **semantic model** is the layer in Power BI that holds tables, relationships and calculations so that every report uses the same definitions.

Most trouble in real projects starts at the first two stages. If two teams define "active customer" differently, a polished dashboard only spreads the disagreement faster. Write definitions down before you build.

### The analyst's role

A **data analyst** sits between the people who need decisions and the data that can inform them. The work includes asking clarifying questions, preparing and checking data, building a model and report, and explaining what the numbers do and do not show.

Neighbouring roles differ mainly in what they own.

| Role               | Mostly owns                       | Typical output         |
| ------------------ | --------------------------------- | ---------------------- |
| Data analyst       | Questions, reports, insight       | Dashboards, analysis   |
| Data engineer      | Pipelines and storage             | Reliable data feeds    |
| Analytics engineer | Reusable models                   | Clean, tested tables   |
| Data scientist     | Predictive and statistical models | Forecasts, classifiers |
| Business user      | The decision                      | Action taken           |

In a small company one person may do several of these. The boundary still helps: if a nightly load failed, you do not fix it by editing numbers in your report.

An analyst also carries responsibility for people's data. Names, phone numbers and purchase history are personal data. India's Digital Personal Data Protection Act, 2023 and its Rules (commencing in phases, so check the current position) set duties for those who process it. As a working habit, load only the columns your question needs, restrict who can see the detail, and never paste customer records into tools your organisation has not approved.

A useful habit is to ask four things of every request.

1. **Who** will use the answer, and what will they do differently with it.
2. **What** exactly is counted. Orders, order lines, customers or rupees.
3. **When**. Which period, and compared with which other period.
4. **How good** must it be. A rough weekly figure and an audited month-end figure need different checks.

## Worked example

A manager of a fictional retailer, Nandi Retail, writes: "How are sales doing?" That question cannot be answered. Turn it into one that can.

**Step 1, ask.** The manager wants to decide where to send extra stock next month. So the comparison is between stores, using money, for the last full month.

**Step 2, write the question.** "For October 2026, what is net revenue by store, where net revenue is quantity times unit price minus discount, excluding cancelled orders?"

**Step 3, name the parts.**

| Part        | Value                   |
| ----------- | ----------------------- |
| Metric      | Net revenue             |
| Grain       | One row per order line  |
| Filter      | Status is not Cancelled |
| Dimension   | Store                   |
| Time window | 1 to 31 October 2026    |

**Step 4, test on a tiny sample.** Compute by hand before trusting any tool.

| Order | Store   | Qty | Unit price | Discount | Status    |
| ----- | ------- | --- | ---------- | -------- | --------- |
| 1     | Chennai | 4   | 250        | 100      | Done      |
| 2     | Chennai | 1   | 1200       | 0        | Cancelled |
| 3     | Madurai | 10  | 80         | 0        | Done      |
| 4     | Madurai | 2   | 450        | 90       | Done      |

```python runnable
rows = [("Chennai", 4, 250, 100, "Done"),
        ("Chennai", 1, 1200, 0, "Cancelled"),
        ("Madurai", 10, 80, 0, "Done"),
        ("Madurai", 2, 450, 90, "Done")]
totals = {}
for store, qty, price, discount, status in rows:
    if status != "Cancelled":
        totals[store] = totals.get(store, 0) + qty * price - discount
print(totals)
```

Output:

```text
{'Chennai': 900, 'Madurai': 1610}
```

Madurai leads with 1,610 against 900. Had you included the cancelled order, Chennai would have shown 2,100 and appeared to lead. The definition changed the decision, which is why it is written down first.

**Step 5, state the limit.** Four rows prove the logic, not the conclusion. Also note that revenue is not demand: a store may sell less because it ran out of stock. That is a follow-up question for the next loop.

## Common mistakes

- **Building before asking.** You produce charts nobody needed. Agree on the decision first.
- **Undefined terms.** "Sales", "revenue" and "margin" can mean different things to finance and marketing. Record each formula.
- **Mixing grains.** Adding a store-level target to every order line repeats the target many times and inflates totals.
- **Presenting correlation as cause.** A rise after a promotion does not prove the promotion caused it. Say what else changed.
- **Treating the report as the end.** If no one acts or checks the result, the loop never closes.

## How this is done in industry

Teams usually keep a short **requirements note** for each report: audience, decisions, metric definitions, sources, refresh frequency and an owner. A metric glossary shared across reports stops the same number from being computed three ways. Analysts review work with a colleague, compare report totals with a source system total, and release changes in stages.

The tools vary. Power BI, Excel and SQL are common for analysis; data may arrive through pipelines built by engineers. The trade-off is speed against trust: a quick one-off chart is fine for a hunch, while a number that goes to leadership needs reconciliation, definitions and an owner.

A common failure pattern is the dashboard that is accurate on launch and silently wrong months later, because a source column changed meaning and nobody was watching. Guard against it with a named owner, a few automatic sanity checks such as row counts and totals, and a visible "data as of" date.

## Check yourself

1. Why is "Are customers happy?" not yet a usable analytics question?
2. Who should fix a data feed that stops loading overnight, and what is the analyst's part?
3. Name two stages that come after Analyse, and one output of each.

### Answers

1. It names no metric, population or time window. You would first choose a measurable proxy, such as the share of orders returned or a survey score for a stated month.
2. The data engineer, or whoever owns the pipeline. The analyst should notice the stale data, warn users and avoid patching figures by hand, because hand edits cannot be traced.
3. Share (a report or app) and Act and monitor (a decision and a follow-up question). Sharing without follow-up leaves the loop open.

## Do this now

Pick a real or imagined request, such as "Is the canteen doing well?". In 10 minutes write the metric, grain, filter, dimension, time window and who will act. You are done when a classmate can compute the number from your note without asking you anything.

## Practise it

Open the AI Skills Lab, choose "Power BI and Data Analytics", and start the Retail Sales challenge: read each question and write down its metric and grain before touching the data. The Power BI Foundation assignment asks for a requirements note of this kind.

## Further study

- Microsoft Learn, Study guide for Exam PL-300: Microsoft Power BI Data Analyst: https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/pl-300
- Microsoft Learn, Understand star schema and the importance for Power BI: https://learn.microsoft.com/en-us/power-bi/guidance/star-schema
