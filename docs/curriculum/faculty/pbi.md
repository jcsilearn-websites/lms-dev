# Teaching notes: Data Analytics with Power BI

For college faculty. Hours are lesson hours from the blueprint; lab and assignment time is extra. DAX and M code in the lessons cannot be run by the platform: try each demonstration in Power BI Desktop before class. Desktop runs on Windows; Service, Fabric and sharing features need accounts and licences, so check what the college has.

## Foundation (AIIRP-PBI-F, 7 hours)

### Module 1: Lifecycle, sources, Power Query and the star schema (pbi-f-01 to 04, 4 hours)

**Misconceptions to correct**
- Start by drawing charts. Start with the decision and agreed definitions.
- Automatic type detection is reliable; identifiers are numbers.
- A blank amount is zero.
- One wide table is the easiest model.

**Demonstrations**
- Import a messy file: trim, standardise case, then remove duplicates; show the difference if the order is reversed.
- Unpivot "other columns", add a month, refresh.
- Build one fact table with date, product and store dimensions and state the grain.

**Discussion prompts**
- "Sales" means different things to finance and marketing. Who decides?

**Pacing.** One hour each; pbi-f-03 needs a follow-up lab.

### Module 2: DAX basics, design and publishing (pbi-f-05 to 07, 3 hours)

**Misconceptions to correct**
- A ratio can be stored as a column and averaged.
- `CALCULATE` always adds to the existing filter; it replaces filters on the same column.
- Hidden pages are private. Publish to web is a way to share inside a company (it makes data public).

**Demonstrations**
- The same margin as a column and as a measure with `DIVIDE`, shown at total level.
- Redesign a crowded page: sorted bars instead of a many-slice pie, a title that states the finding.

**Discussion prompts**
- How does your chart read to a colour-blind user or in grey print?

**Pacing.** Use the Retail Sales challenge after pbi-f-05.

## Practitioner (AIIRP-PBI-P, 12.5 hours)

### Module 1: Evaluation context, CALCULATE, time and relationships (pbi-p-01 to 04, 5 hours)

**Misconceptions to correct**
- A total row is the sum of the rows above. It is a separate evaluation.
- Row context filters the model. Only context transition does.
- A fact-table date column can serve time intelligence.
- Setting relationships to Both is a safe fix.

**Demonstrations**
- Predict, then run: `SUM` and `CALCULATE(SUM(...))` in a calculated column.
- `ALL` against `REMOVEFILTERS` and `ALLEXCEPT` on a share-of-total.
- A partial month compared with a full month last year.

**Discussion prompts**
- Make students write the expected value before every run, and explain any difference.

**Pacing.** This is the hardest module of the domain. Do not compress it; move extra practice to lab.

### Module 2: Security, performance and the Service (pbi-p-05 to 07, 3.75 hours)

**Misconceptions to correct**
- RLS applies to workspace Admins, Members and Contributors. It does not restrict them.
- RLS hides columns.
- Slowness is always DAX.
- A deployment pipeline carries data, credentials and role members.

**Demonstrations**
- Dynamic RLS with a mapping table; test with "View as".
- Record a page in Performance Analyzer, change one thing, record again with the same cache state.

**Discussion prompts**
- Where would salary data leak if only report filters protected it?

**Pacing.** 75 minutes each.

### Module 3: DAX patterns, SQL and certification (pbi-p-08 to 10, 3.75 hours)

**Misconceptions to correct**
- A `WHERE` condition on the right table keeps a `LEFT JOIN` outer.
- Summing after a one-to-many join is harmless.
- High confidence in basket analysis means a useful rule; check lift.
- A scaled PL-300 score of 700 means 70 per cent correct.

**Demonstrations**
- Run the fan-out and the fix in PostgreSQL.
- ABC classification, with and without a slicer.

**Discussion prompts**
- Should a customer's class change when the user filters by region?

**Pacing.** Check the current PL-300 study guide before pbi-p-10. Do not use question dumps.

## Advanced (AIIRP-PBI-A, 16.5 hours)

### Module 1: Storage modes, refresh, Fabric and version control (pbi-a-01 to 04, 6 hours)

**Misconceptions to correct**
- DirectQuery is always fast because the database is large.
- Direct Lake behaves exactly like Import.
- Using both `>=` and `<=` in incremental refresh is harmless (it duplicates boundary rows).
- Git holds credentials, data and role members.

**Demonstrations**
- `RangeStart` and `RangeEnd` filter with one inclusive and one exclusive bound.
- Save a PBIP project and read a TMDL diff.

**Discussion prompts**
- Which failures can a CI check catch for a report, and which need a person to open it?

**Pacing.** Without a Fabric capacity, teach pbi-a-03 from diagrams and say so.

