// biome-ignore-all lint/style/noNonNullAssertion: test fixtures
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  answerIds,
  CODE_REVIEW_VERSION,
  explanationOf,
  grade,
  paperFor,
  parseLines,
  publicPaper,
  SNIPPET_IDS,
  solvedSnippets,
  VULN_CLASSES,
} from '../security/code-review';
import {
  FLAGS_VERSION,
  flagFiles,
  flagMatches,
  flagOf,
  PUZZLES,
  WORDLIST,
} from '../security/flags';
import { createSeededEngine } from '../seeded/engine';
import { createRng, deriveSeed } from '../seeded/prng';
import { definitionOf } from '../seeded/registry';
import { generateSoc, SOC_KEY, SOC_VERSION } from '../seeded/soc-logs';

// Step 16 part 4: the Security Lab content (ADR 0035): the SOC logs, the code-review bank and the offline flags.
const SECRET = 'unit-test-secret-0123456789abcdef0123456789';
const T = '018f0000-0000-7000-8000-000000000001';
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const rng = (member: string, key: string, version = 1) =>
  createRng(deriveSeed(SECRET, T, member, key, version));
const engine = () => createSeededEngine({ secret: SECRET, seedVersion: 1 });

// ----------------------------------------------------------------------------------------------- an INDEPENDENT reference for the logs
// It shares no code with soc-logs.ts: it splits strings instead of using the same regular expressions, and decodes with decodeURIComponent.
function referenceSsh(log: string) {
  const lines = log.split('\n').filter((l) => l.length > 0);
  const failsByIp = new Map<string, number>();
  for (const l of lines) {
    if (!l.includes('Failed password')) continue;
    const ip = l.split(' from ')[1]!.split(' ')[0]!;
    failsByIp.set(ip, (failsByIp.get(ip) ?? 0) + 1);
  }
  const ranked = [...failsByIp].sort((a, b) => b[1] - a[1]);
  expect(ranked[0]![1], 'the brute-force source must stand out').toBeGreaterThan(ranked[1]![1] * 5);
  const ip = ranked[0]![0];
  let before = 0;
  for (const l of lines) {
    if (!l.includes(` from ${ip} `)) continue;
    if (l.includes('Accepted')) {
      const time = l.split(' ')[2]!;
      const user = l.split(' for ')[1]!.split(' ')[0]!;
      return { ip, before, time, user };
    }
    if (l.includes('Failed password')) before++;
  }
  throw new Error('no success from the attacker');
}
function referenceWeb(log: string) {
  const rows = log
    .split('\n')
    .filter((l) => l.length > 0)
    .map((l) => {
      const q = l.split('"');
      const [method, target] = q[1]!.split(' ');
      void method;
      return { ip: l.split(' ')[0]!, target: target!, status: Number(q[2]!.trim().split(' ')[0]) };
    });
  const decoded = (s: string) => {
    const spaced = s.split('+').join(' ');
    try {
      return decodeURIComponent(spaced);
    } catch {
      return spaced;
    }
  };
  const bad = (target: string) => {
    const d = decoded(target).toLowerCase();
    return (
      d.includes("' or ") || d.includes('union select') || d.includes('or 1=1') || d.includes('../')
    );
  };
  const senders = new Set(rows.filter((r) => bad(r.target)).map((r) => r.ip));
  expect(senders.size, 'exactly one address sends injection strings').toBe(1);
  const ip = [...senders][0]!;
  const mine = rows.filter((r) => r.ip === ip);
  const tally = <K>(f: (r: (typeof mine)[number]) => K) => {
    const m = new Map<K, number>();
    for (const r of mine) m.set(f(r), (m.get(f(r)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const paths = tally((r) => r.target.split('?')[0]);
  const statuses = tally((r) => r.status);
  expect(paths[0]![1], 'a unique most-targeted path').toBeGreaterThan(paths[1]![1]);
  expect(statuses[0]![1], 'a unique most frequent status').toBeGreaterThan(statuses[1]![1]);
  return {
    ip,
    path: paths[0]![0] as string,
    injections: mine.filter((r) => bad(r.target)).length,
    status: statuses[0]![0] as number,
  };
}

describe('SOC Log Analysis generator', () => {
  const memberFiles = (m: string) => {
    const g = generateSoc(rng(m, SOC_KEY));
    return g;
  };

  it('is deterministic for a member and different for two members', () => {
    const a = memberFiles('m1');
    const b = memberFiles('m1');
    const c = memberFiles('m2');
    expect(a.ssh).toBe(b.ssh);
    expect(a.web).toBe(b.web);
    expect(a.ssh).not.toBe(c.ssh);
    expect(a.web).not.toBe(c.web);
    expect(a.truth.ssh.attackerIp).not.toBe(c.truth.ssh.attackerIp === '' ? 'x' : '');
  });

  it('golden hash of the bytes for a fixed seed: a change MUST bump SOC_VERSION', () => {
    const g = memberFiles('member-1');
    const digest = sha([sha(g.ssh), sha(g.web), JSON.stringify(g.truth)].join('\n'));
    // If this fails you changed the generator, the questions or the key. Raise SOC_VERSION in seeded/soc-logs.ts and replace the hash and
    // the version below in the same change: attempts record definition_version.
    expect(SOC_VERSION).toBe(1);
    expect(digest).toBe('3f46ef0cf5c7791f63e7f5196f2e419ca74b365d274f2b7395b2794fa86a3f8d');
  });

  it('has about 2,000 SSH lines and about 3,000 web lines', () => {
    for (const m of ['a', 'b', 'c', 'd']) {
      const g = memberFiles(m);
      const ssh = g.ssh.split('\n').length - 1;
      const web = g.web.split('\n').length - 1;
      expect(ssh).toBeGreaterThan(1600);
      expect(ssh).toBeLessThan(2600);
      expect(web).toBeGreaterThan(2800);
      expect(web).toBeLessThan(3300);
    }
  });

  it('uses ONLY the three documentation ranges, in every file, for 40 members', () => {
    const ok = /^(192\.0\.2|198\.51\.100|203\.0\.113)\.\d{1,3}$/;
    for (let i = 0; i < 40; i++) {
      const g = memberFiles(`range-${i}`);
      for (const text of [g.ssh, g.web]) {
        const ips = text.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? [];
        expect(ips.length).toBeGreaterThan(1000);
        for (const ip of new Set(ips)) {
          expect(ip, ip).toMatch(ok);
          expect(Number(ip.split('.')[3])).toBeLessThanOrEqual(255);
        }
      }
    }
  });

  it('every answer function agrees with an independent reference and with the generator, for 60 members', () => {
    const def = definitionOf(SOC_KEY)!;
    for (let i = 0; i < 60; i++) {
      const g = memberFiles(`ref-${i}`);
      const files = def.generate(rng(`ref-${i}`, SOC_KEY)).files;
      const key = def.answerKey(files, {});
      const s = referenceSsh(g.ssh);
      const w = referenceWeb(g.web);
      expect(key.ssh_attacker_ip).toBe(s.ip);
      expect(key.ssh_failed_before).toBe(String(s.before));
      expect(key.ssh_login_time).toBe(s.time);
      expect(key.ssh_account).toBe(s.user);
      expect(key.web_attacker_ip).toBe(w.ip);
      expect(key.web_top_path).toBe(w.path);
      expect(key.web_injection_count).toBe(String(w.injections));
      expect(key.web_top_status).toBe(String(w.status));
      // the generator's own bookkeeping says the same
      expect(g.truth.ssh).toEqual({
        attackerIp: s.ip,
        failedBefore: s.before,
        loginTime: s.time,
        account: s.user,
      });
      expect(g.truth.web).toEqual({
        attackerIp: w.ip,
        topPath: w.path,
        injectionRequests: w.injections,
        topStatus: w.status,
      });
    }
  });

  it('the brute-force burst ends in exactly one success and the time is a real time of day', () => {
    for (let i = 0; i < 20; i++) {
      const g = memberFiles(`one-${i}`);
      const ip = g.truth.ssh.attackerIp;
      const accepted = g.ssh
        .split('\n')
        .filter((l) => l.includes('Accepted') && l.includes(` from ${ip} `));
      expect(accepted).toHaveLength(1);
      expect(g.truth.ssh.loginTime).toMatch(/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/);
      expect(g.truth.ssh.failedBefore).toBeGreaterThanOrEqual(180);
    }
  });

  it('grades through the engine: the key is right, a wrong or missing answer is not', () => {
    const e = engine();
    const key = e.answerKey(T, 'm-grade', SOC_KEY);
    const all = e.grade(T, 'm-grade', SOC_KEY, key);
    expect(all.every((r) => r.correct)).toBe(true);
    expect(all).toHaveLength(8);
    const part = e.grade(T, 'm-grade', SOC_KEY, {
      ssh_attacker_ip: key.ssh_attacker_ip!.toUpperCase(),
      ssh_failed_before: String(Number(key.ssh_failed_before) + 1),
    });
    expect(part.filter((r) => r.correct).map((r) => r.id)).toEqual(['ssh_attacker_ip']);
  });
});

describe('Secure Code Review bank', () => {
  it('has eight snippets of the six required classes, each with a vulnerable line inside the code', () => {
    expect(SNIPPET_IDS).toHaveLength(8);
    const classes = new Set<string>();
    for (let i = 0; i < 200; i++) {
      for (const s of paperFor(rng(`bank-${i}`, 'secure-code-review')).snippets) classes.add(s.cls);
    }
    expect([...classes].sort()).toEqual(VULN_CLASSES.map((c) => c.id).sort());
    const paper = paperFor(rng('x', 'k'));
    for (const s of paper.snippets) {
      for (const n of s.vulnerable) {
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(s.code.length);
      }
      expect(s.options).toHaveLength(4);
    }
  });

  it('picks five per member, in a seeded order, with seeded option order; deterministic', () => {
    const a = paperFor(rng('m1', 'k'));
    const b = paperFor(rng('m1', 'k'));
    expect(a).toEqual(b);
    expect(a.snippets).toHaveLength(5);
    expect(new Set(a.snippets.map((s) => s.id)).size).toBe(5);
    const orders = new Set<string>();
    const picks = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const p = paperFor(rng(`m${i}`, 'k'));
      picks.add(p.snippets.map((s) => s.id).join());
      orders.add(p.snippets.map((s) => s.correctOption).join());
    }
    expect(picks.size).toBeGreaterThan(5);
    expect(orders.size).toBeGreaterThan(5);
  });

  it('scores lines (exact set), class and fix as three separate parts', () => {
    const p = paperFor(rng('m1', 'k'));
    const perfect: Record<string, string> = {};
    for (const s of p.snippets) {
      perfect[`${s.id}.lines`] = [...s.vulnerable].reverse().join(', ');
      perfect[`${s.id}.class`] = s.cls;
      perfect[`${s.id}.fix`] = s.correctOption;
    }
    expect(grade(p, perfect)).toMatchObject({ correct: 15, total: 15 });
    const s0 = p.snippets[0]!;
    const wrongLines = {
      ...perfect,
      [`${s0.id}.lines`]: `${s0.vulnerable[0]},${s0.code.length + 1}`,
    };
    expect(grade(p, wrongLines).correct).toBe(14);
    const noLines = { ...perfect };
    delete noLines[`${s0.id}.lines`];
    expect(grade(p, noLines).correct).toBe(14);
    const badClass = { ...perfect, [`${s0.id}.class`]: s0.cls === 'xss' ? 'sqli' : 'xss' };
    expect(grade(p, badClass).correct).toBe(14);
    const badFix = { ...perfect, [`${s0.id}.fix`]: s0.correctOption === 'a' ? 'b' : 'a' };
    expect(grade(p, badFix).correct).toBe(14);
    expect(parseLines('3, 5')).toEqual(new Set([3, 5]));
    expect(parseLines('3;5')).toBeNull();
    expect(parseLines('')).toBeNull();
    expect(answerIds(p)).toHaveLength(15);
  });

  it('reveals an explanation only for a snippet whose three parts were right', () => {
    const p = paperFor(rng('m1', 'k'));
    const s0 = p.snippets[0]!;
    const attempt = [
      { id: `${s0.id}.lines`, correct: true },
      { id: `${s0.id}.class`, correct: true },
      { id: `${s0.id}.fix`, correct: false },
    ];
    expect(solvedSnippets([{ results: attempt }]).size).toBe(0);
    attempt[2]!.correct = true;
    expect([...solvedSnippets([{ results: attempt }])]).toEqual([s0.id]);
    // parts right in different attempts do not add up
    expect(
      solvedSnippets([
        {
          results: [
            { id: `${s0.id}.lines`, correct: true },
            { id: `${s0.id}.class`, correct: true },
          ],
        },
        { results: [{ id: `${s0.id}.fix`, correct: true }] },
      ]).size,
    ).toBe(0);
    expect(explanationOf(p, s0.id)).toBeTruthy();
  });

  it('what a learner is sent holds no vulnerable line, class, correct option or explanation', () => {
    const p = paperFor(rng('m1', 'k'));
    const sent = JSON.stringify(publicPaper(p));
    for (const s of p.snippets) {
      expect(sent).not.toContain(s.explanation);
      expect(sent).not.toContain('vulnerable');
      expect(sent).not.toContain('correctOption');
    }
    expect(sent).not.toContain('"cls"');
  });

  it('golden hash of the bank for a fixed seed: a change MUST bump CODE_REVIEW_VERSION', () => {
    const p = paperFor(rng('member-1', 'secure-code-review'));
    expect(CODE_REVIEW_VERSION).toBe(1);
    expect(sha(JSON.stringify(p))).toBe(
      '108154d2e887262ee5ee30958f6b63c66e18bf30629ac6f08e8a57a2e98e7ff0',
    );
  });
});

describe('Capture the Flag (offline)', () => {
  const T2 = '018f0000-0000-7000-8000-000000000002';
  const flag = (m: string, puzzle: string, tenant = T) =>
    flagOf(SECRET, tenant, m, 'offline-ctf', puzzle);

  it('flags have the format JCS{16 hex}, differ per member, puzzle, college and secret', () => {
    const f = flag('m1', 'shift');
    expect(f).toMatch(/^JCS\{[0-9a-f]{16}\}$/);
    expect(f).toBe(flag('m1', 'shift'));
    expect(
      new Set([
        f,
        flag('m2', 'shift'),
        flag('m1', 'xor'),
        flag('m1', 'shift', T2),
        flagOf('another-secret-0123456789abcdef0123456789', T, 'm1', 'offline-ctf', 'shift'),
      ]).size,
    ).toBe(5);
  });

  it('the word list has 200 distinct lower-case words', () => {
    expect(WORDLIST).toHaveLength(200);
    expect(new Set(WORDLIST).size).toBe(200);
    for (const w of WORDLIST) expect(w).toMatch(/^[a-z]{3,10}$/);
  });

  // the solvers below are what a learner would do, written independently of the generator
  const solveShift = (text: string) => {
    for (let k = 1; k < 26; k++) {
      const plain = text.replace(/[a-zA-Z]/g, (c) => {
        const base = c <= 'Z' ? 65 : 97;
        return String.fromCharCode(((c.charCodeAt(0) - base - k + 26) % 26) + base);
      });
      const m = /JCS\{[0-9a-f]{16}\}/.exec(plain);
      if (m) return m[0];
    }
    return null;
  };
  const solveLayers = (start: string) => {
    let cur = start.trim();
    for (let i = 0; i < 6; i++) {
      if (/^JCS\{[0-9a-f]{16}\}$/.test(cur)) return cur;
      cur =
        /^[0-9a-f]+$/.test(cur) && cur.length % 2 === 0
          ? Buffer.from(cur, 'hex').toString('utf8')
          : Buffer.from(cur, 'base64').toString('utf8');
    }
    return /^JCS\{[0-9a-f]{16}\}$/.test(cur) ? cur : null;
  };
  const solveXor = (hex: string) => {
    const bytes = Buffer.from(hex.trim(), 'hex');
    for (let k = 1; k < 256; k++) {
      const plain = Buffer.from(bytes.map((b) => b ^ k)).toString('latin1');
      if (/^JCS\{[0-9a-f]{16}\}$/.test(plain)) return plain;
    }
    return null;
  };
  const solveVault = (vault: string, words: string) => {
    const md5 = /\(MD5\): ([0-9a-f]{32})/.exec(vault)![1]!;
    const sealed = Buffer.from(/\(hex\): ([0-9a-f]+)/.exec(vault)![1]!, 'hex');
    for (const w of words.split('\n').filter(Boolean)) {
      if (createHash('md5').update(w).digest('hex') !== md5) continue;
      const k = Buffer.from(w);
      return Buffer.from(sealed.map((b, i) => b ^ k[i % k.length]!)).toString('utf8');
    }
    return null;
  };

  it("every puzzle file contains THAT member's flag, and is solved with the technique it teaches (30 members)", () => {
    for (let i = 0; i < 30; i++) {
      const m = `solve-${i}`;
      const files = Object.fromEntries(
        flagFiles(SECRET, T, m, 'offline-ctf', rng(m, 'offline-ctf')).map((f) => [
          f.name,
          f.content.toString('utf8'),
        ]),
      );
      expect(solveShift(files['shift.txt']!)).toBe(flag(m, 'shift'));
      expect(solveLayers(files['layers.txt']!)).toBe(flag(m, 'layers'));
      expect(solveXor(files['xor.hex']!)).toBe(flag(m, 'xor'));
      expect(solveVault(files['vault.txt']!, files['wordlist.txt']!)).toBe(flag(m, 'md5'));
      // no file contains the flag of another puzzle in the clear, nor the secret
      for (const text of Object.values(files)) {
        expect(text).not.toContain(SECRET);
        expect(text).not.toMatch(/JCS\{/);
      }
    }
  });

  it("a classmate's flag does not solve my puzzle", () => {
    expect(flagMatches(flag('mine', 'shift'), flag('theirs', 'shift'))).toBe(false);
    expect(flagMatches(flag('mine', 'shift'), flag('mine', 'shift'))).toBe(true);
    expect(flagMatches(flag('mine', 'shift'), `  ${flag('mine', 'shift')}\n`)).toBe(true);
    expect(flagMatches(flag('mine', 'shift'), '')).toBe(false);
    expect(flagMatches(flag('mine', 'shift'), flag('mine', 'shift').toLowerCase())).toBe(false);
  });

  it('the comparison is constant time: flags.ts compares hashes with timingSafeEqual and never with ===', () => {
    const src = readFileSync(new URL('../security/flags.ts', import.meta.url), 'utf8');
    expect(src).toContain('timingSafeEqual');
    const service = readFileSync(
      new URL('../security/security.service.ts', import.meta.url),
      'utf8',
    );
    expect(service).toContain('flagMatches(');
    expect(service).not.toMatch(/flagOf\([^)]*\)\s*===|===\s*flagOf\(/);
  });

  it('has four puzzles and golden hashes of the files for a fixed seed: a change MUST bump FLAGS_VERSION', () => {
    expect(PUZZLES.map((p) => p.id)).toEqual(['shift', 'layers', 'xor', 'md5']);
    const files = flagFiles(SECRET, T, 'member-1', 'offline-ctf', rng('member-1', 'offline-ctf'));
    expect(FLAGS_VERSION).toBe(1);
    expect(sha(files.map((f) => `${f.name}:${sha(f.content)}`).join('\n'))).toBe(
      '747db3c8d79d7ddd396459fa5413086014cabae6d259326f92e5893568fcbf2d',
    );
  });
});
