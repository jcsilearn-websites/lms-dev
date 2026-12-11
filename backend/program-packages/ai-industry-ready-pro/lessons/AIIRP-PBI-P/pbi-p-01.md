---

id: pbi-p-01
title: DAX evaluation context
minutes: 75
prerequisites:

- Power BI Desktop basics (loading tables, creating a relationship, building a table visual)
- Writing simple DAX measures such as SUM and COUNTROWS

outcomes:

- Explain how row context and filter context differ and where each one comes from
- Calculate the result of a measure and a calculated column from a small table
- Diagnose wrong totals caused by missing or unexpected context transition
- Write iterator measures that choose the correct grain for an average

---

## Core explanation

### Row context and filter context

DAX (Data Analysis Expressions) is the formula language of Power BI semantic models. A formula has no value on its own. It gets one from its **evaluation context**, and there are two kinds.

A **filter context** is the set of filters that applies to the tables while an expression is evaluated. Slicers, filter panes, the row and column headers of a visual, and `CALCULATE` arguments all add to it. A measure such as `SUM ( Sales[Qty] )` adds up whatever rows survive the current filter context. Filters also travel through relationships, usually from the "one" side to the "many" side.

A **row context** is a "current row". It exists in two places: inside a calculated column, which is computed once for each row at refresh time, and inside an iterator such as `SUMX` or `FILTER`, which walks a table row by row. A row context lets you read `Sales[Qty]` as a single value. It does **not** filter anything.

That last sentence explains most surprises. In a calculated column on `Sales`, the expression `SUM ( Sales[Qty] )` ignores the current row and adds the whole column, because no filter exists.

| Aspect                | Row context                 | Filter context            |
| --------------------- | --------------------------- | ------------------------- |
| Meaning               | one current row             | set of filters            |
| Created by            | calculated column, iterator | visual, slicer, CALCULATE |
| Filters the model     | no                          | yes                       |
| Crosses relationships | only with RELATED functions | yes, by direction         |

To read a related table from a row context, use `RELATED` (from the many side to the one side) or `RELATEDTABLE` (from the one side to the many side).

### Context transition

**Context transition** is the conversion of the current row context into an equivalent filter context. It happens when `CALCULATE` (or `CALCULATETABLE`) is evaluated inside a row context. Each column value of the current row becomes a filter.

It also happens **implicitly** whenever you reference a measure inside a row context, because a measure is wrapped in `CALCULATE` automatically. So `[Revenue]` and `SUMX ( Sales, Sales[Qty] * Sales[Price] )` written directly into an iterator can give different answers, even though the measure has exactly that formula.

Two consequences matter in practice:

- Transition filters by **all** columns of the current row. If a table has two identical rows, both survive the filter, and a sum over them is doubled for each. A unique key column in a fact table prevents this.
- Transition is work. An iterator over millions of rows that calls a measure performs a transition per row, which is a common cause of slow visuals.

## Worked example

A fictional retailer, Kaveri Mart, has this `Sales` table and a `Product` table related on `Product`.

| OrderID | Region | Product | Qty | Price |
| ------- | ------ | ------- | --- | ----- |
| 1       | North  | Rice    | 4   | 60    |
| 2       | North  | Kettle  | 1   | 900   |
| 3       | South  | Oil     | 3   | 150   |
| 4       | South  | Rice    | 10  | 55    |
| 5       | North  | Oil     | 2   | 160   |

`Product` has `Category`: Rice and Oil are Grocery, Kettle is Appliance. The measures are:

```dax docs
Total Qty = SUM ( Sales[Qty] )
Revenue = SUMX ( Sales, Sales[Qty] * Sales[Price] )
```

`Revenue` iterates five rows: 240 + 900 + 450 + 550 + 320 = **2,460**. A visual grouped by `Region` shows North 1,460 and South 1,000, because each cell has its own filter context. Note that `SUM ( Sales[Qty] ) * SUM ( Sales[Price] )` would give 20 x 1,325 = 26,500, which is meaningless. The multiplication must happen row by row.

Now add two calculated columns to `Sales`:

```dax docs
Qty All = SUM ( Sales[Qty] )
Qty This Row = CALCULATE ( SUM ( Sales[Qty] ) )
```

`Qty All` shows **20** on every row. `Qty This Row` shows 4, 1, 3, 10 and 2, because `CALCULATE` turned each row into a filter.

Finally, choose the grain of an average. The category revenue is Grocery 1,560 and Appliance 900.

```dax docs
Avg per Line = AVERAGEX ( Sales, Sales[Qty] * Sales[Price] )
Avg per Product = AVERAGEX ( VALUES ( Sales[Product] ), [Revenue] )
Avg per Category = AVERAGEX ( VALUES ( 'Product'[Category] ), [Revenue] )
```

| Measure          | Rows iterated | Result |
| ---------------- | ------------- | ------ |
| Avg per Line     | 5 order lines | 492    |
| Avg per Product  | 3 products    | 820    |
| Avg per Category | 2 categories  | 1,230  |

All three are correct answers to different questions. In the last two, `[Revenue]` is a measure, so context transition filters the sales to the product or category being iterated.

## Common mistakes

- Writing `SUM` in a calculated column and expecting a per-row or per-group value. Add `CALCULATE`, or better, write a measure.
- Forgetting that a measure reference inside an iterator triggers transition, then being surprised when replacing it with its formula changes the result.
- Using transition on a table with duplicate rows.
- Storing aggregations in calculated columns. They are fixed at refresh and ignore slicers, while consuming memory.
- Reading a total row as the sum of the rows above it. The total is a separate evaluation with a wider filter context. For `Avg per Category` the total is 1,230, not 1,560 + 900.

## How this is done in industry

Teams keep calculations in **measures** and reserve calculated columns for values used to slice, group or relate. Reviewers ask of every iterator: what is the grain of the table being iterated, and is a measure being called per row? Analysts check a new measure against a tiny table with known answers before trusting it on millions of rows, using a table visual or a `EVALUATE` statement in DAX query view.

A general failure pattern: a report shows correct figures on each row but a wrong grand total, for example when a bonus rule applies per salesperson. The cause is that the rule was written to run once over the total's wider context. The fix is to iterate the salespeople explicitly with `SUMX ( VALUES ( ... ), ... )`. The trade-off is speed, since iteration over a very large list costs more than a single aggregation.

## Check yourself

1. Why does `SUM ( Sales[Qty] )` in a calculated column return the same value on every row?
2. What turns a row context into a filter context?
3. In the worked example, why is the average per category higher than the average per line?
4. When can context transition double count?

### Answers

1. A calculated column has a row context but no filter context on `Sales`, and a row context does not filter, so the whole column is added.
2. `CALCULATE` or `CALCULATETABLE`, including the implicit one around every measure reference.
3. Each category value is a total of several lines, and there are only two categories, so the divisor is smaller and the items larger.
4. When the table has duplicate rows. The filter built from one row also matches its copy.

## Do this now

In Power BI Desktop, use **Enter data** to create the five-row `Sales` table, then add `Total Qty`, `Revenue` and the column `Qty All`. Add a table visual by `Region`. You are done when North shows revenue 1,460 and every row of `Qty All` shows 20.

## Practise it

Use "Power BI and Data Analytics" in the AI Skills Lab (Retail Sales challenge) and state the grain of each average you compute. The Power BI Practitioner assignment asks you to justify your measures.

## Further study

- Microsoft Learn: DAX overview, the section on context. [DAX overview](https://learn.microsoft.com/en-us/dax/dax-overview)
- Microsoft Learn: [CALCULATE function](https://learn.microsoft.com/en-us/dax/calculate-function-dax)
