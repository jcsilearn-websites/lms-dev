---

id: pbi-a-05
title: Tabular Editor and advanced modelling tools
minutes: 90
prerequisites:

- DAX CALCULATE and time intelligence
- Git and the PBIP project format

outcomes:

- Configure best-practice analyser rules and run them as a quality gate
- Design calculation groups with correct precedence, format strings and safeguards
- Compare calculation groups with field parameters and choose the right one
- Write DAX queries with DEFINE and EVALUATE to test measures and aggregations

---

## Core explanation

### Tabular Editor and the best-practice analyser

**Tabular Editor** is a tool for editing the metadata of a tabular model without loading all its data. The open-source 2.x edition connects to a model through Power BI Desktop's local engine or the XMLA endpoint, and edits many objects at once. Version 3 is a commercial product; check the current licence terms before you use it at work.

Its **Best Practice Analyzer** (BPA) checks the model against rules written as expressions over model objects, for example "a numeric column used in no relationship should not be summarised by default", "every measure has a format string" or "foreign key columns are hidden". TE2 ships with no rules of its own; teams load a rules file such as the community collection maintained for Power BI and adapt it. The command line can run it in a pipeline:

```text
TabularEditor.exe "Sales.SemanticModel\definition" -A "bpa-rules.json" -V
```

`-A` runs the analyser with the rules file and `-V` writes output in Azure DevOps logging format. The path form that loads a folder depends on your tool version, so test it once locally. Rule severity 2 is a warning and 3 an error on the command line. Treat rules as a team agreement: a rule you ignore every time should be removed or fixed, not tolerated.

### Calculation groups and field parameters

A **calculation group** is a table with one column whose items are reusable DAX transformations. Inside an item, `SELECTEDMEASURE()` stands for whatever measure is being evaluated. Without them, five measures times four time views needs twenty measures; with them, five measures plus four items.

```dax docs
-- Calculation items in a group "Time Calc", column "Calculation"
-- Current
SELECTEDMEASURE ()
-- YTD
CALCULATE ( SELECTEDMEASURE (), DATESYTD ( 'Date'[Date] ) )
-- PY
CALCULATE ( SELECTEDMEASURE (), SAMEPERIODLASTYEAR ( 'Date'[Date] ) )
-- YoY %
DIVIDE (
    SELECTEDMEASURE () - CALCULATE ( SELECTEDMEASURE (), SAMEPERIODLASTYEAR ( 'Date'[Date] ) ),
    CALCULATE ( SELECTEDMEASURE (), SAMEPERIODLASTYEAR ( 'Date'[Date] ) )
)
```

Rules to know:

- The model must have **discourage implicit measures** on; calculation items act only on explicit measures.
- **Precedence** orders several groups: the item of the **higher** precedence group is applied first, as the outer expression.
- A percentage item needs its own **format string expression** (for example `"0.0%"`); other items inherit the measure's format.
- Guard text measures with `ISNUMERIC ( SELECTEDMEASURE () )`; once a group exists, measures are typed as variant.
- **Selection expressions** (for no selection or multiple selection) control what happens when the user does not pick exactly one item.
- Row-level and object-level security cannot be defined on the calculation group table itself.

A **field parameter** is different: it lets a **report reader** choose **which fields or measures** appear in a visual, for example region or category on the axis. It is generated as a calculated table using `NAMEOF`. It switches the **field**; a calculation group switches the **calculation** applied to a measure. Limits include: no AI visuals or Q&A, no "select none", and no implicit measures.

### DAX query view

**DAX query view** (in Desktop and the service) runs DAX **queries**: `EVALUATE` returns a table, `DEFINE` declares query-scoped measures that exist only in the query. You can then push a tested measure into the model with **Update model with changes**. In Desktop projects, each query tab is saved as a `.dax` file in the `DAXQueries` folder, which makes tests reviewable.

Limits include 1,000,000 values or 15 MB per query, and 99,999 rows in the web view (as of December 2026).

### Testing combinations

