import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccountLedgerEntry,
  type CollegeLedgerEntry,
  createGcsLedger,
  createLocalLedger,
  type ErasureLedger,
  type LedgerEntry,
} from '../erasure-ledger';
import { createFakeGcs } from '../storage/__tests__/fake-gcs';
import { newId } from '../uuid';

// The erasure ledger: ids only, append-only, outside the database; damaged data is refused, never guessed.

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'lms-ledger-u-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const entry = (over: Partial<CollegeLedgerEntry> = {}): CollegeLedgerEntry => ({
  v: 1,
  requestId: newId(),
  tenantId: newId(),
  membershipId: newId(),
  userId: newId(),
  level: 'college',
  at: '2026-03-18T09:00:00.000Z',
  ...over,
});

describe('the local ledger', () => {
  it('appends one line per entry (JSON, ids and a time) and reads them back oldest first', async () => {
    const ledger = createLocalLedger({ dir: join(dir, 'a') });
    expect(await ledger.readAll()).toEqual([]); // no file yet
    const one = entry();
    const two = entry();
    await ledger.append(one);
    await ledger.append(two);
    expect(await ledger.readAll()).toEqual([one, two]);
    const text = await readFile(join(dir, 'a', 'erasure-ledger.jsonl'), 'utf8');
    expect(text.trim().split('\n')).toHaveLength(2);
    expect(text).not.toMatch(/@/); // nothing but ids and a time
    expect(Object.keys(JSON.parse(text.split('\n')[0] as string)).sort()).toEqual([
      'at',
      'level',
      'membershipId',
      'requestId',
      'tenantId',
      'userId',
      'v',
    ]);
  });

  it('the same request twice is one entry for the reader (a retry after a crash is harmless)', async () => {
    const ledger = createLocalLedger({ dir: join(dir, 'b') });
    const e = entry();
    await ledger.append(e);
    await ledger.append(e);
    expect(await ledger.readAll()).toEqual([e]);
  });

  it('refuses to write an entry that is not ids and a time, and refuses to read a damaged file instead of guessing', async () => {
    const ledger = createLocalLedger({ dir: join(dir, 'c') });
    await expect(ledger.append(entry({ userId: 'ada@example.com' }))).rejects.toThrow(
      /invalid ledger entry/,
    );
    // an extra field a caller adds (a name!) is never written: the line holds the seven known fields only
    await ledger.append({
      ...entry(),
      name: 'Ada Lovelace',
      email: 'ada@example.com',
    } as unknown as LedgerEntry);
    const written = await readFile(join(dir, 'c', 'erasure-ledger.jsonl'), 'utf8');
    expect(written).not.toMatch(/Ada|@/);
    await appendFile(join(dir, 'c', 'erasure-ledger.jsonl'), 'not json\n');
    await expect(ledger.readAll()).rejects.toThrow(/refusing to guess/);
    await writeFile(join(dir, 'c', 'erasure-ledger.jsonl'), `${JSON.stringify({ v: 2 })}\n`);
    await expect(ledger.readAll()).rejects.toThrow(/refusing to guess/);
  });
});

describe('the account level and a torn write', () => {
  const account = (): AccountLedgerEntry => ({
    v: 1,
    requestId: newId(),
    userId: newId(),
    level: 'account',
    at: '2026-03-18T09:00:00.000Z',
  });

  it('an account entry holds the request, the user, the level and a time (no college, no membership), whatever else is passed', async () => {
    const ledger = createLocalLedger({ dir: join(dir, 'd') });
    const a = account();
    await ledger.append({
      ...a,
      email: 'ada@example.com',
      tenantId: newId(),
    } as unknown as LedgerEntry);
    const text = await readFile(join(dir, 'd', 'erasure-ledger.jsonl'), 'utf8');
    expect(Object.keys(JSON.parse(text.trim())).sort()).toEqual([
      'at',
      'level',
      'requestId',
      'userId',
      'v',
    ]);
    expect(text).not.toMatch(/@/);
    expect(await ledger.readAll()).toEqual([a]);
  });

  it('a certificate revocation holds the certificate, the college and a time, never the reason', async () => {
    const ledger = createLocalLedger({ dir: join(dir, 'r') });
    const revoked: LedgerEntry = {
      v: 1,
      requestId: newId(),
      tenantId: newId(),
      level: 'certificate',
      at: '2026-03-18T09:00:00.000Z',
    };
    await ledger.append({ ...revoked, reason: 'copied the work' } as unknown as LedgerEntry);
    expect(await ledger.readAll()).toEqual([revoked]);
    expect(await readFile(join(dir, 'r', 'erasure-ledger.jsonl'), 'utf8')).not.toContain('copied');
  });

  it('a last line without its newline is a torn write: it is ignored, and the next append cuts it off', async () => {
    const ledger = createLocalLedger({ dir: join(dir, 'e') });
    const first = entry();
    await ledger.append(first);
    const file = join(dir, 'e', 'erasure-ledger.jsonl');
    await appendFile(file, '{"v":1,"requestId":"0190'); // the process died in the middle of a write
    expect(await ledger.readAll()).toEqual([first]); // not "refusing to guess": it was never acknowledged
    const second = account();
    await ledger.append(second);
    expect(await ledger.readAll()).toEqual([first, second]); // the file never holds a damaged line in the middle
    expect(await readFile(file, 'utf8')).not.toMatch(/0190/);
  });
});

