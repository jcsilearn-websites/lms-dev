import type { BulkImportDto } from '@lms/backend/contracts';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { Card, PageHeader } from '../../shared/ui/layout';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { usePermissions } from '../auth/useMe';
import {
  bulkDecide,
  bulkErrors,
  bulkErrorsFile,
  bulkGet,
  bulkTemplate,
  bulkUpload,
  trainerKeys,
} from './trainer.api';

// The large question import: check first, write only on confirm. The import's id is in the address, so a reload (or coming back
// tomorrow) shows the same import where it stands.

export const IMPORT_MAX_MB = 5;
export const IMPORT_MAX_ROWS = 5000;
export const IMPORT_MAX_CELL = 500;
export const IMPORT_UPLOADS_PER_MINUTE = 10;
const NOT_IN_FILES = [
  ['essay', 'essay'],
  ['writing', 'writing'],
  ['listening', 'listening'],
  ['speaking', 'speaking'],
] as const;

export function ImportPage() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [, , courseId = '', importId] = path.split('/').filter(Boolean);
  return (
    <div className="space-y-4">
      <Link
        to={`/courses/${courseId}/questions` as '/'}
        className="text-sm font-semibold text-primary underline"
      >
        Back to the question bank
      </Link>
      <PageHeader
        title="Import many questions"
        description="From a CSV or Excel file. The file is checked first: nothing is added to the bank until you confirm, and then it is every row or none."
      />
      {importId ? (
        <Progress courseId={courseId} importId={importId} />
      ) : (
        <Upload courseId={courseId} />
      )}
    </div>
  );
}

function Upload({ courseId }: { courseId: string }) {
  const navigate = useNavigate();
  const { has } = usePermissions();
  // one key per chosen file: sending the same file again after a dropped connection is the same import
  const [chosen, setChosen] = useState<{ file: File; key: string } | null>(null);
  const tooBig = chosen !== null && chosen.file.size > IMPORT_MAX_MB * 1024 * 1024;
  const template = useMutation({
    mutationFn: (format: 'csv' | 'xlsx') => bulkTemplate(courseId, format),
    onError: (err) => toast.error(describeError(err)),
  });
  const upload = useMutation({
    mutationFn: (c: { file: File; key: string }) => bulkUpload(courseId, c.file, c.key),
    onSuccess: (imp) => void navigate({ to: `/trainer/import/${courseId}/${imp.id}` as '/' }),
  });
  return (
    <>
      <Card title="1. Start from the template">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>
            At most {IMPORT_MAX_ROWS.toLocaleString('en-GB')} questions and {IMPORT_MAX_MB} MB in
            one file; split a larger one.
          </li>
          <li>At most {IMPORT_MAX_CELL} characters in a cell.</li>
          <li>At most {IMPORT_UPLOADS_PER_MINUTE} uploads a minute.</li>
          <li>
            {has('skill.manage')
              ? 'The skills column tags each question with skills of your college, by name.'
              : 'Leave the skills column empty: only someone who manages skills may tag questions, and a row that names one is refused.'}
          </li>
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => template.mutate('csv')}>
            Download CSV template
          </Button>
          <Button variant="secondary" onClick={() => template.mutate('xlsx')}>
            Download Excel template
          </Button>
        </div>
      </Card>
      <Card title="What a file can hold">
        <p className="text-sm">
          Single choice, multiple choice, true / false, numeric, short answer, fill in the blanks,
          ordering and matching questions.
        </p>
        <p className="mt-2 text-sm">Create these one by one in the question bank:</p>
        <ul className="mt-1 flex flex-wrap gap-x-4 text-sm">
          {NOT_IN_FILES.map(([type, name]) => (
            <li key={type}>
              <a
                href={`/courses/${courseId}/questions?new=${type}`}
                className="inline-flex min-h-11 items-center font-semibold text-primary underline sm:min-h-9"
              >
                New {name} question
              </a>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="2. Upload your file">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (chosen && !tooBig) upload.mutate(chosen);
          }}
        >
          <label className="block space-y-1 text-sm font-medium">
            Question file (.csv or .xlsx)
            <input
              type="file"
              accept=".csv,.xlsx"
              className="block min-h-11 w-full text-sm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                setChosen(file ? { file, key: crypto.randomUUID() } : null);
                upload.reset();
              }}
            />
          </label>
          {tooBig && (
            <p role="alert" className="text-sm text-danger">
              This file is larger than {IMPORT_MAX_MB} MB. Split it and upload the parts one by one.
            </p>
          )}
          {upload.isError && (
            <p role="alert" className="text-sm text-danger">
              {describeError(upload.error)}
            </p>
          )}
          <Button type="submit" disabled={!chosen || tooBig} loading={upload.isPending}>
            Check the file
          </Button>
        </form>
      </Card>
    </>
  );
}

