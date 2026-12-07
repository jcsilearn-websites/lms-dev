# ADR 0029: audio for listening and speaking questions

Status: accepted (step 15 part B).

## Context

Listening questions play a recording the instructor uploaded. Speaking questions take a recording of the learner's voice, which is personal
data. Scoring of speaking is by a person (against a rubric or with a mark); there is no speech recognition.

## Decision

- **Bytes in object storage only**, never in PostgreSQL, under the college's prefix (`<tenant id>/<recording id>`), through the existing
  `StorageProvider`: signed upload URLs of 5 minutes and listen URLs of 2 minutes (`ttlSeconds`, never longer than the driver's own).
- **The server decides what the bytes are** (`core/audio.ts`, a small parser for mp3, wav, ogg, webm and mp4/m4a, fragmented included): the
  declared type must match, a file with a picture track is refused, the length is limited (a prompt 15 min and 25 MB; an answer the
  question's own limit, at most 10 min, and 10 MB). No external tool: ffmpeg is not in production images.
- **A recording is a row of its own** (`speaking_recordings`), written only by definer functions. The request key makes the upload
  idempotent. An answer (`{r: id}`) is accepted by `attempt_save` only for a ready recording of that attempt and question.
- **Access** is decided by one function that also writes the audit row and returns the key: the learner themselves, the offering's
  instructors and assistants, an administrator holding `recording.review`.
- **Deletion is mark-then-sweep**: erasure, a refused check and abandonment only mark; the `recordings.sweep` job deletes the objects and
  then records it, so a crash repeats a delete instead of losing one. Erasure marks inside `privacy_erase_core`, so the college erasure,
  the account erasure and the re-apply from the ledger after a restore all cover audio.
- **Limits**: 20 upload requests a minute per session, 5 live recordings per question of an attempt, 60 per learner per hour (decided in the
  database, serialised per learner). Lock order: learner advisory lock, attempt row, recording row.
- Storage reads, inspections and deletes are retried twice with jitter when the storage is unwell; every call keeps its deadline.

## Consequences

- A confirmation is judged by when it arrived. One that arrives more than 2 minutes after the close leaves that question unanswered: the
  browser should upload as soon as recording stops, not at hand-in.
- **A recording in flight at the close counts** (step 15 C, migration 0090): an upload started before the exam closed (the deadline, or the
  hand-in when earlier) and confirmed within 2 minutes of that instant is named in the answer by the confirm itself, and waits for a grader.
- **No malware scanning** of audio (as of other uploads: CLAUDE.md TODO). The files are only played, never executed.
- On GCS, object versioning needs a lifecycle rule for noncurrent versions (docs/data-retention.md). The GCS driver is not verified
  against a real bucket.
- A parser of our own must keep up with what browsers record; a new container means a new branch and a test file.
