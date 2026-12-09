# Data retention and erasure (step 14b)

What the platform keeps about a person, for how long, and what an erasure does. The wording of the erasure screens, of the
e-mails and of the preview is taken from this page; if one changes, change both.

**For the client's counsel (flagged, not decided):** the lines marked **COUNSEL** below are legal questions, not engineering ones.
The platform implements the rule written here; a different rule is a change to the retention functions, not a configuration.

## Two levels

| Level               | Who asks                                                                                                 | Who decides                                                           | What it touches                                                                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **College** (built) | the member, with their password again                                                                    | another institution admin                                             | the member's identity and personal data IN THAT COLLEGE. The global account and every other college are untouched.                                                                                     |
| **Account** (built) | the member of exactly ONE college (combined), or a platform admin for a person with no active membership | the college's administrator (combined), or a DIFFERENT platform admin | the global account (name, address, credentials, every session) and, through it, the name shown in every college the person belonged to. Allowed only when no membership that is not `removed` is left. |

## The request

1. The member sees a preview (counts only: how much is removed, how much is kept) and asks, entering the password again. A wrong
   password is counted like a failed sign-in.
2. Another institution admin approves or rejects. Nobody approves their own request. If nobody decides within **30 days** the request
   ends and the member is told, in the bell and by e-mail.
3. After the approval there are **7 days of grace**. The member or an administrator can cancel until the grace period ends.
4. After that the worker carries it out, in one transaction, and writes an entry (ids only) into the erasure ledger.
5. The last active institution admin of a college cannot be erased: refused when asking, when approving and when executing.

## The account level

An account can be erased only when the person has **no membership that is not removed** anywhere (active, pending and suspended all count): a
college's own member is erased by that college first.

- **Combined** (a member of exactly one college): "Erase my whole account" asks for the password again and files the college request of the section
  above plus an account request that **waits for it**. The college's administrator approves (7 days of grace, cancel until then, 30 days to decide);
  when the college erasure is done the account erasure follows at the next scan. If the college request is cancelled, rejected or expires, the account
  request ends with it. A member of two or more colleges is told to ask each college; once they belong to none, a platform administrator takes over.
- **Platform path** (a person who cannot sign in): one platform administrator files the request by address, a **different** platform administrator
  approves (nobody approves what they filed), **7 days of grace** (either can cancel), an undecided request ends after **30 days**. The account of a
  platform administrator is never erased this way.
- The last administrator of a college is protected as before (the college rule applies to the combined request).

## What an account erasure does

One transaction, locks taken in a fixed order (memberships, credentials, the user row), the audit rows written by the same statement.

| Data                                                 | Treatment                                                                                                                                                                                                                                                              |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every college where the person had a membership      | the same as the college erasure for each one that was not erased yet (its own random pseudonym, so two colleges cannot be linked), through an internal request of that college                                                                                         |
| The global account row                               | display name replaced by "Former user 3F9A21C4", address replaced by `erased-<id>@erased.invalid` (cannot receive mail; the real address is free for a NEW, unrelated account), `erased_at` set. The row itself stays: the colleges' academic records point at its id. |
| Credentials                                          | deleted: nobody can sign in. The database refuses to create a membership, a session or a token for an erased account (also for a request that was in flight at that moment).                                                                                           |
| Sessions, reset and invite tokens                    | every session of every college and of the admin host revoked, the address and agent they recorded wiped; every token deleted                                                                                                                                           |
| Suppressed address                                   | the plain address is replaced by an unmatchable placeholder; **only the keyed hash stays**                                                                                                                                                                             |
| Platform audit trail                                 | kept; the addresses are removed from the rows about the person (`ip`, `email`, `toEmail`, `address`, `recipient`) and the address they acted from is removed from the rows they made                                                                                   |
| Colleges' audit trails, mail, imports, profile, bell | as in the college erasure, for every college                                                                                                                                                                                                                           |

**It never touches a college's academic record**: enrolments, progress, attempts, submissions, grades and the frozen gradebooks are byte for byte as
before (a test compares them); a college sees the person only under its own pseudonym.

