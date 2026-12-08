import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../../../shared/ui/button';
import { attemptImage } from '../../assessments.api';

/** The audio of a listening question: the browser's own player (play, pause, position, keyboard), never started by itself. */
export function AudioPrompt({
  offeringId,
  attemptId,
  fileId,
  url,
}: {
  offeringId: string;
  attemptId: string;
  fileId: string;
  /** the editor's preview gives the address itself (null: not known yet); an exam leaves this out */
  url?: string | null | undefined;
}) {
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
    // biome-ignore lint/a11y/useMediaCaption: a listening question tests hearing; the question stores no transcript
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
