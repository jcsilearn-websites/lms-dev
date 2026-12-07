import { describe, expect, it } from 'vitest';
import { startOp } from '../oplog';

const capture = () => {
  const lines: { level: string; obj: Record<string, unknown>; msg: string }[] = [];
  const write = (level: string) => (obj: object, msg: string) =>
    void lines.push({ level, obj: obj as Record<string, unknown>, msg });
  return { lines, log: { info: write('info'), error: write('error') } };
};

describe('operation log lines', () => {
  it('says start and finish with counts and the duration', () => {
    const { lines, log } = capture();
    let at = 1000;
    const op = startOp(log, 'x.run', { tenantId: 't' }, () => at);
    at = 1250;
    op.finish({ rows: 3 });
    expect(lines.map((l) => l.obj)).toEqual([
      { op: 'x.run', tenantId: 't', phase: 'start' },
      { op: 'x.run', tenantId: 't', durationMs: 250, rows: 3, phase: 'finish' },
    ]);
  });

  it('never writes an error message: it can quote the data', () => {
    const { lines, log } = capture();
    const err = Object.assign(new TypeError('duplicate key (email)=(a@b.example)'), {
      code: '23505',
    });
    startOp(log, 'x.run', {}, () => 0).fail(err);
    expect(lines[1]).toMatchObject({
      level: 'error',
      obj: { phase: 'fail', errorClass: 'TypeError', errorCode: '23505' },
    });
    expect(JSON.stringify(lines)).not.toContain('example');
  });
});
