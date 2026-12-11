---

id: pbi-a-08
title: Analytics beyond reporting
minutes: 90
prerequisites:

- Mean, standard deviation and basic Python
- Line and scatter charts in Power BI

outcomes:

- Evaluate a forecast with a holdout set and compare it with a naive baseline
- Diagnose anomaly flags, including sensitivity and seasonal effects
- Apply k-means clustering and judge the number of clusters
- Design a what-if analysis with parameters and state its assumptions

---

## Core explanation

### Forecasting and anomaly detection

A **forecast** estimates future values from past patterns. A **trend** is the long-run direction, **seasonality** a repeating cycle (weekday, month) and **noise** what is left. Power BI offers forecasting on line charts in the Analytics pane, with a forecast length and a confidence interval. Before trusting it, test it:

1. Hold out the last periods and forecast them from the earlier data.
2. Compare the error with a **naive baseline**, such as "same as last week". A model that cannot beat it adds no value.
3. Report a **range**, and remember intervals widen further ahead.

Error measures: **MAE** (mean absolute error) is in the units of the data; **MAPE** (percentage) breaks when actual values are near zero.

**Anomaly detection** flags points outside an expected range. In Power BI it works on line charts of time series; it needs at least four points, does not combine with legends or multiple values, and cannot be used together with forecast lines. A **sensitivity** setting widens or narrows the expected band: higher sensitivity flags more points. A flag is a question, not a verdict. A festival spike is expected by someone who knows the calendar.

### Clustering and what-if analysis

**Clustering** groups similar rows without labels. **k-means** chooses k centres, assigns each point to the nearest centre, moves each centre to the mean of its points and repeats. It depends on the starting centres and on **scale**: a column measured in rupees will dominate one measured in visits unless you **standardise** (subtract the mean, divide by the standard deviation). It finds roughly round groups. Choose k with the **elbow** of within-cluster squared distance and, more importantly, with whether the segments are useful and stable. Some Power BI versions offer automatic clustering on visuals (feature availability not verified for this lesson); you can always compute clusters in Python or the warehouse and import the label.

**What-if analysis** asks how an outcome changes if an input changes. In Power BI a **numeric range parameter** creates a table of values (for example discount 0 to 30 percent in steps of 5) and a measure with the selected value; at most 1,000 unique values, beyond which values are sampled, and it is designed for measures.

```dax docs
Discount Scenario Sales =
VAR d = SELECTEDVALUE ( 'Discount'[Discount], 0 )
VAR uplift = 1 + 1.5 * d
RETURN SUM ( Sales[Amount] ) * uplift * ( 1 - d )
```

The factor 1.5 is an **assumption** about how demand reacts to price (an elasticity). It must be written on the page, ideally as a second parameter, or the chart looks like a fact.

### Choosing a method

Start from the decision, not from the technique. If the question is how much stock to order next week, you need a forecast with a range and an error you can explain. If the question is whether something unusual happened yesterday, you need an expected range and a person who will look at the flags. If the question is which customers to treat differently, segments are useful only if a different action follows for each. If the question is what happens if we change a price, a what-if is a calculation on stated assumptions and should be called that.

## Worked example

Daily sales of a fictional shop with a weekly cycle. The code compares a seasonal-naive forecast with a mean forecast on the last 7 days, then flags anomalies using a weekday-aware residual, then clusters customers.

```python runnable
from statistics import mean, median

weeks = [
    [100, 102, 98, 105, 130, 170, 160],
    [104, 101, 103, 108, 135, 176, 158],
    [103, 106, 100, 111, 133, 260, 165],
    [108, 107, 104, 112, 139, 181, 170],
]
train, actual = weeks[:3], weeks[3]
naive = train[-1]
flat = [mean(v for w in train for v in w)] * 7

def mae(f):
    return mean(abs(a - b) for a, b in zip(actual, f))

print(f"seasonal naive MAE {mae(naive):.1f}")
print(f"flat mean MAE      {mae(flat):.1f}")

for week_no, w in enumerate(weeks, 1):
    for day, value in enumerate(w):
        typical = median(x[day] for x in weeks)
        if abs(value - typical) > 0.25 * typical:
            print(f"anomaly week {week_no} day {day + 1}: {value} vs typical {typical}")
```

Output:

```text
seasonal naive MAE 20.1
flat mean MAE      23.3
anomaly week 3 day 6: 260 vs typical 178.5
```

Two lessons. The naive forecast used the week with the spike, so one unusual Saturday (260) inflates the error: clean or mark known events before forecasting. And the median, unlike the mean, stays close to normal despite the spike, so it is a better "typical" value.

k-means on two scaled features of six customers:

```python runnable
from statistics import mean, pstdev

pts = {"c1": (2, 500), "c2": (3, 600), "c3": (2, 550),
       "c4": (20, 5000), "c5": (22, 5200), "c6": (18, 4800)}
cols = list(zip(*pts.values()))
stats = [(mean(c), pstdev(c)) for c in cols]
z = {k: [(v - m) / s for v, (m, s) in zip(p, stats)] for k, p in pts.items()}

centres = [z["c1"], z["c2"]]
for _ in range(10):
    groups = [[], []]
    for k, p in z.items():
        d = [sum((a - b) ** 2 for a, b in zip(p, c)) for c in centres]
        groups[d.index(min(d))].append(k)
    centres = [[mean(z[k][i] for k in g) for i in range(2)] for g in groups]
print(groups)
```

Output:

```text
[['c1', 'c2', 'c3'], ['c4', 'c5', 'c6']]
```

Even though the two starting centres were near each other, the iterations separated the low and high spenders. With less clear data, run several starts and compare.

## Common mistakes

- Forecasting without a baseline or a holdout.
- Treating every anomaly flag as fraud or an error.
- Clustering unscaled columns, or reading a cluster label as a cause.
- Presenting a what-if curve as a prediction when its elasticity is guessed.
- Extrapolating far outside the observed range of the input.

## How this is done in industry

Analysts keep a forecast log: what was predicted, with what method, and what happened, which is the only honest way to improve. Anomaly alerts are tuned to cost: too many alerts get ignored. Segments are checked with the business ("would you treat these groups differently?") and re-validated as behaviour changes. Planning teams label every what-if with its assumptions. When accuracy matters, models move to Python or Fabric notebooks with version control, and Power BI presents the results.

A common failure is a forecast fitted across a one-off event, such as a pandemic or a store closure, which carries the shock into the future. Also watch for **data leakage**: using information that would not be known at forecast time, which makes tests look better than reality.

## Check yourself

1. Why compare a forecast with a naive baseline?
2. Increasing anomaly sensitivity does what?
3. Why standardise before k-means?
4. What must a what-if chart state?

### Answers

1. To show the method adds value over the simplest rule.
2. It narrows the expected range, so more points are flagged.
3. Otherwise the feature with larger numbers dominates distance.
4. Its assumptions, such as the elasticity, and the range tested.

## Do this now

Take any 28 daily values, hold out 7, and compare "same as last week" with the mean. You know it worked if you can state which has the lower MAE and one reason why.

## Practise it

Use the Power BI and Data Analytics lab, "Retail Sales challenge", to find an unusual day and explain it, then include a forecast evaluation in the Data Analytics with Power BI Advanced assignment.

## Further study

- Microsoft Learn: Use the Analytics pane in Power BI
- Microsoft Learn: Anomaly detection tutorial for Power BI
- Microsoft Learn: Use parameters to visualize variables
