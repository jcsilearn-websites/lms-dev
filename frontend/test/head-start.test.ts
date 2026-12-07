import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { headStart } from '../src/app/headStart';
import * as assessments from '../src/features/assessments/assessments.api';
import * as assignments from '../src/features/assignments/assignments.api';
import * as courses from '../src/features/courses/courses.api';
import * as gradebook from '../src/features/gradebook/gradebook.api';
import * as progress from '../src/features/progress/progress.api';
import * as video from '../src/features/video/video.api';
import { api, clearEarly } from '../src/shared/api/client';

// The head start only helps when its paths are EXACTLY the ones the pages ask for: each case starts a page, makes the page's own calls
// and counts the requests that really left.

const O = '01a25120-4328-7a40-a31c-19c901afde70';
const I = '01a25120-535c-71db-8580-e4906d33f84e';

let sent: string[];
let answer: (url: string) => Response;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  sent = [];
  answer = (url) => json({ from: url });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url}`);
    return answer(url);
  });
});
afterEach(() => {
  clearEarly();
  vi.unstubAllGlobals();
});

describe('head start of the first page', () => {
  it.each([
    [
      `/offerings/${O}`,
      3,
      () => [courses.getOffering(O), courses.getOutline(O), progress.getMyProgress(O)],
    ],
    [
      `/offerings/${O}/progress`,
      3,
      () => [
        courses.getOffering(O),
        courses.listOfferingSections(O),
        progress.listClass(O, { sort: 'name', dir: 'asc' }, undefined),
      ],
    ],
    [`/offerings/${O}/grades`, 1, () => [gradebook.getMyGrades(O)]],
    [`/offerings/${O}/attempts/${I}/take`, 1, () => [assessments.readAttempt(O, I)]],
    [`/offerings/${O}/attempts/${I}/result`, 1, () => [assessments.getResult(O, I)]],
  ])('%s asks once for what the page asks', async (path, requests, calls) => {
    headStart(path);
    await Promise.all(calls());
    expect(sent).toHaveLength(requests);
  });

  it('an item page: ONE request answers the item, the progress and the view', async () => {
    answer = () =>
      json({
        item: { n: 1 },
        progress: { n: 2 },
        assignment: { n: 3 },
        assessment: { n: 4 },
        playback: { n: 5, posterUrl: null },
      });
    headStart(`/offerings/${O}/items/${I}`);
    const got = await Promise.all([
      courses.getItem(O, I),
      progress.getMyProgress(O),
      assignments.getMe(O, I),
      assessments.getMe(O, I),
      video.playbackSession(O, I),
    ]);
    expect(got.map((x) => (x as unknown as { n: number }).n)).toEqual([1, 2, 3, 4, 5]);
    expect(sent).toEqual([`GET /api/offerings/${O}/items/${I}/page`]);
    // handed out once: asking again is a new request
    await courses.getItem(O, I);
    expect(sent).toHaveLength(2);
  });

  it('a part the answer does not carry, or a failed head start, is asked for as before', async () => {
    answer = (url) => (url.endsWith('/page') ? json({ item: {}, progress: {} }) : json({ ok: 1 }));
    headStart(`/offerings/${O}/items/${I}`);
    await expect(assignments.getMe(O, I)).resolves.toEqual({ ok: 1 });
    expect(sent.at(-1)).toBe(`GET /api/offerings/${O}/items/${I}/assignment/me`);
    clearEarly();
    sent = [];
    answer = () => json({ error: { code: 'x', message: 'm', requestId: 'r' } }, 500);
    headStart(`/offerings/${O}/grades`);
    await expect(gradebook.getMyGrades(O)).rejects.toMatchObject({ status: 500 });
    expect(sent).toHaveLength(2);
  });

  it('signing in or out drops what was asked for before', async () => {
    headStart(`/offerings/${O}/grades`);
    await api('/auth/logout', { method: 'POST' });
    await gradebook.getMyGrades(O);
    expect(sent.filter((s) => s.endsWith('/me/grades'))).toHaveLength(2);
  });

  it('other pages start nothing', () => {
    headStart('/members');
    headStart(`/offerings/${O}/build`);
    headStart('/offerings/new');
    expect(sent).toEqual([]);
  });
});
