import { canvasData, LOOP, renderAt, setup } from './scene.js';

window.LOOP = LOOP;
await setup({ width: innerWidth, height: innerHeight });
window.renderFrame = (t) => renderAt(t);
window.frameData = () => canvasData('image/png');
window.ready = true;
