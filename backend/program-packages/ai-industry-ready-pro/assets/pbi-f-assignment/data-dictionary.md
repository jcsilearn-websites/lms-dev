# Kaveri Mart data dictionary

Kaveri Mart is a fictional grocery chain. All data is invented. Amounts are in rupees. The extract covers calendar year 2025.

| File         | Grain         | Notes                            |
| ------------ | ------------- | -------------------------------- |
| sales.csv    | one bill line | exported from the billing system |
| products.csv | one product   | unit_cost is the purchase cost   |
| stores.csv   | one store     | opened_on is the opening date    |

## Business rules from the store operations team

- Net sales of a line = quantity x unit_price x (1 - discount_pct / 100).
- Gross margin = net sales - quantity x unit_cost.
- The billing system sometimes exports a line twice. A bill_line_id identifies one line.
- Lines whose id starts with TEST were entered while training staff.
- A negative quantity records a return. Report returns separately from sales.
- No single bill line has ever sold more than 50 units.
- Dates are meant to be year-month-day; some terminals export day/month/year.

## What the team does not know

How to treat a line with no store, a product code that is not in the product list, or an unreadable payment mode. Decide, and record your decision.
