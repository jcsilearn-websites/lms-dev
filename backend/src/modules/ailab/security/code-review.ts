import type { Rng } from '../seeded/prng';

// "Secure Code Review" (Security Lab, ADR 0035). Eight short, TEXT-ONLY snippets that are never executed; each has the line set that holds
// the flaw, its class, four fix options (one correct) and a short explanation. These are DEFENSIVE teaching snippets: every flaw is a
// textbook one and every fix is the standard remedy; nothing here is working attack tooling. Per member, five of the eight are chosen and
// the fix options are shuffled, both from the seed. ANY change here must raise CODE_REVIEW_VERSION (the golden-hash test says so).

export const CODE_REVIEW_KEY = 'secure-code-review';
export const CODE_REVIEW_VERSION = 2;
export const SNIPPETS_PER_PAPER = 5;

export const VULN_CLASSES = [
  { id: 'sqli', label: 'SQL injection' },
  { id: 'xss', label: 'Cross-site scripting (XSS)' },
  { id: 'path_traversal', label: 'Path traversal' },
  { id: 'command_injection', label: 'Command injection' },
  { id: 'hardcoded_secret', label: 'Hard-coded secret' },
  { id: 'weak_hashing', label: 'Weak password hashing' },
] as const;
export type VulnClass = (typeof VULN_CLASSES)[number]['id'];

interface Snippet {
  id: string;
  language: 'Python' | 'JavaScript' | 'PHP' | 'SQL';
  title: string;
  code: readonly string[];
  /** 1-based lines that hold the flaw itself */
  vulnerable: readonly number[];
  cls: VulnClass;
  /** the correct fix FIRST (the paper shuffles them) */
  fixes: readonly [string, string, string, string];
  explanation: string;
}

