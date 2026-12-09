import type { Rng } from './prng';
import type { ChallengeDefinition, GeneratedFile, Params } from './types';

// "SOC Log Analysis" (Security Lab, ADR 0035): an SSH authentication log (~2,000 lines) and a web access log in combined format (~3,000 lines),
// generated per member from the seed. EVERYTHING IS SYNTHETIC: addresses come only from the three documentation ranges of RFC 5737
// (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24), user names are role names. The learner reads the logs on their own machine; nothing here
// touches a real system. ANY change to the generator, the questions or the key must raise VERSION (the golden-hash test says so).

export const SOC_KEY = 'soc-log-analysis';
export const SOC_VERSION = 1;

const SSH_HOST = 'srv-lab01';
const MONTH = 'Mar';
const DAY = 14;

// the question texts state the counting rules exactly; they are the same for every member
export const INJECTION_PATTERNS = ["' or ", 'union select', 'or 1=1', '../'] as const;

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
const clock = (s: number): string =>
  `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;

const VALID_USERS = [
  'build01',
  'ops_user',
  'dbadmin',
  'analyst',
  'devtest',
  'svc_backup',
  'webadmin',
  'student07',
  'deploy',
  'monitor',
];
const INVALID_USERS = [
  'admin',
  'root',
  'test',
  'oracle',
  'guest',
  'ubuntu',
  'postgres',
  'git',
  'user',
  'support',
  'ftpuser',
  'nagios',
];

// ------------------------------------------------------------------------------------------------ addresses
const ip = (net: '192.0.2' | '198.51.100' | '203.0.113', last: number): string => `${net}.${last}`;

interface Line {
  at: number; // seconds into the day
  seq: number; // generation order: a stable tie-break
  text: string;
}
function ordered(lines: Line[]): string[] {
  return [...lines].sort((a, b) => a.at - b.at || a.seq - b.seq).map((l) => l.text);
}

// ------------------------------------------------------------------------------------------------ the SSH log
export interface SshTruth {
  attackerIp: string;
  failedBefore: number;
  loginTime: string;
  account: string;
}
function sshLog(rng: Rng): { text: string; truth: SshTruth } {
  const lines: Line[] = [];
  let seq = 0;
  const add = (at: number, body: string, pid: number): void => {
    lines.push({
      at,
      seq: seq++,
      text: `${MONTH} ${DAY} ${clock(at)} ${SSH_HOST} sshd[${pid}]: ${body}`,
    });
  };
  const pid = (): number => rng.range(1200, 31000);
  const port = (): number => rng.range(32768, 60999);
  const insiders = Array.from({ length: 14 }, (_, i) =>
    ip(i % 2 === 0 ? '198.51.100' : '192.0.2', 10 + i * 7),
  );

  // the attacker, the decoy and the account that is compromised
  const attacker = ip('203.0.113', rng.range(10, 240));
  const account = rng.pick(VALID_USERS);
  const decoy = ip('192.0.2', rng.range(150, 200));

  // normal sessions
  const sessions = rng.range(380, 440);
  for (let i = 0; i < sessions; i++) {
    const at = rng.range(0, 86_000);
    const user = rng.pick(VALID_USERS);
    const from = rng.pick(insiders);
    const p = pid();
    const method = rng.chance(3, 4) ? 'publickey' : 'password';
    add(at, `Accepted ${method} for ${user} from ${from} port ${port()} ssh2`, p);
    add(
      at,
      `pam_unix(sshd:session): session opened for user ${user}(uid=${1000 + VALID_USERS.indexOf(user)}) by (uid=0)`,
      p,
    );
    const end = Math.min(at + rng.range(30, 3600), 86_399);
    add(end, `pam_unix(sshd:session): session closed for user ${user}`, p);
    add(end, `Received disconnect from ${from} port ${port()}:11: disconnected by user`, p);
  }
  // scanner noise that never gets in
  const noise = rng.range(90, 130);
  for (let i = 0; i < noise; i++) {
    const at = rng.range(0, 86_000);
    const from = rng.pick(insiders);
    add(at, `Connection closed by ${from} port ${port()} [preauth]`, pid());
  }
  // honest typos: a few failures from insiders (never more than 3 each)
  for (const from of insiders.slice(0, 6)) {
    for (let k = rng.range(1, 3); k > 0; k--) {
      add(
        rng.range(0, 86_000),
        `Failed password for ${rng.pick(VALID_USERS)} from ${from} port ${port()} ssh2`,
        pid(),
      );
    }
  }
  // the decoy: a misconfigured job that retries a few dozen times, far fewer than the attacker
  const decoyStart = rng.range(1000, 80_000);
  const decoyFails = rng.range(14, 26);
  for (let k = 0; k < decoyFails; k++) {
    add(
      decoyStart + k * 60,
      `Failed password for svc_backup from ${decoy} port ${port()} ssh2`,
      pid(),
    );
  }

  // the brute-force burst, ending in ONE success
  const start = rng.range(7200, 70_000);
  const fails = rng.range(180, 260);
  let t = start;
  let failedBefore = 0;
  for (let k = 0; k < fails; k++) {
    t += rng.range(0, 2);
    const invalid = rng.chance(2, 3);
    const user = invalid ? rng.pick(INVALID_USERS) : rng.pick(VALID_USERS);
    add(
      t,
      `Failed password for ${invalid ? 'invalid user ' : ''}${user} from ${attacker} port ${port()} ssh2`,
      pid(),
    );
    failedBefore++;
  }
  t += rng.range(1, 3);
  const loginPid = pid();
  add(t, `Accepted password for ${account} from ${attacker} port ${port()} ssh2`, loginPid);
  add(
    t,
    `pam_unix(sshd:session): session opened for user ${account}(uid=${1000 + VALID_USERS.indexOf(account)}) by (uid=0)`,
    loginPid,
  );
  add(
    t + rng.range(40, 900),
    `Received disconnect from ${attacker} port ${port()}:11: disconnected by user`,
    loginPid,
  );

  return {
    text: `${ordered(lines).join('\n')}\n`,
    truth: { attackerIp: attacker, failedBefore, loginTime: clock(t), account },
  };
}

// ------------------------------------------------------------------------------------------------ the web log
const PAGES = [
  '/',
  '/index.html',
  '/products',
  '/products/12',
  '/products/48',
  '/cart',
  '/login',
  '/about',
  '/contact',
  '/blog/post-3',
  '/blog/post-7',
  '/static/app.js',
  '/static/style.css',
  '/static/logo.png',
  '/api/items?page=2',
  '/search?q=laptop',
  '/search?q=chair',
  '/downloads/brochure.pdf',
];
const AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.3 Safari/605.1.15',
];
const WEB_MONTH = 'Mar';
const stamp = (s: number): string => `${pad(DAY)}/${WEB_MONTH}/2026:${clock(s)} +0000`;

/** a percent-encoder that leaves letters and digits alone: what a browser or a tool puts on the wire */
const enc = (s: string): string =>
  [...s]
    .map((c) =>
      /[A-Za-z0-9]/.test(c) ? c : `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
    )
    .join('');

