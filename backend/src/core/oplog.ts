/**
 * Start / finish / fail lines of a long or sensitive operation: the operation's name, ids of the college and of the thing worked on,
 * counts and the duration. Never a name, an address, a text, a mark, a file name or a URL, and never an error's MESSAGE (it can
 * quote the data that broke it): a failure says only the error's class and code.
 */
export interface OpLog {
  info: (obj: object, msg: string) => void;
  error: (obj: object, msg: string) => void;
}

type Fields = Record<string, string | number | boolean>;

/** for a service built without a logger (unit tests) */
export const silentLog: OpLog = { info: () => {}, error: () => {} };

export function startOp(log: OpLog, op: string, fields: Fields, clock: () => number = Date.now) {
  const from = clock();
  const base = () => ({ op, ...fields, durationMs: clock() - from });
  log.info({ op, ...fields, phase: 'start' }, `${op} started`);
  return {
    finish(counts: Fields = {}): void {
      log.info({ ...base(), ...counts, phase: 'finish' }, `${op} finished`);
    },
    fail(err: unknown, counts: Fields = {}): void {
      const code = (err as { code?: unknown } | null)?.code;
      // a refusal the caller was told about (4xx) is not an error of the system
      const status = (err as { statusCode?: unknown } | null)?.statusCode;
      const write = typeof status === 'number' && status < 500 ? log.info : log.error;
      write.call(
        log,
        {
          ...base(),
          ...counts,
          phase: 'fail',
          errorClass: err instanceof Error ? err.constructor.name : typeof err,
          ...(typeof code === 'string' ? { errorCode: code } : {}),
        },
        `${op} failed`,
      );
    },
  };
}
