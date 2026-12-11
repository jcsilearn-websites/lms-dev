---

id: pbi-p-08
title: DAX patterns
minutes: 75
prerequisites:

- CALCULATE and filter modifiers
- Time intelligence and the date table

outcomes:

- Write ranking and running total measures
- Calculate an ABC classification from cumulative share
- Analyse cohort retention and RFM scores from order data
- Calculate support, confidence and lift for a basket pair

---

## Core explanation

### Ranking, ABC/Pareto and running totals

**Ranking** uses `RANKX ( table, expression, value, order, ties )`. The table must contain all items to rank, so remove the visual's own filter on the item, with `ALL` or `ALLSELECTED`:

```dax docs
Product Rank =
IF (
    HASONEVALUE ( 'Product'[Product] ),
    RANKX ( ALLSELECTED ( 'Product'[Product] ), [Sales],, DESC, DENSE )
)
```

The default order is descending and the default tie rule is `Skip`: after two items at rank 2, the next is 4. With `Dense` it is 3.

A **running total** over dates filters the date table to everything up to the last visible date:

```dax docs
Sales Running =
VAR LastDay = MAX ( 'Date'[Date] )
RETURN
    CALCULATE ( [Sales], FILTER ( ALL ( 'Date' ), 'Date'[Date] <= LastDay ) )
```

**ABC or Pareto analysis** sorts items by value, accumulates their share and labels them. A common rule is A up to 80% cumulative share, B up to 95%, C for the rest. The cut-offs are a business choice. The measure sums the values of all items that rank at least as high as the current one:

```dax docs
Cumulative Sales =
VAR ThisSales = [Sales]
RETURN
    SUMX (
        FILTER ( ALL ( 'Product'[Product] ), [Sales] >= ThisSales ),
        [Sales]
    )

ABC Class =
VAR Share = DIVIDE ( [Cumulative Sales], CALCULATE ( [Sales], ALL ( 'Product' ) ) )
RETURN SWITCH ( TRUE (), Share <= 0.8, "A", Share <= 0.95, "B", "C" )
```

Ties get the same cumulative value, which includes all tied items.

### Cohort, RFM and basket analysis

A **cohort** groups customers by when they first bought. Retention is the share of a cohort that buys again in a later month, month 0 being the first.

**RFM** scores each customer on **Recency** (days since the last purchase, lower is better), **Frequency** (number of orders) and **Monetary** value (total spend), measured at a chosen reference date.

```dax docs
Recency Days =
DATEDIFF ( MAX ( Sales[OrderDate] ), DATE ( 2025, 4, 1 ), DAY )
Frequency = DISTINCTCOUNT ( Sales[OrderID] )
Monetary = SUM ( Sales[Amount] )
```

**Basket analysis** asks which products are bought together. For items X and Y over N orders: **support** = orders with both / N; **confidence** of X to Y = orders with both / orders with X; **lift** = confidence / (orders with Y / N). Lift above 1 means they appear together more often than if independent. It does not show that one causes the other.

Each of these patterns depends on a definition that someone must choose, so state it beside the visual. For ranking, say which items are being ranked against each other and how ties are treated. For ABC classes, give the cut-offs and the period whose sales were used. For retention, say what makes a customer active in a month, such as at least one order that was not returned. For RFM, give the reference date and the way each of the three values is turned into a score. For basket rules, give the minimum number of orders below which a pair is not reported.

Check every pattern on a table small enough to work by hand, as in the example below. If the hand calculation and the measure disagree, look first at the filter context of the table being iterated: it is the usual reason a share is always 100% or a rank is always 1. Then test with a slicer applied and decide whether the classes or ranks should change with it. Both behaviours can be right, but the reader needs to know which one they are seeing. Record that decision in the measure's description.

## Worked example

Product sales (total 10,000):

| Product | Sales | Cumulative | Share % | Class |
| ------- | ----- | ---------- | ------- | ----- |
| Rice    | 4,200 | 4,200      | 42      | A     |
| Oil     | 2,600 | 6,800      | 68      | A     |
| Kettle  | 1,500 | 8,300      | 83      | B     |
| Soap    | 900   | 9,200      | 92      | B     |
| Pen     | 500   | 9,700      | 97      | C     |
| Toy     | 300   | 10,000     | 100     | C     |

Kettle crosses 80%, so under the rule `Share <= 0.8` it is B.

Eight orders from Kaveri Mart:

| Customer | Date   | Items               |
| -------- | ------ | ------------------- |
| C1       | 05 Jan | Bread, Butter       |
| C2       | 12 Jan | Bread, Milk         |
| C3       | 20 Jan | Milk                |
| C1       | 03 Feb | Bread, Butter, Milk |
| C4       | 14 Feb | Bread, Butter       |
| C5       | 25 Feb | Butter              |
| C2       | 09 Mar | Bread               |
| C4       | 18 Mar | Milk                |

The January cohort is C1, C2, C3. C1 returns in February and C2 in March, so retention is 33% in month 1 and 33% in month 2. The February cohort is C4 and C5; only C4 returns in March: 50%.

Bread appears in 5 orders, Butter in 4, both in 3. Support = 3/8 = 0.375. Confidence Bread to Butter = 3/5 = 0.60. Lift = 0.60 / (4/8) = 1.2. Confidence Butter to Bread = 3/4 = 0.75; its lift is also 1.2, because lift is symmetric.

On 1 April 2025, C4 last bought on 18 March (14 days), placed 2 orders; C3 last bought on 20 January (71 days), 1 order. C4 scores far better on recency.

## Common mistakes

- Ranking over the filtered table, which returns 1 for every row.
- Forgetting ties, or assuming `RANKX` breaks them.
- Letting the ABC measure recompute totals under a slicer without deciding whether classes should change with it.
- Defining a cohort by the first order **in the filtered period** instead of ever.
- Reading high confidence without lift. A very popular item gives high confidence with almost anything.
- Drawing conclusions from a handful of orders, as in this toy data.

## How this is done in industry

Retail and e-commerce teams use ABC for stock policy, RFM for campaign targeting and basket rules for shelf placement and recommendations. Cohort tables and RFM segments are often precomputed in the warehouse with SQL, since DAX iteration over millions of customers is slow; DAX is used for interactive slicing.

A general failure pattern: a campaign targets "customers who buy X also buy Y" based on lift calculated from very few baskets, and the lift is noise. Set a minimum support, and test with a controlled trial. Precomputing is faster but less flexible than measures that respond to filters.

## Check yourself

1. With default tie handling, what ranks follow two products tied at rank 3?
2. Why is lift needed besides confidence?
3. In the ABC table, what class is Soap and why?
4. Which cohort retention is 50%?

### Answers

1. The next rank is 5, since `Skip` is the default.
2. Confidence can be high only because the second item is popular; lift corrects for that.
3. B, since its cumulative share is 92%, above 80% and at most 95%.
4. The February cohort in month 1 (C4 of C4 and C5).

## Do this now

Recompute support, confidence and lift for Bread and Milk from the order table. You are done when you get support 0.25, confidence 0.40 and lift 0.80.

## Practise it

The Retail Sales challenge under "Power BI and Data Analytics" in the AI Skills Lab asks questions about repeat customers. The Power BI Practitioner assignment includes one pattern of your choice.

## Further study

- Microsoft Learn: [RANKX function](https://learn.microsoft.com/en-us/dax/rankx-function-dax)
- Microsoft Learn: [Visual calculations overview](https://learn.microsoft.com/en-us/power-bi/transform-model/desktop-visual-calculations-overview), another way to write running sums on a visual
