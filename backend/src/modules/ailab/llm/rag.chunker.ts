// Splits documents into overlapping chunks that respect paragraph and sentence borders. Pure: no I/O.

export interface SourceDocument {
  id: string;
  title: string;
  body: string;
}
export interface Chunk {
  /** position in the corpus (stable for one corpus version and one set of parameters) */
  index: number;
  documentId: string;
  documentTitle: string;
  text: string;
}

/** paragraphs first, then sentences; a sentence longer than `max` is cut at a space (or hard) so every unit fits */
export function splitUnits(body: string, max: number): string[] {
  const units: string[] = [];
  for (const para of body.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const p = para.replace(/\s+/g, ' ').trim();
    if (!p) continue;
    for (const sentence of p.split(/(?<=[.!?])\s+/)) {
      let rest = sentence.trim();
      while (rest.length > max) {
        let cut = rest.lastIndexOf(' ', max);
        if (cut < max / 2) cut = max;
        units.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
      }
      if (rest) units.push(rest);
    }
  }
  return units;
}

/**
 * Packs whole units into chunks of at most `chunkSize` characters. The next chunk starts with the last units of the previous one that
 * fit in `overlap` characters (never all of it: progress is guaranteed). overlap < chunkSize is the caller's rule, enforced again here.
 */
export function chunkDocument(doc: SourceDocument, chunkSize: number, overlap: number): string[] {
  const size = Math.max(1, chunkSize);
  const lap = Math.max(0, Math.min(overlap, size - 1));
  const units = splitUnits(doc.body, size);
  const chunks: string[] = [];
  let cur: string[] = [];
  let len = 0;
  const join = (u: string[]) => u.join(' ');
  for (const u of units) {
    const add = (cur.length ? 1 : 0) + u.length;
    if (cur.length > 0 && len + add > size) {
      chunks.push(join(cur));
      // carry the tail
      const tail: string[] = [];
      let tl = 0;
      for (let i = cur.length - 1; i > 0; i--) {
        const l = (cur[i] as string).length + (tail.length ? 1 : 0);
        if (tl + l > lap) break;
        tail.unshift(cur[i] as string);
        tl += l;
      }
      cur = tail;
      len = join(cur).length;
      // the carried tail plus the new unit may still not fit: drop the tail then
      if (cur.length > 0 && len + 1 + u.length > size) {
        cur = [];
        len = 0;
      }
    }
    len += (cur.length ? 1 : 0) + u.length;
    cur.push(u);
  }
  if (cur.length > 0) chunks.push(join(cur));
  return chunks;
}

export function chunkCorpus(docs: SourceDocument[], chunkSize: number, overlap: number): Chunk[] {
  const out: Chunk[] = [];
  for (const d of docs)
    for (const text of chunkDocument(d, chunkSize, overlap))
      out.push({ index: out.length, documentId: d.id, documentTitle: d.title, text });
  return out;
}
