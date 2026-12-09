# ADR 0035: The Security Lab (no code execution)

Status: accepted (step 16, part 4). Builds on ADR 0032 (the lab) and 0034 (the seeded-challenge engine).

## Context

The fourth domain teaches defensive security and the habits of an ethical tester. A learner must be able to practise without any way to harm a real system, and without the platform running anything a learner wrote.

## Decisions

1. **Nothing is ever executed.** Every task is text: logs to read, code to read, puzzles to solve on the learner's own computer. There is no sandbox, no Judge0, no network call from a challenge. A learner's answer is a short string compared by plain code.
2. **A rules-of-engagement gate** (`ailab_security_acks`, `SECURITY_RULES_VERSION`): every Security Lab route except the rules themselves answers 403 `security_rules_required` until the member has accepted the CURRENT version; a new text means a new version and everyone accepts again. The acceptance is a row (member, version, time), exported and erased with the member.
3. **Reserved addresses only.** Generated logs use only the documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, RFC 5737). A test checks 40-60 seeds for any other address. Logs are therefore safe to paste anywhere.
4. **Seeded per member, derived not stored.** SOC logs (SSH about 2,000 lines, web about 3,000) use the Part 3 engine (HMAC seed, sfc32); the key is computed by a registry function and, in the tests, by an independent reference. Secure Code Review draws 5 of 8 snippets per member; the explanation of a snippet is sent only when all three parts of it were right or the attempts are used up. Flags are `JCS{16 hex}` = HMAC over tenant, member, challenge and puzzle: nobody can share a flag.
5. **The cap and the flag lock are in one statement.** Attempts reuse Part 3's `ON CONFLICT DO UPDATE ... WHERE used < cap`. A flag guess is one upsert whose WHERE (not solved, not locked) is evaluated on the locked row, so ten parallel wrong guesses count ten and the eleventh is refused; 10 wrong guesses lock the puzzle for 15 minutes. The compare is constant time (SHA-256 of both sides, `timingSafeEqual`). The guess text is NEVER stored: only a count, the lock time and the solve time.
6. **A learner never receives an expected value, a flag or a key** (sentinel tests). Staff look up a member's expected answers through an audited route (ids only in the audit row).
7. **The export and erasure** include the rules acceptance, the typed answers and the guess counts; `privacy_erase_core` step 15 deletes them (patched by function text with a self-check of settings, ACL, owner and volatility, like 0061).
8. **Strict rate tier on flag guesses** (600 a minute per address) on top of the lock: a college lab shares one address, so the per-member lock is the real protection.

## What this does not do

It does not teach or permit testing anything real, and it cannot detect a learner who solves a puzzle with tools the instructions did not name (that is allowed). The code snippets are small and each has one planted flaw: they teach recognition, not a full review.

## Consequences

A new seeded challenge is one file plus a registry line. Staff publish, archive and tune a brief and cap per challenge; they cannot change a question or a key.
