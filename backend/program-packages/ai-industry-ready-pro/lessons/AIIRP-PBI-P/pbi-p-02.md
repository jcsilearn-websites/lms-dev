---

id: pbi-p-02
title: CALCULATE and filter modifiers
minutes: 75
prerequisites:

- Row context and filter context (the previous lesson)

outcomes:

- Explain how CALCULATE adds, replaces and removes filters
- Calculate shares of totals with ALL, ALLEXCEPT and REMOVEFILTERS
- Compare a plain filter argument with KEEPFILTERS
- Write measures that use variables and iterators correctly

---

## Core explanation

### CALCULATE, ALL, ALLEXCEPT, REMOVEFILTERS, KEEPFILTERS

`CALCULATE ( expression, filter1, filter2, ... )` evaluates an expression in a **modified** filter context. Roughly, it does this: take the current filter context, perform context transition if a row context exists, apply the modifiers and filter arguments, then evaluate the expression.

A **filter argument** can be a Boolean condition or a table. The Boolean form `Sales[Category] = "Appliance"` is shorthand for a table filter over all values of that column. Therefore it **replaces** any filter already on that column, and leaves filters on other columns in place. Several filter arguments combine with AND. A Boolean filter argument cannot reference a measure; use `FILTER` for that.

A **filter modifier** changes how filtering works:

| Modifier        | Effect                                              |
| --------------- | --------------------------------------------------- |
| REMOVEFILTERS   | clears filters from a table or columns              |
| ALL             | clears filters; can also return a table             |
| ALLEXCEPT       | clears all filters on a table except listed columns |
| KEEPFILTERS     | intersects with the existing filter                 |
| USERELATIONSHIP | activates an inactive relationship                  |
| CROSSFILTER     | changes or disables filter direction                |

Microsoft recommends `REMOVEFILTERS` when your only aim is to remove filters, because its name states the intent. `ALL` is still needed when you want the table of all values, for example inside `RANKX`.

`ALLEXCEPT ( Sales, Sales[Region] )` means "remove every filter on `Sales`, but keep the one on `Region`". It is convenient when a table has many columns. Be careful: it keeps a filter only if there is a **direct** filter on that column. A neighbouring function, `ALLSELECTED`, removes the filters coming from inside the visual but keeps those from outside it, which suits "percentage of what the user selected".

`KEEPFILTERS` changes the replace behaviour into an **intersection**: both the existing filter and the new one must be true. If they do not overlap, the result is blank.

### Iterators and variables

An **iterator** (`SUMX`, `AVERAGEX`, `MINX`, `MAXX`, `COUNTX`, `FILTER`) evaluates an expression for each row of a table, then combines the results. Its first argument decides the grain. Calling a measure inside it triggers context transition for each row.

A **variable** is declared with `VAR` and used after `RETURN`. A variable is evaluated **once, in the context where it is defined**, not where it is used. Variables make a formula readable, avoid computing the same thing twice, and let you capture the outer value before changing context. They are constants after evaluation: wrapping a variable in `CALCULATE` does not change it.

When you read a `CALCULATE` expression written by someone else, work through it in a fixed order. First write down the filters the cell already has. Then, for each argument, say which column or table it touches and whether it replaces, removes or intersects. Only then compute the expression over the rows that remain. This habit finds most mistakes before you run anything, because the surprise is usually one filter that you assumed was still there or assumed had gone.

It also helps to test a new measure at three places: a detail cell, a subtotal and the grand total. A modifier that behaves well in a detail cell can behave differently on a total row, where the column you remove had no filter in the first place.

## Worked example

Kaveri Mart has one table `Sales` for this lesson.

| Region | Category  | Amount |
| ------ | --------- | ------ |
| North  | Grocery   | 300    |
| North  | Grocery   | 200    |
| North  | Appliance | 900    |
| South  | Grocery   | 400    |
| South  | Appliance | 600    |
| South  | Toys      | 100    |

The base measure and the variants are:

```dax docs
Total = SUM ( Sales[Amount] )
Region Total = CALCULATE ( [Total], REMOVEFILTERS ( Sales[Category] ) )
Grand Total = CALCULATE ( [Total], ALL ( Sales ) )
Keep Region = CALCULATE ( [Total], ALLEXCEPT ( Sales, Sales[Region] ) )
Appliance = CALCULATE ( [Total], Sales[Category] = "Appliance" )
Appliance Kept = CALCULATE ( [Total], KEEPFILTERS ( Sales[Category] = "Appliance" ) )
```

