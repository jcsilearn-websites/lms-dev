// A choice inside a <select> or a button's name can only be text: the words of a rich-text document, in order.

export const letter = (i: number) => String.fromCharCode(65 + (i % 26));

export function plainText(doc: unknown): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    const node = n as { text?: unknown; content?: unknown } | null | undefined;
    if (typeof node?.text === 'string') out.push(node.text);
    if (Array.isArray(node?.content)) for (const c of node.content) walk(c);
  };
  walk(doc);
  return out.join(' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}
