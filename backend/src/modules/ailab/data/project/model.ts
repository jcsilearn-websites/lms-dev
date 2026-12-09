// The semantic model of a Power BI Project, from TMDL (definition/ folder) or TMSL (model.bim).
// Sources: Microsoft Learn "Power BI Desktop projects: semantic model folder" (a TMDL `definition/` folder replaces model.bim), "TMDL overview"
// (`table X`, `measure Name = expr` with the expression on the same line, on following lines, or in a ``` fence; names with spaces or . = : '
// in single quotes, '' escapes; properties are `name: value`, a bare boolean is true; relationships are `relationship <id>` with
// `fromColumn: Table.Column` / `toColumn: Table.Column`) and "relationships object (TMSL)" (fromTable, fromColumn, toTable, toColumn,
// isActive, crossFilteringBehavior oneDirection | bothDirections | automatic, fromCardinality / toCardinality none | one | many).
// NOT stated by any Microsoft page I could read, assumed from Power BI's behaviour: an omitted relationship property means active,
// many (from) to one (to), single direction. TMDL spellings of those properties follow the TOM names in camelCase (the overview says
// writing uses camelCase and reading is case-insensitive); they were NOT checked against a file saved by Power BI Desktop.

export interface ModelMeasure {
  table: string;
  name: string;
  dax: string;
}
export interface ModelRelationship {
  fromTable: string;
  toTable: string;
  active: boolean;
  bothDirections: boolean;
  manyToMany: boolean;
}
export interface SemanticModel {
  tables: string[];
  measures: ModelMeasure[];
  relationships: ModelRelationship[];
}

export class ModelReadError extends Error {}

const level = (line: string, unit: number): number => {
  const m = /^[\t ]*/.exec(line);
  const w = m ? m[0].length : 0;
  return unit > 0 ? Math.floor(w / unit) : 0;
};

/** "'Total Sales' = SUM(...)" -> ["Total Sales", " = SUM(...)"]; a bare name stops at whitespace, = or : */
function takeName(s: string): [string, string] {
  const t = s.trimStart();
  if (t.startsWith("'")) {
    let out = '';
    for (let i = 1; i < t.length; i++) {
      if (t[i] === "'") {
        if (t[i + 1] === "'") {
          out += "'";
          i++;
        } else return [out, t.slice(i + 1)];
      } else out += t[i];
    }
    throw new ModelReadError('a quoted name is not closed');
  }
  const m = /^[^\s=:]+/.exec(t);
  return [m ? m[0] : '', t.slice(m ? m[0].length : 0)];
}
/** a bare table name in a column reference stops at the dot ("Orders.customer_id"); takeName alone would swallow the column */
function takeTableName(s: string): [string, string] {
  const t = s.trimStart();
  if (t.startsWith("'")) return takeName(t);
  const m = /^[^\s=:.]+/.exec(t);
  return [m ? m[0] : '', t.slice(m ? m[0].length : 0)];
}
/** "Sales.'Product Key'" -> ["Sales", "Product Key"] */
function takeColumnRef(s: string): [string, string] {
  const [table, rest] = takeTableName(s.trim());
  if (!rest.startsWith('.')) return [table, ''];
  const [column] = takeName(rest.slice(1));
  return [table, column];
}

const AUTO_DATE = /^(LocalDateTable|DateTableTemplate)_/i;
/** the hidden date tables Power BI makes for "auto date/time" are not part of the learner's design */
export const isAutoDateTable = (name: string): boolean => AUTO_DATE.test(name);

