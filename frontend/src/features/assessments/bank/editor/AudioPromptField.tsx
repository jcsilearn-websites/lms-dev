import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { describeError } from '../../../../shared/api/errors';
import { Button } from '../../../../shared/ui/button';
import { questionImage } from '../../assessments.api';
import { uploadQuestionFile } from '../../uploadImage';
import { AUDIO_EXTENSIONS, AUDIO_MAX_MB, AUDIO_MAX_MINUTES, type Form } from './model';

// The audio of a listening question: chosen, checked, uploaded by the same signed upload as a question's picture, then played back.

/**
 * Where the author can hear the prompt: the file just chosen (nothing is fetched), or, for a saved question, a signed link.
 */
export function useAudioUrl(
  courseId: string,
  questionId: string | undefined,
  fileId: string | undefined,
  local: { fileId: string; url: string } | null,
): string | null {
  const mine = local !== null && local.fileId === fileId;
  const target = useQuery({
    queryKey: ['question-audio', courseId, questionId, fileId],
    queryFn: () => questionImage(courseId, questionId as string, fileId as string),
    enabled: !!questionId && !!fileId && !mine,
    staleTime: 4 * 60_000,
  });
  if (!fileId) return null;
  return mine ? local.url : (target.data?.url ?? null);
}

export function AudioPromptField({
  courseId,
  audio,
  url,
  onChange,
  onLocal,
  onBusy,
}: {
  courseId: string;
  audio: Form['audio'];
  url: string | null;
  onChange: (audio: Form['audio']) => void;
  onLocal: (local: { fileId: string; url: string }) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => onBusy(progress !== null), [progress, onBusy]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!AUDIO_EXTENSIONS.includes(extension))
      return setProblem('Choose an audio file: MP3, WAV, OGG, M4A or WebM.');
    if (file.size > AUDIO_MAX_MB * 1024 * 1024)
      return setProblem(`This file is larger than ${AUDIO_MAX_MB} MB. Choose a smaller one.`);
    setProgress(0);
    try {
      const done = await uploadQuestionFile(courseId, file, setProgress);
      if (typeof URL.createObjectURL === 'function')
        onLocal({ fileId: done.id, url: URL.createObjectURL(file) });
      onChange({ fileId: done.id, name: file.name });
    } catch (err) {
      setProblem(describeError(err));
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Audio the learner listens to</p>
      <p className="text-xs text-muted-foreground">
        MP3, WAV, OGG, M4A or WebM, at most {AUDIO_MAX_MB} MB and {AUDIO_MAX_MINUTES} minutes.
      </p>
      {audio && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
          {audio.name && <span className="text-sm">{audio.name}</span>}
          {url && (
            // biome-ignore lint/a11y/useMediaCaption: the author's own upload; a listening question stores no captions
            <audio controls src={url} aria-label="The audio of this question" className="w-full" />
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-input px-3 text-sm focus-within:outline-2 focus-within:outline-primary hover:bg-muted sm:min-h-9">
          {progress !== null
            ? `Uploading ${Math.round(progress * 100)}%…`
            : audio
              ? 'Replace the audio'
              : 'Add the audio'}
          <input
            type="file"
            accept={AUDIO_EXTENSIONS.map((e) => `.${e}`).join(',')}
            className="sr-only"
            disabled={progress !== null}
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        {audio && (
          <Button variant="secondary" onClick={() => onChange(null)}>
            Remove the audio
          </Button>
        )}
      </div>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
