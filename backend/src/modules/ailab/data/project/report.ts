// The report of a Power BI Project: PBIR (a definition/ folder: pages/<page>/page.json and pages/<page>/visuals/<visual>/visual.json) or the
// legacy single report.json. Microsoft Learn "Power BI Desktop projects: report folder" documents the layout (definition\pages\<page>\page.json,
// visuals\<visual>\visual.json; report.json for PBIR-Legacy) but NOT the content of a visual: the visual type is read from `visual.visualType`
// (the visualContainer JSON schema's shape, from schema URLs and examples of third parties) and, in the legacy file, from
// sections[].visualContainers[].config (a JSON STRING) -> singleVisual.visualType (community knowledge, not an official page).
// Neither was checked against a file saved by Power BI Desktop.

import { asObject, objects } from './shapes';

export interface ReportModel {
  pages: number;
  /** the visualType of every DATA visual (decorative objects are not counted) */
  visuals: string[];
}
export class ReportReadError extends Error {}

/** text boxes, shapes, images and navigation buttons decorate a page; they do not count as visuals of the analysis */
const DECORATIVE = new Set([
  'textbox',
  'shape',
  'basicshape',
  'image',
  'actionbutton',
  'pagenavigator',
  'bookmarknavigator',
  'group',
]);

function json(text: string, what: string): unknown {
  let t = text;
  if (text.charCodeAt(0) === 0xfeff) t = text.slice(1);
  try {
    return JSON.parse(t);
  } catch {
    throw new ReportReadError(`${what} is not valid JSON`);
  }
}
const decode = (b: Buffer): string =>
  b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8');

export { decode as decodeText };

export function parsePbir(files: { name: string; text: string }[]): ReportModel {
  let pages = 0;
  const visuals: string[] = [];
  for (const f of files) {
    if (/(^|\/)pages\/[^/]+\/page\.json$/i.test(f.name)) pages += 1;
    else if (/(^|\/)pages\/[^/]+\/visuals\/[^/]+\/visual\.json$/i.test(f.name)) {
      const v = asObject(json(f.text, 'a visual file'));
      const type = asObject(v.visual).visualType;
      if (typeof type === 'string' && !DECORATIVE.has(type.toLowerCase())) visuals.push(type);
    }
  }
  return { pages, visuals };
}

export function parseLegacy(text: string): ReportModel {
  const r = asObject(json(text, 'report.json'));
  if (!Array.isArray(r.sections))
    throw new ReportReadError('report.json has no pages ("sections")');
  const visuals: string[] = [];
  for (const section of objects(r.sections)) {
    for (const c of objects(section.visualContainers)) {
      if (typeof c.config !== 'string') continue;
      try {
        const type = asObject(asObject(JSON.parse(c.config)).singleVisual).visualType;
        if (typeof type === 'string' && !DECORATIVE.has(type.toLowerCase())) visuals.push(type);
      } catch {
        // a container whose config cannot be read is not counted
      }
    }
  }
  return { pages: r.sections.length, visuals };
}
