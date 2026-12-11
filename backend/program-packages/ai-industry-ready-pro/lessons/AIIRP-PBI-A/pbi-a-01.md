---

id: pbi-a-01
title: Storage modes and composite models
minutes: 90
prerequisites:

- Star schema modelling and relationships
- Measures, filter context and CALCULATE
- Basic SQL aggregation

outcomes:

- Compare Import, DirectQuery and Direct Lake by where data lives, how it is queried and how it becomes current
- Design a composite model that uses Dual dimensions and an aggregation table over a large fact
- Diagnose why a query misses an aggregation or falls back to DirectQuery
- Evaluate the security and freshness consequences of a chosen storage mode

---

## Core explanation

### Import, DirectQuery and Direct Lake

A **storage mode** is a property of each table in a semantic model. It decides where the rows are when a visual sends its DAX query.

- **Import** copies the rows into the VertiPaq in-memory column store. Queries are fast and every DAX feature works, but data is only as fresh as the last refresh, and a full refresh can need about twice the model's memory while it runs.
- **DirectQuery** keeps the rows at the source. The engine translates DAX into the source's query language (usually SQL) for every visual. Data is current, but the source carries the load and speed depends on its indexes and on the SQL generated.
- **Direct Lake** reads columns from Delta tables in OneLake, the storage layer of Microsoft Fabric, directly into VertiPaq when a query needs them. A Direct Lake refresh is called **framing**: it reads Delta metadata and repoints the model at the latest files, so it takes seconds. It needs a Fabric capacity.

Direct Lake has two forms (as of December 2026, check Microsoft Learn before you design). **Direct Lake on OneLake** can read from several Fabric items and does not fall back to DirectQuery through the SQL analytics endpoint; Import tables can be added to the same model. **Direct Lake on SQL** reads one item, uses the SQL analytics endpoint for discovery and permission checks, and **falls back to DirectQuery** when it cannot load a Delta table directly, for example for a SQL view or SQL-based row-level security. The model property **Direct Lake behavior** controls that fallback.

Direct Lake has **guardrails** per capacity size (rows per table, Parquet files, row groups). When a guardrail is exceeded, Direct Lake on OneLake fails the refresh, while Direct Lake on SQL falls back to DirectQuery if fallback is allowed. A report that quietly becomes slow after the data grows is a typical symptom of fallback.

| Question                     | Import              | DirectQuery   | Direct Lake               |
| ---------------------------- | ------------------- | ------------- | ------------------------- |
| Where are rows at query time | VertiPaq memory     | Source system | Delta, paged into memory  |
| How data becomes current     | Refresh copies rows | Every query   | Framing of Delta metadata |
| Heavy load lands on          | Capacity            | Source        | Capacity                  |
| Needs Fabric capacity        | No                  | No            | Yes                       |

### Composite models and aggregations

A **composite model** mixes storage modes. The usual pattern for a very large fact table is:

1. Keep the detail fact in DirectQuery.
2. Add an **aggregation table** in Import mode at a coarser grain, such as sales by date, store and category.
3. Set the shared dimensions to **Dual**. A Dual table can behave as Import or as DirectQuery, whichever matches the fact table in the same query.
4. Map each aggregate column with **Manage aggregations** (Sum of detail column, Count of rows, Group by).

The report still refers to the detail table. The engine rewrites a query to the aggregation when the requested grain and columns are covered; otherwise it sends DirectQuery. Important rules from the documentation: the detail table must be DirectQuery; relationship-based hits need regular relationships; row-level security must filter both the aggregation and the detail; and when several aggregations could answer, the one with the higher **precedence** is tried first.

**Key idea:** an aggregation is a copy of the same fact at a coarser grain. It must reconcile with the detail, or users see different totals depending on which one answered.

## Worked example

Kaveri Retail (fictional) has a sales fact of 3 years of line items in DirectQuery over a warehouse, with dimensions Date, Store and Product. Executives look at monthly sales by region and category. Analysts sometimes drill to single transactions.

The design: `Sales Agg` grouped by `DateKey`, `StoreKey`, `CategoryKey` in Import; `Date` and `Store` Dual; `Product` stays DirectQuery because the aggregation has only the category key (put `Category` in a separate Dual table).

The following simulation shows how the grain decides a hit. A query can use the aggregation only if every column it groups or filters by is available at the aggregation grain.

