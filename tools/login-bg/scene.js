import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { drawFace, FACE_COUNT } from './faces.js';

// The sign-in background: a real 3D open book, rendered OFFLINE by render.mjs. Everything here is a pure function of the time `t` (seconds),
// so frames are deterministic and the loop is exact: after LOOP seconds the scene is the same as at 0.
//
// Units: a page is W wide (from the gutter to the outer edge) and H long (along the spine, the z axis). y is up, the cover's top is y = 0.

export const LOOP = 14.4; // seconds; six sheets turn, one every SLOT seconds
const SLOTS = 6;
const SLOT = LOOP / SLOTS;
const FLIP_START = 0.3;
const FLIP_TIME = 1.65;

const W = 1.0;
const H = 1.36;
const T = 0.2; // height of a page stack at its outer edge
const TG = 0.035; // height of the pages in the gutter
const SEG = 56;
const ROWS = 7;

const prof = (s) => TG + (T - TG) * (1 - (1 - s) ** 2.15) + 0.014 * Math.sin(Math.PI * s);
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));
const smax = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};

let renderer, scene, camera, state;

function gradientBackground(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  // the same stops as the style sheet's fallback (.auth-stage): white to soft sky blue, a hint of navy and royal blue
  const a = (160 * Math.PI) / 180;
  const dx = Math.sin(a),
    dy = -Math.cos(a);
  const len = Math.abs(w * dx) + Math.abs(h * dy);
  const lg = g.createLinearGradient(
    w / 2 - (dx * len) / 2,
    h / 2 - (dy * len) / 2,
    w / 2 + (dx * len) / 2,
    h / 2 + (dy * len) / 2,
  );
  lg.addColorStop(0, '#ffffff');
  lg.addColorStop(0.48, '#eaf3ff');
  lg.addColorStop(1, '#cfe3fb');
  g.fillStyle = lg;
  g.fillRect(0, 0, w, h);
  const blob = (x, y, rx, ry, rgb, alpha) => {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    rg.addColorStop(0, `rgba(${rgb}, ${alpha})`);
    rg.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = rg;
    g.beginPath();
    g.arc(0, 0, 1, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  blob(w * 0.14, h * 0.86, w * 0.34, h * 0.3, '36, 72, 200', 0.14);
  blob(w * 0.92, h * 0.05, w * 0.3, h * 0.32, '13, 13, 125', 0.09);
  // very subtle geometry: two big soft rings and a diagonal band
  g.lineWidth = w * 0.012;
  g.strokeStyle = 'rgba(37, 72, 216, 0.05)';
  g.beginPath();
  g.arc(w * 0.3, h * 0.62, h * 0.62, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(13, 13, 125, 0.035)';
  g.beginPath();
  g.arc(w * 0.3, h * 0.62, h * 0.82, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = 'rgba(37, 72, 216, 0.035)';
  g.beginPath();
  g.moveTo(0, h * 0.18);
  g.lineTo(w * 0.34, 0);
  g.lineTo(w * 0.5, 0);
  g.lineTo(0, h * 0.4);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function edgeTexture() {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 512;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < 512; y += 4) {
    const v = 232 + Math.round(rnd() * 20);
    g.fillStyle = `rgb(${v - 4}, ${v}, ${Math.min(255, v + 10)})`;
    g.fillRect(0, y, 16, 4);
    g.fillStyle = 'rgba(70, 90, 170, 0.22)';
    g.fillRect(0, y + 3, 16, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function stackTop(side, tex) {
  const geo = new THREE.PlaneGeometry(1, 1, SEG, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i <= SEG; i++) {
    for (let j = 0; j < 2; j++) {
      const idx = j * (SEG + 1) + i;
      const s = i / SEG;
      const z = j === 0 ? -H / 2 : H / 2;
      pos.setXYZ(idx, side * s * W, prof(s) + 0.0015, z);
      uv.setXY(idx, side > 0 ? s : 1 - s, j === 0 ? 1 : 0);
    }
  }
  geo.computeVertexNormals();
  // wind so that the normal points up for both sides
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.88,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function stackSides(side, edgeTex) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    map: edgeTex,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  // outer edge
  const o = new THREE.Mesh(new THREE.PlaneGeometry(H, T), mat);
  o.position.set(side * W, T / 2, 0);
  o.rotation.y = side * Math.PI * 0.5;
  o.material = mat.clone();
  o.material.map = edgeTex.clone();
  o.material.map.needsUpdate = true;
  o.material.map.repeat.set(1, 1);
  group.add(o);
  // front and back edges follow the profile
  for (const z of [-H / 2, H / 2]) {
    const geo = new THREE.PlaneGeometry(1, 1, SEG, 1);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i <= SEG; i++) {
      const s = i / SEG;
      const top = prof(s);
      pos.setXYZ(i, side * s * W, top, z);
      pos.setXYZ(SEG + 1 + i, side * s * W, 0, z);
      uv.setXY(i, s, 1);
      uv.setXY(SEG + 1 + i, s, 1 - top / T);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    group.add(m);
  }
  return group;
}

function buildCover() {
  const g = new THREE.Group();
  const navy = new THREE.MeshStandardMaterial({
    color: 0x0f1190,
    roughness: 0.55,
    metalness: 0.05,
  });
  const royal = new THREE.MeshStandardMaterial({
    color: 0x2b52e0,
    roughness: 0.45,
    metalness: 0.08,
  });
  const rim = new THREE.MeshStandardMaterial({ color: 0x0a0a64, roughness: 0.5 });
  for (const side of [-1, 1]) {
    const board = new THREE.Mesh(new RoundedBoxGeometry(W + 0.13, 0.085, H + 0.15, 4, 0.03), navy);
    board.position.set(side * (W / 2 + 0.015), -0.0425, 0);
    board.castShadow = true;
    board.receiveShadow = true;
    g.add(board);
    // a thin darker rim line where the board shows around the pages
    const lip = new THREE.Mesh(new RoundedBoxGeometry(W + 0.145, 0.014, H + 0.165, 2, 0.006), rim);
    lip.position.set(side * (W / 2 + 0.015), -0.086, 0);
    g.add(lip);
  }
  // the spine: a half cylinder under the gutter, royal blue, a little wider than the boards' hinge
  const spine = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.13, H + 0.15, 40, 1, false, Math.PI, Math.PI),
    royal,
  );
  spine.rotation.x = Math.PI / 2;
  spine.rotation.z = 0;
  spine.position.set(0, -0.045, 0);
  spine.scale.set(1, 1, 0.55);
  spine.castShadow = true;
  g.add(spine);
  return g;
}

function buildRibbon() {
  // a yellow-orange bookmark from the gutter, over the front edge, down onto the surface; its end is notched
  const N = 40;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array((N + 1) * 2 * 3);
  const uv = new Float32Array((N + 1) * 2 * 2);
  const idx = [];
  for (let i = 0; i < N; i++)
    idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  geo.setIndex(idx);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const mat = new THREE.MeshStandardMaterial({
    color: 0xf5b000,
    roughness: 0.5,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return { mesh: m, geo, N };
}

function updateRibbon(r, t) {
  const sway = Math.sin((t / LOOP) * Math.PI * 2 * 2) * 0.012;
  const pts = [];
  const N = r.N;
  const wdt = 0.07;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    let x, y, z;
    if (u < 0.45) {
      // along the gutter, lying on the pages
      const a = u / 0.45;
      x = sway * a;
      y = TG + 0.012;
      z = -0.25 + a * (H / 2 + 0.25);
    } else {
      // over the front edge and down to the surface
      const a = (u - 0.45) / 0.55;
      const fall = Math.min(1, a * 1.7);
      x = sway + a * 0.06 + Math.sin(a * Math.PI) * 0.04;
      z = H / 2 + 0.045 * Math.sin(Math.min(1, a * 2.2) * Math.PI * 0.5) + a * 0.34;
      y =
        TG + 0.012 - fall * (TG + 0.012 + 0.065) + (a > 0.6 ? 0.012 * Math.sin((a - 0.6) * 9) : 0);
    }
    pts.push([x, y, z]);
  }
  const p = r.geo.attributes.position;
  for (let i = 0; i <= N; i++) {
    const [x, y, z] = pts[i];
    const u = i / N;
    // the notch at the end
    const notch = u > 0.94 ? (u - 0.94) / 0.06 : 0;
    p.setXYZ(i * 2, x - wdt / 2, y, z);
    p.setXYZ(i * 2 + 1, x + wdt / 2, y, z - notch * 0.0);
  }
  // V cut: pull the middle of the last row up the ribbon (handled by moving the last row's inner vertices)
  const last = N;
  const [lx, ly, lz] = pts[last];
  p.setXYZ(last * 2, lx - wdt / 2, ly, lz);
  p.setXYZ(last * 2 + 1, lx + wdt / 2, ly, lz);
  p.needsUpdate = true;
  r.geo.computeVertexNormals();
}

function buildSheet(frontTex, backTex) {
  const mk = (flip) => {
    const geo = new THREE.PlaneGeometry(1, 1, SEG, ROWS - 1);
    const uv = geo.attributes.uv;
    for (let r = 0; r < ROWS; r++) {
      for (let i = 0; i <= SEG; i++) {
        const idx = r * (SEG + 1) + i;
        const s = i / SEG;
        uv.setXY(idx, flip ? 1 - s : s, 1 - r / (ROWS - 1));
      }
    }
    return geo;
  };
  const front = new THREE.Mesh(
    mk(false),
    new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.88, side: THREE.FrontSide }),
  );
  const back = new THREE.Mesh(
    mk(true),
    new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.88, side: THREE.BackSide }),
  );
  for (const m of [front, back]) {
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
  }
  back.geometry = front.geometry; // positions are shared; the back's UVs are its own attribute
  back.geometry = mk(true);
  return { front, back, geos: [front.geometry, back.geometry] };
}

function shapeSheet(sheet, p) {
  const L = 0.55;
  const ds = 1 / SEG;
  const wRest = smooth(0, 0.07, p) * (1 - smooth(0.93, 1, p));
  for (let r = 0; r < ROWS; r++) {
    const zf = r / (ROWS - 1);
    const z = (zf - 0.5) * H;
    const corner = (2 * zf - 1) ** 2; // the corners lag behind the middle: the sheet cups
    let x = 0;
    let y = TG + 0.004;
    for (let i = 0; i <= SEG; i++) {
      const s = i / SEG;
      if (i > 0) {
        const sm = s - ds / 2;
        const lag = L * sm + 0.17 * corner * sm;
        const phi = Math.PI * smooth(0, 1, p * (1 + L + 0.17) - lag);
        x += Math.cos(phi) * ds * W;
        y += Math.sin(phi) * ds * W;
      }
      const restSide = p < 0.5 ? 1 : -1;
      const rx = restSide * s * W;
      const ry = prof(s) + 0.004;
      const px = wRest * x + (1 - wRest) * rx;
      let py = wRest * y + (1 - wRest) * ry;
      // never through the pages beneath
      const under = prof(Math.min(1, Math.abs(px) / W)) + 0.004;
      py = smax(py, under, 0.03);
      for (const g of sheet.geos) g.attributes.position.setXYZ(r * (SEG + 1) + i, px, py, z);
    }
  }
  for (const g of sheet.geos) {
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
  }
}

export async function setup({ width, height }) {
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = gradientBackground(width, height);

  // faces
  const faces = [];
  for (let i = 0; i < FACE_COUNT; i++) {
    const tex = new THREE.CanvasTexture(drawFace(i));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    faces.push(tex);
  }
  const edgeTex = edgeTexture();

  const book = new THREE.Group();
  scene.add(book);
  book.add(buildCover());
  const right = stackTop(1, faces[0]);
  const left = stackTop(-1, faces[11]);
  book.add(right, left);
  book.add(stackSides(1, edgeTex), stackSides(-1, edgeTex));
  const sheet = buildSheet(faces[0], faces[1]);
  book.add(sheet.front, sheet.back);
  const ribbon = buildRibbon();
  book.add(ribbon.mesh);

  // the surface: it only shows shadows, plus a soft contact shadow under the book
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.ShadowMaterial({ opacity: 0.2, color: 0x06063c }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.092;
  ground.receiveShadow = true;
  scene.add(ground);
  const cc = document.createElement('canvas');
  cc.width = cc.height = 256;
  const cg = cc.getContext('2d');
  const rg = cg.createRadialGradient(128, 128, 20, 128, 128, 128);
  rg.addColorStop(0, 'rgba(6, 6, 60, 0.4)');
  rg.addColorStop(0.55, 'rgba(6, 6, 60, 0.12)');
  rg.addColorStop(1, 'rgba(6, 6, 60, 0)');
  cg.fillStyle = rg;
  cg.fillRect(0, 0, 256, 256);
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 2 + 0.9, H + 0.8),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(cc),
      transparent: true,
      depthWrite: false,
    }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.set(0.06, -0.09, 0.1);
  scene.add(contact);

  // light: a soft sky, a warm key from the upper left with shadows, a cool fill from the right
  scene.add(new THREE.HemisphereLight(0xeef4ff, 0xc3d2f2, 2.3));
  const key = new THREE.DirectionalLight(0xfff6e4, 2.5);
  key.position.set(-3.2, 5.4, 2.6);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  key.shadow.camera.left = -3.2;
  key.shadow.camera.right = 3.2;
  key.shadow.camera.top = 3.2;
  key.shadow.camera.bottom = -3.2;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 14;
  key.shadow.radius = 5;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.01;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xd4e3ff, 1.1);
  fill.position.set(4, 2.5, 3);
  scene.add(fill);

  camera = new THREE.PerspectiveCamera(25, width / height, 0.1, 60);
  state = { faces, right, left, sheet, ribbon, book, width, height };
  return true;
}

