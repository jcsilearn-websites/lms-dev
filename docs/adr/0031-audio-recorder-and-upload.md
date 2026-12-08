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
- **A copy stays on the device until the server has the take** (`takeStore.ts`, IndexedDB database `lms-takes`, one entry per attempt and question,
  under the signed-in learner's id, bytes as an `ArrayBuffer`). Opening the exam page again sends it under the same request key. It is deleted when
  it is saved or refused for good, at hand-in or close, at sign-out or a 401, when somebody else opens an exam in that browser, and after the close
  plus two minutes (swept at start-up). Retention: `docs/data-retention.md`.
- **Handing in waits** while a take has not arrived, for up to two minutes, with "Your recording is still uploading, please stay on this page". If
  it does not arrive, nothing is handed in until the learner chooses ("Try again", "Hand in without it", "Keep working"). When the time itself runs
  out the answers are handed in at once and the page stays until the upload ends, because the server still counts it.
- **The leave-page warning appears only while an upload is running.** A take that gave up is kept on the device, so leaving does not lose it.

## Listening prompts: replay limit and transcript

Both are settings of the question version (`maxPlays` 1 to 10, `transcript`, `showTranscript`). The count lives on the attempt's question row and
only `lms.attempt_audio_play` raises it, with the limit as a condition of the UPDATE, so two requests cannot share the last play. The ordinary file
link is refused for a limited prompt while an attempt of that learner that limits it is open. A hidden transcript is not sent while the learner
answers; it is part of the answer key.

**What the limit is not:** it counts requests for the audio. During a permitted play the browser holds the file and a short-lived address, so
someone who knows the browser's tools can save it and hear it again. A play whose response is lost on the way is still counted. Leaving the
question while it plays uses up the play.

## Consequences

- A learner's voice can sit in the browser of a shared computer until one of the deletions above runs. A browser that is closed and never opened
  again keeps it: nothing can run there.
- A session that expires in the middle of an exam answers 401, which deletes the kept take like a sign-out.
- A reload after the exam has closed does not resume an upload.
- Recording is tested in Chromium and Firefox with their fake microphones (both produce WebM / Opus, accepted by the server). **WebKit's test build
  has no `MediaRecorder`, on Windows and on CI's Linux** (run 48165235694 printed "nothing (no MediaRecorder)"): there the page says it cannot
  record, and only the listening limit and the deletion at sign-out run. No real Safari has been tried: its fragmented MP4 is covered by a server
  test with a file made by ffmpeg. **Try a real iPhone and Mac before a speaking exam is set for marks.**
