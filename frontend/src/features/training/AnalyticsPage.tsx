import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../shared/ui/button';
import { PageHeader } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { EmptyState, ErrorState, ListSkeleton } from '../../shared/ui/states';
import { CohortView } from '../trainer/BatchesPage';
import { analyticsCsv } from './export';
import { keys, programAnalytics, programs } from './training.api';

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function AnalyticsPage() {
  const list = useQuery({
    queryKey: ['training', 'programs', 'pick'],
    queryFn: ({ signal }) => programs(undefined, signal),
  });
  const [picked, setPicked] = useState('');
  const program = list.data?.items.find((p) => p.id === picked) ?? list.data?.items[0];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Program analytics"
        description="Across every batch of a program. Worked out in the background, never while you wait."
      />
      {list.isPending ? (
        <ListSkeleton rows={4} label="Loading programs" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : !program ? (
        <EmptyState title="No programs yet" />
      ) : (
        <>
          <Select label="Program" value={program.id} onChange={(e) => setPicked(e.target.value)}>
            {list.data.items.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </Select>
          <Numbers key={program.id} id={program.id} title={program.title} />
        </>
      )}
    </div>
  );
}

function Numbers({ id, title }: { id: string; title: string }) {
  const q = useQuery({
    queryKey: keys.analytics(id),
    queryFn: ({ signal }) => programAnalytics(id, signal),
  });
  if (q.isPending) return <ListSkeleton rows={5} label="Loading the numbers" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <div className="space-y-4">
      <Button
        variant="secondary"
        disabled={!q.data.summary}
        onClick={() => save('program-analytics.csv', analyticsCsv(title, q.data))}
      >
        Export (CSV)
      </Button>
      <CohortView data={q.data} />
    </div>
  );
}
