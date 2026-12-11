# Narmada Retail Finance data dictionary

Narmada Retail Finance is a fictional lender that finances purchases at partner shops. All data, names and phone numbers are invented. Amounts are in rupees. The data was extracted on 30 September 2026; treat that as today.

| File             | Grain                                              | Key columns            |
| ---------------- | -------------------------------------------------- | ---------------------- |
| loans.csv        | one loan                                           | loan_id                |
| instalments.csv  | one scheduled instalment (EMI) that has fallen due | loan_id, instalment_no |
| customers.csv    | one customer                                       | customer_id            |
| merchants.csv    | one partner shop                                   | merchant_id            |
| branches.csv     | one branch                                         | branch_code            |
| staff_access.csv | one user and one zone                              | user_email             |

## Business rules

- An instalment is overdue when it is unpaid, or paid short of emi_amount, after its due_date.
- Days past due (DPD) of a loan = days from the due date of its oldest instalment not fully paid to the extract date; 0 when none.
- Buckets: current, 1 to 30, 31 to 60, 61 to 90, over 90.
- Collection efficiency for a month = amount received against instalments due in that month / amount due in that month.
- The sample charges interest as flat simple interest to keep the arithmetic short. It is not a model of how any lender prices loans.
- Zone managers see their zone only. Head office sees all. An auditor sees the zones listed. Anyone else sees no rows.

## Privacy

The customer file holds names and phone numbers. The risk team has not asked for either in any report.
