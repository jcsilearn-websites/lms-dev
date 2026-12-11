---

id: pbi-p-09
title: SQL for BI
minutes: 75
prerequisites:

- Basic SELECT, WHERE and ORDER BY

outcomes:

- Write joins and grouped queries that keep the correct rows
- Apply window functions for running totals, shares and ranking
- Diagnose inflated totals caused by joining at different grains
- Compare SQL grouping with filtering in a semantic model

---

## Core explanation

### SQL for analysts: joins, grouping, window functions

Much of a Power BI model's quality is decided in the source query. SQL shapes the data; the model and DAX then analyse it. Push filtering and reduction to the source where you can, so that less data is loaded (this also helps Power Query **query folding**, where steps are translated into a source query).

**Joins.** `INNER JOIN` keeps only matching rows. `LEFT JOIN` keeps every row of the left table and fills the right columns with `NULL` when there is no match. A condition on the right table in `WHERE` removes those `NULL` rows and turns the left join into an inner join; put it in the `ON` clause instead.

**Grouping.** `GROUP BY` produces one row per group. `WHERE` filters rows before grouping; `HAVING` filters groups after it. `COUNT(*)` counts rows, `COUNT(column)` counts non-null values. `SUM` of no values is `NULL`, so use `COALESCE` for zero.

**Grain.** Every table has a grain, the meaning of one row. Joining a coarse table (a target per category) to a detail table (sales lines) repeats the coarse value on every line, and summing it multiplies it. Aggregate each side to a common grain first.

**Window functions** compute over a set of rows related to the current row without collapsing it, written with `OVER ( PARTITION BY ... ORDER BY ... )`. Examples are `SUM`, `ROW_NUMBER`, `RANK`, `DENSE_RANK`, `LAG` and `LEAD`. In PostgreSQL they are allowed in the `SELECT` list and `ORDER BY`, so filter a window result in an outer query. When `ORDER BY` is present and no frame is given, the frame runs from the start of the partition to the current row **including ties**. Use `ROWS BETWEEN ...` with a unique ordering when you want strict row-by-row accumulation.

Check a query in small steps. Count the rows of the main table, then count again after each join: if the number grows when you expected a lookup, the joined table has more than one row per key. Compare the sum of an amount column before and after the join, and look for rows whose joined columns are `NULL` to find keys with no match. These checks take a minute and prevent most wrong totals.

Common table expressions, written with `WITH`, let you name each step, such as the monthly totals, and then build on it. A reader can run one step alone and compare it with a known figure. Choose names that state the grain, for example `sales_by_category_month`, so that the next join is made with the meaning of one row in mind. Avoid hiding a duplication problem with `DISTINCT`, which can also remove rows that are genuinely equal, such as two sales of the same amount on the same day.

## Worked example

This script is self-contained for PostgreSQL 17:

```sql runnable
CREATE TEMP TABLE product (product_id int PRIMARY KEY, name text, category text);
CREATE TEMP TABLE sale (sale_id int PRIMARY KEY, sale_date date, product_id int,
                        store text, amount numeric(10,2));
INSERT INTO product VALUES (1,'Rice','Grocery'), (2,'Oil','Grocery'),
                           (3,'Kettle','Appliance'), (4,'Toy','Toys');
INSERT INTO sale VALUES
 (1,'2025-01-05',1,'Chennai',200), (2,'2025-01-20',2,'Chennai',300),
 (3,'2025-02-03',3,'Madurai',900), (4,'2025-02-14',1,'Madurai',200),
 (5,'2025-02-14',2,'Chennai',500), (6,'2025-03-02',3,'Chennai',900);

SELECT p.category, COUNT(s.sale_id) AS sales, COALESCE(SUM(s.amount), 0) AS revenue
FROM product p LEFT JOIN sale s ON s.product_id = p.product_id
GROUP BY p.category ORDER BY revenue DESC;

WITH monthly AS (
  SELECT date_trunc('month', sale_date)::date AS month, SUM(amount) AS revenue
  FROM sale GROUP BY 1
)
SELECT month, revenue,
       SUM(revenue) OVER (ORDER BY month) AS running_total,
       ROUND(100 * revenue / SUM(revenue) OVER (), 1) AS pct_of_total,
       revenue - LAG(revenue) OVER (ORDER BY month) AS change
FROM monthly ORDER BY month;

SELECT sale_id, sale_date, amount,
       SUM(amount) OVER (ORDER BY sale_date) AS range_total,
       SUM(amount) OVER (ORDER BY sale_date, sale_id
                         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS rows_total
FROM sale ORDER BY sale_date, sale_id;
```

The first query returns Appliance 2 sales and 1,800, Grocery 4 and 1,200, Toys 0 and 0. The second returns:

| month   | revenue | running | pct  | change |
| ------- | ------- | ------- | ---- | ------ |
| 2025-01 | 500     | 500     | 16.7 | null   |
| 2025-02 | 1,600   | 2,100   | 53.3 | 1,100  |
| 2025-03 | 900     | 3,000   | 30.0 | -700   |

In the third, sales 4 and 5 share 14 February. `range_total` shows 2,100 on both, while `rows_total` shows 1,600 then 2,100.

Now the grain trap. With a target of 1,000 for Grocery and 2,000 for Appliance, joining targets to individual sales and summing the target gives 4,000 for each category: Grocery has four sales (4 x 1,000) and Appliance two (2 x 2,000). The correct query aggregates sales to category first, then joins, giving targets 1,000 and 2,000 against actuals 1,200 and 1,800.

**SQL and a model.** `GROUP BY category` fixes the grouping in the query. In Power BI you usually load detail or a deliberate grain and let relationships and filter context group at report time. A pre-grouped query cannot be sliced by a column you removed.

## Common mistakes

- Filtering the right table of a `LEFT JOIN` in `WHERE`.
- Summing a value after a one-to-many join (fan-out).
- Using `SELECT *` in a model source, loading unused columns.
- Assuming a result has an order without `ORDER BY`.
- Relying on the default window frame when ordering values repeat.

## How this is done in industry

Analysts write source queries as views or transformation models in the warehouse, so that many reports share one definition, and check row counts and totals against the source after each change. Reviewers read joins for grain first.

A general failure pattern: a new many-valued table is joined into a trusted query and revenue silently rises. A reconciliation test comparing the query total with the source total catches it. Putting logic in the database is reusable and fast but needs database access and change control; putting it in Power Query is local and quicker to change.

## Check yourself

1. Where do you filter groups with a total above 1,000?
2. Why did the target become 4,000?
3. What is the difference between `range_total` and `rows_total`?
4. Why can a `LEFT JOIN` lose rows?

### Answers

1. In `HAVING`.
2. The target was repeated once per matching sale, then summed.
3. The default frame includes tied rows; the explicit `ROWS` frame counts one row at a time.
4. A `WHERE` condition on the right table rejects the `NULL` rows.

## Do this now

Run the script and add a fourth query that ranks products within each store by revenue using `ROW_NUMBER`. You are done when the rank 1 product is Kettle for both Chennai and Madurai.

## Practise it

Use SQL to prepare one table for your Power BI Practitioner assignment, and compare its totals with the Retail Sales challenge data in the AI Skills Lab if you load it into a database.

## Further study

- PostgreSQL 17 documentation: [Window functions tutorial](https://www.postgresql.org/docs/17/tutorial-window.html)
- PostgreSQL 17 documentation: table expressions and aggregate functions
