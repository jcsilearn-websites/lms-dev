---

id: pbi-p-03
title: Time intelligence and the date table
minutes: 75
prerequisites:

- CALCULATE and filter modifiers

outcomes:

- Design a date table that satisfies the requirements for time intelligence
- Write year-to-date, prior-year and rolling-window measures
- Calculate month-on-month and year-on-year growth from monthly figures
- Diagnose wrong time comparisons caused by incomplete periods or gaps

---

## Core explanation

### A proper date table

**Time intelligence** means calculations that shift or accumulate over periods: year to date, same period last year, rolling three months. In DAX the classic functions work on a **date table**: a dimension with one row per day and descriptive columns such as year, month and quarter.

For classic time intelligence the date column must hold **unique** values, **no blanks**, and **contiguous** dates with no gaps; a Date/Time column must have the same time in every row. You mark the table with **Mark as date table**, and Power BI validates these rules. Cover complete years, from 1 January of the first year to 31 December of the last. Relate the date column to the date column of each fact table, and make sure fact dates carry no time part.

```dax docs
Date =
ADDCOLUMNS (
    CALENDAR ( DATE ( 2024, 1, 1 ), DATE ( 2025, 12, 31 ) ),
    "Year", YEAR ( [Date] ),
    "MonthNo", MONTH ( [Date] ),
    "Month", FORMAT ( [Date], "MMM" ),
    "Fiscal Year", "FY" & ( YEAR ( [Date] ) + IF ( MONTH ( [Date] ) >= 4, 1, 0 ) )
)
```

Set `Month` to sort by `MonthNo`, otherwise April comes first alphabetically. Many Indian companies use a fiscal year from April to March, hence the `Fiscal Year` column: May 2025 is in FY2026 under this naming.

Power BI Desktop has an **Auto date/time** option that creates hidden date tables for every date column. It is easy but increases model size and is hard to control, so turn it off in serious models. As of December 2026 Microsoft also documents **calendar-based time intelligence**, in preview, which defines calendars on a table, supports week-based and retail calendars and tolerates sparse dates. This lesson teaches the classic functions, which are generally available.

### Time intelligence functions

These functions return a set of dates that you pass to `CALCULATE`, or wrap that pattern up.

| Function           | What it gives                                  |
| ------------------ | ---------------------------------------------- |
| TOTALYTD, DATESYTD | dates from year start to the last visible date |
| SAMEPERIODLASTYEAR | the visible dates, one year earlier            |
| DATEADD            | the visible dates shifted by n intervals       |
| DATESINPERIOD      | a window of n intervals from a date            |
| PARALLELPERIOD     | whole periods shifted by n intervals           |

`DATEADD` needs contiguous dates in the current context. `PARALLELPERIOD` returns **complete** periods, so shifting a single month by a year returns the whole month or year at the chosen interval, not just the visible days.

A time measure answers a question about the dates visible in the current cell, so always check what those dates are. In a month row they are the days of that month. On a year row they are the whole year, and on the grand total they may be every day in the date table. `SAMEPERIODLASTYEAR` shifts whatever is visible, which is why the same measure can compare a month with a month in one row and several years with several years on the total.

A practical check is to add temporary measures that show the first and last visible date, `MIN ( 'Date'[Date] )` and `MAX ( 'Date'[Date] )`, beside the result. Once you can see the window, most unexpected values explain themselves. Remove these helper measures, or hide them, before you publish the report.

## Worked example

Monthly sales for Kaveri Mart (rupees in thousands):

| Month | 2024 | 2025 |
| ----- | ---- | ---- |
| Jan   | 100  | 130  |
| Feb   | 120  | 126  |
| Mar   | 110  | 143  |
| Apr   | 130  | 117  |
| May   | 150  | 180  |
| Jun   | 140  | 154  |