Calculation groups multiply the number of results a user can see, so test them as combinations. Take two or three important measures, each with every item, and compare the values with hand calculations for one small period. Include a measure that returns text and a ratio that needs its own format, because those are where guards are usually missing.

## Worked example

You want to test a new margin measure before changing the model.

```dax docs
DEFINE
    MEASURE Sales[Margin %] =
        DIVIDE ( SUM ( Sales[Amount] ) - SUM ( Sales[Cost] ), SUM ( Sales[Amount] ) )
EVALUATE
    SUMMARIZECOLUMNS (
        'Date'[Year],
        "Amount", SUM ( Sales[Amount] ),
        "Cost", SUM ( Sales[Cost] ),
        "Margin %", [Margin %]
    )
ORDER BY 'Date'[Year]
```

Then verify by hand. With illustrative rows for 2025 (amount 1,200, cost 900) and 2026 (amount 1,500, cost 1,050) the expected margins are:

```python runnable
for year, amount, cost in [(2025, 1200, 900), (2026, 1500, 1050)]:
    print(year, f"{(amount - cost) / amount:.1%}")
total = (2700 - 1950) / 2700
print("total", f"{total:.1%}")
print("average of yearly margins", f"{(0.25 + 0.30) / 2:.1%}")
```

Output:

```text
2025 25.0%
2026 30.0%
total 27.8%
average of yearly margins 27.5%
```

The last line is the trap: the total margin is 27.8 percent because it uses total sums, not the 27.5 percent mean of the yearly ratios.

Precedence in action: suppose group A (precedence 20) holds `YTD` and group B (precedence 10) holds `Daily average` as `DIVIDE ( SELECTEDMEASURE (), COUNTROWS ( 'Date' ) )`. With both selected, the YTD expression is applied outermost, so the result equals the year-to-date of both the numerator and the day count. Reversing the precedences would divide a YTD total by only the days in the current context.

## Common mistakes

- Creating a calculation group and wondering why drag-and-drop column sums vanished: implicit measures are disabled by design.
- Forgetting a format string for a ratio item, so 0.125 appears with currency format.
- Using sideways references between items carelessly; a recursive pair is not supported.
- Using a field parameter when users need prior-year logic, or a calculation group when they need to choose a dimension.
- Treating a green BPA run as proof that numbers are correct. BPA checks structure and style.

## How this is done in industry

Rules live in the repository, run on every pull request and again before release. Teams keep a small set of agreed rules with a documented exception list. Calculation groups are owned by the model owner and documented with descriptions, because they change every measure that meets them. DAX test queries with expected values act as regression tests: run them after each deployment and compare. Tool choice (TE2, TE3, DAX Studio, SSMS) matters less than keeping metadata changes reviewable in text.

A typical failure: someone adds a second calculation group with a precedence that silently changes existing currency conversion or time logic. Test combinations, not only single items.

## Check yourself

1. Why does a calculation group not change an implicit sum?
2. Which precedence is applied as the outer expression?
3. A user must switch a bar chart between Region and Category. What do you build?
4. What do `DEFINE MEASURE` measures do to the model when you only run the query?

### Answers

1. Calculation items act on explicit measures through `SELECTEDMEASURE`; implicit aggregations are not measures, so Power BI discourages them.
2. The higher precedence group's item.
3. A field parameter on the two columns.
4. Nothing; they exist only for that query until you choose to update the model.

## Do this now

Write one DAX query that returns two measures by year and compare one total with a calculation by hand. You know it worked if your hand number matches the query to the same rounding.

## Practise it

Use the Power BI and Data Analytics lab, "Retail Sales challenge", to test measures, and add a calculation group design to the Data Analytics with Power BI Advanced assignment.

## Further study

- Microsoft Learn: Calculation groups in Analysis Services tabular models
- Microsoft Learn: Use field parameters in Power BI reports
- Microsoft Learn: DAX query view
- Tabular Editor documentation: Best Practice Analyzer and command-line options
