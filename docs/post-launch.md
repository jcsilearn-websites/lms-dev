# Deferred work, with estimates

Written at the end of the deployment task (2026-11-29). Estimates are developer days for someone who knows the code, tests included;
"verify" items need a real Google Cloud project. Section 1 is **not** post-launch: the name of this file notwithstanding, those must be
done before the first college.

## 1. Launch blockers

| Item                                                                                                                                                                                                                                                                                        | Why it blocks                                                                                                                                                       | Estimate             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| **`gcs` storage driver** (course files, hand-ins, images, data-export archives, ZIP). V4 signed URLs (HMAC key or IAM signBlob), object metadata on confirm, a CORS rule on the bucket, and `connect-src` / `img-src` / downloads checked against the CSP (signed URLs are another origin). | `STORAGE_DRIVER=local` is refused in production and `gcs` answers 503: no file can be uploaded or downloaded. Not part of the deployment task's list, so not built. | 2 days + 0.5 verify  |
| **`gcs` erasure ledger** (one create-only object per entry; `privacy:reapply-erasures` lists and reads them with the reader identity).                                                                                                                                                      | Erasures execute but their ledger entry is retried for ever, and **a restore would bring erased people back**.                                                      | 0.5 day + 0.5 verify |
| **First staging deployment** following [deploy-gcp.md](deploy-gcp.md); correct what is wrong.                                                                                                                                                                                               | Nothing was applied to a real project.                                                                                                                              | 1 to 2 days          |
| **Malware scanning of uploads**, assignment files first.                                                                                                                                                                                                                                    | A hostile file reaches an instructor.                                                                                                                               | 3 to 5 days          |
| **`TRUST_PROXY_HOPS` verified** on the deployment (deploy-gcp.md, section 11).                                                                                                                                                                                                              | Limits bypassed, or everyone limited together.                                                                                                                      | 0.5 day              |
| **Restore drill on Cloud SQL** with the ledger re-applied (section 14).                                                                                                                                                                                                                     | Unproven recovery.                                                                                                                                                  | 0.5 day              |
| **Legal answers** ([legal-questions.md](legal-questions.md)).                                                                                                                                                                                                                               | Privacy notice, consent, under-18 learners, ledger retention.                                                                                                       | client / counsel     |

## 2. Soon after (or before a large college)

| Item                                                                                                                                                                                                                                                               | Estimate     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| Full-scale load test on staging; confirm instances, pool, database size, SLOs ([load-testing.md](load-testing.md))                                                                                                                                                 | 3 to 5 days  |
| Monitoring: alerts of [slo.md](slo.md), uptime checks, error-log alerts, job dead-letter alert                                                                                                                                                                     | 1 day        |
| Managed Prometheus scraping `/metrics` (API and worker port; a sidecar on Cloud Run) and traces to Cloud Trace (`OTEL_EXPORTER_OTLP_ENDPOINT`)                                                                                                                     | 1.5 days     |
| Scheduled nightly logical backup (`db:backup`) into the backups bucket: an image with the PostgreSQL 17 client tools, a Cloud Run job, Cloud Scheduler. Until then Cloud SQL's backups and point-in-time recovery are the only copies, **inside the same project** | 1 day        |
| A copy of backups in a second project or region (project loss)                                                                                                                                                                                                     | 0.5 day      |
| Cloud Armor in front of the load balancer (basic rules, request-size and rate ceilings)                                                                                                                                                                            | 1 day        |
| Pin base images by digest; scan images in CI; osv-scanner                                                                                                                                                                                                          | 0.5 day      |
| Pre-deploy on-demand database backup in the pipeline                                                                                                                                                                                                               | 0.5 day      |
| Amazon SES or Zoho ZeptoMail bounce webhook adapter, if the client picks one                                                                                                                                                                                       | 0.5 to 1 day |

## 3. Video (limits of the Google adapter)

| Item                                                                                                                                                                   | Estimate |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **MKV and WebM** are accepted at upload and then refused with a reason on `gcp` (the header reader knows MP4 / MOV only)                                               | 1 day    |
| Progress while transcoding shows 0 % until done (the Transcoder API gives no percentage; estimate from duration)                                                       | 0.5 day  |
| A revoked session can keep **playing** until the signed cookie ends (`VIDEO_PLAYBACK_TTL_SECONDS`, 2 h; locally 60 s). Shorten the cookie and have the player renew it | 1.5 days |
| Thumbnails (the local provider makes five; `gcp` makes the poster only; no screen shows them today)                                                                    | 0.5 day  |
| A cancelled or deleted video does not cancel its running Transcoder job (it finishes and its output is removed by the purge)                                           | 0.5 day  |
| A replaced or removed caption can be served from the CDN for up to an hour                                                                                             | 0.5 day  |
| A signed upload straight from the browser to Cloud Storage (today chunks pass through the API; fine at this scale)                                                     | 2 days   |
| Compare Cloud CDN's India price with a video service (the `bunny` stub)                                                                                                | decision |

## 4. Already known before this task

Per [system-design-review.md](system-design-review.md) and `CLAUDE.md` "TODO / known gaps".

| Item                                                                              | Estimate         |
| --------------------------------------------------------------------------------- | ---------------- |
| Lower limits and a concurrency cap for exports and ZIP                            | 1 day            |
| Per-college fairness ceiling                                                      | 2 to 3 days      |
| `lock_timeout` for ordinary requests                                              | 1 to 2 days      |
| Retention for audit log, integrity events, activity and watch days (with counsel) | 1 to 2 days      |
| Lab edge cases of sign-in limits (dead cookies, invite acceptance)                | 1 day            |
| Idempotent module / item / question / rubric creation                             | 2 days           |
| Cursor for the two erasure lists                                                  | 0.5 day          |
| Trace context into jobs; alert on the 429 counter                                 | 1 day            |
| Stored per-learner gradebook results (class targets 300 / 800 ms)                 | 3 to 5 days      |
| Incremental rollup refresh optimisation                                           | 1 to 2 days      |
| Usage-correction endpoint; Lighthouse for the platform usage page                 | 1 day            |
| New-login alerts, per-learner quiet hours, push / SMS                             | 2 to 5 days each |
| Redis / Memorystore limiter, only if measured as needed                           | 2 days           |
| Per-membership capability flags (faculty creating courses)                        | 1 to 2 days      |
