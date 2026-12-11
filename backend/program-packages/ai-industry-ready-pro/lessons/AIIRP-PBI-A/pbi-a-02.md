---

id: pbi-a-02
title: Incremental refresh and hybrid tables
minutes: 90
prerequisites:

- Power Query basics and query folding
- Storage modes and composite models

outcomes:

- Configure incremental refresh with RangeStart and RangeEnd filters that fold to the source
- Calculate which partitions a rolling-window policy refreshes and keeps
- Design a hybrid table with a DirectQuery partition for recent data and explain what it requires
- Diagnose refresh problems caused by folding, boundary filters, deleted rows and republishing

---

## Core explanation

### Incremental refresh

A full refresh reloads every row. **Incremental refresh** splits a table into **partitions** by date and refreshes only the recent ones. You define a policy in Power BI Desktop; the service creates and manages the partitions after publishing.

The setup has three steps:

1. Create two Power Query date/time parameters with the reserved, case-sensitive names `RangeStart` and `RangeEnd`.
2. Filter the table's date column with them. Use `>=` on one side and `<` on the other, so a boundary row lands in exactly one partition.
3. Define the policy: how many years or months to **keep**, and how much recent time to **refresh**.

The filter must **fold**, meaning Power Query turns it into a condition in the source query. If it does not fold, the engine may pull the whole table and filter it locally, which defeats the point. Check the folding warning in the dialog and trace the source query when unsure. A date stored as an integer like `20261210` needs the parameters converted to that integer form.

```m docs
let
    Source = Sql.Database ( "warehouse.example.test", "RetailDW" ),
    Fact = Source{[Schema = "dbo", Item = "FactSales"]}[Data],
    Filtered = Table.SelectRows (
        Fact,
        each [OrderDateTime] >= RangeStart and [OrderDateTime] < RangeEnd
    )
in
    Filtered
```

Optional settings:

- **Only refresh complete days** ignores today's partial data. It is required when a DirectQuery partition for real-time data is used.
- **Detect data changes** uses an audit column such as `LastModified`: if the maximum in a period has not changed, that period is not refreshed. It does not see **hard deletes**; only a soft delete with an updated audit date is noticed. Do not use the partitioning date column for it.

Operational facts: after publishing, you cannot download the `.pbix` from the service, and **publishing the model again from Desktop removes the partitions and data**. Use metadata-only deployment through the XMLA endpoint (TMSL or ALM Toolkit) on a capacity. As of December 2026 the documented refresh limit is 2 hours for Pro and 5 hours for Premium capacity; XMLA refreshes have no such limit. A huge first load can be **bootstrapped**: create the partitions empty, then process them in batches over XMLA.

### Hybrid tables

A **hybrid table** has Import partitions for history and a **DirectQuery partition** for the newest data, so a visual shows current rows without a refresh. In Desktop it is the "Get the latest data in real time with DirectQuery" option in the policy. The documentation states that this real-time partition requires Premium capacity, Premium Per User or Embedded, even though plain incremental refresh also works on Pro. All partitions must query the same source, and non-folding transformations cannot be used.

Design points:

- Related dimensions are usually set to **Dual** so joins with either part of the fact stay efficient.
- Every query now also reaches the source for the live partition, so index the date column.
- The report needs a reason to re-query: automatic page refresh with change detection, or a user action.
- Advanced models can state the data a partition covers (a data coverage definition, a property of the partition in TMDL) so the engine can skip the DirectQuery partition for historical queries.

## Worked example

Kaveri Retail keeps 3 years of history and refreshes the last 10 days, with a real-time partition. The service uses year, quarter or month and day partitions as periods age; the sketch below keeps it simple (full years, then months of the current year, then single days in the refresh window) to show the idea of which parts are reprocessed.

```python runnable
from datetime import date, timedelta

today = date(2026, 12, 10)
keep_years = 3
refresh_days = 10
first_refresh_day = today - timedelta(days=refresh_days)

historical_years = [y for y in range(today.year - keep_years, today.year)]
months = [m for m in range(1, today.month + 1)
          if date(today.year, m, 1) < first_refresh_day.replace(day=1)]
refresh = [first_refresh_day + timedelta(days=i) for i in range(refresh_days)]

print("historical years kept:", historical_years)
print("current-year month partitions (not refreshed):", len(months))
print("days refreshed each run:", len(refresh), refresh[0], "to", refresh[-1])
print("live DirectQuery from:", today)
```

Output:

```text
historical years kept: [2023, 2024, 2025]
current-year month partitions (not refreshed): 11
days refreshed each run: 10 2026-11-30 to 2026-12-09
live DirectQuery from: 2026-12-10
```

Row counts make the benefit concrete. If the source adds 200,000 rows a day, one refresh reads about 10 x 200,000 = 2,000,000 rows instead of 3 years x 365 days x 200,000 = 219,000,000 rows.

If a late-arriving correction changes a sale from last March, the policy above never reloads it. Options: widen the refresh window, use detect data changes (only inside the refresh period), or refresh that one historical partition through XMLA.

## Common mistakes

- Using `>=` and `<=` together. A row at midnight appears in two partitions and totals double.
- Naming the parameters `StartDate` and `EndDate`. The service overrides only `RangeStart` and `RangeEnd`.
- Filtering after a step that breaks folding, such as a custom function, so every refresh reads everything.
- Republishing from Desktop to change a measure, losing years of partitions.
- Expecting hard deletes to disappear from historical partitions.

## How this is done in industry

The data engineer guarantees a stable, indexed date column and an audit column, and agrees how late data and deletes are handled (soft delete or periodic partition reprocessing). The BI developer sets the policy and documents it next to the model: keep period, refresh window, reason. The platform team schedules refreshes, watches duration and failures, and uses XMLA for historical partition processing. Deployment goes through pipelines that change metadata without dropping data.

Failure patterns to expect: a refresh that is fast for months and then fails because a schema change broke folding; a time-zone mismatch where "today" is computed in UTC (configure the refresh time zone); and a hybrid table whose live query slows every visual because the source date column is not indexed. A good control is a monthly reconciliation of the model total against the warehouse total.

## Check yourself

1. Why is the date filter written with `>=` on one side and `<` on the other?
2. A policy refreshes the last 10 days with detect data changes. A row from two months ago is corrected. Is it updated?
3. What is needed for a hybrid table's real-time partition, beyond what plain incremental refresh needs?
4. Why is republishing from Desktop dangerous after the first refresh?

### Answers

1. So each timestamp belongs to exactly one half-open interval and boundary rows are neither lost nor doubled.
2. No. Detect data changes only evaluates periods inside the refresh window; older partitions are left as they are unless processed separately.
3. A Premium, Premium Per User or Embedded capacity (and folding transformations and a single source).
4. It replaces the model, removing the service-created partitions and their loaded history.

## Do this now

Write a rolling-window policy for a table you know: keep period, refresh window, audit column, how deletes are handled, and who reprocesses late data. You know it worked if each of "a late row", "a deleted row" and "a boundary row at midnight" has a stated outcome.

## Practise it

Use the Power BI and Data Analytics lab, "Retail Sales challenge", to identify the date columns you would partition on, then apply the ideas in the Data Analytics with Power BI Advanced assignment.

## Further study

- Microsoft Learn: Configure incremental refresh and real-time data for Power BI semantic models
- Microsoft Learn: Advanced incremental refresh with the XMLA endpoint
- Microsoft Learn: Query folding guidance in Power BI Desktop
