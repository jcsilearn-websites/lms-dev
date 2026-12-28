import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ApiError } from '../../../../shared/api/client';
import { describeError } from '../../../../shared/api/errors';
import { Button } from '../../../../shared/ui/button';
import { attemptImage, playPrompt } from '../../assessments.api';

interface Props {
  offeringId: string;
  attemptId: string;
  fileId: string;
  /** the editor's preview gives the address itself (null: not known yet); an exam leaves this out */
  url?: string | null | undefined;
  /** the question's own position: needed to count the plays of a limited prompt */
  position?: number | undefined;
  maxPlays?: number | undefined;
  /** the plays taken when the paper was read; absent where nothing is counted (preview, result) */
  playsUsed?: number | undefined;
  transcript?: string | undefined;
}

/** The audio of a listening question, never started by itself; limited to a number of plays and with a transcript if the question says so. */
export function AudioPrompt(props: Props) {
  const { maxPlays, playsUsed, url, transcript } = props;
  const counted = url === undefined && maxPlays !== undefined && playsUsed !== undefined;
  return (
    <div className="space-y-2">
      {counted ? (
        <LimitedPlayer {...props} maxPlays={maxPlays} playsUsed={playsUsed} />
      ) : (
        <FreePlayer {...props} />
      )}
      {url !== undefined && maxPlays !== undefined && (
        <p className="text-sm text-muted-foreground">
          A learner can play this {times(maxPlays)} in an attempt.
        </p>
      )}
      {transcript && <Transcript text={transcript} />}
    </div>
  );
}

const times = (n: number) => `${n} ${n === 1 ? 'time' : 'times'}`;

function Transcript({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <Button variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide transcript' : 'Show transcript'}
      </Button>
      {open && <p className="whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{text}</p>}
    </div>
  );
}

// The count the server last answered with, kept while the page lives: the paper is read once and the player is remade for
// every visit of the question.
const taken = new Map<string, number>();

/**
 * No position bar: every start is one counted play. Pause and resume do not count. The element exists only while a play is on.
 */
function LimitedPlayer({
  offeringId,
  attemptId,
  position,
  maxPlays,
  playsUsed,
}: Props & { maxPlays: number; playsUsed: number }) {
  const key = `${attemptId}:${position}`;
  const [used, setUsed] = useState(() => Math.max(playsUsed, taken.get(key) ?? 0));
  const [src, setSrc] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'asking' | 'playing' | 'paused'>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const left = Math.max(0, maxPlays - used);

  const count = (n: number) => {
    taken.set(key, n);
    setUsed(n);
  };
  async function play() {
    setProblem(null);
    setState('asking');
    try {
      const r = await playPrompt(offeringId, attemptId, position as number);
      count(r.playsUsed);
      setSrc(r.url);
      setState('paused');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'no_plays_left') count(maxPlays);
      setProblem(describeError(err));
      setState('idle');
    }
  }
  const resume = () => {
    // a browser that does not start sound by itself after the answer arrived leaves the "Resume" button
    setProblem(null);
    if (audio.current?.error) audio.current.load();
    void audio.current?.play()?.catch(() => setState('paused'));
  };

  return (
    <div className="space-y-2 border border-border bg-muted p-3">
      <p className="text-sm">
        You can play this audio {times(maxPlays)}. Stay on this question while it plays: leaving it
        uses up the play.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {src === null ? (
          <Button loading={state === 'asking'} disabled={left === 0} onClick={() => void play()}>
            Play the audio
          </Button>
        ) : state === 'playing' ? (
          <Button variant="secondary" onClick={() => audio.current?.pause()}>
            Pause
          </Button>
        ) : (
          <Button onClick={resume}>Resume</Button>
        )}
        <p role="status" className="text-sm font-medium">
          {state === 'playing' ? 'Playing. ' : ''}
          {left === 0 ? 'No plays left.' : `${times(left)} left.`}
        </p>
      </div>
      {src !== null && (
        // biome-ignore lint/a11y/useMediaCaption: a listening question tests hearing; its transcript is shown below if allowed
        <audio
          ref={audio}
          src={src}
          autoPlay
          aria-label="Audio for this question"
          onPlay={() => setState('playing')}
          onPause={() => setState('paused')}
          onEnded={() => {
            setSrc(null);
            setState('idle');
          }}
          onError={() => setProblem('The audio could not be played. Press Resume to try again.')}
        />
      )}
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}

/** The browser's own player: play, pause, position, keyboard. */
function FreePlayer({ offeringId, attemptId, fileId, url }: Props) {
  const target = useQuery({
    queryKey: ['attempt-audio', attemptId, fileId],
    queryFn: () => attemptImage(offeringId, attemptId, fileId),
    staleTime: 4 * 60_000,
    enabled: url === undefined,
  });
  const [broken, setBroken] = useState(false);
  if (target.isError || broken) {
    return (
      <div role="alert" className="space-y-2 rounded-md border border-warning p-3 text-sm">
        <p>The audio could not be loaded.</p>
        <Button
          variant="secondary"
          onClick={() => {
            setBroken(false);
            void target.refetch();
          }}
        >
          Load the audio again
        </Button>
      </div>
    );
  }
  const src = url === undefined ? target.data?.url : url;
  if (!src)
    return (
      <div className="h-12 w-full max-w-md animate-pulse rounded-md bg-muted" aria-hidden="true" />
    );
  return (
    // biome-ignore lint/a11y/useMediaCaption: a listening question tests hearing; its transcript is shown below if allowed
    <audio
      controls
      preload="auto"
      src={src}
      aria-label="Audio for this question"
      className="w-full max-w-md"
      onError={() => setBroken(true)}
    />
  );
}
