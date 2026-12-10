// A project file is untrusted JSON: nothing about its shape is assumed.
export type Obj = Record<string, unknown>;
export const asObject = (v: unknown): Obj =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
/** the objects of an array; anything else is no entry */
export const objects = (v: unknown): Obj[] =>
  Array.isArray(v) ? v.filter((x) => x !== null && typeof x === 'object').map(asObject) : [];
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