Look at the single cell of a matrix where the row header is North and the column header is Grocery. Its filter context is `Region = North` and `Category = Grocery`.

| Measure        | Filters in force      | Result |
| -------------- | --------------------- | ------ |
| Total          | North, Grocery        | 500    |
| Region Total   | North                 | 1,400  |
| Keep Region    | North                 | 1,400  |
| Grand Total    | none                  | 2,500  |
| Appliance      | North, Appliance      | 900    |
| Appliance Kept | Grocery and Appliance | blank  |

`Appliance` replaced the Grocery filter. `Appliance Kept` asked for rows that are both Grocery and Appliance, so none qualify.

A share of the region total:

```dax docs
Share of Region =
VAR CurrentSales = [Total]
VAR RegionSales =
    CALCULATE ( [Total], REMOVEFILTERS ( Sales[Category] ) )
RETURN
    DIVIDE ( CurrentSales, RegionSales )
```

For the North and Grocery cell this is 500 / 1,400 = **35.7%**. `DIVIDE` returns blank instead of an error if the denominator is zero.

Now the variable trap:

```dax docs
Wrong Grand =
VAR S = [Total]
RETURN CALCULATE ( S, ALL ( Sales ) )
```

In the North and Grocery cell this returns **500**, not 2,500. `S` was already computed in the cell's context.

## Common mistakes

- Expecting a Boolean filter to add to an existing filter on the same column. It replaces it. Use `KEEPFILTERS` when you want both.
- Using `ALL ( Sales )` for a share when users also filter by year. `ALL` removes the year filter too, so the denominator is all years.
- Writing a Boolean filter that mentions a measure, such as `[Total] > 100`. Use `FILTER` over a column or table.
- Filtering a whole large table (`FILTER ( Sales, ... )`) when a column filter would do. The column filter is usually cheaper and clearer.
- Defining a variable and then expecting later `CALCULATE` to change it.

## How this is done in industry

Experienced teams build a small set of **base measures** (Total, Quantity, Margin) and derive ratios and comparisons from them with `CALCULATE`, so a change of definition happens once. They name modifiers so that reviewers can see intent: `REMOVEFILTERS` for removal, `KEEPFILTERS` for intersection. Variables are used for any value that appears twice.

A general failure pattern: a "percentage of total" measure is tested only on an unfiltered page, then published. A user adds a region slicer and the percentages no longer add to 100%, because the denominator ignored the slicer, or the reverse. The remedy is to decide, in words, which filters the denominator should respect, choose `REMOVEFILTERS`, `ALLEXCEPT` or `ALLSELECTED` to match, and test with slicers on.

## Check yourself

1. A visual already filters `Category` to Toys. What does `CALCULATE ( [Total], Sales[Category] = "Grocery" )` return in the South row?
2. Why prefer `REMOVEFILTERS` over `ALL` for removing filters?
3. What does `KEEPFILTERS` return when the existing and new filters do not overlap?
4. Where is a variable evaluated?

### Answers

1. 400. The Boolean filter replaces the Toys filter on the same column and keeps the South filter.
   401. It states the intent clearly, while `ALL` also acts as a table function, which can confuse readers.
   402. Blank, because no row satisfies both.
   403. In the context where it is defined, once.

## Do this now

Enter the six-row table, add `Total`, `Grand Total`, `Appliance` and `Appliance Kept`, and show them in a matrix with `Region` on rows and `Category` on columns. You are done when North and Grocery shows 500, 2,500, 900 and an empty cell.

## Practise it

Use the Retail Sales challenge under "Power BI and Data Analytics" in the AI Skills Lab. The Power BI Practitioner assignment expects at least one share measure with an explained denominator.

## Further study

- Microsoft Learn: [CALCULATE function](https://learn.microsoft.com/en-us/dax/calculate-function-dax)
- Microsoft Learn: [KEEPFILTERS function](https://learn.microsoft.com/en-us/dax/keepfilters-function-dax)
- Microsoft Learn: [ALLEXCEPT function](https://learn.microsoft.com/en-us/dax/allexcept-function-dax)
