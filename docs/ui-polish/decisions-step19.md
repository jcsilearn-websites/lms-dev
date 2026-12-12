# Step 19 decisions (made without asking, as instructed)

1. **Root cause of the "no access" and "Could not load" pages (items 1, 2, 4): one browser holds ONE session cookie per host.** Several roles signed in in tabs of one browser
   overwrite each other's cookie; a tab keeps showing the old person's cached `/auth/me` (5 minutes) and screens while the API now answers as the new person. Evidence: the same
   requests answer 403 with an instructor's cookie and 200 with the principal's; a sweep of every screen in an isolated session per role is clean. The principal's college access itself
   was never missing. **Fix:** `app/identitySync.ts` (BroadcastChannel + storage event + focus / visibility) compares the person and college of a fresh `/auth/me` with the tab's cache; on a
   difference the tab reloads as the new person and says "You are now signed in as ...". A 403 now shows a calm card instead of the red "Could not load" (`shared/ui/states.tsx`), and a
   college whose AI lab is off says so. ADR 0040.
2. **Links removed rather than left to fail:** the learner's "Enrolled courses" tile links only with `course.read`; settings crumbs only where the permission exists. `31-role-sweep.spec.ts`
   walks every menu entry for an administrator, a member and a platform admin, in separate browser contexts, and fails on any 4xx / 5xx (other than a stated "AI lab off") or "Could not load".
3. **Print (item 3):** a global print rule hides `.shell-chrome` / `.print-hide`, makes the layout block and drops shadows and backgrounds; spec 32 checks it.
4. **Dark theme (item 5):** page #121212, surface #1c1c1e, orange #ffa116 as primary / accent with dark text; no navy. Light theme: product blue stays, the demo college colour is the logo blue `#1025ac`.
5. **Gradient (item 6): NOT shipped.** Dropped first, as the drop order allows, to protect the verification window. Nothing was changed for it; the flat palette stays.
6. **Login (items 7, 9):** no dark-blue form; one small logo on its white plate; a grid whose two panels have the same height; an image per audience tab (Student / Faculty / Administrator, platform has its own);
   the tabs only change the picture and words, they never decide who may sign in. **No photographs were available offline, so four ORIGINAL generated duotone SVG illustrations are used** (`docs/ui-polish/login-images.md`).
7. **Avatars (items 8, 11):** no letter-in-a-square anywhere in the shell, profile menu, welcome panel and college picker; a flat faceless original figure (three variants). Lists (members, class, boards) show the
   default figure: they carry no per-row photo address (known gap).
8. **Photos (item 11):** global one-row-per-account table, resized in the browser (WebP 256), validated on the server, versioned URL, deleted when the account is erased. ADR 0041. Not in the data export (gap, listed in `docs/data-retention.md`).
9. **MFA (item 12):** the principal needs no second step locally: `MFA_ENFORCEMENT=off` in the ROOT `.env` (the file the API reads). I was not allowed to edit it, so the owner adds the line. Production refuses `off`.
