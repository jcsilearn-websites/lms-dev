---

id: pbi-a-03
title: Microsoft Fabric overview
minutes: 90
prerequisites:

- SQL joins and aggregation
- Storage modes and composite models

outcomes:

- Explain how OneLake, lakehouses and warehouses store and serve the same Delta data
- Compare lakehouse and warehouse using engine, language, transaction and data-type criteria
- Design a medallion flow that uses Dataflow Gen2, a semantic model and the right serving layer
- Evaluate where a transformation or calculation should live

---

## Core explanation

### Lakehouse, warehouse and OneLake

**Microsoft Fabric** is a software-as-a-service analytics platform that bundles data engineering, warehousing, real-time analytics, data science, integration and Power BI over a shared capacity. **OneLake** is its single logical data lake for a tenant: items store their tables there, mostly in the open **Delta** format (Parquet files plus a transaction log). A **shortcut** makes data held elsewhere appear in OneLake without copying it.

Two stores dominate:

- A **lakehouse** holds files and tables. Engineers use Spark (Python, Scala, SQL). It also gets an automatically generated **SQL analytics endpoint** that is **read-only** T-SQL over the Delta tables.
- A **warehouse** is a T-SQL data warehouse with full read and write, stored procedures and **multi-table ACID transactions**.

| Criterion                | Lakehouse                   | Warehouse     |
| ------------------------ | --------------------------- | ------------- |
| Main language            | Spark, SQL for reading      | T-SQL         |
| Data types handled       | Structured and unstructured | Structured    |
| Multi-table transactions | No                          | Yes           |
| SQL endpoint writes      | No (read-only)              | Yes           |
| Typical user             | Data engineer               | SQL developer |

A useful first question from Microsoft's decision guide: do you need multi-table transactions, and is your data only structured? Yes to both points to a warehouse; otherwise a lakehouse is the default. Many designs use both, because either can query the other without copying data.

### Semantic models and dataflows gen2

A **semantic model** is the business layer: tables, relationships, measures, security and formatting that reports share. In Fabric it can use Import, DirectQuery or Direct Lake. Build one governed model per business subject and let many thin reports connect to it, instead of repeating logic in each report.

**Dataflow Gen2** is the low-code Power Query transformation tool in Fabric. Unlike the first-generation Power BI dataflow, it can write to **destinations** such as lakehouse tables or files, a warehouse, Azure SQL or Snowflake, it works inside pipelines, and (as of December 2026, new items) supports Git and CI/CD. It uses Spark or SQL compute behind the scenes and creates staging items in the workspace that you should leave alone.

A common structure is the **medallion** pattern: **bronze** (raw data as received), **silver** (cleaned and conformed) and **gold** (business-ready star schema). The semantic model reads gold.

Where should a piece of logic live? The rule of thumb is **as upstream as possible, as downstream as necessary**:

- Cleaning, deduplication and surrogate keys belong in the pipeline, notebook or warehouse, so every consumer benefits.
- A reusable aggregation or slicing column used by many models belongs in gold tables.
- Logic that depends on the report user's filter context, such as year-to-date or share of total, belongs in a DAX measure.

### Choosing the serving layer

Before you pick a serving layer, write down three things: who queries it, how fresh it must be, and what must happen when a load fails. A SQL developer team that expects an all-or-nothing load will be poorly served by a design that can only be changed from Spark. A data science team that reads raw files will be poorly served by a design that only exposes typed tables. It is normal to keep raw and cleaned data in a lakehouse and to publish the gold tables where the consumers are strongest. Record the choice and the reason, so that a later team does not move the data without knowing what depended on it. Also decide who may write to each layer: a report author should be able to read gold, but should not be able to change bronze.

## Worked example

Kaveri Retail receives daily sales files and a product master from its stores. A design:

