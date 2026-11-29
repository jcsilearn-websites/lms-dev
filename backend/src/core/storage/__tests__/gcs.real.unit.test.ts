import { describe, expect, it } from 'vitest';
import { createGcsLedger, type LedgerEntry } from '../../erasure-ledger';
import { newId } from '../../uuid';
import { createGcsStorage } from '../gcs';
import { createGcsApi } from '../gcs-api';
import { gcsHarness, storageContract } from './storage-contract';

// The same contract against a REAL bucket (docs/deploy-gcp.md, "Check the storage and the ledger on staging"). Skipped unless
// GCS_TEST_BUCKET names one. Use a THROWAWAY bucket without a retention policy: never the ledger bucket (a test entry could not
// be removed again). No database is needed.
//
//   GCS_TEST_BUCKET    the throwaway bucket
//   GCS_TEST_TOKEN     an access token (`gcloud auth print-access-token`); absent: the metadata server
//   GCS_TEST_SIGNER    the service account that signs the URLs (you need roles/iam.serviceAccountTokenCreator on it)
//   GCS_TEST_ORIGIN    optional: an origin; checks the bucket's CORS rule answers the browser's preflight

const bucket = process.env.GCS_TEST_BUCKET ?? '';
const options = {
  ...(process.env.GCS_TEST_TOKEN
    ? { token: async () => process.env.GCS_TEST_TOKEN as string }
    : {}),
  ...(process.env.GCS_TEST_SIGNER ? { signer: process.env.GCS_TEST_SIGNER } : {}),
};

describe.skipIf(!bucket)('a real Cloud Storage bucket', { timeout: 60_000 }, () => {
  const storage = createGcsStorage({ ...options, bucket, ttlSeconds: 120 });

  storageContract('gcs driver on a real bucket', () => gcsHarness(storage, fetch), 60_000);

  it('the erasure ledger appends objects and reads them back', async () => {
    const ledger = createGcsLedger({ ...options, bucket });
    const entry: LedgerEntry = {
      v: 1,
      requestId: newId(),
      userId: newId(),
      level: 'account',
      at: new Date().toISOString(),
    };
    await ledger.append(entry);
    await ledger.append(entry);
    expect((await ledger.readAll()).filter((e) => e.requestId === entry.requestId)).toEqual([
      entry,
    ]);
    // clean up (only possible because this bucket has no retention policy)
    const api = createGcsApi(options);
    for (const name of await api.list(bucket, 'erasures/')) {
      if (name.includes(entry.requestId)) await api.remove(bucket, name);
    }
  });

  it.skipIf(!process.env.GCS_TEST_ORIGIN)('the CORS rule lets a browser upload', async () => {
    const origin = process.env.GCS_TEST_ORIGIN as string;
    const t = await storage.createUploadTarget({
      key: `${newId()}/${newId()}`,
      contentType: 'application/pdf',
      maxBytes: 10,
    });
    const res = await fetch(t.url, {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'PUT',
        'access-control-request-headers': Object.keys(t.headers).join(','),
      },
    });
    expect(res.ok).toBe(true);
    expect(['*', origin]).toContain(res.headers.get('access-control-allow-origin'));
    expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain(
      'x-goog-content-length-range',
    );
  });
});
