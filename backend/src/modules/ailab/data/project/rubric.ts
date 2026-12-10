import type { ProjectCriterion } from '../../../../contracts';
import { isAutoDateTable, type SemanticModel } from './model';
import type { ReportModel } from './report';

// The deterministic rubric of the project check: 100 points, pass / fail per criterion, a plain "how to fix". No model judges anything.

/**
 * DAX with comments and string literals removed, so a function name in a text or a comment does not count. One pass: the text is
 * untrusted, and a regular expression for block comments is quadratic when openers are never closed.
 */
export function stripDax(dax: string): string {
  let out = '';
  let i = 0;
  while (i < dax.length) {
    const two = dax.slice(i, i + 2);
    if (two === '/*') {
      const end = dax.indexOf('*/', i + 2);
      out += ' ';
      i = end < 0 ? dax.length : end + 2;
    } else if (two === '//' || two === '--') {
      const end = dax.indexOf('\n', i);
      out += ' ';
      i = end < 0 ? dax.length : end;
    } else if (dax[i] === '"') {
      let end = i + 1;
      while (end < dax.length && !(dax[end] === '"' && dax[end + 1] !== '"'))
        end += dax[end] === '"' ? 2 : 1;
      out += '""';
      i = end + 1;
    } else {
      out += dax[i];
      i += 1;
    }
  }
  return out;
}
const uses = (dax: string, names: string): boolean =>
  new RegExp(`\\b(?:${names})\\s*\\(`, 'i').test(dax);

const TIME_INTELLIGENCE =
  'DATESYTD|DATESMTD|DATESQTD|TOTALYTD|TOTALMTD|TOTALQTD|SAMEPERIODLASTYEAR|DATEADD|PARALLELPERIOD|PREVIOUSDAY|PREVIOUSMONTH|PREVIOUSQUARTER|PREVIOUSYEAR|NEXTDAY|NEXTMONTH|DATESBETWEEN|DATESINPERIOD';
const SLICER = /slicer/i;
const CARD = /^(card|cardvisual|multirowcard|kpi)$/i;

export function scoreProject(
  model: SemanticModel,
  report: ReportModel,
): { criteria: ProjectCriterion[]; score: number } {
  const rels = model.relationships.filter(
    (r) => !isAutoDateTable(r.fromTable) && !isAutoDateTable(r.toTable),
  );
  const manySide = new Set(rels.map((r) => r.fromTable));
  const oneSide = new Set(rels.map((r) => r.toTable));
  // a dimension is a table on the 'one' side of a relationship; a fact table is on the 'many' side only
  const dims = [...oneSide];
  const facts = [...manySide].filter((t) => !oneSide.has(t));
  const active = rels.filter((r) => r.active).length;
  const bad = rels.filter((r) => r.manyToMany || r.bothDirections).length;
  const dax = model.measures.map((m) => stripDax(m.dax));
  const types = new Set(report.visuals.map((v) => v.toLowerCase()));
  const nSlicers = report.visuals.filter((v) => SLICER.test(v)).length;
  const nCards = report.visuals.filter((v) => CARD.test(v)).length;

  const c = (
    id: string,
    group: ProjectCriterion['group'],
    label: string,
    points: number,
    passed: boolean,
    found: string,
    fix: string,
  ): ProjectCriterion => ({ id, group, label, points, passed, found, fix });
  const criteria: ProjectCriterion[] = [
    c(
      'fact_and_dims',
      'model',
      'A fact table and at least 2 dimension tables',
      15,
      facts.length >= 1 && dims.length >= 2,
      `${facts.length} fact table(s), ${dims.length} dimension table(s) found through the relationships`,
      'Relate Orders (many side) to Customers and Products (one side) in Model view, so one table holds the events and at least two tables describe them.',
    ),
    c(
      'active_relationships',
      'model',
      'At least 2 active relationships',
      15,
      active >= 2,
      `${active} active relationship(s)`,
      'Drag customer_id and product_id between the tables in Model view and keep the relationships active (a dashed line is inactive).',
    ),
    c(
      'clean_relationships',
      'model',
      'No many-to-many and no both-direction relationships',
      10,
      bad === 0 && rels.length > 0,
      rels.length === 0
        ? 'no relationships'
        : `${bad} many-to-many or both-direction relationship(s)`,
      'Use one-to-many relationships with a single filter direction; fix duplicates in the dimension table instead of switching to many-to-many.',
    ),
    c(
      'measures',
      'measures',
      'At least 3 explicit measures',
      10,
      model.measures.length >= 3,
      `${model.measures.length} measure(s)`,
      'Create measures with New measure (for example Net Revenue, Order Count, Average Order Value) instead of relying on implicit sums.',
    ),
    c(
      'calculate',
      'measures',
      'A measure uses CALCULATE',
      8,
      dax.some((d) => uses(d, 'CALCULATE')),
      `CALCULATE ${dax.some((d) => uses(d, 'CALCULATE')) ? 'found' : 'not found'}`,
      'Write a measure such as Furniture Revenue = CALCULATE([Net Revenue], Products[category] = "Furniture").',
    ),
    c(
      'divide',
      'measures',
      'A measure uses DIVIDE',
      8,
      dax.some((d) => uses(d, 'DIVIDE')),
      `DIVIDE ${dax.some((d) => uses(d, 'DIVIDE')) ? 'found' : 'not found'}`,
      'Use DIVIDE([Net Revenue], [Order Count]) for ratios: it handles a zero denominator.',
    ),
    c(
      'time_intelligence',
      'measures',
      'A measure uses a time-intelligence function',
      9,
      dax.some((d) => uses(d, TIME_INTELLIGENCE)),
      `time intelligence ${dax.some((d) => uses(d, TIME_INTELLIGENCE)) ? 'found' : 'not found'}`,
      'Add a Calendar table marked as a date table and use TOTALYTD, DATESYTD, SAMEPERIODLASTYEAR or DATEADD in a measure.',
    ),
    c(
      'pages',
      'report',
      'At least 2 report pages',
      5,
      report.pages >= 2,
      `${report.pages} page(s)`,
      'Add a second page, for example an overview page and a detail page.',
    ),
    c(
      'visuals',
      'report',
      'At least 5 visuals',
      5,
      report.visuals.length >= 5,
      `${report.visuals.length} visual(s) (text boxes, shapes and images are not counted)`,
      'Add charts, tables and cards that answer the business questions; decorations do not count.',
    ),
    c(
      'visual_types',
      'report',
      'At least 3 different visual types',
      5,
      types.size >= 3,
      `${types.size} visual type(s)`,
      'Mix chart types, for example a column chart, a line chart and a table.',
    ),
    c(
      'slicer',
      'report',
      'At least 1 slicer',
      5,
      nSlicers >= 1,
      `${nSlicers} slicer(s)`,
      'Add a Slicer visual (for example on region or year) so readers can filter the page.',
    ),
    c(
      'card',
      'report',
      'At least 1 card or KPI',
      5,
      nCards >= 1,
      `${nCards} card / KPI visual(s)`,
      'Add a Card (or KPI) that shows a headline measure such as Net Revenue.',
    ),
  ];
  return { criteria, score: criteria.reduce((s, x) => s + (x.passed ? x.points : 0), 0) };
}
