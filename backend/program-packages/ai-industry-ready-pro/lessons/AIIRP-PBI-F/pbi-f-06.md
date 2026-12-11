---

id: pbi-f-06
title: Visual design and data storytelling
minutes: 60
prerequisites:

- The lesson DAX basics

outcomes:

- Evaluate which chart suits a comparison, trend, share or relationship
- Apply contrast and non-colour cues to make a report accessible
- Design a report page that leads from context to an action
- Diagnose a misleading or cluttered visual and redesign it

---

## Core explanation

### Choosing charts

Start from the question, not the visual gallery.

| Question                    | Good default                | Watch out for         |
| --------------------------- | --------------------------- | --------------------- |
| Compare categories          | Bar or column               | Unsorted bars         |
| Trend over time             | Line                        | Too many lines        |
| Part of a whole             | Bar, or pie with few slices | Many similar slices   |
| Relationship of two numbers | Scatter                     | Reading cause into it |
| Exact values                | Table or matrix             | Hiding the pattern    |
| One headline number         | Card                        | No comparison         |

Bars suit long category names; columns suit time periods. A bar's length encodes its value, so the axis should start at zero. A cut axis makes small differences look large. A line shows change, so a non-zero axis can be acceptable there if you label it. A card alone, such as "4,110", means little without a target, a previous period or a unit.

Sort bars by value unless the categories have a natural order (months, age bands). Limit colours, and give each page a clear job.

### Accessibility and colour

Reports should work for people with colour vision differences, low vision or who use a keyboard or screen reader.

- **Text contrast** of at least 4.5 to 1 against its background (WCAG 2.1, 1.4.3). Graphical parts needed to understand a chart should reach 3 to 1 (1.4.11).
- **Do not rely on colour alone.** Add labels, direct text, patterns or marker shapes. Red and green together are especially hard to tell apart for many people.
- **Alt text** on meaningful visuals (up to 250 characters) describes the point; the screen reader already reads the title and visual type.
- **Tab order** follows the reading order; decorative shapes are removed from it.
- **Titles** are plain words, not codes.
- Do not put essential information only in tooltips.

Power BI readers can also press Alt+Shift+F11 to see a visual's data as a table, so set a sensible sort order.

### Data storytelling

**Data storytelling** means arranging evidence so a reader understands what happened, why it matters and what to do. A simple page structure:

1. **Context**: what is measured, for which period, compared with what.
2. **Finding**: the one thing that changed, as a sentence title.
3. **Evidence**: one or two visuals that show it.
4. **Action**: what you suggest, and what you do not yet know.

Titles carry the story. "Sales by store" labels a chart. "South store sells 69 percent of October revenue" states the finding. Use the second when the data is fixed; in a filtered report a dynamic title built with a measure avoids a title that becomes false.

Be honest. Show the baseline, name the sample size, avoid cherry-picked date ranges and separate observation from explanation. "Revenue fell after the price change" is an observation. "Because of the price change" is a claim that needs more evidence.

## Worked example

**Contrast check.** A designer uses light grey labels on white. Compute the ratio with the WCAG formula: linearise each colour channel, weight it into a relative luminance L, then take (L1 + 0.05) divided by (L2 + 0.05).

```python runnable
def lum(hex_code):
    channels = [int(hex_code[i:i+2], 16) / 255 for i in (1, 3, 5)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
           for c in channels]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

def ratio(a, b):
    hi, lo = sorted([lum(a), lum(b)], reverse=True)
    return round((hi + 0.05) / (lo + 0.05), 2)

for colour in ["#999999", "#595959", "#1F4E79", "#E6A100"]:
    print(colour, ratio(colour, "#FFFFFF"))
```

Output:

```text
#999999 2.85
#595959 7.0
#1F4E79 8.66
#E6A100 2.22
```

`#999999` fails the 4.5 to 1 text rule. `#595959` passes. An amber bar (`#E6A100`) on white gives only 2.22, below 3 to 1, so use a darker amber, add a dark border or put values on the bars.

**Redesign.** Before: a page with a 3D pie of eight stores, red and green status dots, no period and a title "Dashboard".

After:

- Title: "South delivered 69 percent of revenue in October".
- A sorted horizontal bar of revenue by store, starting at zero, with values labelled.
- A card with revenue 4,110 and the period, "October 2026".
- A short note: "Check stock levels in North before judging demand".
- Status shown with words ("On target", "Below target") as well as colour, and alt text on the chart.

The reader now gets the answer in a few seconds and can check the evidence.

## Common mistakes

- **Too many visuals.** Each one competes for attention and may slow the page.
- **Pie charts with many slices.** Angles are hard to compare; use sorted bars.
- **Dual axes without clear labels.** They can invent a relationship.
- **Colour as the only meaning.**
- **Titles that describe the chart, not the point**, or claim a cause the data cannot show.

## How this is done in industry

Teams use a **report theme** (a shared file of colours and fonts) so reports look consistent and contrast is checked once. They sketch pages on paper, show a draft to two or three real readers and watch what they try to click. Many keep an accessibility checklist for release review.

The trade-off is density against clarity: an operations screen may need many figures, while an executive page should carry one message. A common failure pattern is a dashboard that grows by request until no one can find the answer. Remove a visual that has not helped a decision, and keep detail on a drill-through page.

## Check yourself

1. Which visual suits monthly revenue for 24 months, and why?
2. A chart uses red and green to show loss and profit. What would you add?
3. Why is "Sales rose because of the new logo" risky?

### Answers

1. A line chart: it emphasises the shape of change over continuous time. Twenty-four columns also work but crowd the axis.
2. Text labels, signs such as plus and minus, or different shapes, and a colour pair that stays distinct. Colour alone excludes some readers.
3. Other things changed too, such as season or price. The data shows timing, not cause.

## Do this now

Take a chart you made earlier. Rewrite its title as a finding, check one text colour with the code above and write alt text under 250 characters. You are done when the ratio is 4.5 or higher and a friend can state the point from the title alone.

## Practise it

In the Retail Sales challenge, build two report pages with at least five visuals of three types and a slicer, then run Project check. The Power BI Foundation assignment is marked partly on chart choice and accessibility.

## Further study

- Microsoft Learn, Design Power BI reports for accessibility: https://learn.microsoft.com/en-us/power-bi/create-reports/desktop-accessibility-creating-reports
- Microsoft Learn, Overview of visualizations in Power BI: https://learn.microsoft.com/en-us/power-bi/visuals/power-bi-visualizations-overview
- W3C, Understanding Success Criterion 1.4.11 Non-text Contrast: https://www.w3.org/WAI/WCAG21/Understanding/non-text-contrast
