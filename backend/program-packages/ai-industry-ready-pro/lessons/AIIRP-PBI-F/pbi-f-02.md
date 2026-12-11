---

id: pbi-f-02
title: Data types and sources
minutes: 60
prerequisites:

- The lesson The BI lifecycle and the analyst

outcomes:

- Explain the main Power BI data types and the errors a wrong type causes
- Compare file, database and online sources and how Power BI connects to them
- Apply type conversion with a culture so that dates and numbers parse correctly
- Evaluate whether Import or DirectQuery suits a stated need

---

## Core explanation

### Data types

A **data type** tells Power BI what kind of value a column holds. It decides what you may calculate, how data sorts and how much memory it takes.

| Type in Power BI      | Holds               | Note                     |
| --------------------- | ------------------- | ------------------------ |
| Whole number          | Integers, 64-bit    | Counts and keys          |
| Decimal number        | Floating point      | About 15 digits          |
| Fixed decimal number  | Four decimal places | Often used for money     |
| Text                  | Unicode characters  | Codes with leading zeros |
| Date, Date/time, Time | Calendar values     | Time can break joins     |
| True/false            | Boolean             | Flags                    |

A DAX **blank** stands for a missing value, similar to SQL null. It is not the same as zero or an empty string, even though comparisons can treat it that way.

Choose by meaning, not by appearance. A pin code and a phone number look numeric but you never add them, so store them as text. A leading zero in `007` is lost if it becomes a number.

Three behaviours surprise newcomers.

1. **Decimal numbers are approximate.** Many fractions cannot be stored exactly, so equality tests on decimals can fail. Use Fixed decimal number for money, or round deliberately.
2. **Case.** Power Query treats `Asha` and `ASHA` as different. The Power BI engine ignores case, so after loading, the two may display as one spelling.
3. **Spaces.** The engine trims trailing spaces but keeps leading ones. `" Dylan"` and `"Dylan"` stay different, which can break a relationship. Trim in Power Query.

Date/time columns carry a time of day. If a sales column holds `2026-10-05 14:32` and your date table holds midnight values, the join matches almost nothing. Convert to Date in Power Query when you only need the day.

### Data sources and connectors

A **connector** is the part of Power Query that knows how to read one kind of source. Power BI Desktop (a free Windows application) offers many through **Get data**.

| Family                    | Examples                 | Typical care                 |
| ------------------------- | ------------------------ | ---------------------------- |
| Files                     | Excel, CSV, JSON, folder | Layout changes break loads   |
| Databases                 | SQL Server, PostgreSQL   | Credentials, filtering early |
| Online services           | SharePoint, web, SaaS    | Sign-in and rate limits      |
| Fabric and Power Platform | Lakehouse, dataflows     | Shared, governed data        |

Some connectors are marked Beta or Preview; do not rely on them in production. A source also determines whether Power Query can push work back to it, called **query folding**. Databases commonly support folding; CSV and Excel files do not, so all their processing happens in the Power Query engine.

A **semantic model** has a storage mode.

- **Import** copies data into the model. Queries are fast, and the data is only as fresh as the last refresh. Scheduled refresh is limited to 8 times a day on shared capacity and 48 on Premium capacity (as of December 2026).
- **DirectQuery** leaves data in the source and sends a query when a visual needs it. It handles large or near real-time data, but speed depends on the source and some transformations and DAX functions are restricted.
- **Composite** mixes the two, table by table.

An on-premises source that the cloud service cannot reach needs a **data gateway**, a program installed inside the network that relays requests.

## Worked example

**Floating point.** Why would a total fail an equality test?

```python runnable
from decimal import Decimal
print(0.1 + 0.2 == 0.3)
print(0.1 + 0.2)
print(Decimal("0.1") + Decimal("0.2") == Decimal("0.3"))
```

Output:

```text
False
0.30000000000000004
True
```

The same idea explains why Fixed decimal number is safer for rupees than Decimal number: it keeps four fixed places instead of an approximation.

