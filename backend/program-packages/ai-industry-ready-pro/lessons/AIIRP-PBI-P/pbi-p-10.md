---

id: pbi-p-10
title: PL-300 alignment and exam practice
minutes: 75
prerequisites:

- Lessons 1 to 9 of this course

outcomes:

- Analyse the PL-300 skills outline and map it to your own skills
- Calculate a weighted readiness score from self-assessment
- Evaluate exam scenarios by identifying the deciding constraint
- Design a study plan that closes the largest weighted gaps

---

## Core explanation

### PL-300 skills alignment

**PL-300, Microsoft Power BI Data Analyst**, is the exam for the associate certification of the same name. Microsoft's study guide, checked on 10 December 2026, lists the skills measured **as of 20 April 2026**:

| Area                           | Weight    |
| ------------------------------ | --------- |
| Prepare the data               | 25 to 30% |
| Model the data                 | 25 to 30% |
| Visualize and analyze the data | 25 to 30% |
| Manage and secure Power BI     | 15 to 20% |

A score of 700 or higher passes. It is a scaled score, not 70% of questions. The certification is renewed through a free online assessment. Outlines change, so read the current study guide before you book. The guide also says most questions cover generally available features, and preview features may appear if commonly used.

What each area contains, and where this course helps:

| Area              | Examples                                                                                                                   | Covered here             |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Prepare           | connections, Import, DirectQuery or Direct Lake, profiling, Power Query transforms                                         | partly (lessons 6 and 9) |
| Model             | relationships, role-playing dimensions, date table, CALCULATE, time intelligence, calculation groups, Performance Analyzer | lessons 1 to 6, 8        |
| Visualize         | visuals, bookmarks, drillthrough, AI visuals, Copilot, visual calculations, accessibility                                  | barely                   |
| Manage and secure | workspaces, apps, gateways, refresh, roles, RLS, sensitivity labels                                                        | lessons 5 and 7          |

Be honest with yourself: this course concentrates on modelling, DAX, performance and the service. You must practise **report building** and **Power Query** separately, and you should read about calculation groups, semi-additive measures and Copilot features, which this course does not teach in depth. A **calculation group** applies one pattern, such as year to date or prior year, to many measures. A **semi-additive** measure, such as a closing stock balance, adds across products but not across time, so you take the last value in the period.

Reading a scenario: find the **deciding constraint**. Words such as "least administrative effort", "without increasing model size", "users in the Viewer role" or "the data must be current within minutes" eliminate most options. Choose the option that meets every stated requirement, not the most powerful one.

### Building evidence for each skill

An outline is useful only if each line is tied to something you can show. Make a table with one row per skill area and three columns: what you have built, what you can explain without notes, and what you have only read about. A skill counts as ready when you have used it on real or realistic data and can say why you chose it. Reading about incremental refresh is different from configuring it and checking which partitions reload.

Practise under time pressure as well. Read a short scenario, underline each requirement, and remove the options that break any one of them before comparing what is left. Watch for two options that both work technically but differ in effort, cost or security; the wording of the question decides between them. After each practice set, record why every wrong answer was wrong and which lesson or documentation page settles it.

### Planning the last weeks

Divide the time you have according to your weighted gaps, but keep a little for areas you already do well so that they stay fresh. Put dates on each task and finish with one complete exercise: load raw files, clean them in Power Query, model them as a star schema, write measures, build two report pages, add row-level security and publish to a test workspace. The weak steps in that run show what to revise. Check the study guide once more in the final week, since the published skills can change. Note the date of the version you checked in your plan, so that you can tell quickly whether anything has moved since.

## Worked example

Score yourself from 0 to 100 in each area, weighted by the middle of the published ranges (27.5, 27.5, 27.5, 17.5, which total 100).

```python runnable
weights = {"Prepare": 27.5, "Model": 27.5, "Visualize": 27.5, "Manage": 17.5}
score = {"Prepare": 50, "Model": 80, "Visualize": 40, "Manage": 70}

total = sum(weights[a] * score[a] / 100 for a in weights)
print("readiness:", round(total, 1))
gaps = sorted(weights, key=lambda a: weights[a] * (100 - score[a]), reverse=True)
for a in gaps:
    print(a, round(weights[a] * (100 - score[a]) / 100, 2))
```

Output:

```text
readiness: 59.0
Visualize 16.5
Prepare 13.75
Model 5.5
Manage 5.25
```

This is a planning aid, not a prediction of your exam score. For this student the plan starts with visualisation, then data preparation, even though modelling feels more interesting.

A practice scenario: "Regional managers must see only their region. They will browse reports and should not be able to edit." The deciding constraints are per-user rows and no editing. The answer is dynamic RLS with a mapping table, distributed through an app or Viewer access. Contributor access fails because security would not apply.

A second: "A closing inventory measure must show the stock on the last day of each month." Summing daily stock is wrong. Use a semi-additive pattern such as taking the value on the last date with data in the period.

## Common mistakes

- Memorising feature lists without building a report from raw data.
- Ignoring the visualisation area because it feels easy.
- Studying from old notes after the outline changed.
- Using question dumps. They breach exam rules, are often wrong and teach no skill.
- Treating a scaled 700 as "70% correct".

## How this is done in industry

Employers treat a certificate as evidence of breadth, and ask for a portfolio for depth: a model with a clear star schema, a few explained measures, a security plan and a refresh plan. Teams use the outline as a checklist for onboarding analysts.

A general failure pattern: a candidate passes but cannot explain why a total in their own report is wrong. Practise explaining your measures aloud, as you will in a viva. The trade-off in preparation time is between broad coverage for the exam and one deeper project that shows judgement.

## Check yourself

1. Which area carries the smallest weight?
2. What does a passing score of 700 mean?
3. Why would Contributor access be wrong for a regional manager?
4. Why is a stock balance semi-additive?

### Answers

1. Manage and secure Power BI, 15 to 20%.
2. A scaled score of at least 700, not a percentage of questions.
3. Row-level security does not apply to that role, and it allows editing.
4. It can be added across items or locations but not across days.

## Do this now

Score yourself in the four areas, run the script with your numbers and write two actions for the largest gap. You are done when each action has a date.

## Practise it

Take the "Power BI and Data Analytics" exercises in the AI Skills Lab, then complete the Power BI Practitioner assignment as your portfolio piece.

## Further study

- Microsoft Learn: [Study guide for Exam PL-300](https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/pl-300)