### Module 2: Modelling tools, governance, AI assistance and advanced analytics (pbi-a-05 to 08, 6 hours)

**Misconceptions to correct**
- A green best-practice analyser run means the numbers are right.
- A sensitivity label is access control.
- Generated DAX that returns numbers is correct.
- A forecast or anomaly flag is a fact.

**Demonstrations**
- Verify a generated measure against a hand-worked total and edge cases (blank, zero, partial month).
- Compare a forecast with a naive baseline on held-out months.

**Discussion prompts**
- What data may be pasted into an AI tool, and who approves the tool?

**Pacing.** 90 minutes each.

### Module 3: Experiments, embedding and storytelling (pbi-a-09 to 11, 4.5 hours)

**Misconceptions to correct**
- p = 0.03 means a 97 per cent chance that B is better.
- "Not significant" means no effect.
- The RLS user can be taken from a value the browser sends.
- A story should follow the order of the analysis.

**Demonstrations**
- A two-proportion confidence interval and a sample-size estimate, computed on screen.
- Rewrite a report summary as a one-page decision memo that starts with the recommendation.

**Discussion prompts**
- Present the same result to a manager with two minutes. What do you leave out, and what uncertainty must stay?

**Pacing.** Give statistics a full 90 minutes with calculators.

## Syllabus summary for the Board of Studies

**Data Analytics with Power BI** (DRAFT for the Board of Studies)

**Objectives**

1. Prepare and model data for trustworthy reporting.
2. Write and reason about DAX, SQL and security in semantic models.
3. Operate, govern and communicate analytics at organisational scale.

**Course outcomes**

| Course      | CO  | Bloom level | Outcome                                                                                   |
| ----------- | --- | ----------- | ----------------------------------------------------------------------------------------- |
| AIIRP-PBI-F | CO1 | apply       | Clean and shape data with Power Query and model it as a star schema                       |
| AIIRP-PBI-F | CO2 | apply       | Write basic DAX measures and choose between measures and calculated columns               |
| AIIRP-PBI-F | CO3 | create      | Design an accessible report that answers a business question                              |
| AIIRP-PBI-P | CO1 | analyze     | Predict DAX results by reasoning about filter and row context                             |
| AIIRP-PBI-P | CO2 | create      | Build semantic models with time intelligence, row-level security and DAX patterns         |
| AIIRP-PBI-P | CO3 | evaluate    | Diagnose and tune a slow model and publish it with controlled access                      |
| AIIRP-PBI-P | CO4 | apply       | Query relational data with SQL for analytical questions                                   |
| AIIRP-PBI-A | CO1 | evaluate    | Select storage modes, refresh strategy and platform components for a given scale          |
| AIIRP-PBI-A | CO2 | create      | Apply version control, CI/CD and governance to BI assets                                  |
| AIIRP-PBI-A | CO3 | evaluate    | Verify machine-generated queries and statistical conclusions before they inform decisions |
| AIIRP-PBI-A | CO4 | create      | Present analysis to decision makers with its uncertainty                                  |

**Units and lesson hours** (lab and assignment time extra)

| Unit  | Level        | Title                                                    | Hours |
| ----- | ------------ | -------------------------------------------------------- | ----- |
| 1     | Foundation   | Lifecycle, sources, Power Query and star schema          | 4     |
| 2     | Foundation   | DAX basics, design and publishing                        | 3     |
| 3     | Practitioner | Evaluation context, CALCULATE, time and relationships    | 5     |
| 4     | Practitioner | Security, performance and the Service                    | 3.75  |
| 5     | Practitioner | DAX patterns, SQL and certification                      | 3.75  |
| 6     | Advanced     | Storage modes, refresh, Fabric and version control       | 6     |
| 7     | Advanced     | Modelling tools, governance, AI assistance and analytics | 6     |
| 8     | Advanced     | Experiments, embedding and storytelling                  | 4.5   |
| Total |              |                                                          | 36    |

**Assessment scheme**: per level, module quizzes (8 to 10 questions, 20 attempts), an exit exam (30 questions, 45 minutes, 2 attempts, pass 60 per cent) and a rubric-marked assignment. A common final of 40 questions across the four domains (60 minutes, 1 attempt) and a capstone. Weightage of each part: to be fixed by the Board of Studies.

**References (by title)**

- Microsoft Learn, Understand star schema and the importance for Power BI
- Microsoft Learn, CALCULATE function (DAX)
- Microsoft Learn, Row-level security with Power BI
- Microsoft Learn, Performance Analyzer
- Microsoft Learn, Study guide for Exam PL-300
- PostgreSQL 17 documentation, window functions
- NIST/SEMATECH e-Handbook of Statistical Methods