const SNIPPETS: readonly Snippet[] = [
  {
    id: 'py_sqli',
    language: 'Python',
    title: 'Look up a user',
    code: [
      'import sqlite3',
      '',
      'def find_user(conn, username):',
      '    cur = conn.cursor()',
      '    query = "SELECT id, email FROM users WHERE name = \'" + username + "\'"',
      '    cur.execute(query)',
      '    return cur.fetchone()',
    ],
    vulnerable: [5],
    cls: 'sqli',
    fixes: [
      'Pass the value as a bound parameter: cur.execute("SELECT id, email FROM users WHERE name = ?", (username,))',
      'Replace every single quote in username with two single quotes before building the query',
      'Convert username to lower case before building the query',
      'Reject usernames longer than 20 characters',
    ],
    explanation:
      "The username is glued into the SQL text, so input such as  x' OR '1'='1  changes the meaning of the query. A bound parameter is sent to the database separately from the SQL, so it can never become SQL. Escaping quotes by hand is fragile, and length or case limits do not stop injection.",
  },
  {
    id: 'sql_dynamic',
    language: 'SQL',
    title: 'A stored procedure that builds a query',
    code: [
      'CREATE PROCEDURE find_orders @customer NVARCHAR(50) AS',
      'BEGIN',
      '  DECLARE @sql NVARCHAR(400);',
      "  SET @sql = 'SELECT * FROM orders WHERE customer = ''' + @customer + '''';",
      '  EXEC (@sql);',
      'END',
    ],
    vulnerable: [4],
    cls: 'sqli',
    fixes: [
      'Keep the statement constant and pass the value as a parameter with sp_executesql (or simply write SELECT ... WHERE customer = @customer)',
      'Remove semicolons from @customer before concatenating it, and keep EXEC',
      'Declare @customer with a shorter length',
      'Run the procedure under a user with fewer rights and change nothing else',
    ],
    explanation:
      'Dynamic SQL built with + lets the caller change the statement. A plain parameterised statement (or sp_executesql with a parameter list) keeps data and code apart. Fewer rights limit the damage but do not remove the flaw.',
  },
  {
    id: 'js_xss',
    language: 'JavaScript',
    title: 'A greeting from the address bar',
    code: [
      'const params = new URLSearchParams(location.search);',
      "const name = params.get('name');",
      "document.getElementById('greeting').innerHTML = 'Hello ' + name;",
    ],
    vulnerable: [3],
    cls: 'xss',
    fixes: [
      "Set the text with textContent: greeting.textContent = 'Hello ' + name",
      'Remove the word "script" from name before inserting it',
      'Use decodeURIComponent on name before inserting it',
      'Keep innerHTML but trim the name to 30 characters',
    ],
    explanation:
      "innerHTML parses its input as HTML, so a name containing markup runs in the visitor's page. textContent treats the value as plain text. Removing one word, decoding or shortening the value does not make HTML safe.",
  },
  {
    id: 'php_xss',
    language: 'PHP',
    title: 'Search results heading',
    code: ['<?php', "$q = $_GET['q'] ?? '';", "echo '<h2>Results for ' . $q . '</h2>';"],
    vulnerable: [3],
    cls: 'xss',
    fixes: [
      "Encode the value for HTML output: echo '<h2>Results for ' . htmlspecialchars($q, ENT_QUOTES, 'UTF-8') . '</h2>';",
      'Pass $q through strtolower first',
      'Pass $q through addslashes first',
      'Only echo $q when it is shorter than 50 characters',
    ],
    explanation:
      'A value from the request is written into the page without encoding, so markup in it becomes part of the page. Encoding for the HTML context (htmlspecialchars with ENT_QUOTES) turns it back into text. addslashes is for SQL strings, not HTML.',
  },
  {
    id: 'py_traversal',
    language: 'Python',
    title: 'Download a report',
    code: [
      'from flask import Flask, request, send_file',
      'app = Flask(__name__)',
      '',
      "@app.route('/report')",
      'def report():',
      "    name = request.args.get('name')",
      "    return send_file('/srv/reports/' + name)",
    ],
    vulnerable: [7],
    cls: 'path_traversal',
    fixes: [
      "Use send_from_directory('/srv/reports', name), which refuses paths that leave the folder",
      "Only check that name ends with '.pdf'",
      'Convert name to lower case',
      'Remove spaces from name',
    ],
    explanation:
      'A name such as ../../etc/hostname walks out of the reports folder. send_from_directory resolves the final path and rejects anything outside the directory. An extension check or a case change does not stop the ../ sequences.',
  },
  {
    id: 'py_command',
    language: 'Python',
    title: 'A ping helper',
    code: [
      'import subprocess',
      '',
      'def ping(host):',
      '    result = subprocess.run("ping -c 1 " + host, shell=True, capture_output=True)',
      '    return result.stdout',
    ],
    vulnerable: [4],
    cls: 'command_injection',
    fixes: [
      'Pass the arguments as a list and leave the shell off: subprocess.run(["ping", "-c", "1", host], capture_output=True), after checking host is a valid name or address',
      'Keep shell=True but put quotes around host',
      'Keep shell=True and remove the semicolons from host',
      'Run the command through os.system instead',
    ],
    explanation:
      'With shell=True the whole string is parsed by a shell, so characters such as ; or && in host start another command. Passing a list runs the program directly, with host as one argument. Stripping a few characters or quoting is easy to get wrong.',
  },
  {
    id: 'js_secret',
    language: 'JavaScript',
    title: 'Signing a token',
    code: [
      "const jwt = require('jsonwebtoken');",
      "const SECRET = 'sup3r-s3cret-k3y-2024';",
      'function sign(user) {',
      "  return jwt.sign({ sub: user.id }, SECRET, { expiresIn: '1h' });",
      '}',
    ],
    vulnerable: [2],
    cls: 'hardcoded_secret',
    fixes: [
      'Read the key from the environment or a secret manager (process.env.JWT_SECRET), keep it out of the repository and rotate the old one',
      'Base64-encode the key and keep it in the file',
      'Split the key into two strings and join them at run time',
      'Move the key into a comment-free config file that is committed with the code',
    ],
    explanation:
      'Anyone who can read the source can forge tokens, and the key lives forever in the repository history. The key belongs in the environment or a secret manager, and a key that was committed must be treated as leaked and replaced. Encoding, splitting or moving it inside the repository hides nothing.',
  },
  {
    id: 'py_hash',
    language: 'Python',
    title: 'Storing a password',
    code: [
      'import hashlib',
      '',
      'def store_password(db, user, password):',
      '    digest = hashlib.md5(password.encode()).hexdigest()',
      '    db.execute("INSERT INTO accounts (user, pw) VALUES (?, ?)", (user, digest))',
    ],
    vulnerable: [4],
    cls: 'weak_hashing',
    fixes: [
      'Use a slow, salted password hash such as argon2id or bcrypt from a maintained library',
      'Use SHA-1 instead of MD5',
      'Hash the password with MD5 twice',
      'Append one fixed secret word to every password before MD5',
    ],
    explanation:
      'MD5 is fast and unsalted here, so stolen hashes fall to precomputed tables and quick guessing. Password storage needs a deliberately slow algorithm with a per-password salt (argon2id, bcrypt, scrypt). SHA-1 is just as fast, and repeating or adding one fixed word changes little.',
  },
];

