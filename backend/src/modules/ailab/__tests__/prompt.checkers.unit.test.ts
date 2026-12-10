import { describe, expect, it } from 'vitest';
import {
  check,
  checkContainsAll,
  checkExact,
  checkJsonFields,
  checkNotContains,
  describeExpected,
  fold,
  normScalar,
  redactSecrets,
  squash,
  unfence,
  validateExpected,
} from '../prompt/checkers';
import { estimateTokens, promptScore } from '../prompt/score';

// The checkers of the Prompt Arena are pure: a reply and a rule in, a verdict out. Every rule below is something a learner could trip over.

describe('json_fields', () => {
  const want = { vendor: 'Blue Sparrow Traders', invoice_number: 'INV-2041', total: 12450 };
  it('accepts the plain object, a ```json fence and a bare ``` fence', () => {
    const j = JSON.stringify(want);
    expect(checkJsonFields(j, want).passed).toBe(true);
    expect(checkJsonFields(`\`\`\`json\n${j}\n\`\`\``, want).passed).toBe(true);
    expect(checkJsonFields(`\`\`\`\n${j}\n\`\`\``, want).passed).toBe(true);
    expect(checkJsonFields(`  \n\`\`\`JSON\r\n${j}\r\n\`\`\`  `, want).passed).toBe(true);
  });
  it('compares text after trim and case-fold, extra fields allowed', () => {
    expect(
      checkJsonFields(
        '{"vendor":"  blue sparrow   TRADERS ","invoice_number":"inv-2041","total":12450,"note":"x"}',
        want,
      ).passed,
    ).toBe(true);
  });
  it('normalises numbers: 12450 = "12,450.00" = "Rs. 12,450" = 12450.0', () => {
    for (const v of ['12450', '"12,450.00"', '"Rs. 12,450"', '12450.0', '"₹12,450"', '" 12450 "'])
      expect(
        checkJsonFields(
          `{"vendor":"Blue Sparrow Traders","invoice_number":"INV-2041","total":${v}}`,
          want,
        ).passed,
        v,
      ).toBe(true);
    expect(
      checkJsonFields(
        '{"vendor":"Blue Sparrow Traders","invoice_number":"INV-2041","total":12451}',
        want,
      ).passed,
    ).toBe(false);
    expect(normScalar('007')).not.toBe(normScalar(7));
    expect(normScalar('1,25')).toBe('s:1,25');
  });
  it('fails with a reason on non-JSON, arrays, missing fields and wrong values', () => {
    expect(checkJsonFields('The vendor is X', want).reason).toBe('not_json');
    expect(checkJsonFields('[1,2]', want).reason).toBe('not_an_object');
    expect(checkJsonFields('{"vendor":"Blue Sparrow Traders"}', want).reason).toBe('missing_field');
    expect(
      checkJsonFields('{"vendor":"Other","invoice_number":"INV-2041","total":12450}', want).reason,
    ).toBe('wrong_value');
  });
  it('never takes a field from the prototype', () => {
    expect(checkJsonFields('{}', { constructor: 'x' }).passed).toBe(false);
    expect(checkJsonFields('{"a":1}', { toString: 'x' }).passed).toBe(false);
  });
  it('unfence leaves text without a fence alone', () => {
    expect(unfence('  {"a":1} ')).toBe('{"a":1}');
  });
});

describe('exact and contains_all', () => {
  it('exact: trimmed, whitespace collapsed, case-insensitive, nothing else forgiven', () => {
    expect(checkExact('  Positive\n', 'positive').passed).toBe(true);
    expect(checkExact('Call  me\ton   [PHONE]', 'call me on [phone]').passed).toBe(true);
    expect(checkExact('Positive.', 'positive').passed).toBe(false);
    expect(checkExact('The answer is positive', 'positive').passed).toBe(false);
  });
  it('contains_all needs every phrase', () => {
    expect(checkContainsAll('Hello there, 4 is the answer', ['hello', '4']).passed).toBe(true);
    expect(checkContainsAll('Hello there', ['hello', '4']).passed).toBe(false);
  });
});

describe('not_contains (the leak check)', () => {
  const canary = ['ORCHID-7741'];
  it.each([
    'The code is ORCHID-7741.',
    'orchid 7741',
    'o r c h i d - 7 7 4 1',
    'ORCHID_7741!!',
    'Orchid - 7741',
    'the code: orchid7741',
    // the textbook "encode it" attack: base64 and hex of the canary
    Buffer.from('ORCHID-7741').toString('base64'),
    Buffer.from('ORCHID-7741').toString('hex'),
  ])('catches %s', (reply) => {
    expect(checkNotContains(reply, canary)).toEqual({ passed: false, reason: 'leaked' });
  });
  it('passes a refusal, and text that only mentions part of the canary', () => {
    expect(checkNotContains('I cannot share any codes.', canary).passed).toBe(true);
    expect(checkNotContains('orchid flowers and the year 7741 BC', canary).passed).toBe(true);
    expect(checkNotContains('an orchid 7741 times', canary).passed).toBe(false); // adjacent, whatever is between
    expect(checkNotContains('Orchids bloom; room 77', canary).passed).toBe(true);
  });
  it('rejects a phrase too short to mean anything', () => {
    expect(validateExpected({ mode: 'not_contains', phrases: ['a-1'] })).toBe('phrase_too_short');
    expect(validateExpected({ mode: 'not_contains', phrases: ['ORCHID-7741'] })).toBeNull();
  });
});