/** Renders the scene at time t (seconds). Deterministic. */
export function renderAt(t, view = {}) {
  const { faces, right, left, sheet, ribbon, book, width, height } = state;
  const tt = ((t % LOOP) + LOOP) % LOOP;
  const slot = Math.floor(tt / SLOT);
  const tau = tt - slot * SLOT;
  const p = ease((tau - FLIP_START) / FLIP_TIME);
  const f = (i) => faces[((i % FACE_COUNT) + FACE_COUNT) % FACE_COUNT];

  sheet.front.material.map = f(2 * slot);
  sheet.back.material.map = f(2 * slot + 1);
  right.material.map = f(2 * slot + 2);
  // the left stack shows the previous sheet's back until the turning sheet lands, then the new one (the sheet covers it either way)
  left.material.map = p >= 1 ? f(2 * slot + 1) : f(2 * slot - 1);
  for (const m of [sheet.front.material, sheet.back.material, right.material, left.material])
    m.needsUpdate = true;
  shapeSheet(sheet, p);
  updateRibbon(ribbon, tt);

  // a slow, exactly periodic drift of the camera: depth without a single non-looping move
  const ph = (tt / LOOP) * Math.PI * 2;
  const az = -0.2 + 0.035 * Math.sin(ph);
  const el = 0.76 + 0.02 * Math.cos(ph);
  const d = view.distance ?? 6.6;
  camera.position.set(
    Math.sin(az) * Math.cos(el) * d,
    Math.sin(el) * d,
    Math.cos(az) * Math.cos(el) * d,
  );
  camera.lookAt(0, 0.05, 0.1);
  // the book sits in the left-lower part of the picture: the form is on the right
  const ox = view.shiftX ?? 0.16;
  const oy = view.shiftY ?? -0.1;
  camera.setViewOffset(width, height, ox * width, oy * height, width, height);
  book.rotation.y = 0;
  renderer.render(scene, camera);
  return true;
}

export function canvasData(type = 'image/png') {
  return renderer.domElement.toDataURL(type);
}
