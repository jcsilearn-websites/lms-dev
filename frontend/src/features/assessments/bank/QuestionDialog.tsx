import type { QuestionDto } from '@lms/backend/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useState } from 'react';
import { describeError } from '../../../shared/api/errors';
import { Button } from '../../../shared/ui/button';
import { Dialog } from '../../../shared/ui/dialog';
import { Field } from '../../../shared/ui/field';
import { Select } from '../../../shared/ui/select';
import { Skeleton } from '../../../shared/ui/states';
import { toast } from '../../../shared/ui/toast';
import { getRubric } from '../../assignments/assignments.api';
import { usePermissions } from '../../auth/useMe';
import { loadEditor } from '../../courses/editor/loadEditor';
import { setQuestionTags } from '../../training/training.api';
import { createQuestion, questionImage, updateQuestion } from '../assessments.api';
import { TYPE_LABEL } from '../labels';
import { uploadQuestionFile } from '../uploadImage';
import { AudioPromptField, useAudioUrl } from './editor/AudioPromptField';
import {
  blankForm,
  type Form,
  fromQuestion,
  isChoice,
  MAX_AUDIO_PLAYS,
  MAX_TRANSCRIPT_CHARS,
  problemsOf,
  type QuestionKind,
  SPEAKING_SECONDS,
  toInput,
  toPreview,
  usesRubric,
} from './editor/model';
import {
  BlanksEditor,
  ListeningItemsEditor,
  MatchingEditor,
  OrderingEditor,
} from './editor/PartEditors';
import { Preview } from './editor/Preview';
import { RubricPicker } from './editor/RubricPicker';
import { Check, Options } from './editor/rows';
import { SkillTags, type SkillWeight, weightsComplete } from './editor/SkillTags';

// Create or edit a question of any type. Editing saves a NEW VERSION: attempts that already showed the old one keep it. The stem
// uses the rich-text editor (its own chunk, loaded only here and in the builder); options and answers are plain text
// that is stored as the same validated rich-text tree. Below the form: the question as a learner sees it.

const RichTextEditor = lazy(loadEditor);