const busy = (status: BulkImportDto['status']) =>
  status === 'validating' || status === 'committing';

function Progress({ courseId, importId }: { courseId: string; importId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: trainerKeys.bulk(courseId, importId),
    queryFn: ({ signal }) => bulkGet(courseId, importId, signal),
    refetchInterval: (query) => (query.state.data && busy(query.state.data.status) ? 2000 : false),
  });
  const decide = useMutation({
    mutationFn: (what: 'confirm' | 'cancel') => bulkDecide(courseId, importId, what),
    onSuccess: (imp) => qc.setQueryData(trainerKeys.bulk(courseId, importId), imp),
    onError: (err) => toast.error(describeError(err)),
  });
  if (q.isPending) return <ListSkeleton rows={3} label="Loading the import" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const imp = q.data;
  const total = imp.totalRows;
  const another = (
    <Link
      to={`/trainer/import/${courseId}` as '/'}
      className="text-sm font-semibold text-primary underline"
    >
      Upload another file
    </Link>
  );
  return (
    <Card title={imp.fileName}>
      <div className="space-y-3 text-sm">
        <p role="status" className="font-medium">
          {imp.status === 'validating' &&
            (total === null
              ? 'Reading the file…'
              : `Checking: ${imp.processedRows} of ${total} rows`)}
          {imp.status === 'validated' &&
            (imp.invalidRows > 0
              ? `${imp.invalidRows} of ${total} rows have a problem. Nothing was added: correct the file and upload it again.`
              : `All ${total} rows are good. Nothing has been added yet.`)}
          {imp.status === 'committing' && 'Adding the questions…'}
          {imp.status === 'applied' &&
            `Done: ${imp.createdCount} questions are in the bank of this course.`}
          {imp.status === 'cancelled' && 'This import was cancelled. Nothing was added.'}
          {imp.status === 'failed' && (imp.failure ?? 'The import failed. Nothing was added.')}
        </p>
        {busy(imp.status) && (
          <>
            <progress
              className="block w-full"
              aria-label="Import progress"
              {...(imp.status === 'validating' && total
                ? { max: total, value: imp.processedRows }
                : {})}
            />
            <p className="text-muted-foreground">You may leave this page and come back to it.</p>
          </>
        )}
        {imp.duplicateOf && imp.status === 'validated' && (
          <p role="alert" className="text-danger">
            Exactly these questions were already imported into this course, so they cannot be added
            again.
          </p>
        )}
        {imp.status === 'validated' && imp.invalidRows > 0 && (
          <Problems courseId={courseId} importId={importId} />
        )}
        <div className="flex flex-wrap items-center gap-3">
          {imp.status === 'validated' && imp.invalidRows === 0 && !imp.duplicateOf && (
            <Button loading={decide.isPending} onClick={() => decide.mutate('confirm')}>
              Add {total} questions
            </Button>
          )}
          {(imp.status === 'validated' || imp.status === 'validating') && (
            <Button
              variant="secondary"
              disabled={decide.isPending}
              onClick={() => decide.mutate('cancel')}
            >
              Cancel this import
            </Button>
          )}
          {!busy(imp.status) && another}
        </div>
      </div>
    </Card>
  );
}

function Problems({ courseId, importId }: { courseId: string; importId: string }) {
  const list = useInfiniteQuery({
    queryKey: trainerKeys.bulkErrors(courseId, importId),
    queryFn: ({ pageParam, signal }) => bulkErrors(courseId, importId, pageParam, signal),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextAfter ?? undefined,
  });
  const file = useMutation({
    mutationFn: () => bulkErrorsFile(courseId, importId),
    onError: (err) => toast.error(describeError(err)),
  });
  if (list.isPending) return <ListSkeleton rows={3} label="Loading the problems" />;
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  return (
    <div className="space-y-2">
      <table className="w-full table-fixed text-left">
        <caption className="sr-only">Problems found, row by row</caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="w-16 py-2 pr-2">
              Row
            </th>
            <th scope="col" className="py-2">
              Problem
            </th>
          </tr>
        </thead>
        <tbody>
          {list.data.pages
            .flatMap((p) => p.items)
            .map((row) => (
              <tr key={row.rowNo} className="border-b border-border align-top">
                <th scope="row" className="py-2 pr-2 font-medium tabular-nums">
                  {row.rowNo}
                </th>
                <td className="break-words py-2">
                  {row.errors.map((e) => (
                    <p key={`${e.column}-${e.message}`}>
                      <span className="font-medium">{e.column}</span>: {e.message}
                    </p>
                  ))}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-2">
        {list.hasNextPage && (
          <Button
            variant="secondary"
            loading={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            Load more
          </Button>
        )}
        <Button variant="secondary" loading={file.isPending} onClick={() => file.mutate()}>
          Download all problems (CSV)
        </Button>
      </div>
    </div>
  );
}
