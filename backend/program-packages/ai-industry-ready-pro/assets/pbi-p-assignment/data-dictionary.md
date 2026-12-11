# Vaigai Digital data dictionary

Vaigai Digital is a fictional electronics retailer. All data is invented. Amounts are in rupees. The financial year runs April to March. Sales run from April 2024 to September 2026.

| File            | Grain                    | Key columns         |
| --------------- | ------------------------ | ------------------- |
| sales.csv       | one order, one product   | order_id            |
| returns.csv     | one return               | return_id, order_id |
| products.csv    | one product              | product_id          |
| stores.csv      | one store                | store_id            |
| targets.csv     | one month and one region | month, region       |
| user_access.csv | one user and one region  | user_email          |

## Business rules

- net_amount is the amount billed for the whole order line, after discount.
- Gross margin = net_amount - quantity x unit_cost.
- A return reverses the quantity returned at the average billed value per unit of that order.
- Targets are set by region and month and are never split by product or store.
- Head office users (region ALL) see every region. A regional manager sees only their own. A cluster lead sees each region listed for them.
- A user who is not in the access list must see no rows.

## Known problems reported by users

Finance says the sales total never matches. The operations team says some shipping times look impossible. Nobody has checked the other files.
