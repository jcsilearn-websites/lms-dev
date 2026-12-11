---

id: pbi-p-04
title: Relationships in depth
minutes: 75
prerequisites:

- Star schema basics (facts and dimensions)
- CALCULATE and filter modifiers

outcomes:

- Compare cardinality types, cross filter directions and regular versus limited relationships
- Apply USERELATIONSHIP to analyse a role-playing date dimension
- Design a bridge table for a many-to-many relationship
- Diagnose totals that are not additive across a many-to-many link

---

## Core explanation

### Cardinality and filter direction

A model relationship links one column in one table to one column in another and carries filters along that path. It is **not** a database constraint: it does not stop bad data from loading.

**Cardinality** describes uniqueness at each end. One-to-many (or many-to-one) is the normal shape of a star schema: a dimension key is unique, the fact key repeats. One-to-one is rare and often means the tables could be merged. Many-to-many means neither side is unique.

**Cross filter direction** says which way filters travel. With **Single**, filters flow from the one side to the many side. With **Both** (bi-directional), they flow both ways. Both can slow queries and can create ambiguous paths, so use it only when a design needs it.

Power BI also classifies a relationship as **regular** or **limited**. It is limited when no side is guaranteed unique: any many-to-many cardinality, or a relationship across different storage sources in a composite model. In a regular one-to-many relationship, fact rows with no matching dimension row appear under a **blank** member. In a limited relationship such rows are dropped by inner-join behaviour, and `RELATED` cannot be used across it.

| Question                   | Regular 1:*           | Limited  |
| -------------------------- | --------------------- | -------- |
| Unmatched fact rows        | shown as blank member | left out |
| RELATED works              | yes                   | no       |
| One side guaranteed unique | yes                   | no       |

### Role-playing dimensions and many-to-many

A **role-playing dimension** is one dimension used for several purposes, such as a date table for order date and ship date. Only one relationship between two tables can be **active**. You may keep the other as **inactive** (a dashed line) and switch it on inside a measure with `USERELATIONSHIP`, or load a second copy of the dimension, such as `Ship Date`, with its own active relationship. Copies are simpler for report users who want to slice by both roles at once; inactive relationships keep one dimension.

A **many-to-many** link between two dimensions, such as customers and joint bank accounts, is modelled with a **bridge table**: one row per customer and account pair. The bridge has two one-to-many relationships, and one of them is set to filter in both directions so the filter can reach the fact table. `CROSSFILTER` can do this for a single measure instead of changing the model.

A related problem is **higher grain facts**, for example sales targets stored per category while the product dimension is per product. A many-to-many relationship on `Category` with single direction from the product table works, but filtering by a column below category, such as colour, would give a misleading total, so the measure should return blank at that level.

Before you create a relationship, check the two columns. They should have the same data type, and the column on the one side should have no duplicates and no blanks that you did not expect. Count the fact rows whose key has no match in the dimension. A small number often points to late-arriving master data, while a large number usually means that the wrong column was chosen or that the keys are formatted differently, for example with leading zeros in one table only.

Documentation is part of the model. A short note for each inactive or bidirectional relationship, saying which measure depends on it and why, stops a later editor from removing it or copying the pattern where it is not needed. Review the model view whenever a new fact table is added, because that is when a second filter path between two dimensions tends to appear.

## Worked example

Kaveri Mart ships orders some days after receiving them.

| Order | OrderDate  | ShipDate   | Amount |
| ----- | ---------- | ---------- | ------ |
| 1     | 2025-01-28 | 2025-02-02 | 500    |
| 2     | 2025-01-30 | 2025-01-31 | 300    |
| 3     | 2025-02-03 | 2025-02-05 | 700    |
| 4     | 2025-02-27 | 2025-03-04 | 400    |

The active relationship is `Sales[OrderDate]` to `'Date'[Date]`; the one on `ShipDate` is inactive.

```dax docs
Sales by Order Date = SUM ( Sales[Amount] )

Sales by Ship Date =
CALCULATE (
    [Sales by Order Date],
    USERELATIONSHIP ( Sales[ShipDate], 'Date'[Date] )
)
```

| Month | By order date | By ship date |
| ----- | ------------- | ------------ |
| Jan   | 800           | 300          |
| Feb   | 1,100         | 1,200        |
| Mar   | blank         | 400          |
| Total | 1,900         | 1,900        |

Both totals are 1,900 because every order has both dates; the months differ.

Now the bank example. Two accounts hold A1 = 1,000 and A2 = 400. The bridge says Asha owns A1, and Bala owns A1 and A2. With the bridge filtering correctly:

| Customer | Balance |
| -------- | ------- |
| Asha     | 1,000   |
| Bala     | 1,400   |
| Total    | 1,400   |

The total is **not** 2,400. The joint account A1 is counted once in the total, because "all customers" selects both accounts once each. Balances across a many-to-many link are **non-additive**. Say this on the report.

## Common mistakes

- Setting every relationship to Both "so filters work". This invites ambiguity and slow queries.
- Relating two fact tables directly with many-to-many cardinality. Add shared dimensions instead.
- Expecting `USERELATIONSHIP` to work when there is no relationship defined. It activates an existing one; it does not invent one.
- Using `USERELATIONSHIP` on a table protected by row-level security. Microsoft documents that it raises an error there.
- Leaving a one-to-many relationship in a model whose "one" side has duplicates after a data change: refresh fails.

## How this is done in industry

Modellers aim for a clean **star schema**: dimensions filter facts, single direction, with shared (conformed) dimensions between several fact tables. They hide key columns and name inactive relationships in documentation. For a bank or an insurer, bridge tables are normal, and the report states that segment totals overlap.

A general failure pattern: a model grows by adding bi-directional links one at a time until a slicer on one dimension unexpectedly filters another dimension through a fact table. Numbers change when an unrelated slicer is touched. The remedy is to return to single direction and add explicit `CROSSFILTER` or `TREATAS` logic only in the measures that need it. The trade-off is more DAX for more predictable behaviour.

## Check yourself

1. What happens to a fact row whose key has no dimension match in a regular one-to-many relationship?
2. Why is the balance total 1,400 and not 2,400?
3. What does `USERELATIONSHIP` need in order to work?
4. When would you prefer a second date table over an inactive relationship?

### Answers

1. It is grouped under a blank member of the dimension.
2. The joint account is one account; the total filters each account once.
3. An existing relationship between the two named columns.
4. When users want to slice or filter by both roles in the same visual.

## Do this now

Build the four-order table and a date table, create both relationships and the two measures, and show them by month. You are done when February shows 1,100 and 1,200.

## Practise it

Run "Project check" under "Power BI and Data Analytics" in the AI Skills Lab on a zipped Power BI project and read the model findings on relationships. The Power BI Practitioner assignment marks your model design.

## Further study

- Microsoft Learn: [Model relationships](https://learn.microsoft.com/en-us/power-bi/transform-model/desktop-relationships-understand)
- Microsoft Learn: [Many-to-many relationship guidance](https://learn.microsoft.com/en-us/power-bi/guidance/relationships-many-to-many)
- Microsoft Learn: [USERELATIONSHIP function](https://learn.microsoft.com/en-us/dax/userelationship-function-dax)