// ------------------------------------------------------------------------------------------------ one contract, both drivers
const BUCKET = 'lms-ledger';
const gcsOn = (fake = createFakeGcs({ retention: [BUCKET] })) => ({
  fake,
  ledger: createGcsLedger({ bucket: BUCKET, fetch: fake.fetch }),
});

describe.each<[string, () => ErasureLedger]>([
  ['local', () => createLocalLedger({ dir: join(dir, newId()) })],
  ['gcs (in-memory fake)', () => gcsOn().ledger],
])('ledger contract: %s', (_name, make) => {
  it('is empty at first, then holds the entries oldest first, one per request, ids and a time only', async () => {
    const ledger = make();
    expect(await ledger.readAll()).toEqual([]);
    const one = entry({ at: '2026-03-18T09:00:00.000Z' });
    const two: AccountLedgerEntry = {
      v: 1,
      requestId: newId(),
      userId: newId(),
      level: 'account',
      at: '2026-03-19T09:00:00.000Z',
    };
    await ledger.append(one);
    await ledger.append({ ...two, email: 'ada@example.com' } as unknown as LedgerEntry);
    await ledger.append(one); // a retry
    expect(await ledger.readAll()).toEqual([one, two]);
  });

  it('refuses an entry that is not ids and a time', async () => {
    const ledger = make();
    await expect(ledger.append(entry({ userId: 'ada@example.com' }))).rejects.toThrow(
      /invalid ledger entry/,
    );
    await expect(ledger.append(entry({ at: 'yesterday' }))).rejects.toThrow(/invalid ledger entry/);
    expect(await ledger.readAll()).toEqual([]);
  });
});

describe('the GCS ledger', () => {
  it('writes one object per entry and only ever CREATES: it works with the create-only grant, in a bucket with a retention policy', async () => {
    const { fake, ledger } = gcsOn();
    fake.state.role = 'creator';
    const e = entry();
    await ledger.append(e);
    await ledger.append(e); // the same entry again is a second object, not an overwrite
    expect(fake.objects.size).toBe(2);
    for (const [name, o] of fake.objects) {
      expect(name).toMatch(
        new RegExp(`^${BUCKET}/erasures/20260318T090000000Z-${e.requestId}-[0-9a-f]{12}\\.json$`),
      );
      expect(Object.keys(JSON.parse(o.data.toString())).sort()).toEqual([
        'at',
        'level',
        'membershipId',
        'requestId',
        'tenantId',
        'userId',
        'v',
      ]);
    }
    const writes = fake.log.filter((r) => r.url.includes('/upload/'));
    expect(writes.every((r) => r.url.includes('ifGenerationMatch=0'))).toBe(true);
    expect(fake.log.some((r) => r.method === 'DELETE')).toBe(false);
    // write-only: the same identity cannot read
    await expect(ledger.readAll()).rejects.toThrow(/object list failed \(403\)/);
    // the reader identity reads (a token of its own: a new process)
    fake.state.role = 'viewer';
    const reader = createGcsLedger({ bucket: BUCKET, fetch: fake.fetch });
    expect(await reader.readAll()).toEqual([e]);
    await expect(reader.append(entry())).rejects.toThrow(/object write failed \(403\)/);
  });

  it('an append that fails leaves nothing behind and says so (the database keeps owing the entry)', async () => {
    const { fake, ledger } = gcsOn();
    fake.state.down = true;
    await expect(ledger.append(entry())).rejects.toThrow(/Cloud Storage/);
    expect(fake.objects.size).toBe(0);
    fake.state.down = false;
    await ledger.append(entry());
    expect(await ledger.readAll()).toHaveLength(1);
  });

  it('damaged or cut-off content is refused, never guessed', async () => {
    for (const text of [
      'not json\n',
      '{"v":1,"requestId":"0190',
      `${JSON.stringify({ v: 2 })}\n`,
    ]) {
      const { fake, ledger } = gcsOn();
      await ledger.append(entry());
      const [name] = [...fake.objects.keys()];
      fake.objects.set(name as string, {
        data: Buffer.from(text),
        contentType: 'application/json',
      });
      await expect(ledger.readAll()).rejects.toThrow(/refusing to guess/);
    }
  });
});
