---

id: pbi-a-07
title: Copilot and LLM-assisted DAX and SQL
minutes: 90
prerequisites:

- DAX filter context
- SQL joins and grouping

outcomes:

- Explain what Copilot can use as context and what it cannot see
- Write prompts that state grain, filters, definitions and expected output
- Design a verification procedure that tests generated DAX and SQL against independent results
- Diagnose typical errors in generated queries, such as fan-out, wrong grain and missing filters

---

## Core explanation

### Copilot and LLM-assisted DAX/SQL

A **large language model** (LLM) produces text that is likely given its input. It does not run your data or know your business rules unless you give them. **Copilot** in Power BI and similar assistants send your request plus model information to an LLM and return DAX, SQL, a visual or an explanation.

As of December 2026 (verify before relying on it):

- Microsoft states that Copilot needs a paid Fabric capacity (F2 or higher) or Premium; trial capacities and free SKUs are not supported, and an administrator setting must allow it.
- Some experiences are generally available, such as the Copilot pane in reports; others are in preview, such as the standalone full-screen experience (announced as retiring) and web modeling.
- Writing and explaining DAX in DAX query view is switched on through a Desktop preview-features option, according to the article; treat it as preview unless your tenant shows otherwise.

What Copilot uses for DAX: the model **metadata** (tables, columns, measures) and, for Import tables, minimum and maximum values as samples. Descriptions help, but only the first 200 characters are used. Large models may be reduced. So good names, descriptions, relationships and synonyms are prompt engineering that lasts.

Privacy: whatever you paste into any assistant may leave your boundary. Use only tools your organisation approves, and never paste personal data, secrets or customer rows into a public chatbot.

A good prompt states the **grain**, the **filters**, the **definitions** and the **expected output**:

```text
In the Sales model, "Active customer" means a customer with at least one
completed order (Orders[Status] = "Completed") in the selected month.
Write a DAX measure that counts active customers by month, ignores
cancelled orders and returns BLANK for months with no orders.
Say which columns you assumed.
```

### A verification discipline for generated queries

Generated code can run without error and still be wrong. Apply the same steps every time:

1. **State the expected answer first**, for a small case you can compute by hand.
2. **Read the code**: every table, filter and join. Ask what happens with blanks, duplicates, many-to-many and the total row.
3. **Run on a small known dataset** and compare with your expectation.
4. **Reconcile** with an independent route: SQL against the source, a pivot table, or a total from the finance system.
5. **Test edge cases**: empty period, one row, a filter on a dimension not mentioned, a category with no sales.
6. **Review and record**: the prompt, the tool, what you changed and how you checked it.

The usual defects are **fan-out** (a join multiplies rows so sums double), wrong **grain** (average of averages), missing filters (cancelled orders included), invented column or function names, and using a time function without a proper date table.

### Keeping a record

When a generated query is accepted, keep the evidence with it: the prompt, the tool used, the date, the small test case with its expected values, and what you changed. This takes a few minutes and answers the question that will be asked later, which is how anyone knows the number is right. The record also shows patterns. If the assistant repeatedly joins tables that cause fan-out, improve the model metadata or add the rule to your prompt template. If it repeatedly invents a definition, write the definition into the measure description where both people and tools can read it.

## Worked example

Prompt: "total order amount by customer city, including shipping." An assistant returns this SQL (illustrative output):

```sql docs
SELECT c.city, SUM(o.amount) AS total_amount
FROM orders o
JOIN customers c ON c.id = o.customer_id
JOIN shipments s ON s.order_id = o.id
GROUP BY c.city;
```

It looks fine, but an order can have several shipments, so its amount is counted once per shipment, and orders not yet shipped disappear. Reconcile it:

```sql runnable
CREATE TEMP TABLE orders (id int, city text, amount numeric);
CREATE TEMP TABLE shipments (order_id int);
INSERT INTO orders VALUES (1, 'Pune', 100), (2, 'Pune', 200), (3, 'Mysuru', 50);
INSERT INTO shipments VALUES (1), (1), (2);

SELECT 'generated' AS source, o.city, SUM(o.amount) AS total
FROM orders o JOIN shipments s ON s.order_id = o.id
GROUP BY o.city
UNION ALL
SELECT 'reference', city, SUM(amount) FROM orders GROUP BY city
ORDER BY 1, 2;
```

Result: the generated query gives Pune 400 and no Mysuru row; the reference gives Mysuru 50 and Pune 300. Two defects, one query: fan-out (order 1 counted twice) and an inner join that drops unshipped orders. The fix is to aggregate shipments to one row per order first, or not join them at all if shipping is not part of the question.

The same discipline in Python for a DAX-style check of an average:

```python runnable
orders = {"A": [100, 100, 100, 100], "B": [500]}
all_values = [v for vals in orders.values() for v in vals]
overall = sum(all_values) / len(all_values)
average_of_averages = sum(sum(v) / len(v) for v in orders.values()) / len(orders)
print("average order value:", overall)
print("average of customer averages:", average_of_averages)
```

Output:

```text
average order value: 180.0
average of customer averages: 300.0
```

If a generated measure uses `AVERAGEX ( VALUES ( Customer[Id] ), [Avg Order] )`, it returns 300 where the business means 180.

## Common mistakes

- Accepting code because it returned numbers without errors.
- Asking vaguely ("make a sales measure") and then trusting an invented definition.
- Testing only with the data that is in the report, which has no edge cases.
- Pasting sensitive rows into an unapproved tool.
- Letting Copilot-written measures enter the model without a description, owner and test query.

## How this is done in industry

Teams treat the assistant as a fast junior colleague: it drafts, a person is accountable. Measures from an assistant go through the same pull request, best-practice rules and test queries as any other. Model owners improve metadata (names, descriptions, hidden technical columns) because that improves answers. Some organisations provide verified answers or curated models and restrict which models users can query through Copilot.

Failure pattern: a plausible total is copied into a board pack and later found to be double counted. Trust grows only through reconciliation against a source of truth and a record of who checked what.

## Check yourself

1. What can Copilot for DAX use from your data?
2. Why can an inner join drop revenue?
3. What is the first step of the verification discipline?
4. Why do descriptions on measures matter for assistants?

### Answers

1. Model metadata and, in Import mode, minimum and maximum sample values; not other table data.
2. Rows without a match, such as unshipped orders, are excluded.
3. State the expected answer for a small case before reading the output.
4. They give the model the meaning of names, which reduces guessing (only the first 200 characters are used).

## Do this now

Ask any approved assistant (or write yourself) for a "top 5 products by margin" measure, then check it on five rows you compute by hand. You know it worked if you can say in two sentences what you checked and what you changed.

## Practise it

Use the Prompt Arena to practise precise prompts, and the Power BI and Data Analytics lab, "Retail Sales challenge", to verify results, then record your verification steps in the Data Analytics with Power BI Advanced assignment.

## Further study

- Microsoft Learn: Overview of Copilot for Power BI
- Microsoft Learn: Write DAX queries with Copilot
- Microsoft Learn: Prepare your data for AI
