import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The design system's "never" list (docs/design-system.md), checked over the source: no box shadows, no radius above 2px, no
// capsule shapes, no frosted glass, no colour named outside the token sheet. Gradients: only where they carry information.

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

const sources = files('src')
  .filter((f) => /\.(tsx?|css)$/.test(f))
  .map((f) => ({
    file: f.replaceAll('\\', '/'),
    // comments may name what is forbidden
    text: readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|(?<![:'"])\/\/.*$/gm, ''),
  }));

const hits = (pattern: RegExp, skip: (file: string) => boolean = () => false) =>
  sources
    .filter((s) => !skip(s.file))
    .flatMap((s) => [...s.text.matchAll(pattern)].map((m) => `${s.file}: ${m[0].trim()}`));

/** files that draw a picture or a code whose colours are not the interface's */
const DRAWINGS = new Set([
  'src/shared/ui/avatar.tsx',
  'src/features/courses/CourseCover.tsx',
  'src/features/courses/CourseCard.tsx',
  'src/features/mfa/QrCode.tsx',
  'src/features/mfa/AuthenticatorSetup.tsx',
  'src/features/me/PhotoCrop.tsx',
  'src/features/video/VideoPlayer.tsx',
]);

describe('design guard', () => {
  it('no shadows', () => {
    expect(hits(/(?<![\w-])shadow-(?!none)[a-z0-9[]+|box-shadow:(?!\s*none)[^;]*/g)).toEqual([]);
  });

  it('nothing rounder than 2px', () => {
    expect(hits(/(?<![\w-])rounded-full(?![\w-])|rounded-\[(?!2px\])[^\]]*\]/g)).toEqual([]);
    const radii = hits(/border-radius:\s*[^;]+;/g).filter(
      (h) => !/border-radius:\s*(0|2px)( (0|2px))*;$/.test(h),
    );
    expect(radii).toEqual([]);
  });

  it('no frosted glass', () => {
    expect(hits(/backdrop-filter|(?<![\w-])backdrop-blur/g)).toEqual([]);
  });

  it('no gradient except the ones that carry information', () => {
    const allowed = new Set([
      // the partial fill of the current stage, and the ruled paper of an answer box
      'src/shared/ui/record.tsx',
    ]);
    expect(hits(/(?:linear|radial|conic)-gradient\(|bg-gradient-/g, (f) => allowed.has(f))).toEqual(
      [],
    );
  });

  it('colours are tokens: none is written outside the style sheet and the colour logic', () => {
    expect(
      hits(
        /#[0-9a-fA-F]{6}\b|rgba?\(\d[^)]*\)/g,
        (f) =>
          f === 'src/index.css' ||
          f === 'src/shared/utils/color.ts' ||
          f.startsWith('src/features/settings/') || // the example college colour of the settings form
          DRAWINGS.has(f),
      ),
    ).toEqual([]);
  });
});
