import type { RecordingUploads } from './recordingUploads';

/** The server accepts a recording that started before the close for this long after it (migration 0090). */
export const HAND_IN_WAIT_MS = 2 * 60_000;

/** saved: every recording reached the server; stuck: one did not and the wait is over; stopped: the caller no longer waits */
export type WaitOutcome = 'saved' | 'stuck' | 'stopped';

/** Waits for the recordings of an attempt, trying the ones that gave up again, for at most the grace window. */
export function waitForRecordings(
  uploads: Pick<RecordingUploads, 'forAttempt' | 'subscribe' | 'retryAll'>,
  attemptId: string,
  { ms = HAND_IN_WAIT_MS, stop = () => false }: { ms?: number; stop?: () => boolean } = {},
): Promise<WaitOutcome> {
  return new Promise((resolve) => {
    let over = false;
    const done = (outcome: WaitOutcome) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      clearInterval(tick);
      unsubscribe();
      resolve(outcome);
    };
    const check = () => {
      const left = uploads.forAttempt(attemptId).filter((e) => e.state.phase !== 'saved');
      if (left.length === 0) done('saved');
      // refused for good: waiting changes nothing
      else if (left.some((e) => e.state.phase === 'failed' && !e.state.canRetry)) done('stuck');
      else if (stop()) done('stopped');
    };
    const timer = setTimeout(() => done('stuck'), ms);
    const tick = setInterval(() => {
      uploads.retryAll();
      check();
    }, 1000);
    const unsubscribe = uploads.subscribe(check);
    check();
  });
}
