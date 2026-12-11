# Viva questions: Data Analytics with Power BI

## Marking guide

Ask 6 to 8 questions in about 10 minutes, across the levels the student studied. For one question, have the student show it in their own report. Mark each answer 0 to 3.

| Mark | Meaning                                          |
| ---- | ------------------------------------------------ |
| 0    | No answer or wrong                               |
| 1    | Recalls a term or part of the idea               |
| 2    | Correct and complete in own words                |
| 3    | Correct, with an example, a limit or a trade-off |

The model answer shows what a 2 looks like. Accept other correct wording.

## Foundation

1. **Name the stages of a BI lifecycle.** Question, data, preparation, model, report, publish, act and review.
2. **Why store a PIN code or account number as text?** It is an identifier: leading zeros matter and it must not be summed.
3. **What is Power Query for?** Repeatable steps that connect, clean and shape data, written in M.
4. **Why unpivot?** To turn column headers such as months into rows that can be filtered and related.
5. **What is the grain of a fact table?** What one row represents.
6. **What is a star schema?** Fact tables related one-to-many to descriptive dimension tables.
7. **Measure versus calculated column?** A measure is computed at query time in the filter context; a column is computed at refresh and stored.
8. **Why use `DIVIDE`?** It handles a zero or blank denominator.
9. **When is a bar chart better than a pie?** For comparing many categories or small differences.
10. **Name two accessibility practices.** Enough contrast, not relying on colour alone; also alt text and clear titles.
11. **Why is Publish to web risky?** It makes the report public to anyone with the link.

## Practitioner

12. **Filter context versus row context?** Filter context restricts the data for an evaluation; row context is the current row in a column or iterator.
13. **What is context transition?** `CALCULATE` turns the current row context into a filter context; measure references do this implicitly.
14. **What does `KEEPFILTERS` change?** The new filter intersects with the existing one instead of replacing it.
15. **`ALL` on a table versus `ALLEXCEPT`?** The first clears all filters on it; the second keeps those on listed columns.
16. **Why variables?** Readability and one evaluation; their value is fixed where defined.
17. **What does a date table need?** One row per day, no gaps, covering the data, marked and related.
18. **What does `USERELATIONSHIP` do?** Activates an existing inactive relationship inside `CALCULATE`.
19. **Static versus dynamic RLS?** Fixed filter per role versus a filter based on the signed-in user.
20. **Who is not restricted by RLS in a workspace?** Admins, Members and Contributors.
21. **How do you find a slow visual's cause?** Performance Analyzer, then DAX Studio; compare with the same cache state.
22. **Why does high cardinality matter?** It compresses poorly and costs memory and scan time.
23. **When is a gateway needed?** When the Service must refresh from a source inside a private network.
24. **What is fan-out in SQL?** A one-to-many join repeats rows so a sum is inflated.
25. **What does a window function do?** Computes over related rows without collapsing them, for example a running total.

## Advanced

26. **Import, DirectQuery and Direct Lake?** Data copied into memory; queries sent to the source; columns loaded from Delta tables in OneLake.
27. **What is an aggregation table?** A summary at a coarser grain that answers queries before the detail is touched.
28. **How does incremental refresh partition?** On a date using `RangeStart` and `RangeEnd`, refreshing only recent partitions.
29. **Why must query folding hold?** Otherwise every refresh reads all source rows.
30. **What are PBIP and TMDL?** A text-based project format and the model definition language, suited to version control.
31. **What is a calculation group?** Reusable calculations, such as prior year, applied to many measures.
32. **Sensitivity label versus permission?** A label classifies and may apply protection on export; permissions decide who can open.
33. **How do you verify generated DAX?** Read it, test against hand-worked values and edge cases, then give it an owner and description.
34. **What does a 95 per cent confidence interval mean?** The method captures the true value in about 95 per cent of repeated samples.
35. **Why is stopping an A/B test early a problem?** Repeated looking raises false positives.
36. **How is the RLS identity set when embedding?** By the trusted server from the authenticated user, never from a client-supplied value.
37. **What opens an executive summary?** The recommendation and the decision needed, then evidence and uncertainty.