## Two-step sign-in data (step 14c)

| Table                      | Holds                                                                                               | Kept                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `user_mfa`                 | the authenticator secret, encrypted (`MFA_ENCRYPTION_KEYS`); failure counters                       | as long as the person has the factor; **deleted by an account erasure**                |
| `user_mfa_recovery_codes`  | keyed hashes of the recovery codes, when each was used                                              | with the factor                                                                        |
| `auth_mfa_challenges`      | sign-in attempts in progress: a token hash, the client's address and user agent, the pending secret | minutes; purged one day after expiry (`auth.purge_tokens`); deleted by account erasure |
| `sessions.mfa_verified_at` | when a session passed the second factor                                                             | with the session                                                                       |
| `mfa_reset_requests`       | who asked to reset whose second factor, who decided, when, and why it ended (ids and times only)    | kept as the record, beside the audit log; no automatic purge                           |

A college-level erasure does not touch the first three: they belong to the global account. An account erasure leaves the reset requests (they
hold ids, shown under the pseudonym); a pending reset of an erased account ends by itself (there is no factor left). No export holds a secret or a code. Backups keep them until the
backup expires; without the keys they cannot be read.

## What stays after an account erasure, and for how long

| Data                                                  | Kept                                                                                                            | Why                                                                                                                                                                                                                                                 |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The user row (pseudonym, no address, `erased_at`)     | indefinitely                                                                                                    | the colleges' academic records and audit rows reference it by id (`ON DELETE RESTRICT`: history never cascades). It holds nothing that identifies the person.                                                                                       |
| Each college's academic record and frozen gradebooks  | as the college keeps them (**COUNSEL**: the period, and the name and register number inside a frozen gradebook) | unchanged by an account erasure: see "What is kept" above.                                                                                                                                                                                          |
| The keyed hash of an address that bounced             | indefinitely                                                                                                    | so that the address is never mailed again if a new account is created with it. It cannot be reversed. It stays matchable only while its key (`SUPPRESSION_HASH_KEYS`) is kept: **losing the key makes it unmatchable (docs/production-config.md)**. |
| Audit trails (college and platform)                   | as long as they are kept; never deleted                                                                         | accountability. Addresses are removed (above).                                                                                                                                                                                                      |
| The erasure ledger entry (request, user, level, time) | indefinitely                                                                                                    | ids only; repeats the erasure after a restore of an older backup (`pnpm privacy:reapply-erasures`, college entries first, then the account).                                                                                                        |
| Backups                                               | point-in-time recovery 7 days, logical dumps 30 days                                                            | as above; a restore is followed by the ledger.                                                                                                                                                                                                      |
| E-mails already delivered                             | not under the platform's control                                                                                | as above.                                                                                                                                                                                                                                           |

Signing up again with the same address creates a **new** account: nothing of the erased one is attached to it, and the colleges' records stay under the
old pseudonym.

## What an erasure inside a college does

