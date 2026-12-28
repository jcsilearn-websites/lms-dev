# login-bg: the sign-in background (dev-only tool)

**No longer used:** the sign-in page of the 2026-12 redesign has no background picture or video (docs/design-system.md). Kept for reference.

A real three.js scene of an open book (curved page stacks, navy cover, royal-blue spine, yellow-orange ribbon, soft shadows) whose pages turn in a
seamless loop. It is **not part of the application or of the pnpm workspace**: nothing here reaches the frontend bundle. Only its output does:

    frontend/public/brand/login-bg.webm   (VP9)     login-bg.mp4 (H.264)     login-bg-poster.webp, login-bg-poster-sm.webp (first frame; phones)

## Render

    cd tools/login-bg
    npm install                                   # three 0.170.0 only
    node render.mjs --preview 1.2,1.9 --width 960 # a few still frames (preview-*.png, git-ignored)
    node render.mjs --out out --width 1920 --fps 25   # all 360 frames (~6 min, software GL)
    node encode.mjs out ../../frontend/public/brand   # WebM + MP4 + posters through ffmpeg

Playwright (Chromium with SwiftShader, so no GPU is needed) is taken from `frontend/node_modules`; ffmpeg must be on the PATH.

## How it stays deterministic and loops

`scene.js` is a pure function of the time `t`: `renderAt(t)`. The loop is 14.4 s (6 sheets x 2.4 s); every drift (camera, ribbon) is periodic in that
length, so frame 360 equals frame 0. `render.mjs` steps `t` frame by frame and screenshots the canvas, so the result does not depend on machine speed.
`faces.js` draws the 12 page designs (lecture slide, bar chart, line graph, quiz, mind map, gradebook, calendar, code, ...) on canvases in the brand colours.
The depth of field is an ffmpeg radial blend in `encode.mjs`. The background gradient matches the style sheet's fallback (`.auth-stage`).
