import type { ItemPage, PlaybackSession } from '@lms/backend/contracts';
import { api, clearEarly, setEarly } from '../shared/api/client';

// The first page of a visit used to wait in a line: entry code, /auth/me, the page's code, its data, and on an item page the data of
// its view. On a slow phone every step of that line is a visible delay (measured: docs/benchmarks.md). Here the page's code and data are
// asked for AT ONCE, next to /auth/me. Nothing else changes: the page's own queries make the same calls and `api()` hands them the
// answer already on its way. A request that failed is simply made again by the page, with all its usual handling.
//
// The paths below must be exactly what the feature's own API module asks for (test/head-start.test.ts compares them).

const ID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const PAGE = new RegExp(
  `^/offerings/${ID}(?:/(progress|grades)|/items/${ID}|/attempts/${ID}/(take|result))?/?$`,
);
/** an answer nobody asked for in this time is dropped */
const KEEP_MS = 15_000;

function ask<T>(path: string): Promise<T> {
  const answer = api<T>(path, { anonymousOk: true });
  answer.catch(() => {});
  return answer;
}
const get = (path: string): void => {
  const answer = ask(path);
  setEarly(`GET ${path}`, () => answer);
};
const code = (chunk: Promise<unknown>): void => {
  chunk.catch(() => {});
};

/** The item, my progress and the data of the item's view come in one answer. A part that is not in it is asked for as before. */
function itemPage(offering: string, item: string): void {
  const base = `${offering}/items/${item}`;
  const page = ask<ItemPage>(`${base}/page`);
  const part = <K extends keyof ItemPage>(key: string, name: K): void => {
    setEarly(key, async () => {
      const value = (await page)[name];
      if (value === undefined) throw new Error('not in the page answer');
      return value;
    });
  };
  part(`GET ${base}`, 'item');
  part(`GET ${offering}/progress`, 'progress');
  part(`GET ${base}/assignment/me`, 'assignment');
  part(`GET ${base}/assessment/me`, 'assessment');
  part(`POST ${base}/playback`, 'playback');
  // a video page is painted for its poster: start the picture before React has drawn the place for it
  page.then(
    (p) => poster(p.playback),
    () => {},
  );
}

function poster(session: PlaybackSession | undefined): void {
  if (!session?.posterUrl) return;
  const image = new Image();
  image.referrerPolicy = 'no-referrer'; // the link is a credential, as on the <img> of the page
  image.src = session.posterUrl;
}

// A page reached through a section waits for one more file than the others (the section, then the page): ask for
// both, and the frame, at once. Code only: these pages draw their heading before they have read anything.
const SECTION_PAGES: [RegExp, () => Promise<unknown>[]][] = [
  [
    /^\/learn\/achievements\/?$/,
    () => [
      import('../features/learning/LearningSection'),
      import('../features/learning/AchievementsPage'),
    ],
  ],
  [
    /^\/learn\/programs\/[^/]+\/?$/,
    () => [
      import('../features/learning/LearningSection'),
      import('../features/learning/ProgramPage'),
    ],
  ],
  [
    /^\/ailab\/data\/?$/,
    () => [import('../features/ailab/AilabSection'), import('../features/ailab/DataHomePage')],
  ],
];

export function headStart(pathname: string): void {
  const inSection = SECTION_PAGES.find(([path]) => path.test(pathname));
  if (inSection) {
    code(import('./AppShell'));
    for (const chunk of inSection[1]()) code(chunk);
    return;
  }
  const match = PAGE.exec(pathname);
  if (!match) return;
  const [, id, section, itemId, attemptId, attemptView] = match;
  const offering = `/offerings/${id}`;
  code(import('./AppShell'));
  setTimeout(clearEarly, KEEP_MS);
  if (itemId) {
    code(import('../features/courses/ItemPage'));
    itemPage(offering, itemId);
  } else if (attemptView === 'take') {
    code(import('../features/assessments/exam/ExamPage'));
    get(`${offering}/attempts/${attemptId}`);
  } else if (attemptView === 'result') {
    code(import('../features/assessments/ResultPage'));
    get(`${offering}/attempts/${attemptId}/result`);
  } else if (section === 'grades') {
    code(import('../features/gradebook/LearnerGradesPage'));
    get(`${offering}/me/grades`);
  } else if (section === 'progress') {
    code(import('../features/progress/ClassProgressPage'));
    get(offering);
    get(`${offering}/sections`);
    // the first page with the filters the screen starts with
    get(`${offering}/progress/class?limit=25&sort=name&dir=asc`);
  } else {
    code(import('../features/courses/OfferingPage'));
    get(offering);
    get(`${offering}/outline`);
    get(`${offering}/progress`);
  }
}
