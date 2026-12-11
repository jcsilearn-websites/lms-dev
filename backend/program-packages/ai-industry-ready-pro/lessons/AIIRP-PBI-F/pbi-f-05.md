---

id: pbi-f-05
title: DAX basics
minutes: 60
prerequisites:

- The lesson Data modelling basics and the star schema

outcomes:

- Compare measures with calculated columns and choose the right one
- Write measures using SUM, SUMX, DIVIDE, COUNTROWS and DISTINCTCOUNT
- Apply CALCULATE to change the filter context of a measure
- Calculate a ratio correctly and explain why an average of ratios differs

---

## Core explanation

### Measures versus calculated columns

**DAX** (Data Analysis Expressions) is the formula language of the Power BI model. Two of the things you can create with it are often confused.

A **calculated column** adds a value to every row of a table. It is computed at data refresh, stored in the model and does not change when a user clicks a slicer. A **measure** is computed when a visual asks for it, over whatever rows are currently selected, and is not stored.

| Aspect       | Calculated column    | Measure           |
| ------------ | -------------------- | ----------------- |
| Computed     | At refresh           | When used         |
| Stored       | Yes, uses memory     | No                |
| Evaluated in | Row context          | Filter context    |
| Used for     | Slicing and grouping | Values in visuals |

**Row context** means "the current row". **Filter context** means "the set of rows left after all filters", from slicers, the axis of a chart, the page and the query itself. The same measure gives different numbers in each cell of a matrix because each cell has its own filter context.

Rule of thumb: if you want to group or filter by it (for example a price band), make a column, preferably in Power Query. If you want to add up or compare, make a measure. A **custom column** in Power Query is computed with M before data reaches the model.

### Basic DAX functions

| Function                   | What it does                             |
| -------------------------- | ---------------------------------------- |
| `SUM(column)`              | Adds a column                            |
| `SUMX(table, expression)`  | Evaluates per row, then adds             |
| `COUNTROWS(table)`         | Counts rows                              |
| `DISTINCTCOUNT(column)`    | Counts different values                  |
| `DIVIDE(a, b, alternate)`  | Divides safely                           |
| `CALCULATE(expr, filters)` | Evaluates under changed filters          |
| `RELATED(column)`          | Fetches from the one side in row context |

`DIVIDE` returns a blank, or your alternate result, when the denominator is zero, instead of an error. `SUMX` is an **iterator**: it walks a table row by row. `CALCULATE` evaluates an expression with modified filters. A filter you give on a column replaces any existing filter on that column; `REMOVEFILTERS` (or `ALL`) clears filters, which is useful for shares of a total.

When a measure gives an unexpected number, check it in a small table visual with one filter at a time, so that you can see which filter context each value was calculated in.

## Worked example

Use this Sales table, one row per order line.

| Line | Store | Product | Qty | Price | Unit cost |
| ---- | ----- | ------- | --- | ----- | --------- |
| 1    | South | Pens    | 10  | 12    | 8         |
| 2    | South | Bags    | 2   | 450   | 300       |
| 3    | North | Pens    | 20  | 12    | 8         |
| 4    | North | Bags    | 1   | 450   | 300       |
| 5    | South | Lamp    | 3   | 600   | 480       |
| 6    | North | Lamp    | 1   | 600   | 480       |

```dax docs
Revenue = SUMX ( Sales, Sales[Qty] * Sales[Price] )
Cost = SUMX ( Sales, Sales[Qty] * Sales[UnitCost] )
Margin % = DIVIDE ( [Revenue] - [Cost], [Revenue] )
South Revenue = CALCULATE ( [Revenue], Sales[Store] = "South" )
Store Share % =
DIVIDE ( [Revenue], CALCULATE ( [Revenue], REMOVEFILTERS ( Sales[Store] ) ) )
Products Sold = DISTINCTCOUNT ( Sales[Product] )
```

Why `SUMX`? `SUM(Sales[Qty]) * SUM(Sales[Price])` would be 37 times 2,124, which has no meaning. The multiplication must happen row by row.

| Store | Revenue | Cost  | Margin % | Share % |
| ----- | ------- | ----- | -------- | ------- |
| North | 1,290   | 940   | 27.13    | 31.39   |
| South | 2,820   | 2,120 | 24.82    | 68.61   |
| Total | 4,110   | 3,060 | 25.55    | 100.00  |

In a matrix by store, `South Revenue` shows 2,820 in **both** the North and South rows, because the filter on Store is replaced. That surprises many people and is correct behaviour.

**The average-of-ratios trap.** Suppose you add a calculated column with each line's margin percentage and average it.

```python runnable
rows = [(10, 12, 8), (2, 450, 300), (20, 12, 8),
        (1, 450, 300), (3, 600, 480), (1, 600, 480)]
revenue = sum(q * p for q, p, c in rows)
cost = sum(q * c for q, p, c in rows)
print(round(100 * (revenue - cost) / revenue, 2))
print(round(100 * sum((p - c) / p for q, p, c in rows) / len(rows), 2))
```

Output:

```text
25.55
28.89
```

The true margin is 25.55 percent. The average of line percentages, 28.89, treats a 120 rupee line the same as an 1,800 rupee line. Aggregate first, then divide.

## Common mistakes

- **A column where a measure belongs.** A stored ratio cannot be re-summarised and averaging it misleads.
- **Dividing with `/` without a guard.** A zero denominator shows errors or infinity.
- **Summing prices or percentages.** Not every numeric column is additive.
- **Expecting `CALCULATE` to add to an existing filter.** It replaces filters on the same column unless you use `KEEPFILTERS`.
- **Relying on implicit measures** (dragging a column to a visual). An explicit measure has a name, a definition and can be reused.

## How this is done in industry

Teams create a small set of **base measures** (Revenue, Cost, Units) and build others on them, so a change in the definition of revenue flows everywhere. Measures are named in business language, formatted once and grouped in folders. Reviewers test totals against a hand-computed or SQL figure. DAX query view and Performance Analyzer help find slow measures.

A trade-off: a calculated column can make a query faster for grouping but increases model size and refresh time. A frequent failure pattern is a total row that does not equal the sum of the rows above it, as with ratios or distinct counts. That is correct for those measures; explain it rather than forcing it.

## Check yourself

1. When would you prefer a calculated column to a measure?
2. What does `DIVIDE(5, 0)` return?
3. Why can `Distinct customers` by month not be added up to a yearly figure?

### Answers

1. When you need the value to group, filter or slice rows, such as an age band, rather than to aggregate.
2. A blank, since no alternate result was given. With a third argument it returns that value.
3. A customer who bought in two months is counted in each, so the sum counts them twice. The yearly measure counts distinct customers across the whole year.

## Do this now

Type the six rows into **Enter data**, create the measures above and place Revenue, Margin % and Share % in a matrix by Store. You are done when the totals read 4,110, 25.55 and 100.

## Practise it

Open the AI Skills Lab, "Power BI and Data Analytics". Answer the Retail Sales challenge with measures, not dragged columns, and use Project check to see whether your measures use `CALCULATE` and `DIVIDE`. The Power BI Foundation assignment asks for documented measures.

## Further study

- Microsoft Learn, CALCULATE function (DAX): https://learn.microsoft.com/en-us/dax/calculate-function-dax
- Microsoft Learn, SUMX function (DAX): https://learn.microsoft.com/en-us/dax/sumx-function-dax
- Microsoft Learn, Calculation options in Power BI Desktop: https://learn.microsoft.com/en-us/power-bi/transform-model/desktop-calculations-options
