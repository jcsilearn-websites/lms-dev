// DEV-ONLY: encodes out/frames into the three files the sign-in page uses. node encode.mjs <outDir> <frontend/public/brand>
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const [out = 'out', dest = '../../frontend/public/brand'] = process.argv.slice(2);
const FPS = 25;
const frames = path.join(out, 'frames', 'f%04d.png');
const run = (a) => {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a], { stdio: 'inherit' });
  if (r.status) process.exit(r.status);
};
// a soft depth of field: the corners and edges are blurred a little, the book stays sharp (a radial mask, no per-frame work in the scene)
const dof =
  "[0:v]split[a][b];[b]gblur=sigma=2.2[bl];[a][bl]blend=all_expr='A*(1-clip((hypot((X/W-0.36)*1.5,(Y/H-0.58)*1.1)-0.34)*2.2,0,1))+B*clip((hypot((X/W-0.36)*1.5,(Y/H-0.58)*1.1)-0.34)*2.2,0,1)',format=yuv420p[v]";
run([
  '-framerate',
  FPS,
  '-i',
  frames,
  '-filter_complex',
  dof,
  '-map',
  '[v]',
  '-c:v',
  'libvpx-vp9',
  '-b:v',
  '0',
  '-crf',
  '38',
  '-row-mt',
  '1',
  '-pix_fmt',
  'yuv420p',
  '-an',
  path.join(dest, 'login-bg.webm'),
]);
run([
  '-framerate',
  FPS,
  '-i',
  frames,
  '-filter_complex',
  dof,
  '-map',
  '[v]',
  '-c:v',
  'libx264',
  '-preset',
  'veryslow',
  '-crf',
  '30',
  '-profile:v',
  'high',
  '-movflags',
  '+faststart',
  '-an',
  path.join(dest, 'login-bg.mp4'),
]);
// the poster: the first frame, through the same filter
run([
  '-i',
  path.join(out, 'frames', 'f0000.png'),
  '-filter_complex',
  dof,
  '-map',
  '[v]',
  '-frames:v',
  '1',
  '-c:v',
  'libwebp',
  '-quality',
  '82',
  path.join(dest, 'login-bg-poster.webp'),
]);
run([
  '-i',
  path.join(out, 'frames', 'f0000.png'),
  '-filter_complex',
  dof.replace('format=yuv420p[v]', 'format=yuv420p,scale=960:-2[v]'),
  '-map',
  '[v]',
  '-frames:v',
  '1',
  '-c:v',
  'libwebp',
  '-quality',
  '80',
  path.join(dest, 'login-bg-poster-sm.webp'),
]);