| Data                                                                | Treatment                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Display name                                                        | replaced everywhere in the college by a random pseudonym ("Former member 3F9A21C4"); the member's address is shown empty                                                                                                                                                                                                           |
| Membership                                                          | becomes `removed`; the member can no longer sign in to this college; nothing is ever sent to them again                                                                                                                                                                                                                            |
| Sessions in this college                                            | all revoked in the same transaction; the address and agent they recorded are wiped                                                                                                                                                                                                                                                 |
| Invite and reset tokens of the membership                           | deleted                                                                                                                                                                                                                                                                                                                            |
| Profile: phone, designation, register number, employee id           | removed                                                                                                                                                                                                                                                                                                                            |
| Notifications, notification preferences, activity log (days active) | deleted                                                                                                                                                                                                                                                                                                                            |
| Queued e-mail                                                       | skipped, never sent                                                                                                                                                                                                                                                                                                                |
| E-mail rows (outbox) of the member                                  | address and parameters blanked (the row stays as a count)                                                                                                                                                                                                                                                                          |
| Provider events of those e-mails                                    | address removed                                                                                                                                                                                                                                                                                                                    |
| Staged import rows that carry the address                           | scrubbed (they are in any case deleted 7 days after the import ends)                                                                                                                                                                                                                                                               |
| Data export archives of the member                                  | expired; the files are deleted by the purge job                                                                                                                                                                                                                                                                                    |
| Recorded spoken answers (audio)                                     | marked in the same transaction; the objects are deleted from storage by the sweeper, at the earliest 15 minutes after the recording was started (its upload URL is dead by then). The mark of the answer stays with the academic record                                                                                            |
| Audit trail                                                         | **kept**; only addresses are removed from the rows about the member (`ip`, `email`, `toEmail`, `address`, `recipient`, and the phone, designation, register number and employee id inside the `before` / `after` of their profile rows); nothing is deleted or rewritten otherwise                                                 |
| Suppressed address (an address that bounced)                        | the **keyed hash** (HMAC-SHA256 with a key of the deployment) is stored beside it. The plain address stays while the global account exists (the address is still in use: it can be invited from another college and must stay suppressed); account-level erasure replaces it by an unmatchable placeholder, leaving only the hash. |

## What is kept, and for how long