```dax docs
Sales = SUM ( Fact[Amount] )
Sales YTD = TOTALYTD ( [Sales], 'Date'[Date] )
Sales PY = CALCULATE ( [Sales], SAMEPERIODLASTYEAR ( 'Date'[Date] ) )
Sales YoY % = DIVIDE ( [Sales] - [Sales PY], [Sales PY] )
Sales PM = CALCULATE ( [Sales], DATEADD ( 'Date'[Date], -1, MONTH ) )
Sales 3M =
    CALCULATE (
        [Sales],
        DATESINPERIOD ( 'Date'[Date], MAX ( 'Date'[Date] ), -3, MONTH )
    )
Sales FYTD = TOTALYTD ( [Sales], 'Date'[Date], "3-31" )
```

The third argument of `TOTALYTD` and `DATESYTD` is the **year end date**; it is a locale-dependent string, so "3-31" assumes a month-day locale. Results for 2025:

| Month | Sales | YTD | PY  | YoY % | vs prior month % | 3M  |
| ----- | ----- | --- | --- | ----- | ---------------- | --- |
| Mar   | 143   | 399 | 110 | 30.0  | 13.5             | 399 |
| Apr   | 117   | 516 | 130 | -10.0 | -18.2            | 386 |
| May   | 180   | 696 | 150 | 20.0  | 53.8             | 440 |
| Jun   | 154   | 850 | 140 | 10.0  | -14.4            | 451 |

Check May by hand. YTD is 130 + 126 + 143 + 117 + 180 = 696. YoY is (180 - 150) / 150 = 20%. The rolling window is March to May, 143 + 117 + 180 = 440. The fiscal year to date for May 2025 is April plus May, 297, because the fiscal year began on 1 April.

Year-to-date growth is not the average of monthly growth. Up to June, YTD 2025 is 850 against 750, which is 13.3%, even though single months range from -10% to 30%.

## Common mistakes

- Using a date column from the fact table. Missing days break `DATEADD`, and unused periods vanish.
- Comparing an incomplete current month with a complete month last year. If data ends on 10 June 2025, `Sales PY` for June can include all of June 2024. Restrict the prior period to dates with data, for example by filtering `'Date'` to days up to the last sale date.
- Forgetting to sort month names by month number.
- Using `TOTALYTD` for a fiscal year without the year end argument.
- Showing future dates: a date table to December makes YTD flat lines into the future. Hide those with a measure test.

## How this is done in industry

Organisations usually have one **conformed** date table, built in the data warehouse or in Power Query, with fiscal periods and holiday flags, reused by every model. A finance team agrees in writing what "this year" means. Analysts verify a new time measure against a spreadsheet for a closed month.

A general failure pattern: a dashboard shows a sharp fall at the start of every month. Nothing is wrong with sales; the current month is partial while the comparison month is full. The fix is a "comparable days" rule and a visible "data up to" date. The trade-off is slightly more complex DAX against fewer false alarms.

## Check yourself

1. Which three properties must the date column have for classic functions?
2. For June 2025 above, what are YTD and YoY %?
3. Why is the year end argument needed for April-March fiscal years?
4. Why can a current-month YoY look falsely negative?

### Answers

1. Unique, no blanks, contiguous (and one time of day if it is Date/Time).
2. YTD 850; YoY (154 - 140) / 140 = 10%.
3. The default year ends on 31 December, so the YTD would start in January.
4. The current month is partial, while the prior-year month contains all its days.

## Do this now

Create the `Date` table above, mark it as a date table, and add a card for `COUNTROWS ( 'Date' )`. You are done when it shows 731, since 2024 is a leap year.

## Practise it

Use the Retail Sales challenge in the AI Skills Lab and name a month for each comparison. Your Power BI Practitioner assignment requires at least one time intelligence measure.

## Further study

- Microsoft Learn: [Implement time-based calculations in Power BI](https://learn.microsoft.com/en-us/power-bi/transform-model/desktop-time-intelligence)
- Microsoft Learn: [Set and use date tables](https://learn.microsoft.com/en-us/power-bi/transform-model/desktop-date-tables)
- Microsoft Learn: [Time intelligence functions](https://learn.microsoft.com/en-us/dax/time-intelligence-functions-dax)