export interface WebTruth {
  attackerIp: string;
  topPath: string;
  injectionRequests: number;
  topStatus: number;
}

function webLog(rng: Rng): { text: string; truth: WebTruth } {
  const lines: Line[] = [];
  let seq = 0;
  const addRaw = (
    at: number,
    from: string,
    method: string,
    target: string,
    status: number,
    bytes: number,
    agent: string,
    referer = '-',
  ): void => {
    lines.push({
      at,
      seq: seq++,
      text: `${from} - - [${stamp(at)}] "${method} ${target} HTTP/1.1" ${status} ${bytes} "${referer}" "${agent}"`,
    });
  };

  const visitors = Array.from({ length: 40 }, (_, i) =>
    ip(i % 3 === 0 ? '192.0.2' : '198.51.100', 5 + i * 5),
  );
  const attacker = ip('203.0.113', rng.range(10, 120));
  const crawler = ip('203.0.113', rng.range(150, 240));

  // ordinary traffic
  const n = rng.range(2700, 2800);
  for (let i = 0; i < n; i++) {
    const target = rng.pick(PAGES);
    const roll = rng.int(100);
    const status = roll < 82 ? 200 : roll < 90 ? 304 : roll < 95 ? 301 : roll < 99 ? 404 : 500;
    addRaw(
      rng.range(0, 86_000),
      rng.pick(visitors),
      rng.chance(1, 12) ? 'POST' : 'GET',
      target,
      status,
      rng.range(300, 90_000),
      rng.pick(AGENTS),
      rng.chance(1, 3) ? 'https://shop.example.test/' : '-',
    );
  }
  // a harmless crawler that hits missing pages: many 404s, but no injection strings
  const crawlerAt = rng.range(2000, 70_000);
  for (let i = 0; i < rng.range(35, 60); i++) {
    addRaw(
      crawlerAt + i * 20,
      crawler,
      'GET',
      rng.pick(['/robots.txt', '/sitemap.xml', '/old-page', '/blog/post-99', '/feed']),
      rng.chance(1, 5) ? 200 : 404,
      512,
      'ExampleBot/1.0 (+https://bot.example.test)',
    );
  }

  // the scanner: three paths with injection strings, a traversal endpoint, and some reconnaissance
  const targets = ['/products', '/search', '/items'];
  const top = rng.pick(targets);
  const others = targets.filter((x) => x !== top);
  const SQLI = [
    "1' OR '1'='1",
    "1' OR '1'='1' --",
    "' UNION SELECT username,password FROM users--",
    "1' UNION SELECT NULL,NULL,NULL--",
    '1 OR 1=1',
    "x' or 1=1--",
    "admin' or '1'='1",
  ];
  const TRAVERSAL = [
    '../../../../etc/passwd',
    '..%2f..%2f..%2fetc%2fpasswd',
    '../../../windows/win.ini',
    '....//....//etc/hosts',
    '../../app/config/secrets.yml',
  ];
  const param = (p: string): string => (p === '/search' ? 'q' : p === '/items' ? 'cat' : 'id');
  const plain = (p: string): string => `${p}?${param(p)}=${rng.range(1, 90)}`;
  const start = rng.range(3600, 75_000);
  let clockAt = start;
  const tick = (): number => {
    clockAt += rng.range(0, 3);
    return clockAt;
  };
  type W = {
    at: number;
    target: string;
    status: number;
    kind: 'sqli' | 'traversal' | 'recon' | 'plain';
  };
  const plan: W[] = [];
  const topCount = rng.range(50, 62);
  const topSqli = rng.range(28, 38);
  for (let i = 0; i < topCount; i++) {
    const hit = i < topSqli;
    plan.push({
      at: 0,
      target: hit ? `${top}?${param(top)}=${enc(rng.pick(SQLI))}` : plain(top),
      status: hit ? (rng.chance(1, 4) ? 500 : 200) : 200,
      kind: hit ? 'sqli' : 'plain',
    });
  }
  for (const o of others) {
    const c = rng.range(14, 22);
    for (let i = 0; i < c; i++) {
      const hit = i < c - 4;
      // half of the injection strings are sent raw (the tool does not encode), half are percent-encoded
      const s = rng.pick(SQLI);
      plan.push({
        at: 0,
        target: hit
          ? `${o}?${param(o)}=${rng.chance(1, 2) ? enc(s) : s.replace(/ /g, '%20')}`
          : plain(o),
        status: hit ? (rng.chance(1, 3) ? 500 : 200) : 200,
        kind: hit ? 'sqli' : 'plain',
      });
    }
  }
  const traversals = rng.range(20, 28);
  for (let i = 0; i < traversals; i++) {
    const t = rng.pick(TRAVERSAL);
    plan.push({
      at: 0,
      target: `/download?file=${t.includes('%') ? t : rng.chance(1, 2) ? t : enc(t)}`,
      status: rng.pick([403, 404, 404, 400]),
      kind: 'traversal',
    });
  }
  const RECON = [
    '/admin',
    '/wp-login.php',
    '/phpmyadmin',
    '/.env',
    '/backup.zip',
    '/server-status',
    '/config.php',
    '/.git/config',
    '/login.php',
    '/console',
  ];
  for (const r of RECON) {
    for (let i = rng.range(1, 3); i > 0; i--) {
      plan.push({
        at: 0,
        target: r,
        status: r === '/.env' || r === '/.git/config' ? 403 : 404,
        kind: 'recon',
      });
    }
  }
  const shuffled = rng.shuffle(plan);

  // the most frequent status must be unique: if two statuses tie for the top, move one request of the runner-up to the leader
  const counts = (): Map<number, number> => {
    const m = new Map<number, number>();
    for (const w of shuffled) m.set(w.status, (m.get(w.status) ?? 0) + 1);
    return m;
  };
  for (let guard = 0; guard < 50; guard++) {
    const sorted = [...counts().entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    const first = sorted[0];
    const second = sorted[1];
    if (!first || !second || first[1] > second[1]) break;
    const victim = [...shuffled].reverse().find((w) => w.status === second[0] && w.kind !== 'sqli');
    if (!victim) break;
    victim.status = first[0];
  }
  const attackerAgent = 'sqlmap-like-scanner/1.0 (synthetic)';
  for (const w of shuffled) {
    w.at = tick();
    addRaw(
      w.at,
      attacker,
      'GET',
      w.target,
      w.status,
      w.status === 200 ? rng.range(900, 14_000) : rng.range(150, 600),
      attackerAgent,
    );
  }

  // the generator's OWN bookkeeping (what it planned), independent of the parser the answer key uses; the tests compare the two
  const finalCounts = [...counts().entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const truth: WebTruth = {
    attackerIp: attacker,
    topPath: top,
    injectionRequests: shuffled.filter((w) => w.kind === 'sqli' || w.kind === 'traversal').length,
    topStatus: finalCounts[0]?.[0] ?? 0,
  };
  return { text: `${ordered(lines).join('\n')}\n`, truth };
}

// ------------------------------------------------------------------------------------------------ the answer key (from the TEXT)
const reqLine = /^(\S+) \S+ \S+ \[[^\]]+\] "(\S+) (\S+) [^"]*" (\d{3}) /;