export const SNIPPET_IDS: readonly string[] = SNIPPETS.map((s) => s.id);

export interface PaperSnippet {
  id: string;
  language: string;
  title: string;
  code: readonly string[];
  /** the four fix options in THIS member's order; the id is the displayed letter */
  options: readonly { id: string; text: string }[];
  /** the letter of the correct option for THIS member's order (server side only) */
  correctOption: string;
  vulnerable: readonly number[];
  cls: VulnClass;
  explanation: string;
}
export interface Paper {
  snippets: PaperSnippet[];
}

const LETTERS = ['a', 'b', 'c', 'd'] as const;

/** the member's paper: five of the eight snippets (in a seeded order), each with its own option order */
export function paperFor(rng: Rng): Paper {
  const chosen = rng.fork('pick').shuffle(SNIPPETS).slice(0, SNIPPETS_PER_PAPER);
  return {
    snippets: chosen.map((s) => {
      const order = rng.fork(`opts:${s.id}`).shuffle([0, 1, 2, 3]);
      const options = order.map((src, i) => ({
        id: LETTERS[i] as string,
        text: s.fixes[src] as string,
      }));
      return {
        id: s.id,
        language: s.language,
        title: s.title,
        code: s.code,
        options,
        correctOption: LETTERS[order.indexOf(0)] as string,
        vulnerable: s.vulnerable,
        cls: s.cls,
        explanation: s.explanation,
      };
    }),
  };
}

/** what a learner is sent: no vulnerable lines, no class, no correct option, no explanation */
export function publicPaper(p: Paper): {
  id: string;
  language: string;
  title: string;
  code: readonly string[];
  options: readonly { id: string; text: string }[];
}[] {
  return p.snippets.map((s) => ({
    id: s.id,
    language: s.language,
    title: s.title,
    code: s.code,
    options: s.options,
  }));
}

export const answerIds = (p: Paper): string[] =>
  p.snippets.flatMap((s) => [`${s.id}.lines`, `${s.id}.class`, `${s.id}.fix`]);

/** "3, 5" -> {3, 5}; anything that is not a list of positive integers -> null */
export function parseLines(v: string): Set<number> | null {
  const t = v.trim();
  if (t === '') return null;
  const out = new Set<number>();
  for (const part of t.split(/[\s,]+/)) {
    if (!/^\d{1,3}$/.test(part)) return null;
    out.add(Number(part));
  }
  return out;
}

export function grade(
  p: Paper,
  answers: Record<string, string>,
): { results: { id: string; correct: boolean }[]; correct: number; total: number } {
  const results: { id: string; correct: boolean }[] = [];
  for (const s of p.snippets) {
    const lines = parseLines(answers[`${s.id}.lines`] ?? '');
    const want = new Set(s.vulnerable);
    results.push({
      id: `${s.id}.lines`,
      correct: lines !== null && lines.size === want.size && [...want].every((n) => lines.has(n)),
    });
    results.push({ id: `${s.id}.class`, correct: answers[`${s.id}.class`] === s.cls });
    results.push({ id: `${s.id}.fix`, correct: answers[`${s.id}.fix`] === s.correctOption });
  }
  return { results, correct: results.filter((r) => r.correct).length, total: results.length };
}

/** snippet ids whose three parts were right in at least one of the attempts */
export function solvedSnippets(
  attempts: readonly { results: readonly { id: string; correct: boolean }[] }[],
): Set<string> {
  const solved = new Set<string>();
  for (const a of attempts) {
    const parts = new Map<string, number>();
    for (const r of a.results) {
      if (!r.correct) continue;
      const sid = r.id.split('.')[0] as string;
      parts.set(sid, (parts.get(sid) ?? 0) + 1);
    }
    for (const [sid, n] of parts) if (n === 3) solved.add(sid);
  }
  return solved;
}

export const explanationOf = (p: Paper, id: string): string | null =>
  p.snippets.find((s) => s.id === id)?.explanation ?? null;
