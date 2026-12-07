// Pure facts about recording in a browser: which container to ask for, and what to say when the microphone cannot be used.

/**
 * In order of preference. Chrome and Firefox record Opus in WebM, Safari AAC in MP4, older Firefox Opus in Ogg. All three are
 * containers the server accepts and checks by their bytes (backend core/audio.ts).
 */
export const RECORDER_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
] as const;

export type UploadType = 'audio/webm' | 'audio/mp4' | 'audio/ogg';

/** What the server is told the file is: the container without the codec. */
export function uploadType(mimeType: string): UploadType | null {
  const base = mimeType.split(';')[0]?.trim().toLowerCase();
  return base === 'audio/webm' || base === 'audio/mp4' || base === 'audio/ogg' ? base : null;
}

export function pickMimeType(supported: (type: string) => boolean): string | null {
  return RECORDER_TYPES.find((t) => supported(t)) ?? null;
}

/** The server's limits, said before the learner meets them (a test compares them with the contract and the database). */
export const MAX_RECORDING_MB = 10;
export const MAX_TAKES = 5;
/** speech; ten minutes stay far under the size limit */
export const BITS_PER_SECOND = 48_000;

export const canRecord = () =>
  typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

export const UNSUPPORTED =
  'This browser cannot record sound. Use a current version of Chrome, Firefox, Edge or Safari.';

export function microphoneProblem(err: unknown): string {
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'The microphone is blocked for this site. Allow it in the address bar of your browser, then press Record again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'No microphone was found. Connect one, then press Record again.';
  if (name === 'NotReadableError' || name === 'AbortError')
    return 'The microphone could not be started. Close other programs that use it, then press Record again.';
  return UNSUPPORTED;
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
