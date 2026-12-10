import { BadRequestError } from '../../core/errors';

// Text the database cannot hold: a NUL character (PostgreSQL refuses it in text and jsonb) and a lone UTF-16 surrogate (not valid UTF-8).
// What a person sends with one is refused (400); what a model or an uploaded project file holds is cleaned.

const LONE = /\p{Surrogate}/u;
const LONE_ALL = /\p{Surrogate}/gu;
const unstorable = (s: string): boolean => s.includes('\u0000') || LONE.test(s);

export const cleanText = (s: string): string =>
  s.replaceAll('\u0000', '').replace(LONE_ALL, '\uFFFD');

/** any string or property name anywhere inside a parsed body (iterative: a deeply nested body cannot overflow the stack) */
export function hasUnstorableText(value: unknown): boolean {
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const v = stack.pop();
    if (typeof v === 'string') {
      if (unstorable(v)) return true;
    } else if (v !== null && typeof v === 'object') {
      for (const [key, inner] of Object.entries(v)) {
        if (unstorable(key)) return true;
        stack.push(inner);
      }
    }
  }
  return false;
}

export class UnstorableTextError extends BadRequestError {
  constructor() {
    super('invalid_text', 'The text contains characters that cannot be saved');
  }
}

/** preValidation hook of every route plugin of the lab */
export async function rejectUnstorableText(request: { body?: unknown }): Promise<void> {
  if (hasUnstorableText(request.body)) throw new UnstorableTextError();
}