export function QuestionDialog({
  courseId,
  question,
  initialType,
  onClose,
  onSaved,
}: {
  courseId: string;
  question?: QuestionDto | undefined;
  /** the type a new question starts as (a link from the import page) */
  initialType?: QuestionKind | undefined;
  onClose: () => void;
  onSaved: (q: QuestionDto, created: boolean) => void;
}) {
  const editing = !!question;
  const { has } = usePermissions();
  const skillsAllowed = has('skill.manage');
  const [f, setF] = useState<Form>(() =>
    question ? fromQuestion(question) : blankForm(initialType),
  );
  const [uploading, setUploading] = useState<number | null>(null);
  const [audioBusy, setAudioBusy] = useState(false);
  const [localAudio, setLocalAudio] = useState<{ fileId: string; url: string } | null>(null);
  const [weights, setWeights] = useState<SkillWeight[] | null>(question ? null : []);
  const [weightsChanged, setWeightsChanged] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const loadedWeights = useCallback((rows: SkillWeight[]) => setWeights(rows), []);
  const audioUrl = useAudioUrl(courseId, question?.id, f.audio?.fileId, localAudio);
  const rubric = useQuery({
    queryKey: ['question-rubric', courseId, f.rubricId],
    queryFn: ({ signal }) => getRubric(courseId, f.rubricId, signal),
    enabled: usesRubric(f.type) && f.rubricId !== '',
  });

  const save = useMutation({
    mutationFn: async () => {
      const saved = question
        ? await updateQuestion(courseId, question.id, toInput(f))
        : await createQuestion(courseId, toInput(f));
      // the skills belong to the question and are a second call: if it fails, the question is saved all the same
      let skillsFailed: string | null = null;
      if (skillsAllowed && weightsChanged && weights) {
        try {
          await setQuestionTags(
            saved.id,
            weights.map((w) => ({ skillId: w.skillId, weight: Number(w.weight) })),
          );
        } catch (err) {
          skillsFailed = describeError(err);
        }
      }
      return { saved, skillsFailed };
    },
    onSuccess: ({ saved, skillsFailed }) => {
      if (skillsFailed)
        toast.error(`The question was saved, but its skills were not: ${skillsFailed}`);
      else toast.success(editing ? `Saved as version ${saved.version}.` : 'Question added.');
      onSaved(saved, !editing);
    },
    onError: (err) => setProblem(describeError(err)),
  });

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    setUploading(0);
    try {
      const done = await uploadQuestionFile(courseId, file, setUploading);
      set('images', [...f.images, { fileId: done.id, alt: '' }]);
    } catch (err) {
      setProblem(describeError(err));
    } finally {
      setUploading(null);
    }
  };

  const missing = problemsOf(f);
  if (weights && !weightsComplete(weights))
    missing.push('Give every skill once, with a weight from 1 to 100.');

  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title={editing ? `Edit question (version ${question.version})` : 'New question'}
    >
      <div className="max-h-[75vh] space-y-4 overflow-y-auto pr-1">
        <form
          id="question-form"
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setProblem(null);
            save.mutate();
          }}
        >
          {editing && (
            <p className="rounded-md border border-border p-2 text-xs text-muted-foreground">
              Saving makes a new version. Attempts that already showed the current one keep it, with
              its answers and scores.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Type"
              value={f.type}
              disabled={editing}
              onChange={(e) => set('type', e.target.value as Form['type'])}
            >
              {Object.entries(TYPE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            <Select
              label="Difficulty"
              value={f.difficulty}
              onChange={(e) => set('difficulty', e.target.value as Form['difficulty'])}
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </Select>
          </div>

          <div className="space-y-1">
            <p className="text-sm font-medium">Question text</p>
            <Suspense fallback={<Skeleton className="h-32 w-full" />}>
              <RichTextEditor
                label="Question text"
                value={f.stem}
                onChange={(d) => set('stem', d)}
              />
            </Suspense>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Images (PNG or JPEG)</p>
            {f.images.map((img, i) => (
              <div
                key={img.fileId}
                className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2"
              >
                <ImagePreview courseId={courseId} questionId={question?.id} fileId={img.fileId} />
                <Field
                  className="min-w-48 flex-1"
                  label="Describe the image (for screen readers)"
                  value={img.alt}
                  onChange={(e) =>
                    set(
                      'images',
                      f.images.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)),
                    )
                  }
                />
                <Button
                  variant="secondary"
                  onClick={() =>
                    set(
                      'images',
                      f.images.filter((_, j) => j !== i),
                    )
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            {f.images.length < 4 && (
              <label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-input px-3 text-sm hover:bg-muted sm:min-h-9">
                {uploading !== null ? `Uploading ${Math.round(uploading * 100)}%…` : 'Add an image'}
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  className="sr-only"
                  disabled={uploading !== null}
                  onChange={(e) => {
                    void pickImage(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>

          {isChoice(f.type) && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">
                Options (
                {f.type === 'single_choice'
                  ? 'mark the one correct option'
                  : 'mark every correct option'}
                )
              </legend>
              <Options
                name="correct"
                one={f.type === 'single_choice'}
                value={f.options}
                onChange={(options) => set('options', options)}
              />
              {f.type === 'multiple_choice' && (
                <Check
                  label="Partial credit (each right option earns a share, each wrong one takes one away; never below zero)"
                  checked={f.partialCredit}
                  onChange={(v) => set('partialCredit', v)}
                />
              )}
            </fieldset>
          )}
          {f.type === 'true_false' && (
            <Select
              label="The statement is"
              value={f.trueIsCorrect ? 'true' : 'false'}
              onChange={(e) => set('trueIsCorrect', e.target.value === 'true')}
            >
              <option value="true">True</option>
              <option value="false">False</option>
            </Select>
          )}
          {f.type === 'numeric' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                label="Correct number"
                inputMode="decimal"
                value={f.numValue}
                onChange={(e) => set('numValue', e.target.value)}
              />
              <Field
                label="Tolerance (± )"
                inputMode="decimal"
                value={f.numTolerance}
                onChange={(e) => set('numTolerance', e.target.value)}
              />
              <Select
                label="Tolerance is"
                value={f.numMode}
                onChange={(e) => set('numMode', e.target.value as Form['numMode'])}
              >
                <option value="absolute">An amount</option>
                <option value="percent">A percentage</option>
              </Select>
            </div>
          )}
          {f.type === 'short_answer' && (
            <div className="space-y-3">
              <Select
                label="Marking"
                value={f.shortMode}
                onChange={(e) => set('shortMode', e.target.value as Form['shortMode'])}
              >
                <option value="auto">Automatic: exact match with an accepted answer</option>
                <option value="manual">By hand (it goes to the grading queue)</option>
              </Select>
              {f.shortMode === 'auto' && (
                <label className="block space-y-1 text-sm font-medium">
                  Accepted answers, one per line
                  <textarea
                    rows={3}
                    value={f.accepted}
                    onChange={(e) => set('accepted', e.target.value)}
                    className="block w-full rounded-md border border-input bg-surface p-2 text-base sm:text-sm"
                  />
                  <span className="block text-xs font-normal text-muted-foreground">
                    Capital letters, extra spaces and accents in the learner's answer are ignored
                    when comparing.
                  </span>
                </label>
              )}
            </div>
          )}
          {f.type === 'matching' && <MatchingEditor form={f} set={set} />}
          {f.type === 'ordering' && <OrderingEditor form={f} set={set} />}
          {f.type === 'fill_blank' && <BlanksEditor form={f} set={set} />}
          {f.type === 'listening' && (
            <>
              <AudioPromptField
                courseId={courseId}
                audio={f.audio}
                url={audioUrl}
                onChange={(audio) => set('audio', audio)}
                onLocal={setLocalAudio}
                onBusy={setAudioBusy}
              />
              <Field
                label="How often a learner may play it (optional)"
                inputMode="numeric"
                hint={`1 to ${MAX_AUDIO_PLAYS}; leave empty for no limit. The server counts the plays, but a learner who knows the browser's tools can still save the audio while it plays.`}
                value={f.maxPlays}
                onChange={(e) => set('maxPlays', e.target.value.replace(/\D/g, ''))}
              />
              <label className="block space-y-1 text-sm font-medium">
                Transcript (optional)
                <textarea
                  rows={3}
                  maxLength={MAX_TRANSCRIPT_CHARS}
                  value={f.transcript}
                  onChange={(e) => set('transcript', e.target.value)}
                  className="block w-full rounded-md border border-input bg-surface p-2 text-base sm:text-sm"
                />
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={f.showTranscript}
                  onChange={(e) => set('showTranscript', e.target.checked)}
                />
                Let learners open the transcript while they answer
              </label>
              <ListeningItemsEditor form={f} set={set} />
            </>
          )}
          {usesRubric(f.type) && (
            <RubricPicker
              courseId={courseId}
              value={f.rubricId}
              onChange={(id) => set('rubricId', id)}
            />
          )}
          {f.type === 'speaking' && (
            <Field
              label="Longest recording, in seconds"
              inputMode="numeric"
              hint={`${SPEAKING_SECONDS.min} to ${SPEAKING_SECONDS.max} seconds.`}
              value={f.maxSeconds}
              onChange={(e) => set('maxSeconds', e.target.value.replace(/\D/g, ''))}
            />
          )}
          {(f.type === 'essay' || f.type === 'writing') && (
            <Field
              label="About how many words (optional)"
              inputMode="numeric"
              value={f.maxWords}
              onChange={(e) => set('maxWords', e.target.value.replace(/\D/g, ''))}
            />
          )}

          <label className="block space-y-1 text-sm font-medium">
            Explanation (shown with the answers when results are released)
            <textarea
              rows={2}
              value={f.explanation}
              onChange={(e) => set('explanation', e.target.value)}
              className="block w-full rounded-md border border-input bg-surface p-2 text-base sm:text-sm"
            />
          </label>
          <Field
            label="Tags, separated by commas"
            hint="Random pools draw by tag and difficulty."
            value={f.tags}
            onChange={(e) => set('tags', e.target.value)}
          />
          {skillsAllowed && (
            <SkillTags
              questionId={question?.id}
              value={weights}
              onChange={
                weights === null
                  ? loadedWeights
                  : (rows) => {
                      setWeights(rows);
                      setWeightsChanged(true);
                    }
              }
            />
          )}
        </form>
        <Preview
          question={toPreview(f, rubric.data?.criteria)}
          audioUrl={audioUrl}
          images={f.images.map((img) => (
            <ImagePreview
              key={img.fileId}
              courseId={courseId}
              questionId={question?.id}
              fileId={img.fileId}
              alt={img.alt}
            />
          ))}
        />
      </div>

      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
      {missing.length > 0 && (
        <div id="question-missing" role="status" className="text-sm text-muted-foreground">
          <p className="font-medium">Before you can save:</p>
          <ul className="list-disc pl-5">
            {missing.slice(0, 4).map((m) => (
              <li key={m}>{m}</li>
            ))}
            {missing.length > 4 && <li>and {missing.length - 4} more.</li>}
          </ul>
        </div>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
          Cancel
        </Button>
        <Button
          type="submit"
          form="question-form"
          loading={save.isPending}
          aria-describedby={missing.length > 0 ? 'question-missing' : undefined}
          disabled={missing.length > 0 || uploading !== null || audioBusy}
        >
          {editing ? 'Save as a new version' : 'Add question'}
        </Button>
      </div>
    </Dialog>
  );
}

function ImagePreview({
  courseId,
  questionId,
  fileId,
  alt = '',
}: {
  courseId: string;
  questionId: string | undefined;
  fileId: string;
  alt?: string;
}) {
  // a picture that was just uploaded has no question yet: it is shown once the question is saved
  const target = useQuery({
    queryKey: ['question-image', courseId, questionId, fileId],
    queryFn: () => questionImage(courseId, questionId as string, fileId),
    enabled: !!questionId,
    staleTime: 4 * 60_000,
  });
  if (!target.data)
    return (
      <span className="inline-flex size-12 items-center justify-center rounded-md border border-border text-xs">
        PNG
      </span>
    );
  return (
    <img
      src={target.data.url}
      alt={alt}
      className="size-12 rounded-md border border-border object-cover"
    />
  );
}