| Data                                                                                         | Kept                                                                             | Why                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Academic record**: enrolments, hand-ins, quiz attempts, grades, progress                   | as long as the college keeps its academic records (the college's own rule)       | it is the college's record of what a student did; shown under the pseudonym. **COUNSEL:** the period.                                                                                                                                                                                                                                                                         |
| **Approved gradebooks** (frozen versions and their lines)                                    | as long as the academic record                                                   | frozen on purpose and immutable (append-only for everyone). **Each line keeps the name and register number it recorded when it was approved.** The list of what an approval froze is the college's academic record. **COUNSEL:** whether a name and register number in a frozen gradebook may stay, for how long, and whether the college wants them replaced after a period. |
| **Audit trail**                                                                              | as long as the college keeps its audit log; never deleted                        | accountability: who did what, when. Addresses are removed (above).                                                                                                                                                                                                                                                                                                            |
| **Backups**                                                                                  | Cloud SQL point-in-time recovery **7 days**; logical dumps **30 days**           | a backup is a copy of the database as it was. **After any restore the erasure ledger is applied again** (`pnpm privacy:reapply-erasures`), so an erased person is erased again.                                                                                                                                                                                               |
| **The erasure ledger**                                                                       | indefinitely (ids only: request, membership, user, college, level, time)         | the proof that an erasure happened and the means to repeat it after a restore. It holds no name and no address.                                                                                                                                                                                                                                                               |
| **E-mails already delivered**                                                                | not under the platform's control                                                 | they are in the inboxes they reached and at the e-mail provider (see the provider's own retention).                                                                                                                                                                                                                                                                           |
| **Data export archives** (a member's own download)                                           | **7 days** after they are prepared, then deleted                                 | convenience for the member only.                                                                                                                                                                                                                                                                                                                                              |
| **Deleted files in Cloud Storage** (course files, hand-ins, export archives)                 | **30 days** more as non-current versions, then deleted by the bucket's own rule  | protection against a mistaken delete; the application cannot serve them. **COUNSEL:** the period.                                                                                                                                                                                                                                                                             |
| **Sessions, tokens, rate-limit counters, finished jobs, staged imports, read notifications** | the retention of each purge job (`PURGE_RETENTION_DAYS` 30, imports 7 days, ...) | operational data, deleted in batches.                                                                                                                                                                                                                                                                                                                                         |

## What the platform will not do

- It does not rewrite the audit trail or the frozen gradebooks to remove a name; that is a decision of the college and its counsel.
- It does not erase another college's data about the same person, and a college cannot change what another college sees.
- It does not reach into backups; the ledger repeats the erasure after a restore instead.
- It does not claim that an e-mail that was already delivered can be recalled.

## Training programs, skills and certificates (step 15, ADR 0028)

| Data                                                      | Holds                                                                                                                           | Kept                                                                                                                                | At erasure of the person                                                                                                                                                                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `batch_learners` (program enrolment)                      | which batch of which program the person is in, since when                                                                       | as the academic record, never deleted (`ON DELETE RESTRICT`)                                                                        | unchanged; the person is shown by the pseudonym everywhere (`lms.member_identity`)                                                                                                                                            |
| `learner_skill_scores`, `program_evaluations`             | exact earned / possible points per skill; the append-only evaluation snapshots with a reason per rule                           | as the academic record                                                                                                              | unchanged (no name inside); they are derived only from RELEASED results                                                                                                                                                       |
| **`certificates`**                                        | program, level, a public number, the signature, who issued / revoked and when, the REASON of a revocation, the state of the PDF | **the record is kept indefinitely** (immutable, never deleted): it is the college's statement that the person completed the program | unchanged. The signature never contained the name; the verification page shows the pseudonym ("Former member 3F9A21C4") and still says valid or revoked, so a third party can still check.                                    |
| The certificate PDF object (holder's name printed on it)  | the rendered file                                                                                                               | until the person is erased, or the certificate is revoked                                                                           | **deleted** (a trigger on the override and on the account erasure schedules it; the `certificates.purge_pdfs` job deletes the object, then clears the key). Nothing is made again for an erased person.                       |
| **`learner_interventions`** (staff notes about a learner) | what staff did about a learner who was behind: kind, free text, follow-up date, author                                          | while the program is kept; the app can only add notes, never edit or delete them                                                    | **the text is replaced** by "Removed when the person was erased" and the follow-up date cleared; the row (kind, date, author) stays as the fact that a contact was made. Notes the person WROTE stay (they are about others). |

What the person's own data export holds from this area: their program enrolments (`training-enrolments.csv`) and their issued or revoked
certificates (`certificates.csv`: number, program, level, status, dates). It does NOT hold staff notes about them, evaluation snapshots, a
revocation reason, the signature, a certificate still waiting for the platform's approval, or anything about other people.

A **revocation** is also written to the ledger outside the database (certificate id, college id, instant; never the reason or a name), so that
a restore of an older backup cannot make a revoked certificate valid again. It is kept as long as the ledger is.

**Decisions for counsel** (`docs/legal-questions.md`, question 11): that a certificate record outlives the person's erasure (with the pseudonym),
and that the verification page shows only name, program, level, college and dates to anyone who holds the number.

## Recorded spoken answers (step 15 B, ADR 0029)

A recording of a learner's voice is personal data. The bytes are in object storage only; `speaking_recordings` holds ids, type, length and a checksum.

| When                                                                | What happens                                                                                                                                                      |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An upload is never finished, or is refused by the server's checks   | deleted by the sweeper (an unfinished one after 1 day)                                                                                                            |
| A finished recording that no answer names, once the attempt is over | deleted by the sweeper after 1 day                                                                                                                                |
| The recording that IS the answer                                    | kept as long as the college keeps the academic record. **COUNSEL:** whether audio of a person may be kept as long as a mark, or needs a shorter period of its own |
| The person is erased from the college, or their account is erased   | deleted (above); a restore of an older backup is followed by the ledger, which marks it again                                                                     |
| The person asks for their data                                      | the audio files are in the archive (`recordings/`, listed in `recordings.csv`)                                                                                    |

Who can hear one: the learner, the instructors and assistants of the offering, an institution administrator (`recording.review`). Every link
handed out is audited (`recording.fetch`) and lives 2 minutes. A bucket with object versioning keeps old versions for its own retention
window: set a lifecycle rule that deletes noncurrent versions, or an erased recording survives there.

**A copy on the learner's own device** (step 15 E). Until the server has a take, the exam page keeps it in that browser (IndexedDB `lms-takes`),
with the learner's user id, so that a reload does not lose it. It is deleted: when the server has it or refuses it for good; when the attempt is
handed in or closed; at sign-out and on any 401 (which is also what happens after an account or college erasure, whose sessions are revoked);
when another person opens an exam in that browser; and after the exam's close plus two minutes, the next time the application starts there. A
browser that is never opened again keeps it: nothing can run there. The speaking question tells the learner this. **COUNSEL:** include this
device copy in the privacy notice.

## Bulk question imports

Question files hold course material, not learner data. The uploaded file is deleted as soon as it has been checked (at the latest by the purge). An import nobody confirms is cancelled after 7 days; the staged rows go 7 days after an
import ended. The import record (who, when, file name, counts) and its audit entries stay. The file name is what the uploader chose.

## XP, streaks, badges, leaderboards and placement profiles (step 15 C, ADR 0030)

All of it is personal data. None of it is part of the academic record, so erasure **deletes** it.

| Data                                      | Holds                                                 | Kept                                                                      | In the person's export           | At erasure of the person               |
| ----------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------- | -------------------------------------- |
| `xp_events`                               | completions waiting to be awarded                     | until awarded or dropped (minutes; longer while a result is not released) | no (not yet an award)            | deleted                                |
| `xp_ledger`                               | one row per award: kind, points, instant, college day | while the membership exists; append-only                                  | `xp.csv` (the first 20,000 rows) | deleted                                |
| `learner_rewards`, `learner_badges`       | totals, streak, badges                                | with the ledger                                                           | `streaks.csv`, `badges.csv`      | deleted                                |
| `leaderboard_rows`                        | rank and XP on a batch or program board               | rebuilt by the worker                                                     | `leaderboards.csv`               | deleted from every board at once       |
| `leaderboard_prefs`                       | whether the person shows their name (default: no)     | while the membership exists                                               | `account.json`                   | deleted                                |
| `diagnostic_scores`                       | skill scores of a placement test                      | while the program names that test                                         | `placement-profile.csv`          | deleted, never recomputed for them     |
| `program_stats` and its item / skill rows | counts and sums; the membership ids counted           | rebuilt by the worker                                                     | no                               | the next rebuild leaves the person out |
- Both erasure levels and the re-apply from the erasure ledger after a restore go through the same function (`privacy_erase_core`), which takes the
  award run's lock first, so nothing is written back. The ledger of erasures needs no new field.
- A board never shows a name unless its owner chose that, to staff either.
- Program numbers are withheld below 5 learners.
- **COUNSEL:** whether ranking learners, even anonymously and with opt-in names, needs to be said in the privacy notice, and what applies to learners under 18.

## AI Skills Lab (step 16, part 1)

What a learner types into the lab (a question to the document assistant, a sampling prompt) is personal data: it can contain anything. It also goes to a third-party model provider when `AILAB_LLM_PROVIDER=gemini`; the college must say so in its privacy notice.

| Table                               | What it holds                                                        | How long                     | In the data export                             | On erasure                                     |
| ----------------------------------- | -------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------- | ---------------------------------------------- |
| `ailab_interactions`                | the question or prompt and the answer shown                          | 30 days (`ailab.purge`)      | `ai-lab-questions.csv` (first 5,000)           | deleted                                        |
| `ailab_llm_cache`                   | the answer text, keyed by a hash; `created_by` = who first asked     | `AILAB_CACHE_TTL_HOURS` (24) | no (a copy of an answer, not the person's own) | entries the person created are deleted         |
| `ailab_llm_calls`                   | feature, status, token counts, latency. **No text.**                 | 30 days                      | `ai-lab-calls.csv`                             | deleted                                        |
| `ailab_rag_runs`                    | the three settings and the score; details only for visible questions | while the membership exists  | `ai-lab-retrieval-runs.csv`                    | deleted                                        |
| `ailab_budget_days`, `_tenant_days` | counts of calls per day                                              | 35 days                      | no                                             | the member's rows deleted; college counts stay |
| `ailab_usage_months`                | calls and tokens per college and month                               | kept (a college aggregate)   | no                                             | stays (no person in it)                        |
- Documents and test questions are the college's content, not personal data of a learner.
- The sampling lab and the assistant send the learner's text to the provider as given. The provider's own retention is the provider's: **COUNSEL / owner:** choose a plan that does not train on prompts and record it here.