**Culture.** A CSV from an Indian system holds the text `03/04/2026`. Is it 3 April or 4 March?

```python runnable
from datetime import datetime
s = "03/04/2026"
print(datetime.strptime(s, "%d/%m/%Y").date())
print(datetime.strptime(s, "%m/%d/%Y").date())
```

Output:

```text
2026-04-03
2026-03-04
```

Both succeed, so no error warns you. In Power Query you state the culture when you convert types, so the intent is recorded in the query.

```m docs
let
    Source = #table({"order_date", "amount", "pin"},
        {{"03/04/2026", "1,250.50", "600001"},
         {"25/04/2026", "899.00", "007301"}}),
    Typed = Table.TransformColumnTypes(Source,
        {{"order_date", type date},
         {"amount", Currency.Type},
         {"pin", type text}},
        "en-IN")
in
    Typed
```

With `en-IN`, the first row becomes 3 April 2026 and 1,250.50. `Currency.Type` maps to Fixed decimal number. The pin stays text, so `007301` keeps its zeros. With `en-US`, `25/04/2026` would become an error because there is no month 25, while `03/04/2026` would silently become 4 March.

## Common mistakes

- **Trusting automatic type detection.** It samples rows, so a later row with `N/A` becomes an error. Check types and errors yourself.
- **Storing identifiers as numbers.** Leading zeros disappear and someone may sum them.
- **Joining Date/time to Date.** Matches fail without an error message; totals appear under blank.
- **Choosing DirectQuery by reflex.** Fresh data is attractive, but every click queries the source. Start with Import unless size or freshness requires otherwise.
- **Hard-coding a local file path.** The refresh fails when another person or a server cannot see `D:\Downloads`.

## How this is done in industry

Teams agree a **source contract**: which columns arrive, their types, their meaning and how often they update. Analysts connect to a curated database view or shared dataflow rather than to many exported spreadsheets, so one fix reaches every report. Credentials use service accounts managed by IT, not a student's or employee's personal password.

A typical trade-off: an Import model with a morning refresh is simple and fast, but a warehouse manager may need stock levels every few minutes. Teams then use DirectQuery for that one table or move to a Composite model, accepting more complexity.

A failure pattern to watch for: an upstream system starts sending dates in a new format. The refresh still succeeds for days 1 to 12 and fails or swaps month and day for the rest. Row counts and a check for future dates catch it early.

## Check yourself

1. Why should a bank account number be stored as text?
2. A relationship between Sales and Customer shows blank names for many rows although the codes look the same. Name two causes.
3. When would you choose DirectQuery over Import?

### Answers

1. It is an identifier, not a quantity. Arithmetic is meaningless, leading zeros matter and very long values may lose precision as numbers.
2. Leading spaces in one table, or different types on the two key columns. Case differences alone would not cause it in the loaded model, since the engine ignores case.
3. When the data is too large to import even after trimming it, or users need near real-time values. Otherwise Import is usually faster and more flexible.

## Do this now

Create a CSV with five rows holding a date as `dd/mm/yyyy`, a rupee amount with a comma and a code with a leading zero. Load it in Power BI Desktop, choose Transform data and set types using the locale for India. You are done when the date shows the correct month and the code still starts with zero.

## Practise it

Open the AI Skills Lab, "Power BI and Data Analytics", and download the Retail Sales files. Note which columns you would type as text, number or date before loading. The Power BI Foundation assignment asks you to justify your data types.

## Further study

- Microsoft Learn, Data types in Power BI: https://learn.microsoft.com/en-us/power-bi/transform-model/desktop-data-types
- Microsoft Learn, Data sources in Power BI Desktop: https://learn.microsoft.com/en-us/power-bi/connect-data/desktop-data-sources
- Microsoft Learn, Semantic model modes in the Power BI service: https://learn.microsoft.com/en-us/power-bi/connect-data/service-dataset-modes-understand