```python runnable
agg_grain = {"date", "month", "year", "store", "region", "category"}

queries = {
    "Sales by month and region": {"month", "region"},
    "Sales by category and year": {"category", "year"},
    "Sales by product": {"product"},
    "Sales by store and hour": {"store", "hour"},
    "Sales by customer": {"customer"},
}

hits = 0
for name, columns in queries.items():
    missing = sorted(columns - agg_grain)
    if missing:
        print(f"MISS  {name:28s} needs {', '.join(missing)}")
    else:
        hits += 1
        print(f"HIT   {name}")
print(f"{hits} of {len(queries)} query shapes hit the aggregation")
```

Output:

```text
HIT   Sales by month and region
HIT   Sales by category and year
MISS  Sales by product             needs product
MISS  Sales by store and hour      needs hour
MISS  Sales by customer            needs customer
2 of 5 query shapes hit the aggregation
```

The sample queries and the DAX to confirm them in DAX query view:

```dax docs
DEFINE
    MEASURE Sales[Sales Amount] = SUM ( Sales[Amount] )
EVALUATE
    SUMMARIZECOLUMNS (
        'Date'[Month],
        Store[Region],
        "Sales", [Sales Amount]
    )
```

To prove the hit, trace with SQL Server Profiler and watch the `Query Processing\Aggregate Table Rewrite Query` event; it reports the matching result and the column mapping. A DirectQuery event for the same query means a miss.

## Common mistakes

- Setting the fact to Import "temporarily" and leaving a large copy refreshing nightly. Decide the grain you really need.
- Leaving dimensions in DirectQuery when the aggregation is Import. The relationship is then limited and the aggregation does not hit. Use Dual.
- Applying row-level security only to the detail table. The aggregation would then be unsafe or would not be used.
- Assuming Direct Lake behaves like Import. Calculated columns and calculated tables over Direct Lake columns are restricted, and permissions on the SQL endpoint can trigger fallback.
- Assuming DirectQuery means "always fast because the database is big". A visual can send many SQL queries.

## How this is done in industry

Teams write the storage-mode decision down with the freshness requirement, the data volume, who runs queries and the security rule, and then **prototype** with a realistic volume. Typical choices: Import for departmental models; DirectQuery plus Import aggregations for very large operational data on a warehouse; Direct Lake where the data already lives as well-maintained Delta tables in Fabric. Roles: a data engineer owns the Delta or warehouse tables, a BI developer owns the model, and a platform administrator owns the capacity.

Trade-offs: Import gives the best query speed and the richest DAX but pays in refresh time and memory. DirectQuery moves cost to the source database. Direct Lake removes most refresh cost but depends on table maintenance (small Parquet files and many row groups hurt it) and on capacity guardrails. A common failure pattern: a model works in testing with a small table, then exceeds a guardrail or an unaggregated visual in production, silently falls back and times out under load. Monitor for fallback and set the fallback behaviour deliberately.

## Check yourself

1. Why can a Dual dimension help an aggregation that an Import dimension cannot?
2. A Direct Lake on SQL report becomes slow after a view was added to the warehouse and used in the model. What happened?
3. Which table must be in DirectQuery for user-defined aggregations?
4. Why must row-level security filter both the aggregation and the detail table?

### Answers

1. A Dual table can act as DirectQuery in a query that goes to the DirectQuery detail, and as Import in a query answered by the aggregation, keeping relationships regular in both cases.
2. Direct Lake on SQL cannot load a non-materialised view directly, so it falls back to DirectQuery.
3. The detail table. The aggregation table is usually Import.
4. The aggregation is another representation of the same rows; answering from it without the filter would show data the user may not see.

## Do this now

Pick a fact table you know. Write down its grain, its row count (estimate), the freshness needed in minutes and the three most common report questions. Then write which storage mode and which aggregation grain you would use. You know it worked if each question is marked hit or miss against your grain.

## Practise it

Use the Power BI and Data Analytics lab, "Retail Sales challenge", to think about grain on the retail data, and the Data Analytics with Power BI Advanced assignment for a design write-up.

## Further study

- Microsoft Learn: Direct Lake overview
- Microsoft Learn: User-defined aggregations
- Microsoft Learn: Composite models in Power BI Desktop
