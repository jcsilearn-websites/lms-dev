import { createHash } from 'node:crypto';
import { DATA_LIMITS, type ProjectFormat, type ProjectReport } from '../../../../contracts';
import { cleanText } from '../../../../core/unstorable-text';
import { ModelReadError, parseTmdl, parseTmsl, type SemanticModel } from './model';
import { decodeText, parseLegacy, parsePbir, type ReportModel, ReportReadError } from './report';
import { scoreProject } from './rubric';
import { listZip, readItem, type ZipItem, ZipReadError } from './zip-reader';

// The Power BI project check (ADR 0034). The ZIP is read in memory only; the file is never stored, only its SHA-256 and the report.
// Layout (Microsoft Learn, "Power BI Desktop projects"): <Name>.pbip, <Name>.SemanticModel/ (definition.pbism + definition/ TMDL or model.bim
// TMSL), <Name>.Report/ (definition.pbir + definition/ PBIR or report.json legacy). A project folder zipped as a whole has one top folder.

export const PARSER_VERSION = 1;
const MODEL_DIR = /^(?:.*\/)?([^/]+)\.SemanticModel\//i;
const REPORT_DIR = /^(?:.*\/)?([^/]+)\.Report\//i;
const MAX_MEASURES_KEPT = 40;
const MAX_DAX_KEPT = 400;
// BYTES of the stored report: the column allows 20 KB (migration 0102), a name can be 4 bytes a character
const REPORT_BUDGET = 16_000;
const MAX_TYPE_NAME = 60;

const cut = (s: string, max: number): string => cleanText(s.slice(0, max));
const size = (report: ProjectReport): number => Buffer.byteLength(JSON.stringify(report));

export interface InspectResult {
  format: ProjectFormat;
  score: number | null;
  report: ProjectReport;
  sha256: string;
}

const unreadable = (reason: string, sha256: string): InspectResult => ({
  format: 'unreadable',
  score: null,
  sha256,
  report: { readable: false, reason, summary: null, measures: [], criteria: [] },
});

const ZIP_WORDS: Record<string, string> = {
  not_a_zip:
    'The file is not a ZIP archive. Zip the whole project folder (right-click the folder, Compress / Send to compressed folder).',
  too_many_entries: 'The ZIP has too many files (the limit is 2,000). Zip only the project folder.',
  too_big:
    'The project is larger than 20 MB when unpacked. Remove the cache (.pbi/cache.abf) and any data files, then zip it again.',
  unsafe_name: 'The ZIP contains a file with an unsafe path, so it was not opened.',
  nested_archive:
    'The ZIP contains another archive (.zip or .pbix). Zip the project folder itself, saved as a Power BI Project (.pbip).',
  unsupported:
    'This kind of ZIP is not supported (password protected, ZIP64 or an unusual compression).',
  corrupt: 'The ZIP is damaged and could not be read. Zip the folder again.',
};

