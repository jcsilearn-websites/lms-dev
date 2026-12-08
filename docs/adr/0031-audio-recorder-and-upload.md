# ADR 0031: recording a spoken answer in the browser and uploading it

Status: accepted (IRC frontend). The server side (storage, checks, deadlines, deletion) is ADR 0029.

## Context

A learner answers a speaking question by recording in the exam page. The server accepts a recording only until the exam closes, or within two
minutes of the close for an upload that had begun before it. College networks drop. The login page's JavaScript budget is almost used up.

## Decision

- **`MediaRecorder`, no library.** The first container the browser supports, in this order: WebM / Opus, MP4 / AAC, Ogg / Opus. The server is
  told the container only (`audio/webm`, `audio/mp4`, `audio/ogg`) and decides from the bytes whether that is true. Speech at 48 kbit/s keeps ten
  minutes well under the 10 MB limit.
- **The microphone is allowed to our own origin only** (`Permissions-Policy: microphone=(self)`). A production storage origin is added to
  `media-src` so that playback works.
- **Plain words for each failure**: blocked, no microphone, microphone busy, browser cannot record. The server's limits (length, size, takes)
  are stated before the learner meets them.
- **Upload the moment recording stops**, not at hand-in. Leaving the question stops the recording and keeps it.
- **The upload lives outside the screens** (`exam/types/recordingUploads.ts`, a module-level store): changing question, handing in or opening
  the result page does not stop it.
- **One request key per take**, so every retry names the same recording; a newer take of a question replaces the older one in the store, and the
  older upload stops quietly.
- **Bounded retry**: up to 6 tries with exponential backoff and jitter for a lost connection, a 5xx, a 429 with `Retry-After` or bytes that have
  not arrived; then a button. Everything that gave up is tried again when the browser reports it is online. Other refusals are not retried and say
  why; "the exam closed" says the recording will not be marked.
- **The link to a stored recording is asked for only on a button press**, because every one is audited. Signed addresses are never logged.
- **Not persisted.** A take that has not reached the server is held in memory only.

## Consequences

- A reload or a closed tab during an upload loses the take. The browser's leave-page warning is shown while one is pending. Keeping the bytes
  (IndexedDB) would survive a reload at the price of a learner's voice left on a shared lab computer.
- Handing in does not wait for uploads; the confirmation dialog names the question still uploading and the result page says how each ended.
- Only Chromium has recorded in a real browser (with a fake microphone) in our tests. MP4 / AAC and Ogg are covered by the server parser's own
  tests, not by a real Safari or Firefox: **try both on real devices before a speaking exam is set for marks.**
- A replay limit and a transcript for listening prompts are not built: a question has no field for either, and a limit kept in the browser would
  not be a limit.
