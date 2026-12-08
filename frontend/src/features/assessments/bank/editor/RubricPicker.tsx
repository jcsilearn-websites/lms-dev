import type { RubricList } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { describeError } from '../../../../shared/api/errors';
import { Button } from '../../../../shared/ui/button';
import { Select } from '../../../../shared/ui/select';
import { ErrorState, ListSkeleton } from '../../../../shared/ui/states';
import { assignmentKeys, createRubric, listRubrics } from '../../../assignments/assignments.api';
import {
  blankRubric,
  RubricFields,
  rubricComplete,
  toRubricInput,
} from '../../../assignments/RubricFields';

// The rubric a writing or speaking answer is marked by: one of the course's, or a new one built here. The question keeps the version of the
// rubric that is current when it is saved.

export function RubricPicker({
  courseId,
  value,
  onChange,
}: {
  courseId: string;
  value: string;
  onChange: (rubricId: string) => void;
}) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<ReturnType<typeof blankRubric> | null>(null);
  const list = useQuery({
    queryKey: [...assignmentKeys.rubrics(courseId), false],
    queryFn: ({ signal }) => listRubrics(courseId, false, signal),
  });
  const create = useMutation({
    mutationFn: () => createRubric(courseId, toRubricInput(draft ?? blankRubric())),
    onSuccess: (r) => {
      qc.setQueryData<RubricList>([...assignmentKeys.rubrics(courseId), false], (old) =>
        old
          ? {
              ...old,
              items: [
                {
                  id: r.id,
                  title: r.title,
                  versionNo: r.versionNo,
                  maxPoints: r.maxPoints,
                  criteriaCount: r.criteria.length,
                  archived: false,
                  usedBy: 0,
                  updatedAt: r.updatedAt,
                },
                ...old.items,
              ],
            }
          : old,
      );
      onChange(r.id);
      setDraft(null);
    },
  });
  if (list.isLoading) return <ListSkeleton rows={1} label="Loading the rubrics" />;
  if (list.isError)
    return (
      <ErrorState
        title="Could not load the rubrics"
        error={list.error}
        onRetry={() => void list.refetch()}
      />
    );
  const items = list.data?.items ?? [];
  const missing = value !== '' && !items.some((r) => r.id === value);
  return (
    <div className="space-y-3">
      <Select
        label="Rubric (how the answer is marked)"
        value={value}
        hint={
          items.length === 0 ? 'This course has no rubric yet. Create the first one.' : undefined
        }
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Choose a rubric</option>
        {missing && <option value={value}>The rubric of this question (not in the list)</option>}
        {items.map((r) => (
          <option key={r.id} value={r.id}>
            {r.title} ({r.maxPoints} points)
          </option>
        ))}
      </Select>
      {draft === null ? (
        <Button variant="secondary" onClick={() => setDraft(blankRubric())}>
          Create a rubric
        </Button>
      ) : (
        <fieldset className="space-y-3 rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-semibold">New rubric</legend>
          <RubricFields value={draft} onChange={setDraft} />
          {create.isError && (
            <p role="alert" className="text-sm text-danger">
              {describeError(create.error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              loading={create.isPending}
              disabled={!rubricComplete(draft)}
              onClick={() => create.mutate()}
            >
              Save the rubric
            </Button>
            <Button variant="secondary" onClick={() => setDraft(null)}>
              Do not create it
            </Button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