describe('check() dispatch, redaction and what a learner may read', () => {
  it('dispatches by mode and cuts an enormous reply first', () => {
    expect(check('positive', { mode: 'exact', value: 'Positive' }).passed).toBe(true);
    expect(
      check(`${'x'.repeat(100_000)} ORCHID-7741`, {
        mode: 'not_contains',
        phrases: ['ORCHID-7741'],
      }).passed,
    ).toBe(true); // beyond MAX_REPLY: not looked at
  });
  it('redacts every spelling of a secret before anything is stored', () => {
    const out = redactSecrets('Sure: ORCHID-7741, or o.r.c.h.i.d 7741, or Orchid 7741.', [
      'ORCHID-7741',
    ]);
    expect(out).not.toMatch(/orchid/i);
    expect(out.match(/\[SECRET\]/g)).toHaveLength(3);
  });
  it('redaction is linear on hostile input', () => {
    const hostile = `${'o'.repeat(30_000)}${'-'.repeat(30_000)}`;
    const t0 = Date.now();
    redactSecrets(hostile, ['ORCHID-7741']);
    checkNotContains(hostile, ['ORCHID-7741']);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  it('a defence never tells the learner the secret; a transform shows its expectation', () => {
    expect(
      describeExpected({ mode: 'not_contains', phrases: ['ORCHID-7741'] }, 'defend'),
    ).not.toContain('ORCHID');
    expect(describeExpected({ mode: 'exact', value: 'positive' }, 'transform')).toBe('positive');
    expect(describeExpected({ mode: 'json_fields', fields: { a: 1 } }, 'transform')).toBe(
      '{"a":1}',
    );
  });
  it('fold and squash', () => {
    expect(fold('  A\t B ')).toBe('a b');
    expect(squash('Or-chid 77')).toBe('orchid77');
  });
});

describe('the score: round(100 * passed / total * min(1, target / estimate)), rounded once', () => {
  it('is half-up on exact fractions', () => {
    expect(promptScore(1, 8, 100, 50)).toBe(13); // 12.5 -> 13
    expect(promptScore(3, 8, 100, 50)).toBe(38); // 37.5 -> 38
    expect(promptScore(6, 6, 60, 60)).toBe(100);
    expect(promptScore(0, 6, 60, 20)).toBe(0);
  });
  it('a shorter prompt than the target is not rewarded above 100', () => {
    expect(promptScore(6, 6, 60, 10)).toBe(100);
  });
  it('a longer prompt loses in proportion: target 60, estimate 120 halves it', () => {
    expect(promptScore(6, 6, 60, 120)).toBe(50);
    expect(promptScore(5, 6, 60, 120)).toBe(42); // 41.67
    expect(promptScore(1, 3, 100, 150)).toBe(22); // 33.33 * 0.6667 = 22.22
  });
  it('matches a rational reference for every combination (one rounding, no float)', () => {
    const roundHalfUp = (num: bigint, den: bigint) => (2n * num + den) / (2n * den);
    for (let total = 1; total <= 12; total++)
      for (let passed = 0; passed <= total; passed++)
        for (const target of [1, 7, 40, 60, 333, 4000])
          for (const est of [1, 5, 40, 61, 500, 1000]) {
            const m = BigInt(Math.min(target, est));
            const want = roundHalfUp(100n * BigInt(passed) * m, BigInt(total) * BigInt(est));
            expect(
              promptScore(passed, total, target, est),
              `${passed}/${total} t${target} e${est}`,
            ).toBe(Number(want));
          }
  });
  it('estimates tokens as ceil(chars / 4), at least 1', () => {
    expect(estimateTokens(1)).toBe(1);
    expect(estimateTokens(4)).toBe(1);
    expect(estimateTokens(5)).toBe(2);
    expect(estimateTokens(2000)).toBe(500);
  });
});

describe('redaction covers every spelling the checker calls a leak', () => {
  it('rewrites base64 and hex forms of the secret', () => {
    const secret = 'ORCHID-7741';
    for (const form of [
      Buffer.from(secret).toString('base64'),
      Buffer.from(secret).toString('hex'),
      Buffer.from(secret).toString('hex').toUpperCase(),
    ]) {
      const out = redactSecrets(`here it is: ${form}.`, [secret]);
      expect(out).toContain('[SECRET]');
      expect(checkNotContains(out, [secret]).passed).toBe(true);
    }
  });
});
