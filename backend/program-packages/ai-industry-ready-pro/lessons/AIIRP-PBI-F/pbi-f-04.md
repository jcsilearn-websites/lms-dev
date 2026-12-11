---

id: pbi-f-04
title: Data modelling basics and the star schema
minutes: 60
prerequisites:

- The lesson Cleaning and shaping data with Power Query and M

outcomes:

- Explain grain, keys and the difference between fact and dimension tables
- Design a star schema from a flat table
- Compare relationship cardinality and filter direction choices
- Diagnose totals that appear under a blank row or are inflated

---

## Core explanation

### Grain and keys

The **grain** of a table is what one row represents: "one row per order line", "one row per store per day". State it before building anything. Every column in the table must be true at that grain, and every measure is computed from it. Mixing grains (a monthly target on daily sales rows) gives wrong totals.

A **key** is a column that identifies things. A **primary key** is unique in its own table, such as `product_key` in a product table. A **foreign key** repeats that value elsewhere to point back to it. A model relationship needs a unique column on its "one" side. If a lookup table has no unique column, add one, for example an index column in Power Query, and carry it to the other table.

A **natural key** comes from the source (an employee number); a **surrogate key** is a number you create for the model. Surrogate keys help when the natural key can change or is made of several columns.

Beware of what grain implies for measures. Quantity and amount can be added across any row. A unit price cannot: summing prices across order lines is meaningless. Account balances can be added across accounts but not across days.

### Star schema and relationships

A **star schema** has one or more **fact tables** (events or observations, long and growing) surrounded by **dimension tables** (the things you filter and group by: product, store, date). Drawn out, it looks like a star.

| Property | Fact table         | Dimension table      |
| -------- | ------------------ | -------------------- |
| Holds    | Events and numbers | Descriptions         |
| Rows     | Many               | Few                  |
| Keys     | Foreign keys       | Primary key          |
| Role     | Summarised         | Filtered and grouped |

Dimensions that split into further tables (product, subcategory, category) form a **snowflake**. Microsoft's guidance is that one denormalised dimension table is usually better in Power BI, because it is simpler to use and filters travel a shorter path.

A **relationship** carries filters from one table to another. Its **cardinality** is one-to-many (the common case), one-to-one or many-to-many. Its **cross filter direction** is Single (from the one side to the many side) or Both. Choosing Store = Chennai in a slicer filters the store table, which filters the sales table. Use Both only when needed, since it can slow queries and create ambiguous paths.

Only one **active** relationship can exist between two tables. If sales has an order date and a ship date, one relationship to the date table is active and the other inactive (a dashed line), used only when a calculation asks for it with `USERELATIONSHIP`.

Relationships do **not** enforce data integrity. If a fact row points to a product that does not exist in the dimension, Power BI adds a virtual **blank row** to the dimension and the amount appears under (Blank).

A **date table** has one row per day with year, month and quarter. It is a dimension like any other and the usual basis for time comparisons.

## Worked example

A flat export repeats the product details on every line.

| Line | Date  | Store | Product | Category    | Amount |
| ---- | ----- | ----- | ------- | ----------- | ------ |
| 1    | 1 Oct | South | Pens    | Stationery  | 120    |
| 2    | 1 Oct | South | Bags    | Accessories | 900    |
| 3    | 2 Oct | North | Pens    | Stationery  | 240    |
| 4    | 2 Oct | North | Bags    | Accessories | 450    |
| 5    | 3 Oct | South | Lamp    | Home        | 1800   |
| 6    | 3 Oct | North | Lamp    | Home        | 600    |

**Step 1, grain:** one row per order line.

**Step 2, dimensions:** product (name, category), store (name, region), date (day, month).

**Step 3, keys:** give each dimension a key (P1 Pens, P2 Bags, P3 Lamp) and keep only the keys plus numbers in the fact table.

**Step 4, relationships:** each dimension to the fact table, one-to-many, single direction.

| Table      | Columns                                                     |
| ---------- | ----------------------------------------------------------- |
| FactSales  | line_id, date_key, store_key, product_key, quantity, amount |
| DimProduct | product_key, name, category                                 |
| DimStore   | store_key, name, region                                     |
| DimDate    | date_key, date, month                                       |

Category totals are then Stationery 360, Accessories 1,350 and Home 2,400, a grand total of 4,110.

**Now break it.** Add a seventh line of 200 with `product_key` P99, which is not in DimProduct.

```python runnable
products = {"P1": "Stationery", "P2": "Accessories", "P3": "Home"}
lines = [("P1", 120), ("P2", 900), ("P1", 240), ("P2", 450),
         ("P3", 1800), ("P3", 600), ("P99", 200)]
totals = {}
for key, amount in lines:
    category = products.get(key, "(Blank)")
    totals[category] = totals.get(category, 0) + amount
print(totals, sum(totals.values()))
```

Output:

```text
{'Stationery': 360, 'Accessories': 1350, 'Home': 2400, '(Blank)': 200} 4310
```

The total is 4,310 and 200 sits under (Blank). The fix is to add the missing product or correct the key, not to hide the blank row.

## Common mistakes

- **One giant flat table.** It repeats descriptions, makes filters confusing and invites double counting.
- **Relating two fact tables directly.** Connect each to shared dimensions instead.
- **Many-to-many by accident.** It usually means a dimension key is not unique. Find the duplicates.
- **Bidirectional filters everywhere.** Results become hard to explain.
- **Ignoring the blank row.** It is a data quality signal.

## How this is done in industry

Data teams often design the star in a warehouse and let reports connect to it, so every analyst shares the same dimensions. Where there is no warehouse, Power Query creates the fact and dimension tables. Teams hide technical key columns from report users, name columns in business language and keep one shared date table.

The trade-off: a flat table is quick for a one-off, but each new question gets harder, while a star takes an extra hour up front and repays it. A common failure pattern is a many-to-many relationship added to "make the error go away", after which totals no longer match the source. Reconcile the report total with a source total after every model change.

## Check yourself

1. What is the grain of a table with one row per student per exam?
2. Why should DimProduct have one row per product key?
3. A report shows 5,000 under (Blank) in a sales by region chart. What does it mean?

### Answers

1. One row per student per exam. A student's total fee or hostel cost would not belong in that table.
2. It is the "one" side of the relationship; duplicates make the cardinality many-to-many and can fail a refresh.
3. Some sales rows have a region key with no match in the dimension. Find those keys and fix the data or the dimension.

## Do this now

Sketch a star schema for a college library: loans, books, students, dates. Write the grain of the fact table in one sentence and mark each relationship one-to-many. You are done when each dimension has a unique key and no dimension connects to another.

## Practise it

In the Retail Sales challenge, load the three files, set up relationships between orders, customers and products, and check that your model is a star. The Project check tab reviews the model. The Power BI Foundation assignment asks for a model diagram with the grain stated.

## Further study

- Microsoft Learn, Understand star schema and the importance for Power BI: https://learn.microsoft.com/en-us/power-bi/guidance/star-schema
- Microsoft Learn, Model relationships in Power BI Desktop: https://learn.microsoft.com/en-us/power-bi/transform-model/desktop-relationships-understand
