import type { PromptRunDetail } from '@lms/backend/contracts';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RunPanel, STALLED_AFTER_MS } from '../src/features/ailab/RunPanel';

// A run is graded by the background worker. When nothing moves (the worker is down), the learner is told instead of watching forever.

const queued: PromptRunDetail = {
  id: '00000000-0000-7000-8000-000000000001',
  challengeId: '00000000-0000-7000-8000-000000000002',
  kind: 'transform',
  status: 'queued',
  passed: 0,
  total: 1,
  score: null,
  reference: false,
  estimatedTokens: 12,
  errorCode: null,
  createdAt: '2026-12-10T10:00:00Z',
  finishedAt: null,
  promptText: 'p',
  cases: [
    { index: 0, role: 'attack', visible: false, status: 'queued', passed: null, errorCode: null },
  ],
};

afterEach(() => vi.useRealTimers());

describe('a run that makes no progress', () => {
  it('says it is still waiting after a while, and not before', () => {
    vi.useFakeTimers();
    const view = render(<RunPanel run={queued} />);
    act(() => vi.advanceTimersByTime(STALLED_AFTER_MS - 1000));
    expect(screen.queryByText(/Still waiting for the grader/)).toBeNull();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText(/Still waiting for the grader/)).toBeTruthy();
    view.rerender(<RunPanel run={{ ...queued, status: 'done', score: 100, passed: 1 }} />);
    expect(screen.queryByText(/Still waiting for the grader/)).toBeNull();
  });
});
