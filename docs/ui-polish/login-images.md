# Login photos (Step 20)

**Status: NO photographs are installed.** The environment could not download any (Unsplash answers scripted requests with 401, and searching its internal API was refused), so the panel shows a neutral dark
gradient with the rotating captions. Generated illustrations were deliberately NOT used as a substitute.

To install real photographs (one set for everybody, no role-specific pictures, no JCS iLearn branding on them):
1. Choose 5 or 6 photographs of real people studying or teaching with a licence that allows free commercial use (Unsplash or Pexels licence). Avoid visible brand logos, text and children.
2. Convert each to WebP: 1200 px wide as `frontend/public/brand/login/slide-N.webp` and 720 px wide as `slide-N-720.webp`, each at most 130 KB.
3. List them, in order, in `frontend/src/features/auth/loginPhotos.ts` (`LOGIN_PHOTOS`: src, src720, width, height, optional credit). The panel then fades between them every 5 s.
4. Record photographer, page URL, licence and date in `docs/ui-polish/image-credits.md`. These are stock photos of people unrelated to the college: the UI must not claim otherwise.

Search terms: "student laptop library", "study group university", "lecturer whiteboard classroom", "computer lab students", "teacher helping student", "graduate campus".
