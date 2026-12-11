---

id: pbi-f-03
title: Cleaning and shaping data with Power Query and M
minutes: 60
prerequisites:

- The lesson Data types and sources

outcomes:

- Explain how Power Query records applied steps as M code
- Apply M functions to trim, standardise and de-duplicate messy rows
- Compare unpivot, merge and append and choose the right one for a task
- Diagnose problems in a query by using the data profiling tools

---

## Core explanation

### Power Query steps and the M language

**Power Query** is the data preparation engine in Power BI. Every click you make in the editor (remove a column, change a type) is added to the **Applied steps** list and written as code in the **M** language. You can read it in the **Advanced Editor**.

An M query is usually a `let ... in` expression. Each line names a value, most often a table, built from the line before.

```m docs
let
    Source = #table({"city", "qty"}, {{"Chennai", 4}, {"Salem", 0}}),
    NonZero = Table.SelectRows(Source, each [qty] > 0)
in
    NonZero
```

Points to remember:

- M is **case-sensitive**. `Table.SelectRows` works; `table.selectrows` does not.
- `each [qty] > 0` means "for each row, test the qty field".
- A step name with spaces is written `#"Removed Blanks"`.
- Evaluation is **lazy**: only the steps needed for the final result are computed.
- Because steps are code, a refresh replays them on new data. You clean once, not every month.

When the source is a database, Power Query tries to **fold** steps into the source query, so filtering happens on the server. Filtering and removing unused columns early helps both folding and speed.

### Cleaning and shaping data

**Cleaning** fixes wrong or inconsistent values. **Shaping** changes the layout of tables.

| Problem                          | Typical fix                                  |
| -------------------------------- | -------------------------------------------- |
| Extra spaces                     | `Text.Trim` or Format, Trim                  |
| Mixed case                       | `Text.Proper`, which capitalises each word   |
| Repeated rows                    | `Table.Distinct` or Remove duplicates        |
| Missing values                   | Replace, filter or keep as null deliberately |
| Columns for months               | Unpivot                                      |
| Related columns in another table | Merge queries                                |
| Same columns in several files    | Append queries                               |

**Unpivot** turns column headers into values. A wide sheet with Jan, Feb and Mar columns becomes rows with a month and an amount, which can be filtered and summed. **Merge** is a join: it brings matching columns from a second table. **Append** is a union: it stacks rows of the same shape.

Before fixing anything, look. On the **View** tab, turn on **Column quality**, **Column distribution** and **Column profile**. Quality shows the share of valid, error and empty values; distribution shows distinct and unique counts. By default the profile uses only the first 1,000 rows, so switch it to the entire data set before drawing conclusions.

## Worked example

A shop export has six rows with the usual problems.

| order_id | region                 | amount   |
| -------- | ---------------------- | -------- |
| O-101    | south + trailing space | 1,250.00 |
| O-102    | NORTH                  | 899.50   |
| O-103    | leading space + North  | 450      |
| O-102    | north                  | 899.50   |
| O-104    | South                  | (empty)  |
| O-105    | (null)                 | 300      |

If you simply add the amounts you get 3,799.00, which counts O-102 twice. Clean first, then remove duplicates.

```m docs
let
    Source = #table({"order_id", "region", "amount"}, {
        {"O-101", "south ", "1,250.00"},
        {"O-102", "NORTH", "899.50"},
        {"O-103", " North", "450"},
        {"O-102", "north", "899.50"},
        {"O-104", "South", ""},
        {"O-105", null, "300"}}),
    Trimmed = Table.TransformColumns(Source, {{"region",
        each if _ = null then "Unknown" else Text.Proper(Text.Trim(_)),
        type text}}),
    Typed = Table.TransformColumnTypes(Trimmed,
        {{"amount", Currency.Type}}, "en-IN"),
    Unique = Table.Distinct(Typed, {"order_id"})
in
    Unique
```

Walk through it. `Text.Trim` removes the spaces and `Text.Proper` makes every region `South` or `North`. The null region is labelled `Unknown`, which is more honest than dropping the order. The empty amount of O-104 converts to null, not zero. `Table.Distinct` on `order_id` keeps one row per order.

The result has five orders and a total of **2,899.50** (1,250 + 899.50 + 450 + 300). By region: North 1,349.50, South 1,250.00, Unknown 300.00. The difference from the naive total is exactly the duplicated 899.50.

> **Warning:** Microsoft's documentation says there is no guarantee which duplicate `Table.Distinct` keeps. If rows differ (a later correction, say), sort and `Table.Buffer` first, or group by the key and pick the latest date.

**Unpivot example.** A table with `store`, `Jan`, `Feb`, `Mar` for two stores has 2 rows. This call produces 6 rows, one per store and month, and keeps working when April appears.

```m docs
Table.UnpivotOtherColumns(Wide, {"store"}, "month", "units")
```

## Common mistakes

- **Removing duplicates before standardising.** `North` and `north` look different to Power Query, so they survive as two rows.
- **Replacing every blank with zero.** An unknown amount is not a zero sale; averages become wrong.
- **Merging on a non-unique key.** The result can multiply rows. Check the key is unique on the lookup side.
- **Unpivot by selecting month columns.** A new month is then ignored; unpivot "other columns" instead.
- **Cleaning in the source file by hand.** The fix is lost at the next export. Put it in the query.

## How this is done in industry

Analysts treat a query like code: give steps clear names, delete accidental ones, filter early and keep one query per table. Repeated logic goes into a function or a shared dataflow. Where possible, heavy cleaning is pushed to the database so everyone benefits.

The trade-off is convenience against transparency. Fixing a typo in a spreadsheet is quick but invisible; a replace step is visible and repeatable but needs maintenance as new variants appear. Many teams keep a small mapping table (messy value, correct value) and merge it in, so non-programmers can add a variant.

A typical failure: a source adds a column or renames one, and the refresh fails on a step that refers to the old name. Reducing hard-coded column lists and checking row counts after refresh limit the damage.

## Check yourself

1. What is the difference between merge and append?
2. Why should profiling not rely on the default setting for a large file?
3. A column has both `Madurai` and `madurai `. Which two functions fix it?

### Answers

1. Merge joins two tables on matching keys and adds columns. Append stacks rows from tables with the same columns.
2. By default it profiles only the first 1,000 rows, so errors further down are missed.
3. `Text.Trim` removes the space and `Text.Proper` sets consistent capitals. Case and spacing are separate problems.

## Do this now

Enter the six-row table above with **Enter data**, then reproduce the cleaning with buttons only. Open the Advanced Editor and compare your steps with the code. You are done when your total is 2,899.50.

## Practise it

The Retail Sales challenge in the AI Skills Lab, "Power BI and Data Analytics", gives you data with duplicates, blank and messy regions. Find and fix them in Power Query before answering. The Power BI Foundation assignment asks you to document your cleaning steps.

## Further study

- Microsoft Learn, Using the data profiling tools: https://learn.microsoft.com/en-us/power-query/data-profiling-tools
- Microsoft Learn, Table.Distinct: https://learn.microsoft.com/en-us/powerquery-m/table-distinct
- Microsoft Learn, Query evaluation and query folding: https://learn.microsoft.com/en-us/power-query/query-folding-basics