export async function inspectProject(bytes: Buffer): Promise<InspectResult> {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  try {
    const items = listZip(bytes, {
      maxEntries: DATA_LIMITS.projectEntries,
      maxUncompressed: DATA_LIMITS.projectUncompressedBytes,
    });
    const names = new Set(items.map((i) => i.name));
    if (names.has('DataModel') && [...names].some((n) => /^Report\/Layout$/i.test(n)))
      return unreadable(
        'This is a .pbix file, not a Power BI Project. In Power BI Desktop use File > Save as and choose the Power BI Project (.pbip) format, then zip the whole folder.',
        sha256,
      );

    const modelItems = items.filter((i) => MODEL_DIR.test(i.name));
    const reportItems = items.filter((i) => REPORT_DIR.test(i.name));
    if (modelItems.length === 0)
      return unreadable(
        'No semantic model was found (a folder named <name>.SemanticModel). Zip the WHOLE project folder, not only the .pbip file.',
        sha256,
      );
    if (reportItems.length === 0)
      return unreadable(
        'No report was found (a folder named <name>.Report). Zip the WHOLE project folder.',
        sha256,
      );

    // one model, one report: the first of each by name
    const modelRoot = modelItems
      .map((i) => (MODEL_DIR.exec(i.name) as RegExpExecArray)[0])
      .sort()[0] as string;
    const reportRoot = reportItems
      .map((i) => (REPORT_DIR.exec(i.name) as RegExpExecArray)[0])
      .sort()[0] as string;
    const under = (root: string): ZipItem[] => items.filter((i) => i.name.startsWith(root));
    const text = async (i: ZipItem) => ({
      name: i.name,
      text: decodeText(await readItem(bytes, i)),
    });

    // the semantic model
    const tmdl = under(modelRoot).filter((i) =>
      /^definition\/.+\.tmdl$/i.test(i.name.slice(modelRoot.length)),
    );
    const bim = under(modelRoot).find(
      (i) => i.name.slice(modelRoot.length).toLowerCase() === 'model.bim',
    );
    let model: SemanticModel;
    let modelKind: 'tmdl' | 'tmsl';
    if (tmdl.length > 0) {
      modelKind = 'tmdl';
      const files = [];
      for (const i of tmdl) files.push(await text(i));
      model = parseTmdl(files);
    } else if (bim) {
      modelKind = 'tmsl';
      model = parseTmsl((await text(bim)).text);
    } else {
      return unreadable(
        'The semantic model folder has neither a definition folder (TMDL) nor model.bim (TMSL), so it cannot be read. Save the project again from Power BI Desktop.',
        sha256,
      );
    }

    // the report
    const pbir = under(reportRoot).filter((i) =>
      /^definition\/.+\.json$/i.test(i.name.slice(reportRoot.length)),
    );
    const legacy = under(reportRoot).find(
      (i) => i.name.slice(reportRoot.length).toLowerCase() === 'report.json',
    );
    let rep: ReportModel;
    let reportKind: 'pbir' | 'legacy';
    if (pbir.length > 0) {
      reportKind = 'pbir';
      const files = [];
      for (const i of pbir.filter((x) => /(page|visual)\.json$/i.test(x.name)))
        files.push(await text(i));
      rep = parsePbir(files);
    } else if (legacy) {
      reportKind = 'legacy';
      rep = parseLegacy((await text(legacy)).text);
    } else {
      return unreadable(
        'The report folder has neither a definition folder (PBIR) nor report.json, so it cannot be read. Save the project again from Power BI Desktop.',
        sha256,
      );
    }

    const { criteria, score } = scoreProject(model, rep);
    const format = `${modelKind}_${reportKind}` as ProjectFormat;
    const report: ProjectReport = {
      readable: true,
      reason: null,
      summary: {
        tables: model.tables.length,
        relationships: model.relationships.length,
        measures: model.measures.length,
        pages: rep.pages,
        visuals: rep.visuals.length,
        visualTypes: [...new Set(rep.visuals.map((v) => cut(v, MAX_TYPE_NAME)))]
          .sort()
          .slice(0, 30),
      },
      measures: model.measures.slice(0, MAX_MEASURES_KEPT).map((m) => ({
        table: cut(m.table, 100),
        name: cut(m.name, 100),
        dax: cut(m.dax, MAX_DAX_KEPT),
      })),
      criteria,
    };
    // the stored report must stay under the column's limit: shorten the DAX, then drop measures
    for (const max of [MAX_DAX_KEPT, 150, 60, 0]) {
      for (const m of report.measures) m.dax = cut(m.dax, max);
      if (size(report) <= REPORT_BUDGET) break;
    }
    while (size(report) > REPORT_BUDGET && report.measures.length > 0) report.measures.pop();
    return { format, score, report, sha256 };
  } catch (err) {
    if (err instanceof ZipReadError)
      return unreadable(ZIP_WORDS[err.failure] ?? 'The ZIP could not be read.', sha256);
    if (err instanceof ModelReadError || err instanceof ReportReadError)
      return unreadable(
        `A project file could not be read: ${err.message}. Save the project again from Power BI Desktop.`,
        sha256,
      );
    throw err;
  }
}