export function parseTmdl(files: { name: string; text: string }[]): SemanticModel {
  const tables: string[] = [];
  const measures: ModelMeasure[] = [];
  const relationships: ModelRelationship[] = [];
  for (const f of files) {
    const lines = f.text.replace(/^\uFEFF/, '').split(/\r?\n/);
    const widths = lines
      .filter((l) => l.trim() !== '' && /^[\t ]/.test(l))
      .map((l) => (/^[\t ]*/.exec(l) as RegExpExecArray)[0].length);
    const unit = widths.length ? Math.min(...widths) : 1;
    let table = '';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] as string;
      if (line.trim() === '' || line.trim().startsWith('///')) continue;
      const lv = level(line, unit);
      const text = line.trim();
      if (lv === 0) {
        table = '';
        if (/^table\s/i.test(text)) {
          table = takeName(text.slice(5))[0];
          tables.push(table);
        } else if (/^relationship(\s|$)/i.test(text)) {
          let from = '';
          let to = '';
          let active = true;
          let both = false;
          let fromCard = 'many';
          let toCard = 'one';
          while (
            i + 1 < lines.length &&
            (lines[i + 1] as string).trim() !== '' &&
            level(lines[i + 1] as string, unit) >= 1
          ) {
            i++;
            const p = (lines[i] as string).trim();
            const m = /^(\w+)\s*(?::\s*(.*))?$/.exec(p);
            if (!m) continue;
            const key = (m[1] as string).toLowerCase();
            const val = (m[2] ?? '').trim();
            if (key === 'fromcolumn') from = takeColumnRef(val)[0];
            else if (key === 'tocolumn') to = takeColumnRef(val)[0];
            else if (key === 'isactive')
              active = m[2] === undefined ? true : val.toLowerCase() !== 'false';
            else if (key === 'crossfilteringbehavior')
              both = val.toLowerCase() === 'bothdirections';
            else if (key === 'fromcardinality') fromCard = val.toLowerCase();
            else if (key === 'tocardinality') toCard = val.toLowerCase();
          }
          if (from && to)
            relationships.push({
              fromTable: from,
              toTable: to,
              active,
              bothDirections: both,
              manyToMany: fromCard === 'many' && toCard === 'many',
            });
        }
        continue;
      }
      if (lv === 1 && table && /^measure\s/i.test(text)) {
        const [name, rest] = takeName(text.slice(7));
        let expr = '';
        const after = rest.trimStart();
        if (after.startsWith('=')) {
          const first = after.slice(1).trim();
          if (first.startsWith('```')) {
            const buf: string[] = [first.slice(3)];
            while (i + 1 < lines.length) {
              i++;
              const l = lines[i] as string;
              if (l.trim().startsWith('```')) break;
              buf.push(l);
            }
            expr = buf.join('\n');
          } else {
            const buf = [first];
            // continuation lines sit deeper than the measure's own properties (level >= 3); property lines (level 2) are skipped
            while (i + 1 < lines.length) {
              const next = lines[i + 1] as string;
              if (next.trim() === '') {
                i++;
                continue;
              }
              const nl = level(next, unit);
              if (nl >= 3) {
                buf.push(next.trim());
                i++;
              } else if (nl === 2) i++;
              else break;
            }
            expr = buf.join('\n');
          }
        }
        measures.push({ table, name, dax: expr.trim() });
      }
    }
  }
  return { tables, measures, relationships };
}

const asText = (v: unknown): string =>
  Array.isArray(v) ? v.join('\n') : typeof v === 'string' ? v : '';

export function parseTmsl(text: string): SemanticModel {
  let root: unknown;
  try {
    root = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new ModelReadError('model.bim is not valid JSON');
  }
  const r = root as Record<string, unknown>;
  const model = (r.model ??
    (r.createOrReplace as Record<string, Record<string, unknown>> | undefined)?.database?.model ??
    (r.database as Record<string, unknown> | undefined)?.model) as
    | Record<string, unknown>
    | undefined;
  if (!model || typeof model !== 'object')
    throw new ModelReadError('model.bim has no "model" object');
  const tables: string[] = [];
  const measures: ModelMeasure[] = [];
  for (const t of (model.tables as Record<string, unknown>[] | undefined) ?? []) {
    const name = String(t.name ?? '');
    tables.push(name);
    for (const m of (t.measures as Record<string, unknown>[] | undefined) ?? [])
      measures.push({ table: name, name: String(m.name ?? ''), dax: asText(m.expression).trim() });
  }
  const relationships = ((model.relationships as Record<string, unknown>[] | undefined) ?? []).map(
    (x) => ({
      fromTable: String(x.fromTable ?? ''),
      toTable: String(x.toTable ?? ''),
      active: x.isActive !== false,
      bothDirections: String(x.crossFilteringBehavior ?? '').toLowerCase() === 'bothdirections',
      manyToMany:
        String(x.fromCardinality ?? 'many').toLowerCase() === 'many' &&
        String(x.toCardinality ?? 'one').toLowerCase() === 'many',
    }),
  );
  return { tables, measures, relationships };
}
