import type { SkillDto } from '@lms/backend/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { plainText } from '../../shared/richtext/RichTextView';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { listQuestions } from '../assessments/assessments.api';
import { usePermissions } from '../auth/useMe';
import { listCourses } from '../courses/courses.api';
import { Check, field, LoadMore, useWrite } from './parts';
import {
  addDefaultSkills,
  createSkill,
  keys,
  patchSkill,
  questionTags,
  setQuestionTags,
  skills,
} from './training.api';

/** The key the API wants, made from the name. */
export const skillKey = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+|_+$/g, '')
    .slice(0, 40);

export function SkillsPage() {
  const { has } = usePermissions();
  const manage = has('skill.manage');
  const list = useQuery({
    queryKey: keys.skills,
    queryFn: ({ signal }) => skills(undefined, signal),
  });
  const stale = [keys.skills];
  const defaults = useWrite(() => addDefaultSkills(), 'Default skills added.', stale);
  const create = useWrite(
    (name: string) => createSkill({ key: skillKey(name), name }),
    'Skill added.',
    stale,
  );
  const patch = useWrite(
    (v: { id: string; body: Record<string, unknown> }) => patchSkill(v.id, v.body),
    'Skill saved.',
    stale,
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Skills"
        description="What your programs measure. Questions tagged with a skill count towards each learner's score in it."
        actions={
          manage && (
            <Button
              variant="secondary"
              loading={defaults.isPending}
              onClick={() => defaults.mutate(undefined)}
            >
              Add the default skills
            </Button>
          )
        }
      />
      {list.isPending ? (
        <ListSkeleton rows={4} label="Loading skills" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <EmptyState title="No skills yet" />
      ) : (
        <ul className="space-y-2">
          {list.data.items.map((s) => (
            <li key={`${s.id}-${s.name}`} className="card p-3">
              <form
                className="flex flex-col gap-2 sm:flex-row sm:items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  patch.mutate({ id: s.id, body: { name: field(e.currentTarget, 'name') } });
                }}
              >
                <Field
                  label={`Name of ${s.key}`}
                  name="name"
                  defaultValue={s.name}
                  disabled={!manage}
                  required
                  maxLength={100}
                />
                {s.archived && <Badge tone="warning">Archived</Badge>}
                {manage && (
                  <>
                    <Button type="submit" variant="secondary" aria-label={`Rename ${s.name}`}>
                      Rename
                    </Button>
                    <Button
                      variant="secondary"
                      aria-label={`${s.archived ? 'Restore' : 'Archive'} ${s.name}`}
                      onClick={() => patch.mutate({ id: s.id, body: { archived: !s.archived } })}
                    >
                      {s.archived ? 'Restore' : 'Archive'}
                    </Button>
                  </>
                )}
              </form>
            </li>
          ))}
        </ul>
      )}
      {manage && (
        <Card title="New skill">
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              create.mutate(field(form, 'newSkill'), { onSuccess: () => form.reset() });
            }}
          >
            <Field label="Name" name="newSkill" required minLength={3} maxLength={100} />
            <Button type="submit" variant="accent" loading={create.isPending}>
              Add skill
            </Button>
          </form>
        </Card>
      )}
      {manage && list.data && <Tagging skills={list.data.items.filter((s) => !s.archived)} />}
    </div>
  );
}

/** Which skills a question measures. */
function Tagging({ skills: available }: { skills: SkillDto[] }) {
  const [courseId, setCourseId] = useState('');
  const courses = useQuery({
    queryKey: ['courses', 'pick'],
    queryFn: ({ signal }) => listCourses({}, undefined, signal),
  });
  const questions = useInfiniteQuery({
    queryKey: ['training', 'questions', courseId],
    queryFn: ({ pageParam, signal }) => listQuestions(courseId, {}, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: courseId !== '',
  });
  const [open, setOpen] = useState('');
  return (
    <Card title="Tag questions">
      <Select
        label="Course"
        value={courseId}
        onChange={(e) => {
          setCourseId(e.target.value);
          setOpen('');
        }}
      >
        <option value="">Choose a course</option>
        {courses.data?.items.map((c) => (
          <option key={c.id} value={c.id}>
            {c.code} · {c.title}
          </option>
        ))}
      </Select>
      {courseId !== '' && questions.isPending && (
        <ListSkeleton rows={3} label="Loading questions" />
      )}
      {questions.isError && (
        <ErrorState error={questions.error} onRetry={() => void questions.refetch()} />
      )}
      <ul className="mt-3 space-y-2">
        {questions.data?.pages
          .flatMap((p) => p.items)
          .map((q) => {
            const text = plainText(q.stem).slice(0, 100);
            return (
              <li key={q.id} className="rounded-md border border-border p-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 break-words">{text}</span>
                  <Button
                    variant="secondary"
                    aria-expanded={open === q.id}
                    aria-label={`Skills of: ${text}`}
                    onClick={() => setOpen(open === q.id ? '' : q.id)}
                  >
                    Skills
                  </Button>
                </div>
                {open === q.id && <QuestionSkills questionId={q.id} skills={available} />}
              </li>
            );
          })}
      </ul>
      {questions.data?.pages[0]?.items.length === 0 && (
        <p className="mt-2 text-sm text-muted-foreground">This course has no questions.</p>
      )}
      <LoadMore list={questions} />
    </Card>
  );
}

function QuestionSkills({ questionId, skills: all }: { questionId: string; skills: SkillDto[] }) {
  const tags = useQuery({
    queryKey: keys.tags(questionId),
    queryFn: ({ signal }) => questionTags(questionId, signal),
  });
  if (tags.isPending) return <ListSkeleton rows={2} label="Loading its skills" />;
  if (tags.isError) return <ErrorState error={tags.error} onRetry={() => void tags.refetch()} />;
  return (
    <TagForm
      questionId={questionId}
      all={all}
      now={Object.fromEntries(tags.data.tags.map((t) => [t.skillId, t.weight]))}
    />
  );
}

function TagForm({
  questionId,
  all,
  now,
}: {
  questionId: string;
  all: SkillDto[];
  now: Record<string, number>;
}) {
  const [chosen, setChosen] = useState(now);
  const save = useWrite(
    () =>
      setQuestionTags(
        questionId,
        Object.entries(chosen).map(([skillId, weight]) => ({ skillId, weight })),
      ),
    'Skills of the question saved.',
    [keys.tags(questionId)],
  );
  return (
    <fieldset className="mt-2">
      <legend className="sr-only">Skills this question measures</legend>
      {all.map((s) => (
        <Check
          key={s.id}
          label={s.name}
          checked={s.id in chosen}
          onChange={(on) =>
            setChosen((c) => {
              const next = { ...c };
              if (on) next[s.id] = 1;
              else delete next[s.id];
              return next;
            })
          }
        />
      ))}
      <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
        Save the skills
      </Button>
    </fieldset>
  );
}
