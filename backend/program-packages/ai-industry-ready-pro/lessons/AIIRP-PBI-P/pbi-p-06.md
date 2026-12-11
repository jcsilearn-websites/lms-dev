---

id: pbi-p-06
title: Performance tuning
minutes: 75
prerequisites:

- DAX evaluation context
- Relationships in depth

outcomes:

- Diagnose a slow visual by reading Performance Analyzer and DAX Studio timings
- Explain how VertiPaq compresses columns and why cardinality matters
- Apply data reduction steps to shrink an Import model
- Evaluate whether a query can be answered from an aggregation table

---

## Core explanation

### Performance Analyzer and DAX Studio

Tune by measuring first. **Performance Analyzer** (Optimize ribbon in Desktop, View menu when editing in the service) records how long each visual takes. Press **Start recording**, then **Refresh visuals**. Each visual shows durations for **DAX query** (time until the model returns results), **Direct query** (time at an external source), **Visual display** (drawing) and **Other** (preparing queries and waiting for other visuals). Visuals share a user interface thread, so a large "Other" often means the page has too many visuals. You can copy the visual's query or run it in **DAX query view**, and export the log as JSON.

**DAX Studio** is a free external tool for deeper analysis. Its **Server Timings** pane splits a query into:

| Metric     | Meaning                             |
| ---------- | ----------------------------------- |
| Total      | server time for the query           |
| SE         | storage engine time                 |
| FE         | formula engine time, Total minus SE |
| SE queries | number of storage engine requests   |
| SE cache   | cache hits                          |

The **storage engine** scans and aggregates compressed data. The **formula engine** does the rest of the DAX logic and is largely single threaded. A query that spends most of its time in FE, or issues very many storage engine queries, usually needs a better formula or model. Clear the cache before timing so that results are comparable, and run the query several times.

### VertiPaq, cardinality and aggregations

**VertiPaq** is the in-memory, column-oriented store used by Import tables. Each column is compressed on its own. Numbers can use **value encoding**; text and other types use **hash (dictionary) encoding**, where every distinct value gets an integer id. Runs of repeated ids compress further. The number of distinct values, the **cardinality**, drives the size of the dictionary and the width of the ids, so a high-cardinality column such as a timestamp to the second or a GUID key is often the largest in a model. DAX Studio's **View Metrics** shows memory by table and column, so you can find it.

Reduction steps from Microsoft's guidance: remove columns you do not need, load only the rows and history required, group to a higher grain where detail is not needed, split date and time into two columns, prefer Power Query columns to calculated columns, and turn off auto date/time.

An **aggregation table** stores pre-summarised rows. With user-defined aggregations, the detail table stays in **DirectQuery**, the aggregation table is usually **Import**, and shared dimensions are set to **Dual**. A query is redirected to the aggregation only if every grouping and filtering column and the requested summarisation are covered. Otherwise it goes to the detail source. Aggregation tables are hidden from report users, and row-level security must filter both tables.

Write each measurement down. A short log with the visual, the number of runs, the total, storage engine and formula engine times, and the change you made lets you say whether a change helped, and lets a reviewer repeat the test. Keep a change only if the improvement is clearly larger than the variation between runs, and confirm that the visual still returns the same numbers, since a faster measure that answers a different question is a defect.

## Worked example

A slow table visual shows Total = 1,200 ms and SE = 240 ms. Then FE = 960 ms, which is 80% of the time. Buying faster scans would help little; the DAX is the problem, for example a measure that iterates a large table and calls another measure for every row.

Compression depends on cardinality and ordering. The script below shows dictionary encoding and run-length counting on eight values:

```python runnable
cities = ["Pune", "Delhi", "Pune", "Delhi", "Chennai", "Pune", "Delhi", "Pune"]

def runs(codes):
    count = 0
    previous = None
    for c in codes:
        if c != previous:
            count += 1
        previous = c
    return count

ids = {v: i for i, v in enumerate(sorted(set(cities)))}
codes = [ids[v] for v in cities]
print("dictionary:", ids)
print("runs unsorted:", runs(codes))
print("runs sorted:", runs(sorted(codes)))
```

Output:

```text
dictionary: {'Chennai': 0, 'Delhi': 1, 'Pune': 2}
runs unsorted: 8
runs sorted: 3
```

Now cardinality. A one-year `OrderedAt` column to the second can hold up to 31,536,000 distinct values. Split into a date (at most 365) and a time rounded to the minute (at most 1,440), the two columns hold at most 1,805.

Aggregation grain: a detail table has 50,000,000 rows. Grouping by date (730), store (40) and product category (12) gives at most 730 x 40 x 12 = 350,400 rows, at least 142 times fewer.

| Query asks for              | Hits aggregation |
| --------------------------- | ---------------- |
| sales by month and category | yes              |
| sales by store and year     | yes              |
| sales by individual product | no               |
| list of order ids           | no               |

## Common mistakes

- Guessing the slow part instead of recording it.
- Timing with a warm cache and comparing with a cold one.
- Treating "Visual display" slowness as a DAX problem. Fewer data points or a simpler visual may be the cure.
- Keeping every source column "in case". Each costs memory and refresh time.
- Building an aggregation at a grain no visual uses, or forgetting its security filters.

## How this is done in industry

Teams set a page budget (for example, a maximum load time agreed with users), record a baseline before changes, and change one thing at a time. A **Best Practice Analyzer** in Tabular Editor is a common review aid. Large models use incremental refresh so that only recent partitions reload.

A general failure pattern: a model is fine in testing with one month of data and slow in production with five years. A calculated column holding a concatenated key and several bi-directional relationships grow with the data. Load tests with realistic volume catch this. The trade-off with aggregations is that they speed queries but add refresh work and a consistency risk between cache and source.

## Check yourself

1. Total is 900 ms and SE is 810 ms. Where would you look first?
2. Why does a timestamp column to the second compress poorly?
3. Why split date and time?
4. A visual groups by product, but the aggregation is by category. What happens?

### Answers

1. At the storage engine scans: columns, filters, grain and cardinality, since FE is only 90 ms.
2. Almost every row is a distinct value, so the dictionary is large and runs are rare.
3. The two columns together have far fewer distinct values than the combination.
4. The aggregation cannot answer it, so the query goes to the detail table.

## Do this now

Open any report of your own, start Performance Analyzer, refresh visuals and note the slowest visual with its largest duration category. You are done when you can name one change aimed at that category.

## Practise it

Run "Project check" under "Power BI and Data Analytics" in the AI Skills Lab and read its model findings. The Power BI Practitioner assignment asks for a short performance note.

## Further study

- Microsoft Learn: [Performance Analyzer](https://learn.microsoft.com/en-us/power-bi/create-reports/performance-analyzer)
- Microsoft Learn: [Data reduction techniques](https://learn.microsoft.com/en-us/power-bi/guidance/import-modeling-data-reduction)
- Microsoft Learn: [User-defined aggregations](https://learn.microsoft.com/en-us/power-bi/transform-model/aggregations-advanced)
- DAX Studio documentation: [Server Timings](https://daxstudio.org/docs/features/traces/server-timings-trace/)
