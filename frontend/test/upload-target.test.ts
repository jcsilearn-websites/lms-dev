import { describe, expect, it, vi } from 'vitest';
import { ownOriginOnly } from '../src/shared/api/uploadTarget';

// A Cloud Storage upload URL is another origin: no cookies and no custom header, or the browser's CORS check fails.

const sent = (url: string) => {
  const xhr = { withCredentials: false, setRequestHeader: vi.fn() };
  ownOriginOnly(xhr as unknown as XMLHttpRequest, url);
  return { credentials: xhr.withCredentials, headers: xhr.setRequestHeader.mock.calls };
};

describe('ownOriginOnly', () => {
  it('our own storage routes get the cookie and the CSRF header', () => {
    expect(sent('/api/storage/upload/token')).toEqual({
      credentials: true,
      headers: [['x-requested-with', 'lms']],
    });
  });

  it('a signed URL on another origin gets neither', () => {
    expect(sent('https://storage.googleapis.com/bucket/a/b?X-Goog-Signature=0')).toEqual({
      credentials: false,
      headers: [],
    });
  });
});
