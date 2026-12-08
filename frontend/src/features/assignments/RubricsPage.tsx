import type { RubricDetail, RubricSummary } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { Dialog } from '../../shared/ui/dialog';
import { Badge, PageHeader } from '../../shared/ui/layout';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import {
  assignmentKeys,
  createRubric,
  getRubric,
  listRubrics,
  setRubricArchived,
  updateRubric,
} from './assignments.api';
import {
  blankRubric,
  fromDetail,
  type RubricDraft,
  RubricFields,
  rubricComplete,
  toRubricInput,
} from './RubricFields';

// The rubrics of a course: criteria x levels x points. An edit adds a NEW version: assignments keep the version they were
// graded with. Assistants may read; instructors manage.

export function RubricsPage() {
  const { courseId } = useParams({ strict: false }) as { courseId: string };
  const qc = useQueryClient();
  const [archived, setArchived] = useState(false);
  const list = useQuery({
    queryKey: [...assignmentKeys.rubrics(courseId), archived],
    queryFn: ({ signal }) => listRubrics(courseId, archived, signal),
  });
  const [editing, setEditing] = useState<{ id: string | null; draft: RubricDraft } | null>(null);
  const open = useMutation({
    mutationFn: (r: RubricSummary) => getRubric(courseId, r.id),
    onSuccess: (r) => setEditing({ id: r.id, draft: fromDetail(r) }),
    onError: (err) => toast.error(describeError(err)),
  });
  const toggle = useMutation({
    mutationFn: (r: RubricSummary) => setRubricArchived(courseId, r.id, !r.archived),
    onSuccess: (r) => {
      toast.success(r.archived ? `"${r.title}" archived.` : `"${r.title}" restored.`);
      void qc.invalidateQueries({ queryKey: assignmentKeys.rubrics(courseId) });
    },
    onError: (err) => toast.error(describeError(err)),
  });
  return (
    <div className="space-y-4">
      <Link to={'/offerings' as '/'} className="text-sm text-primary underline">
        ← Classes
      </Link>
      <PageHeader
        title="Rubrics"
        description="Criteria with levels and points, used to grade assignments. Editing adds a new version; graded work keeps the version it used."
        actions={
          <Button onClick={() => setEditing({ id: null, draft: blankRubric() })}>New rubric</Button>
        }
      />
      <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
        <input
          type="checkbox"
          className="size-5"
          checked={archived}
          onChange={(e) => setArchived(e.target.checked)}
        />
        Show archived rubrics
      </label>
      {list.isLoading ? (
        <ListSkeleton rows={4} label="Loading the rubrics" />
      ) : list.isError ? (
        <ErrorState
          title="Could not load the rubrics"
          error={list.error}
          onRetry={() => void list.refetch()}
        />
      ) : list.data && list.data.items.length === 0 ? (
        <EmptyState
          title="No rubrics yet"
          description="Create one to grade an assignment by criteria."
        />
      ) : (
        <ul className="divide-y divide-border card">
          {list.data?.items.map((r) => (
            <li
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
            >
              <span>
                <strong>{r.title}</strong>{' '}
                <span className="text-muted-foreground">
                  version {r.versionNo} · {r.criteriaCount} criteria · {r.maxPoints} points · used
                  by {r.usedBy}
                </span>{' '}
                {r.archived && <Badge>Archived</Badge>}
              </span>
              <span className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => open.mutate(r)}
                  loading={open.isPending && open.variables?.id === r.id}
                >
                  Edit
                </Button>
                <Button
                  aria-label={r.archived ? `Restore ${r.title}` : `Archive ${r.title}`}
                  variant="secondary"
                  onClick={() => toggle.mutate(r)}
                  disabled={toggle.isPending}
                >
                  {r.archived ? 'Restore' : 'Archive'}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <RubricDialog
          courseId={courseId}
          id={editing.id}
          initial={editing.draft}
          onClose={() => setEditing(null)}
          onSaved={(r) => {
            setEditing(null);
            toast.success(editing.id ? `Saved as version ${r.versionNo}.` : 'Rubric created.');
            void qc.invalidateQueries({ queryKey: assignmentKeys.rubrics(courseId) });
          }}
        />
      )}
    </div>
  );
}

function RubricDialog({
  courseId,
  id,
  initial,
  onClose,
  onSaved,
}: {
  courseId: string;
  id: string | null;
  initial: RubricDraft;
  onClose: () => void;
  onSaved: (r: RubricDetail) => void;
}) {
  const [d, setD] = useState<RubricDraft>(initial);
  const save = useMutation({
    mutationFn: () =>
      id ? updateRubric(courseId, id, toRubricInput(d)) : createRubric(courseId, toRubricInput(d)),
    onSuccess: onSaved,
    onError: (err) => toast.error(describeError(err)),
  });
  return (
    <Dialog open onClose={onClose} title={id ? 'Edit the rubric (adds a version)' : 'New rubric'}>
      <form
        className="max-h-[70vh] space-y-4 overflow-y-auto pr-1"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <RubricFields value={d} onChange={setD} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending} disabled={!rubricComplete(d)}>
            {id ? 'Save as a new version' : 'Create rubric'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
