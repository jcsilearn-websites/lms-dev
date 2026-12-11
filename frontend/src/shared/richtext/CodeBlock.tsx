import { useState } from 'react';

// A code, query, log or prompt block of a lesson or a question: monospace, scrolls sideways inside itself (never the
// page), focusable so a keyboard can scroll it, and copyable.
export function CodeBlock({ code, language }: { code: string; language?: string | undefined }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // no clipboard (an insecure origin): the text can still be selected
    }
  };
  const name = language && language !== 'text' ? `${language} code` : 'Code';
  return (
    <div className="my-4 overflow-hidden rounded-md border border-border">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted px-3 text-xs text-muted-foreground">
        <span>{language ?? 'text'}</span>
        <button
          type="button"
          className="min-h-11 px-2 font-medium underline sm:min-h-8"
          onClick={copy}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a long line scrolls, so the block must take focus */}
      <section className="overflow-x-auto" aria-label={name} tabIndex={0}>
        <pre className="p-3 text-[0.85rem] leading-relaxed">
          <code>{code}</code>
        </pre>
      </section>
    </div>
  );
}
