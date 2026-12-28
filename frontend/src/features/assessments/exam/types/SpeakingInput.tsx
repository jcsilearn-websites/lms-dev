import type { Answer, AttemptQuestion } from '@lms/backend/contracts';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { describeError } from '../../../../shared/api/errors';
import { Button } from '../../../../shared/ui/button';
import { RuledBox } from '../../../../shared/ui/record';
import { recordingLink } from '../../assessments.api';
import {
  BITS_PER_SECOND,
  canRecord,
  clock,
  MAX_RECORDING_MB,
  MAX_TAKES,
  microphoneProblem,
  pickMimeType,
  UNSUPPORTED,
  uploadType,
} from './recorder';
import { recordingUploads } from './recordingUploads';
import Waveform from './Waveform';

// A spoken answer: record, listen, record again. The upload starts the moment recording stops (not at hand-in), because a
// recording only counts when it reaches the server before the exam closes, or within two minutes of that if it had begun.

type Phase = 'idle' | 'asking' | 'recording';

// when this page first saw each recording arrive (kept while the page lives: the input is remade on every visit)
const savedAt = new Map<string, Date>();
function savedTime(recordingId: string): string {
  let at = savedAt.get(recordingId);
  if (!at) {
    at = new Date();
    savedAt.set(recordingId, at);
  }
  return at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export default function SpeakingInput({
  question: q,
  answer,
  offeringId,
  attemptId,
  preview,
}: {
  question: AttemptQuestion;
  answer: Answer | null;
  offeringId: string;
  attemptId: string;
  onChange: (a: Answer | null) => void;
  preview?: object | undefined;
}) {
  const maxSeconds = q.maxSeconds ?? 120;
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  useSyncExternalStore(recordingUploads.subscribe, recordingUploads.version);
  const entry = recordingUploads.get(attemptId, q.position);
  const take = entry?.take.blob;
  const takeUrl = useObjectUrl(take);
  // how far playback of the take has got, 0 to 1 (the browser may not know the length of its own recording)
  const [played, setPlayed] = useState(0);

  // leaving the question while recording keeps what was said: stop, and the upload goes on without this screen
  useEffect(
    () => () => {
      if (recorder.current?.state === 'recording') recorder.current.stop();
    },
    [],
  );
  useEffect(() => {
    if (phase !== 'recording') return;
    const from = performance.now();
    const tick = window.setInterval(() => {
      const s = (performance.now() - from) / 1000;
      setElapsed(s);
      if (s >= maxSeconds && recorder.current?.state === 'recording') recorder.current.stop();
    }, 250);
    return () => window.clearInterval(tick);
  }, [phase, maxSeconds]);

  async function record() {
    setProblem(null);
    if (!canRecord()) return setProblem(UNSUPPORTED);
    const mimeType = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
    const contentType = mimeType ? uploadType(mimeType) : null;
    if (!mimeType || !contentType) return setProblem(UNSUPPORTED);
    setPhase('asking');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const r = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: BITS_PER_SECOND });
      r.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      r.onstop = () => {
        for (const t of stream.getTracks()) t.stop();
        setPhase('idle');
        const blob = new Blob(chunks, { type: contentType });
        if (blob.size === 0) return setProblem('Nothing was recorded. Try again.');
        if (blob.size > MAX_RECORDING_MB * 1024 * 1024)
          return setProblem(`The recording is over ${MAX_RECORDING_MB} MB. Record a shorter one.`);
        recordingUploads.start({
          offeringId,
          attemptId,
          position: q.position,
          blob,
          contentType,
        });
      };
      recorder.current = r;
      r.start(1000);
      setElapsed(0);
      setPhase('recording');
    } catch (err) {
      setPhase('idle');
      setProblem(microphoneProblem(err));
    }
  }

  const state = entry?.state;
  const has = Boolean(take) || Boolean(answer?.r);
  return (
    <RuledBox>
      <p className="text-sm">
        Record your answer: up to {clock(maxSeconds)} minutes, at most {MAX_RECORDING_MB} MB. You
        can record up to {MAX_TAKES} times; the last recording that is saved is the one marked.
      </p>
      <p className="text-xs text-muted-foreground">
        Until it reaches the server, a copy of your recording is kept in this browser so that a
        reload does not lose it. The copy is deleted when it is saved, when you hand in or sign out,
        and after the exam closes.
      </p>
      {phase === 'recording' ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="danger" onClick={() => recorder.current?.stop()}>
            Stop recording
          </Button>
          <p className="text-sm font-semibold tabular-nums" role="timer">
            {clock(elapsed)} of {clock(maxSeconds)}
          </p>
        </div>
      ) : (
        <Button
          loading={phase === 'asking'}
          disabled={preview !== undefined}
          onClick={() => void record()}
        >
          {has ? 'Record again' : 'Record'}
        </Button>
      )}
      <p role="status" className="text-sm font-medium">
        {phase === 'recording'
          ? 'Recording…'
          : state?.phase === 'uploading'
            ? `Uploading your recording… ${Math.round(state.progress * 100)}%`
            : state?.phase === 'waiting'
              ? 'The connection failed. Trying again; keep this page open.'
              : state?.phase === 'saved'
                ? `Your recording is saved (${clock(state.seconds)}).`
                : !state && answer?.r
                  ? 'A recording is saved for this question.'
                  : ''}
      </p>
      {state?.phase === 'failed' && (
        <div role="alert" className="space-y-2 rounded-md border border-danger p-3 text-sm">
          <p>{state.message}</p>
          {state.canRetry && (
            <Button
              variant="secondary"
              onClick={() => recordingUploads.retry(attemptId, q.position)}
            >
              Try the upload again
            </Button>
          )}
        </div>
      )}
      {problem && (
        <p role="alert" className="rounded-md border border-danger p-3 text-sm">
          {problem}
        </p>
      )}
      {takeUrl && (
        // biome-ignore lint/a11y/useMediaCaption: the learner's own voice, just recorded
        <audio
          controls
          src={takeUrl}
          aria-label="Your recording"
          className="w-full max-w-md"
          onTimeUpdate={(e) => {
            const { currentTime, duration } = e.currentTarget;
            setPlayed(Number.isFinite(duration) && duration > 0 ? currentTime / duration : 0);
          }}
        />
      )}
      {take && <Waveform blob={take} progress={played} />}
      {state?.phase === 'saved' && (
        <p className="font-mono text-[0.8125rem] text-muted-foreground">
          Saved to the server at {savedTime(state.recordingId)}
        </p>
      )}
      {!take && answer?.r && <SavedRecording offeringId={offeringId} recordingId={answer.r} />}
    </RuledBox>
  );
}

function useObjectUrl(blob: Blob | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob || typeof URL.createObjectURL !== 'function') return setUrl(null);
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

/** A recording already on the server: the link is asked for only when the learner wants to hear it (each time is audited). */
export function SavedRecording({
  offeringId,
  recordingId,
  button = 'Listen to the saved recording',
  label = 'Your saved recording',
}: {
  offeringId: string;
  recordingId: string;
  button?: string;
  label?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function load() {
    setLoading(true);
    setProblem(null);
    try {
      setUrl((await recordingLink(offeringId, recordingId)).url);
    } catch (err) {
      setProblem(describeError(err));
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="space-y-2">
      {url ? (
        // biome-ignore lint/a11y/useMediaCaption: a spoken answer has no captions
        <audio
          controls
          src={url}
          aria-label={label}
          className="w-full max-w-md"
          onError={() => {
            setUrl(null);
            setProblem('The recording could not be played. Ask for it again.');
          }}
        />
      ) : (
        <Button variant="secondary" loading={loading} onClick={() => void load()}>
          {button}
        </Button>
      )}
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
