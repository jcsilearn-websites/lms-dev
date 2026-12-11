---

id: pbi-a-11
title: Executive storytelling
minutes: 90
prerequisites:

- Chart basics
- A/B testing statistics for analysts

outcomes:

- Write a one-page decision memo that leads with the recommendation
- Design headline-led visuals that show comparison and uncertainty honestly
- Evaluate a draft analysis for misleading choices and unsupported claims
- Calculate and present the impact of options with stated assumptions

---

## Core explanation

### Executive storytelling and decision memos

Executives rarely need the analysis; they need a **decision** supported by it. Put the answer first, then the reasons, then the evidence (often called the pyramid principle). A reader who stops after the first paragraph should still know what you recommend.

A **decision memo** has a fixed shape:

1. **Recommendation** (one sentence, with the action, the owner and the date).
2. **Decision needed** (what the reader must approve or choose).
3. **Why** (two or three reasons, each with one number).
4. **Options considered**, including doing nothing, with their costs and risks.
5. **Risks, assumptions and what would change your mind**.
6. **Next steps** and how success will be measured.

Visual rules:

- The **title states the message** ("South stores miss target for the third month"), not the topic ("Sales by region").
- Show the **comparison** the decision needs: target, prior period or alternative. A single number without a reference says nothing.
- Start bar charts at zero, because length encodes value. A line chart may use a narrower scale if it is labelled.
- Say how sure you are: a range, a sample size, "early data".
- Remove decoration, and use one highlight colour for the point.
- Make it accessible: do not rely on colour alone, give charts a one-sentence summary and a table.

Honesty rules: do not cherry-pick the time window, do not present correlation as cause, do not hide a segment that goes the other way, and separate **facts**, **estimates** and **judgements**. A common trap is **Simpson's paradox**: a trend in every group can reverse in the total when the group mix changes.

### Reviewing your own draft

Before you send a memo, read it as a sceptical reader who has one minute. Can the reader name the decision after the first paragraph? Is every number compared with something, such as a target, a prior period or an alternative? Does each claim of cause have a method that supports it, or is it a before and after comparison that other events could explain? Are the facts, the estimates and your judgement marked as different things?

Then check the visuals. Read only the titles in order and see whether they tell the story. Look for a cut axis, an unexplained colour, a legend that forces the eye back and forth and a time window chosen because it flatters the result. Ask a colleague who did not do the analysis to say what the page recommends. If the answer differs from your recommendation, rewrite the page rather than explaining it aloud, because the memo will be forwarded to people who never hear you.

Finally, state what you will check later and when. A memo that names its success measure and review date lets the organisation learn whether the decision worked.

Keep the memo to one page. Put supporting tables and queries in an appendix, so that the reader can check the work without having to read it first. If the page cannot hold the argument, the recommendation is probably still unclear, and another day of thinking is worth more than another page of text. Say plainly what you do not know.

## Worked example

A draft slide says: "Conversion fell after the redesign: 6.0% to 5.4%. Roll back." Check the mix first.

```python runnable
data = {
    "before": {"mobile": (200, 5000), "desktop": (400, 5000)},
    "after":  {"mobile": (336, 8000), "desktop": (180, 2000)},
}
for period, groups in data.items():
    conv = sum(c for c, v in groups.values())
    visits = sum(v for c, v in groups.values())
    parts = ", ".join(f"{g} {c / v:.1%}" for g, (c, v) in groups.items())
    print(f"{period}: total {conv / visits:.2%} ({parts})")
```

Output:

```text
before: total 6.00% (mobile 4.0%, desktop 8.0%)
after: total 5.16% (mobile 4.2%, desktop 9.0%)
```

Conversion rose in both groups, from 4.0 to 4.2 percent on mobile and from 8.0 to 9.0 percent on desktop, yet the total fell because traffic shifted to the lower-converting mobile. "Roll back" would be the wrong decision.

The memo (illustrative):

```text
Recommendation: keep the redesign and fund a mobile checkout test in January.
Decision needed: approve one sprint of design and engineering time.
Why: conversion improved on desktop (8.0% to 9.0%) and mobile (4.0% to 4.2%).
The total fell (6.00% to 5.16%) because mobile grew from 50% to 80% of visits.
Options: (a) roll back, losing the desktop gain; (b) keep and test mobile,
recommended; (c) wait, delaying learning by a quarter.
Risks: this is a before/after comparison, not a randomised test, so season and
campaigns may explain part of it.
Success: mobile conversion at or above 4.5% in an A/B test, guardrail: refunds.
Owner: Head of Digital. Review: 15 February.
```

Impact with assumptions, so the reader can challenge them:

```python runnable
visits, uplift_points, order_value = 8000, 0.003, 1200
for label, share in [("cautious", 0.5), ("expected", 1.0)]:
    extra = visits * uplift_points * share
    print(f"{label}: {extra:.0f} extra orders, Rs {extra * order_value:,.0f} per period")
```

Output:

```text
cautious: 12 extra orders, Rs 14,400 per period
expected: 24 extra orders, Rs 28,800 per period
```

The memo should say that 0.3 points is the lift from 4.2 to 4.5 percent and that it is a target, not a measured result.

## Common mistakes

- Building a story in the order you did the work.
- Fifteen visuals when one comparison answers the question.
- A truncated bar axis that turns a 2 percent gap into a cliff.
- Overclaiming from a before and after comparison.
- Hiding assumptions in a footnote.
- Ending without a clear ask.

## How this is done in industry

Analysts send the memo before the meeting; many teams read it silently at the start. The meeting is for decisions, not narration. A reviewer plays sceptic and asks: compared with what, how big, how sure, what else could explain it, and what would you do if wrong. Decisions are logged with the expected outcome and checked later, which builds trust and shows where analysis was weak.

Reports and dashboards support monitoring; memos support a decision. Do not force one into the other. A failure pattern is the dashboard with no action: it is viewed often at first and then ignored because nobody knows what to do when a number turns red. Attach an owner and a response to each alert.

## Check yourself

1. What belongs in the first sentence of a decision memo?
2. Why must a bar chart start at zero?
3. What can make a total fall while every group improves?
4. Name two things to state about uncertainty.

### Answers

1. The recommended action, with owner and timing if possible.
2. Bar length represents the value; cutting the axis distorts the comparison.
3. A change in the mix of groups with different rates (Simpson's paradox).
4. A range or sample size, and the main assumption or alternative explanation.

## Do this now

Take any chart from a recent report and rewrite its title as a message with a comparison. You know it worked if someone who sees only the title knows what to do or what to ask.

## Practise it

Use the Power BI and Data Analytics lab, "Retail Sales challenge", as the evidence for a one-page memo, and submit it with the Data Analytics with Power BI Advanced assignment.

## Further study

- Barbara Minto, The Pyramid Principle
- Cole Nussbaumer Knaflic, Storytelling with Data
- W3C Web Accessibility Initiative: guidance on accessible charts and data tables