1. **Bronze**: a pipeline copies the files to a lakehouse folder unchanged, with the load date in the path.
2. **Silver**: a notebook or Dataflow Gen2 types the columns, removes duplicate receipt lines and rejects rows with negative quantity into an exception table.
3. **Gold**: tables `FactSales`, `DimDate`, `DimStore`, `DimProduct` in a warehouse or lakehouse.
4. **Semantic model** in Direct Lake over gold; measures such as `Sales Amount` and `Sales YTD` defined once.

The deduplication in silver, written in SQL so you can test it:

```sql runnable
CREATE TEMP TABLE bronze_sales (receipt text, line int, qty int, amount numeric, loaded date);
INSERT INTO bronze_sales VALUES
  ('R1', 1, 2, 100, DATE '2026-12-01'),
  ('R1', 1, 2, 100, DATE '2026-12-02'),
  ('R1', 2, 1, 50,  DATE '2026-12-01'),
  ('R2', 1, -3, 90, DATE '2026-12-01');
SELECT receipt, line, qty, amount
FROM (
  SELECT *, row_number() OVER (PARTITION BY receipt, line ORDER BY loaded DESC) AS rn
  FROM bronze_sales
) d
WHERE rn = 1 AND qty > 0
ORDER BY receipt, line;
```

The query keeps the latest copy of each receipt line and drops the negative row: R1 line 1 (100) and R1 line 2 (50). Without the deduplication, the total would be 340 for the same data instead of 150, because the resent row and the invalid row would be added.

Choosing storage: the files include scanned invoices and clickstream JSON, and engineers use Python. That points to a lakehouse for bronze and silver. Finance needs stored procedures and an all-or-nothing monthly close across several tables, which points to a warehouse for gold.

## Common mistakes

- Treating the lakehouse SQL endpoint as writable. It is read-only; write with Spark, pipelines or dataflows.
- Rebuilding the same transformation in every report with Power Query instead of once upstream.
- Computing user-dependent ratios as columns in gold. A stored percentage cannot be correctly re-aggregated.
- Putting everything in one workspace, so engineers, report authors and viewers all share permissions.
- Assuming "single copy of data" means no copies at all. Import models and dataflow staging still copy.

## How this is done in industry

A platform team defines capacities, domains, workspaces per stage and naming. Data engineers own bronze and silver; analytics engineers own gold and the semantic model; business teams build thin reports on certified models. Pipelines orchestrate loads, and data quality checks run between layers with the failures counted and visible.

Trade-offs: warehouses suit SQL-first teams and transactional guarantees; lakehouses suit mixed data and Spark skills. Direct Lake needs Delta tables that are maintained (compaction of small files, sensible row groups). A frequent failure pattern is "lake sprawl": many ungoverned copies of the same entity in different lakehouses with different definitions. Defining one owner per gold table and certifying one semantic model per subject limits it.

## Check yourself

1. A team needs T-SQL stored procedures that update two tables atomically. Which store and why?
2. What is the difference between a shortcut and a copy?
3. Why should a profit-margin ratio be a measure and not a stored column in gold?
4. How is Dataflow Gen2 different from the first-generation dataflow regarding output?

### Answers

1. A warehouse, because it supports multi-table transactions and full T-SQL writes.
2. A shortcut references data where it is; a copy duplicates it and can diverge.
3. The ratio must be recomputed from sums at each filter context; summing or averaging stored row ratios gives wrong totals.
4. Gen2 can send results to destinations such as lakehouse or warehouse tables; the first generation stores in its own storage.

## Do this now

Draw (on paper) bronze, silver and gold for a source you know and label each transformation with where it runs and why. You know it worked if every transformation has exactly one place and no report repeats it.

## Practise it

Use the Power BI and Data Analytics lab, "Retail Sales challenge", to list the cleaning steps the data would need in silver, then bring the design into the Data Analytics with Power BI Advanced assignment.

## Further study

- Microsoft Learn: Microsoft Fabric decision guide, choose between Warehouse and Lakehouse
- Microsoft Learn: Differences between Dataflow Gen1 and Dataflow Gen2
- Microsoft Learn: OneLake medallion lakehouse architecture
