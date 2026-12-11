# Malaprabha Co-operative Bank data dictionary

Malaprabha Co-operative Bank is fictional. Every account, user and transaction is invented. Amounts are in rupees.

| File             | Grain                   | Notes                                      |
| ---------------- | ----------------------- | ------------------------------------------ |
| transactions.csv | one transaction attempt | April 2025 to September 2026, times in IST |
| accounts.csv     | one account             | age_band only, no names                    |
| branches.csv     | one branch              | district is the reporting group            |
| ab_test.csv      | one exposure record     | August 2026 experiment                     |

## Business rules

- Only successful transactions count toward value and volume. Failed and reversed ones are reported as a rate.
- dr_cr: DR is money leaving the account, CR is money entering it.
- The experiment: the variant showed a new prompt offering UPI AutoPay for bill payments. The outcome is autopay_enabled (1 or 0) within 7 days.
- A user must be in one group only. Staff accounts are used for testing the app.
- The product team will ship the prompt only if it raises enablement by at least 2 percentage points.
