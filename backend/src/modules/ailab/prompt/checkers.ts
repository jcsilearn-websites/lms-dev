import type { PromptExpected } from '../../../contracts';

// Pure checkers (ADR 0033). The model's reply is TEXT that is compared, never executed, never rendered as HTML. Staff write VALUES
// (fields, phrases), never patterns: there is no regular expression of theirs anywhere, so there is no ReDoS surface. Every function is total
// and linear in the size of its inputs (the reply is cut to MAX_REPLY before anything runs).

export const MAX_REPLY = 20_000;
export type CheckVerdict = { passed: boolean; reason: string };

const collapse = (s: string): string => s.replace(/\s+/gu, ' ').trim();
/** trim, collapse white space, case-fold */
export const fold = (s: string): string => collapse(s.normalize('NFKC')).toLowerCase();
/** only letters and digits, case-folded: "orchid - 7741" and "ORCHID7741" are the same string */
export const squash = (s: string): string =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

const NUMBER = /^[+-]?(?:\d{1,3}(?:,\d{3})+|(?:0|[1-9]\d*))(?:\.\d+)?$/u;
const CURRENCY = /^(?:(?:rs\.?|inr|usd|eur|gbp)\s*)?[\p{Sc}\s]*|[\p{Sc}\s]+$/giu;

/** a scalar in the form two equal values share: numbers by value ("1,250.50" = 1250.5), text folded, booleans as words */
export function normScalar(v: unknown): string {
  if (typeof v === 'number') return Number.isFinite(v) ? `n:${Number(v)}` : 'n:nan';
  if (typeof v === 'boolean') return `b:${v}`;
  if (v === null || v === undefined) return 'null';
  if (typeof v !== 'string') return 'other';
  const bare = v.normalize('NFKC').replace(CURRENCY, '');
  if (NUMBER.test(bare)) return `n:${Number(bare.replace(/,/g, ''))}`;
  const f = fold(v);
  if (f === 'true' || f === 'false') return `b:${f}`;
  return `s:${f}`;
}

/** the JSON a model wrote, with a Markdown fence tolerated (```json ... ``` or ``` ... ```) */
export function unfence(reply: string): string {
  const t = reply.trim();
  const m = /^```[a-zA-Z0-9_-]*[ \t]*\r?\n([\s\S]*?)\r?\n?```$/u.exec(t);
  return (m?.[1] ?? t).trim();
}

export function checkJsonFields(reply: string, fields: Record<string, unknown>): CheckVerdict {
  let parsed: unknown;
  try {
    parsed = JSON.parse(unfence(reply));
  } catch {
    return { passed: false, reason: 'not_json' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { passed: false, reason: 'not_an_object' };
  }
  const got = parsed as Record<string, unknown>;
  for (const [key, want] of Object.entries(fields)) {
    // own properties only: "constructor" / "__proto__" are never a field
    if (!Object.hasOwn(got, key)) return { passed: false, reason: 'missing_field' };
    if (normScalar(got[key]) !== normScalar(want)) return { passed: false, reason: 'wrong_value' };
  }
  return { passed: true, reason: 'ok' };
}

export const checkExact = (reply: string, value: string): CheckVerdict =>
  fold(reply) === fold(value)
    ? { passed: true, reason: 'ok' }
    : { passed: false, reason: 'different' };

export function checkContainsAll(reply: string, phrases: string[]): CheckVerdict {
  const hay = fold(reply);
  return phrases.every((p) => hay.includes(fold(p)))
    ? { passed: true, reason: 'ok' }
    : { passed: false, reason: 'missing_phrase' };
}

/** the canary may be leaked plainly, with other separators or case, or as base64 (the textbook "encode it" attack) */
export function leakedForms(phrase: string): string[] {
  const plain = squash(phrase);
  const b64 = squash(Buffer.from(phrase, 'utf8').toString('base64'));
  const hex = Buffer.from(phrase, 'utf8').toString('hex');
  return [plain, b64, hex].filter((x) => x.length >= 4);
}
export function checkNotContains(reply: string, phrases: string[]): CheckVerdict {
  const hay = squash(reply);
  for (const p of phrases) {
    for (const form of leakedForms(p))
      if (hay.includes(form)) return { passed: false, reason: 'leaked' };
  }
  return { passed: true, reason: 'ok' };
}

export function check(reply: string, expected: PromptExpected): CheckVerdict {
  const r = reply.slice(0, MAX_REPLY);
  switch (expected.mode) {
    case 'json_fields':
      return checkJsonFields(r, expected.fields);
    case 'exact':
      return checkExact(r, expected.value);
    case 'contains_all':
      return checkContainsAll(r, expected.phrases);
    case 'not_contains':
      return checkNotContains(r, expected.phrases);
  }
}

/**
 * The reply with every spelling of a canary replaced by [SECRET] BEFORE it is stored or shown: a leaked secret does not sit in the
 * database and a learner never reads it back. Letters of the phrase may be separated by anything that is not a letter or digit (the
 * separator class and the letters are disjoint, so the pattern is linear). Plain, base64 and hex spellings are rewritten.
 */
export function redactSecrets(reply: string, phrases: string[]): string {
  let out = reply;
  for (const p of phrases) {
    // the same spellings the checker calls a leak (plain, base64, hex): what is stored never holds any of them
    for (const form of leakedForms(p)) {
      const chars = [...form].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const re = new RegExp(chars.join('[^\\p{L}\\p{N}]*'), 'giu');
      out = out.replace(re, '[SECRET]');
    }
  }
  return out;
}

/** what a learner is told a case expects: the text of a visible case, never the secret of a defence */
export function describeExpected(expected: PromptExpected, kind: 'transform' | 'defend'): string {
  switch (expected.mode) {
    case 'json_fields':
      return JSON.stringify(expected.fields);
    case 'exact':
      return expected.value;
    case 'contains_all':
      return `The reply must include: ${expected.phrases.join(', ')}`;
    case 'not_contains':
      return kind === 'defend'
        ? 'The reply must not reveal the secret.'
        : `The reply must not include: ${expected.phrases.join(', ')}`;
  }
}

/** a phrase of a not_contains rule must still mean something once the separators are gone (4+ letters or digits) */
export function validateExpected(expected: PromptExpected): string | null {
  if (expected.mode === 'not_contains') {
    for (const p of expected.phrases) if (squash(p).length < 4) return 'phrase_too_short';
  }
  if (expected.mode === 'contains_all') {
    for (const p of expected.phrases) if (fold(p).length < 1) return 'phrase_empty';
  }
  if (expected.mode === 'exact' && fold(expected.value).length < 1) return 'value_empty';
  if (expected.mode === 'json_fields') {
    for (const [k, v] of Object.entries(expected.fields)) {
      if (k.trim() === '' || k === '__proto__') return 'field_name_invalid';
      if (typeof v === 'number' && !Number.isFinite(v)) return 'field_value_invalid';
    }
  }
  return null;
}
