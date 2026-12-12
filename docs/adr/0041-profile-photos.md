# ADR 0041: profile photos

Status: accepted (Step 19, migration 0107). `lms.user_avatars`: one row per ACCOUNT (a person looks the same in each college), WebP up to 200 KB, square 64-512 px, checked on the server by reading the bytes.
RLS: the owner, or an active member of the current college. Served by an authenticated route with a versioned URL, `ETag`, `nosniff`, private immutable cache. The browser crops and resizes (canvas, WebP 256).
The session lookup is untouched (budgets unchanged); the SPA reads its own photo with `GET /me/avatar`. A trigger on `users.erased_at` deletes the photo. Changes are audited on college hosts only (`profile.photo_changed` / `removed`).
Gaps: lists show the default figure; the data export does not yet contain the photo; platform-admin changes are not audited.
