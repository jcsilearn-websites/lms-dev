import type { RichNode } from './types';

// The small Markdown subset of the curriculum files (docs/curriculum/style-guide.md) turned into the rich-text document the product stores.
// Deliberately not a Markdown library: anything outside the subset is an error, so nothing is silently lost or rendered differently.

export class MarkdownError extends Error {}

type Mark = NonNullable<RichNode['marks']>[number];
const text = (value: string, marks: Mark[]): RichNode =>
  marks.length ? { type: 'text', text: value, marks } : { type: 'text', text: value };

/** `code`, **bold**, *italic* and [text](url). A `*` with a space on either side of it is just an asterisk. */
export function inline(source: string, marks: Mark[] = []): RichNode[] {
  const out: RichNode[] = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push(text(plain, marks));
    plain = '';
  };
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    const code = /^`([^`]+)`/.exec(rest);
    if (code) {
      flush();
      out.push(text(code[1] as string, [...marks, { type: 'code' }]));
      i += code[0].length;
      continue;
    }
    const bold = /^\*\*(?!\s)((?:`[^`]*`|[^`])+?)(?<!\s)\*\*/.exec(rest);
    if (bold) {
      flush();
      out.push(...inline(bold[1] as string, [...marks, { type: 'bold' }]));
      i += bold[0].length;
      continue;
    }
    const italic = /^\*(?![\s*])((?:`[^`]*`|[^`*])+?)(?<![\s*])\*(?![*\w])/.exec(rest);
    if (italic && !/\w$/.test(source.slice(0, i))) {
      flush();
      out.push(...inline(italic[1] as string, [...marks, { type: 'italic' }]));
      i += italic[0].length;
      continue;
    }
    const link = /^\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/.exec(rest);
    if (link) {
      flush();
      out.push(
        ...inline(link[1] as string, [...marks, { type: 'link', attrs: { href: link[2] } }]),
      );
      i += link[0].length;
      continue;
    }
    plain += source[i];
    i += 1;
  }
  flush();
  return out;
}

const paragraph = (source: string): RichNode => {
  const content = inline(source);
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
};

const FENCE = /^ {0,6}(`{3,}|~{3,})\s*([A-Za-z0-9+#-]*)\s*([A-Za-z0-9=_-]*)\s*$/;
const ITEM = /^( *)([-*]|\d{1,3}[.)])\s+(.*)$/;

export interface Fence {
  language: string;
  marker: string;
  code: string;
}

/** Reads a fenced block starting at `lines[at]`; returns it and the index after it. */
function readFence(lines: string[], at: number): { fence: Fence; next: number } {
  const open = FENCE.exec(lines[at] as string) as RegExpExecArray;
  const indent = (lines[at] as string).length - (lines[at] as string).trimStart().length;
  const closing = open[1] as string;
  const body: string[] = [];
  let i = at + 1;
  while (i < lines.length && (lines[i] as string).trim() !== closing) {
    body.push((lines[i] as string).slice(Math.min(indent, (lines[i] as string).search(/\S|$/))));
    i += 1;
  }
  if (i >= lines.length)
    throw new MarkdownError(`a code block opened at line ${at + 1} never closes`);
  return {
    fence: { language: open[2] ?? '', marker: open[3] ?? '', code: body.join('\n') },
    next: i + 1,
  };
}

/** Every fenced block of a document, with its info string (the snippet runner reads these). */
export function fences(source: string): Fence[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: Fence[] = [];
  let i = 0;
  while (i < lines.length) {
    if (FENCE.test(lines[i] as string)) {
      const { fence, next } = readFence(lines, i);
      out.push(fence);
      i = next;
    } else i += 1;
  }
  return out;
}

const codeBlock = (f: Fence): RichNode => ({
  type: 'codeBlock',
  ...(f.language ? { attrs: { language: f.language.toLowerCase() } } : {}),
  ...(f.code ? { content: [{ type: 'text', text: f.code }] } : {}),
});

const cells = (line: string): string[] => {
  // a pipe inside `code` or written \| does not split the row
  const out: string[] = [];
  let cell = '';
  let inCode = false;
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  for (let i = 0; i < body.length; i++) {
    const c = body[i] as string;
    if (c === '\\' && body[i + 1] === '|') {
      cell += '|';
      i += 1;
    } else if (c === '`') {
      inCode = !inCode;
      cell += c;
    } else if (c === '|' && !inCode) {
      out.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  out.push(cell.trim());
  return out;
};

function table(rows: string[]): RichNode {
  const parsed = rows.map(cells);
  const rule = parsed[1];
  if (!rule?.every((c) => /^:?-{2,}:?$/.test(c)))
    throw new MarkdownError(`a table needs a |---| row under its header: ${rows[0]}`);
  const width = parsed[0]?.length ?? 0;
  const row = (values: string[], type: 'tableHeader' | 'tableCell'): RichNode => {
    if (values.length !== width)
      throw new MarkdownError(`a table row has ${values.length} cells, not ${width}: ${values[0]}`);
    return {
      type: 'tableRow',
      content: values.map((v) => ({ type, content: [paragraph(v)] })),
    };
  };
  return {
    type: 'table',
    content: [
      row(parsed[0] as string[], 'tableHeader'),
      ...parsed.slice(2).map((r) => row(r, 'tableCell')),
    ],
  };
}

const startsBlock = (line: string) =>
  FENCE.test(line) || /^(#{1,6}\s|>|\s*\|)/.test(line) || ITEM.test(line);

/** The blocks of a document body. */
export function blocks(source: string): RichNode[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: RichNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (FENCE.test(line)) {
      const { fence, next } = readFence(lines, i);
      out.push(codeBlock(fence));
      i = next;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = (heading[1] as string).length;
      if (level !== 2 && level !== 3)
        throw new MarkdownError(`only ## and ### headings are supported: ${line}`);
      out.push({ type: 'heading', attrs: { level }, content: inline(heading[2] as string) });
      i += 1;
      continue;
    }
    if (line.startsWith('>')) {
      const quoted: string[] = [];
      while (i < lines.length && (lines[i] as string).startsWith('>')) {
        quoted.push((lines[i] as string).replace(/^> ?/, ''));
        i += 1;
      }
      out.push({ type: 'blockquote', content: blocks(quoted.join('\n')) });
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i] as string)) {
        rows.push(lines[i] as string);
        i += 1;
      }
      out.push(table(rows));
      continue;
    }
    if (ITEM.test(line)) {
      const { node, next } = list(lines, i);
      out.push(node);
      i = next;
      continue;
    }
    const para: string[] = [line.trim()];
    i += 1;
    while (i < lines.length && (lines[i] as string).trim() && !startsBlock(lines[i] as string)) {
      para.push((lines[i] as string).trim());
      i += 1;
    }
    out.push(paragraph(para.join(' ')));
  }
  return out;
}

/** A list and everything indented under its items (continuation text, code, a nested list). */
function list(lines: string[], at: number): { node: RichNode; next: number } {
  const first = ITEM.exec(lines[at] as string) as RegExpExecArray;
  const indent = (first[1] as string).length;
  const ordered = /\d/.test(first[2] as string);
  const items: RichNode[] = [];
  let i = at;
  while (i < lines.length) {
    const m = ITEM.exec(lines[i] as string);
    if (!m || (m[1] as string).length !== indent || /\d/.test(m[2] as string) !== ordered) break;
    const body: string[] = [m[3] as string];
    i += 1;
    while (i < lines.length) {
      const l = lines[i] as string;
      const deeper = l.search(/\S/) > indent;
      if (!l.trim()) {
        // a blank line stays inside the item only when indented text follows
        const after = lines[i + 1] ?? '';
        if (after.trim() && after.search(/\S/) > indent) {
          body.push('');
          i += 1;
          continue;
        }
        break;
      }
      if (!deeper) break;
      body.push(l.slice(Math.min(l.search(/\S/), indent + (ordered ? 3 : 2))));
      i += 1;
    }
    items.push({ type: 'listItem', content: blocks(body.join('\n')) });
    // blank lines between items of one list
    let j = i;
    while (j < lines.length && !(lines[j] as string).trim()) j += 1;
    const n = ITEM.exec(lines[j] ?? '');
    if (n && (n[1] as string).length === indent && /\d/.test(n[2] as string) === ordered) i = j;
  }
  const start = ordered ? Number.parseInt(first[2] as string, 10) : 1;
  return {
    node: {
      type: ordered ? 'orderedList' : 'bulletList',
      ...(ordered && start > 1 ? { attrs: { start } } : {}),
      content: items,
    },
    next: i,
  };
}

export const markdownToDoc = (source: string): RichNode => {
  const content = blocks(source);
  return content.length ? { type: 'doc', content } : { type: 'doc' };
};

/** `---` front matter with `key: value` and `- item` lists (no YAML library: the files use exactly this much). */
export function frontMatter(source: string): {
  data: Record<string, string | string[]>;
  body: string;
} {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(source.replace(/\r\n/g, '\n'));
  if (!m) throw new MarkdownError('the file does not start with front matter');
  const data: Record<string, string | string[]> = {};
  let key = '';
  for (const line of (m[1] as string).split('\n')) {
    const entry = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (entry) {
      key = entry[1] as string;
      const value = unquote((entry[2] as string).trim());
      data[key] = value === '' || value === '[]' ? [] : value;
    } else if (item && Array.isArray(data[key])) {
      (data[key] as string[]).push(unquote((item[1] as string).trim()));
    } else if (line.trim()) throw new MarkdownError(`front matter line not understood: ${line}`);
  }
  return { data, body: m[2] as string };
}

const unquote = (s: string) =>
  s.length > 1 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))
    ? s.slice(1, -1)
    : s;