/** percent-decoding once, "+" is a space; a malformed escape is left as it is */
export function decodeOnce(s: string): string {
  const spaced = s.replace(/\+/g, ' ');
  return spaced.replace(/%([0-9a-fA-F]{2})/g, (_, h: string) =>
    String.fromCharCode(Number.parseInt(h, 16)),
  );
}
export const isInjection = (target: string): boolean => {
  const d = decodeOnce(target).toLowerCase();
  return INJECTION_PATTERNS.some((p) => d.includes(p));
};

/** the web attacker is the address that sent at least one injection string; the others are computed for that address only */
export function analyseWeb(log: string): WebTruth {
  const rows: { ip: string; target: string; status: number }[] = [];
  for (const line of log.split('\n')) {
    const m = reqLine.exec(line);
    if (m) rows.push({ ip: m[1] as string, target: m[3] as string, status: Number(m[4]) });
  }
  const hits = new Map<string, number>();
  for (const r of rows) if (isInjection(r.target)) hits.set(r.ip, (hits.get(r.ip) ?? 0) + 1);
  const attacker =
    [...hits.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? '';
  const mine = rows.filter((r) => r.ip === attacker);
  const paths = new Map<string, number>();
  const statuses = new Map<number, number>();
  for (const r of mine) {
    const p = r.target.split('?')[0] as string;
    paths.set(p, (paths.get(p) ?? 0) + 1);
    statuses.set(r.status, (statuses.get(r.status) ?? 0) + 1);
  }
  const top = <K>(m: Map<K, number>): K =>
    [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] as K;
  return {
    attackerIp: attacker,
    topPath: top(paths),
    injectionRequests: mine.filter((r) => isInjection(r.target)).length,
    topStatus: top(statuses),
  };
}

const sshLine = /^\w{3} +\d+ (\d\d:\d\d:\d\d) \S+ sshd\[\d+\]: (.*)$/;
export function analyseSsh(log: string): SshTruth {
  const fails = new Map<string, number>();
  const rows: { time: string; body: string }[] = [];
  for (const line of log.split('\n')) {
    const m = sshLine.exec(line);
    if (!m) continue;
    rows.push({ time: m[1] as string, body: m[2] as string });
    const f = /^Failed password for (?:invalid user )?\S+ from (\S+) port/.exec(m[2] as string);
    if (f) fails.set(f[1] as string, (fails.get(f[1] as string) ?? 0) + 1);
  }
  const attacker = [...fails.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  let failedBefore = 0;
  for (const r of rows) {
    const acc = /^Accepted \w+ for (\S+) from (\S+) port/.exec(r.body);
    if (acc && acc[2] === attacker)
      return { attackerIp: attacker, failedBefore, loginTime: r.time, account: acc[1] as string };
    if (
      new RegExp(
        `^Failed password for (?:invalid user )?\\S+ from ${attacker.replace(/\./g, '\\.')} port`,
      ).test(r.body)
    )
      failedBefore++;
  }
  return { attackerIp: attacker, failedBefore, loginTime: '', account: '' };
}

/** the generator with its ground truth (the generator's own bookkeeping): tests compare it with the key computed from the text */
export function generateSoc(rng: Rng): {
  ssh: string;
  web: string;
  truth: { ssh: SshTruth; web: WebTruth };
} {
  const s = sshLog(rng.fork('ssh'));
  const w = webLog(rng.fork('web'));
  return { ssh: s.text, web: w.text, truth: { ssh: s.truth, web: w.truth } };
}

export const socLogs: ChallengeDefinition = {
  key: SOC_KEY,
  version: SOC_VERSION,
  domain: 'security',
  title: 'SOC Log Analysis',
  brief:
    'You are the analyst on duty. Two log files from a SIMULATED server arrived overnight: an SSH authentication log and a web access log. Read them on your own machine with any tool you like and answer the questions. Everything in this lab is synthetic and offline; never scan or probe a real system.',
  fileNames: ['auth.log', 'access.log'],
  generate(rng: Rng): { files: GeneratedFile[]; params: Params } {
    const g = generateSoc(rng);
    return {
      files: [
        {
          name: 'auth.log',
          contentType: 'text/plain; charset=utf-8',
          content: Buffer.from(g.ssh, 'utf8'),
        },
        {
          name: 'access.log',
          contentType: 'text/plain; charset=utf-8',
          content: Buffer.from(g.web, 'utf8'),
        },
      ],
      params: {},
    };
  },
  questions: [
    {
      id: 'ssh_attacker_ip',
      kind: 'text',
      tolerance: { relPermille: 0, abs: '0' },
      text: () =>
        'auth.log: which source IP address ran the brute-force attack? It is the address with the most lines containing "Failed password" (lines about "invalid user" count too).',
    },
    {
      id: 'ssh_failed_before',
      kind: 'number',
      tolerance: { relPermille: 0, abs: '0' },
      text: () =>
        'auth.log: how many lines containing "Failed password" and "from <that IP>" appear BEFORE the first line containing "Accepted" and "from <that IP>"? Count every line, valid and invalid users.',
    },
    {
      id: 'ssh_login_time',
      kind: 'text',
      tolerance: { relPermille: 0, abs: '0' },
      text: () =>
        'auth.log: at what time (HH:MM:SS, as written in the log) did that IP first log in successfully (the first "Accepted" line from it)?',
    },
    {
      id: 'ssh_account',
      kind: 'text',
      tolerance: { relPermille: 0, abs: '0' },
      text: () =>
        'auth.log: which account was compromised (the user name on that "Accepted" line)?',
    },
    {
      id: 'web_attacker_ip',
      kind: 'text',
      tolerance: { relPermille: 0, abs: '0' },
      text: () =>
        `access.log: which IP address sent requests with SQL-injection or path-traversal strings? A request counts as an injection request when its request target, percent-decoded once (and "+" read as a space), contains any of these, ignoring case: ${INJECTION_PATTERNS.map((p) => `"${p}"`).join(', ')}. Exactly one address sends them.`,
    },
    {
      id: 'web_top_path',
      kind: 'text',
      tolerance: { relPermille: 0, abs: '0' },
      text: () =>
        'access.log: which path did that IP request most often? The path is the request target up to, not including, the first "?".',
    },
    {
      id: 'web_injection_count',
      kind: 'number',
      tolerance: { relPermille: 0, abs: '0' },
      text: () =>
        "access.log: how many of that IP's requests are injection requests, by the rule in the question above?",
    },
    {
      id: 'web_top_status',
      kind: 'number',
      tolerance: { relPermille: 0, abs: '0' },
      text: () => 'access.log: which HTTP status code did the server return most often to that IP?',
    },
  ],
  answerKey(files): Record<string, string> {
    const text = (name: string): string =>
      files.find((f) => f.name === name)?.content.toString('utf8') ?? '';
    const s = analyseSsh(text('auth.log'));
    const w = analyseWeb(text('access.log'));
    return {
      ssh_attacker_ip: s.attackerIp,
      ssh_failed_before: String(s.failedBefore),
      ssh_login_time: s.loginTime,
      ssh_account: s.account,
      web_attacker_ip: w.attackerIp,
      web_top_path: w.topPath,
      web_injection_count: String(w.injectionRequests),
      web_top_status: String(w.topStatus),
    };
  },
  hints: [],
};
