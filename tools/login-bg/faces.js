// The twelve page faces of the book, drawn with the 2D canvas in the brand colours (navy, royal blue, a few yellow-orange accents).
// Even faces are RIGHT-hand pages (the gutter is at the left edge of the image), odd faces LEFT-hand pages (the gutter is at the right edge).
// Every face is different; the sequence repeats when the book has turned six sheets.

export const FACE_W = 1024;
export const FACE_H = 1392;

const NAVY = '#0d0d7d';
const DEEP = '#06063c';
const ROYAL = '#2548d8';
const SKY = '#dbe6ff';
const MIST = '#eef3ff';
const LINE = '#c5d1f0';
const ACCENT = '#f5b000';
const PAPER = '#fcfdff';

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}
function bars(g, x, y, w, rows, opts = {}) {
  const { gap = 34, h = 14, color = LINE, seed = 1 } = opts;
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < rows; i++) {
    const len = i === rows - 1 ? 0.55 : 0.82 + rnd() * 0.18;
    g.fillStyle = color;
    rr(g, x, y + i * gap, w * len, h, h / 2);
    g.fill();
  }
}
function header(g, left, label, title) {
  g.fillStyle = ROYAL;
  g.font = '600 30px "Segoe UI", Arial, sans-serif';
  g.fillText(label.toUpperCase(), left, 112);
  g.fillStyle = NAVY;
  g.font = '700 70px "Segoe UI", Arial, sans-serif';
  g.fillText(title, left, 192);
  g.fillStyle = ACCENT;
  rr(g, left, 218, 120, 9, 4.5);
  g.fill();
}
function footer(g, left, right, n) {
  g.fillStyle = LINE;
  g.fillRect(left, FACE_H - 120, right - left, 3);
  g.fillStyle = '#7d8ac0';
  g.font = '500 26px "Segoe UI", Arial, sans-serif';
  g.fillText(`JCS iLearn  ·  ${n}`, left, FACE_H - 66);
}

const DRAW = [
  // 0: a lecture slide
  (g, L, R) => {
    header(g, L, 'Data Structures · Lecture 4', 'Linked lists');
    g.fillStyle = MIST;
    rr(g, L, 270, R - L, 360, 22);
    g.fill();
    // nodes
    for (let i = 0; i < 3; i++) {
      const x = L + 40 + i * 270;
      g.fillStyle = i === 1 ? ACCENT : ROYAL;
      rr(g, x, 380, 120, 110, 16);
      g.fill();
      g.fillStyle = '#fff';
      rr(g, x + 120, 380, 70, 110, 16);
      g.fill();
      g.strokeStyle = NAVY;
      g.lineWidth = 6;
      if (i < 2) {
        g.beginPath();
        g.moveTo(x + 155, 435);
        g.lineTo(x + 262, 435);
        g.stroke();
        g.fillStyle = NAVY;
        g.beginPath();
        g.moveTo(x + 262, 418);
        g.lineTo(x + 286, 435);
        g.lineTo(x + 262, 452);
        g.fill();
      }
    }
    const colW = (R - L - 50) / 2;
    g.fillStyle = NAVY;
    g.font = '700 38px "Segoe UI", Arial, sans-serif';
    g.fillText('Insert', L, 700);
    g.fillText('Delete', L + colW + 50, 700);
    bars(g, L, 740, colW, 9, { seed: 3 });
    bars(g, L + colW + 50, 740, colW, 9, { seed: 11 });
    footer(g, L, R, 12);
  },
  // 1: bar chart
  (g, L, R) => {
    header(g, L, 'Class progress', 'Quiz scores');
    const x0 = L + 70,
      y0 = 1010,
      w = R - L - 90,
      h = 640;
    g.strokeStyle = LINE;
    g.lineWidth = 3;
    for (let i = 0; i <= 5; i++) {
      g.beginPath();
      g.moveTo(x0, y0 - (h * i) / 5);
      g.lineTo(x0 + w, y0 - (h * i) / 5);
      g.stroke();
      g.fillStyle = '#7d8ac0';
      g.font = '500 24px "Segoe UI", Arial, sans-serif';
      g.fillText(String(i * 20), L, y0 - (h * i) / 5 + 8);
    }
    const vals = [0.46, 0.62, 0.55, 0.78, 0.9, 0.7];
    vals.forEach((v, i) => {
      const bw = w / 6 - 26;
      const x = x0 + 12 + i * (w / 6);
      g.fillStyle = i === 4 ? ACCENT : i % 2 ? ROYAL : NAVY;
      rr(g, x, y0 - h * v, bw, h * v, 12);
      g.fill();
      g.fillStyle = '#7d8ac0';
      g.font = '500 24px "Segoe UI", Arial, sans-serif';
      g.fillText(`Q${i + 1}`, x + bw / 2 - 20, y0 + 40);
    });
    footer(g, L, R, 13);
  },
  // 2: line graph
  (g, L, R) => {
    header(g, L, 'Engagement', 'Weekly activity');
    const x0 = L + 20,
      y0 = 1000,
      w = R - L - 40,
      h = 620;
    g.strokeStyle = LINE;
    g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      g.beginPath();
      g.moveTo(x0, y0 - (h * i) / 4);
      g.lineTo(x0 + w, y0 - (h * i) / 4);
      g.stroke();
    }
    const series = [
      [0.25, 0.4, 0.35, 0.6, 0.55, 0.8, 0.74],
      [0.15, 0.22, 0.3, 0.28, 0.42, 0.4, 0.55],
    ];
    series.forEach((s, k) => {
      g.strokeStyle = k ? ROYAL : NAVY;
      g.lineWidth = 9;
      g.lineJoin = 'round';
      g.beginPath();
      s.forEach((v, i) => {
        const x = x0 + (w * i) / 6;
        const y = y0 - h * v;
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.stroke();
      s.forEach((v, i) => {
        const x = x0 + (w * i) / 6;
        const y = y0 - h * v;
        g.fillStyle = k === 0 && i === 5 ? ACCENT : '#fff';
        g.beginPath();
        g.arc(x, y, 15, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = 6;
        g.stroke();
      });
    });
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((d, i) => {
      g.fillStyle = '#7d8ac0';
      g.font = '500 24px "Segoe UI", Arial, sans-serif';
      g.fillText(d, x0 + (w * i) / 6 - 22, y0 + 44);
    });
    footer(g, L, R, 14);
  },
  // 3: a quiz
  (g, L, R) => {
    header(g, L, 'Quiz 3 · Question 4 of 10', 'Pick the best answer');
    g.fillStyle = NAVY;
    g.font = '600 40px "Segoe UI", Arial, sans-serif';
    bars(g, L, 290, R - L, 3, { color: '#aab7e2', h: 18, gap: 44, seed: 5 });
    const labels = ['A', 'B', 'C', 'D'];
    labels.forEach((l, i) => {
      const y = 500 + i * 190;
      g.fillStyle = i === 2 ? '#fff3d1' : MIST;
      rr(g, L, y, R - L, 150, 20);
      g.fill();
      g.strokeStyle = i === 2 ? ACCENT : LINE;
      g.lineWidth = 5;
      rr(g, L, y, R - L, 150, 20);
      g.stroke();
      g.strokeStyle = NAVY;
      g.lineWidth = 6;
      rr(g, L + 36, y + 47, 56, 56, 12);
      g.stroke();
      if (i === 2) {
        g.strokeStyle = NAVY;
        g.lineWidth = 11;
        g.beginPath();
        g.moveTo(L + 46, y + 78);
        g.lineTo(L + 62, y + 96);
        g.lineTo(L + 90, y + 54);
        g.stroke();
      }
      g.fillStyle = NAVY;
      g.font = '700 40px "Segoe UI", Arial, sans-serif';
      g.fillText(l, L + 130, y + 95);
      bars(g, L + 190, y + 60, R - L - 260, 1, { color: '#aab7e2', h: 20, seed: 7 + i });
    });
    g.fillStyle = ROYAL;
    rr(g, R - 250, 1290 - 90, 250, 64, 32);
    g.fill();
    g.fillStyle = '#fff';
    g.font = '700 30px "Segoe UI", Arial, sans-serif';
    g.fillText('Next  ›', R - 190, 1244);
  },
  // 4: a mind map
  (g, L, R) => {
    header(g, L, 'Revision', 'Concept map');
    const cx = (L + R) / 2,
      cy = 740;
    const nodes = [
      [-250, -300, 'Arrays'],
      [250, -280, 'Stacks'],
      [-290, 20, 'Queues'],
      [280, 40, 'Trees'],
      [-120, 330, 'Graphs'],
      [190, 340, 'Hashing'],
    ];
    g.strokeStyle = '#9db0ea';
    g.lineWidth = 7;
    nodes.forEach(([dx, dy]) => {
      g.beginPath();
      g.moveTo(cx, cy);
      g.bezierCurveTo(cx + dx * 0.2, cy + dy * 0.9, cx + dx * 0.8, cy + dy * 0.3, cx + dx, cy + dy);
      g.stroke();
    });
    nodes.forEach(([dx, dy, t], i) => {
      g.fillStyle = i === 3 ? ACCENT : i % 2 ? SKY : MIST;
      rr(g, cx + dx - 105, cy + dy - 42, 210, 84, 42);
      g.fill();
      g.strokeStyle = i === 3 ? '#c98f00' : '#9db0ea';
      g.lineWidth = 4;
      rr(g, cx + dx - 105, cy + dy - 42, 210, 84, 42);
      g.stroke();
      g.fillStyle = NAVY;
      g.font = '700 34px "Segoe UI", Arial, sans-serif';
      g.fillText(t, cx + dx - g.measureText(t).width / 2, cy + dy + 12);
    });
    g.fillStyle = NAVY;
    g.beginPath();
    g.arc(cx, cy, 98, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = '700 36px "Segoe UI", Arial, sans-serif';
    g.fillText('Data', cx - 38, cy - 4);
    g.fillText('structures', cx - 78, cy + 38);
    footer(g, L, R, 15);
  },
  // 5: a gradebook table
  (g, L, R) => {
    header(g, L, 'Gradebook · CS201', 'Marks');
    const cols = [0, 0.46, 0.64, 0.82];
    const y0 = 290;
    g.fillStyle = NAVY;
    rr(g, L, y0, R - L, 78, 14);
    g.fill();
    g.fillStyle = '#fff';
    g.font = '700 28px "Segoe UI", Arial, sans-serif';
    ['Learner', 'Quiz', 'Task', 'Total'].forEach((t, i) =>
      g.fillText(t, L + 30 + (R - L) * cols[i], y0 + 50),
    );
    for (let r = 0; r < 11; r++) {
      const y = y0 + 90 + r * 80;
      g.fillStyle = r === 4 ? '#fff3d1' : r % 2 ? MIST : PAPER;
      g.fillRect(L, y, R - L, 74);
      g.fillStyle = '#aab7e2';
      rr(g, L + 30, y + 28, 150 + ((r * 37) % 90), 16, 8);
      g.fill();
      [1, 2, 3].forEach((c) => {
        const v = 52 + ((r * 13 + c * 29) % 46);
        g.fillStyle = c === 3 ? NAVY : '#47569c';
        g.font = `${c === 3 ? 700 : 500} 30px "Segoe UI", Arial, sans-serif`;
        g.fillText(String(v), L + 30 + (R - L) * cols[c], y + 50);
      });
    }
    g.strokeStyle = LINE;
    g.lineWidth = 3;
    g.strokeRect(L, y0, R - L, 90 + 11 * 80 - 6);
    footer(g, L, R, 16);
  },
  // 6: a calendar
  (g, L, R) => {
    header(g, L, 'Timetable', 'December');
    const cw = (R - L) / 7,
      ch = 150,
      y0 = 330;
    ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach((d, i) => {
      g.fillStyle = '#7d8ac0';
      g.font = '700 28px "Segoe UI", Arial, sans-serif';
      g.fillText(d, L + i * cw + cw / 2 - 10, y0 - 14);
    });
    const events = {
      3: [ROYAL, 'Lab'],
      9: [ACCENT, 'Quiz'],
      11: [NAVY, 'Viva'],
      16: [ROYAL, 'Class'],
      23: [ACCENT, 'Due'],
      18: [NAVY, 'Test'],
    };
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 7; c++) {
        const n = r * 7 + c - 1;
        const x = L + c * cw,
          y = y0 + r * ch;
        g.fillStyle = (r + c) % 2 ? PAPER : MIST;
        g.fillRect(x, y, cw, ch);
        g.strokeStyle = LINE;
        g.lineWidth = 2;
        g.strokeRect(x, y, cw, ch);
        if (n >= 1 && n <= 31) {
          g.fillStyle = NAVY;
          g.font = '600 26px "Segoe UI", Arial, sans-serif';
          g.fillText(String(n), x + 12, y + 36);
          const e = events[n];
          if (e) {
            g.fillStyle = e[0];
            rr(g, x + 8, y + 70, cw - 16, 44, 10);
            g.fill();
            g.fillStyle = e[0] === ACCENT ? NAVY : '#fff';
            g.font = '700 22px "Segoe UI", Arial, sans-serif';
            g.fillText(e[1], x + 18, y + 100);
          }
        }
      }
    }
    footer(g, L, R, 17);
  },
  // 7: code and a formula
  (g, L, R) => {
    header(g, L, 'Practical · Python', 'Binary search');
    g.fillStyle = DEEP;
    rr(g, L, 280, R - L, 640, 24);
    g.fill();
    const lines = [
      [ACCENT, 'def', '#fff', ' search(a, x):'],
      ['#9db0ea', '', '#fff', '    lo, hi = 0, len(a)'],
      [ACCENT, '    while', '#fff', ' lo < hi:'],
      ['#9db0ea', '', '#fff', '        mid = (lo + hi) // 2'],
      [ACCENT, '        if', '#fff', ' a[mid] == x:'],
      [ACCENT, '            return', '#fff', ' mid'],
      [ACCENT, '        elif', '#fff', ' a[mid] < x:'],
      ['#9db0ea', '', '#fff', '            lo = mid + 1'],
      [ACCENT, '        else', '#fff', ':'],
      ['#9db0ea', '', '#fff', '            hi = mid'],
      [ACCENT, '    return', '#fff', ' -1'],
    ];
    g.font = '500 33px Consolas, "Courier New", monospace';
    lines.forEach(([c1, t1, c2, t2], i) => {
      const y = 350 + i * 52;
      g.fillStyle = '#5b6bb5';
      g.fillText(String(i + 1).padStart(2, ' '), L + 22, y);
      g.fillStyle = c1;
      g.fillText(t1, L + 80, y);
      g.fillStyle = c2;
      g.fillText(t2, L + 80 + g.measureText(t1).width, y);
    });
    g.fillStyle = MIST;
    rr(g, L, 980, R - L, 250, 24);
    g.fill();
    g.fillStyle = NAVY;
    g.font = 'italic 600 60px "Times New Roman", serif';
    g.fillText('T(n) = T(n/2) + O(1)', L + 60, 1090);
    g.fillStyle = ROYAL;
    g.font = 'italic 600 54px "Times New Roman", serif';
    g.fillText('⇒  O(log n)', L + 60, 1180);
    footer(g, L, R, 18);
  },
  // 8: progress donut
  (g, L, R) => {
    header(g, L, 'My learning', 'Course progress');
    const cx = (L + R) / 2,
      cy = 640;
    g.lineWidth = 64;
    g.strokeStyle = SKY;
    g.beginPath();
    g.arc(cx, cy, 200, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = ROYAL;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(cx, cy, 200, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * 0.72);
    g.stroke();
    g.strokeStyle = ACCENT;
    g.beginPath();
    g.arc(cx, cy, 200, -Math.PI / 2 + Math.PI * 2 * 0.72 + 0.16, -Math.PI / 2 + Math.PI * 2 * 0.8);
    g.stroke();
    g.fillStyle = NAVY;
    g.font = '700 110px "Segoe UI", Arial, sans-serif';
    g.fillText('72%', cx - 112, cy + 36);
    ['Module 1', 'Module 2', 'Module 3'].forEach((m, i) => {
      const y = 960 + i * 96;
      g.fillStyle = NAVY;
      g.font = '600 30px "Segoe UI", Arial, sans-serif';
      g.fillText(m, L, y);
      g.fillStyle = SKY;
      rr(g, L + 190, y - 26, R - L - 190, 24, 12);
      g.fill();
      g.fillStyle = i === 2 ? ACCENT : ROYAL;
      rr(g, L + 190, y - 26, (R - L - 190) * [1, 0.8, 0.35][i], 24, 12);
      g.fill();
    });
    footer(g, L, R, 19);
  },
  // 9: a video lesson
  (g, L, R) => {
    header(g, L, 'Lecture 2 · 14:32', 'Stacks and queues');
    g.fillStyle = DEEP;
    rr(g, L, 290, R - L, 470, 24);
    g.fill();
    const grd = g.createLinearGradient(L, 290, R, 760);
    grd.addColorStop(0, '#1a2fb0');
    grd.addColorStop(1, '#06063c');
    g.fillStyle = grd;
    rr(g, L, 290, R - L, 470, 24);
    g.fill();
    g.fillStyle = ACCENT;
    g.beginPath();
    g.arc((L + R) / 2, 525, 84, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = NAVY;
    g.beginPath();
    g.moveTo((L + R) / 2 - 24, 485);
    g.lineTo((L + R) / 2 + 40, 525);
    g.lineTo((L + R) / 2 - 24, 565);
    g.fill();
    g.fillStyle = '#6f84df';
    rr(g, L + 30, 715, R - L - 60, 10, 5);
    g.fill();
    g.fillStyle = ACCENT;
    rr(g, L + 30, 715, (R - L - 60) * 0.38, 10, 5);
    g.fill();
    ['Introduction', 'Push and pop', 'Queues in practice', 'Summary'].forEach((c, i) => {
      const y = 830 + i * 104;
      g.fillStyle = i === 1 ? '#fff3d1' : MIST;
      rr(g, L, y, R - L, 84, 16);
      g.fill();
      g.fillStyle = i === 1 ? ACCENT : ROYAL;
      g.beginPath();
      g.arc(L + 50, y + 42, 18, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = NAVY;
      g.font = '600 32px "Segoe UI", Arial, sans-serif';
      g.fillText(c, L + 92, y + 53);
    });
    footer(g, L, R, 20);
  },
  // 10: a rubric
  (g, L, R) => {
    header(g, L, 'Assignment 2 · Rubric', 'Feedback');
    const cw = (R - L) / 4;
    ['Criterion', 'Good', 'Fair', 'Weak'].forEach((t, i) => {
      g.fillStyle = i ? ROYAL : NAVY;
      g.fillRect(L + i * cw, 290, cw - 4, 70);
      g.fillStyle = '#fff';
      g.font = '700 28px "Segoe UI", Arial, sans-serif';
      g.fillText(t, L + i * cw + 16, 335);
    });
    const picks = [1, 1, 2, 1, 3];
    picks.forEach((p, r) => {
      const y = 372 + r * 170;
      for (let c = 0; c < 4; c++) {
        const hit = c === p;
        g.fillStyle = hit ? '#fff3d1' : (r + c) % 2 ? MIST : PAPER;
        g.fillRect(L + c * cw, y, cw - 4, 160);
        if (c === 0)
          bars(g, L + 16, y + 40, cw - 40, 3, { gap: 34, h: 14, color: '#aab7e2', seed: 20 + r });
        else if (hit) {
          g.strokeStyle = NAVY;
          g.lineWidth = 10;
          g.beginPath();
          g.moveTo(L + c * cw + cw / 2 - 30, y + 80);
          g.lineTo(L + c * cw + cw / 2 - 8, y + 104);
          g.lineTo(L + c * cw + cw / 2 + 34, y + 52);
          g.stroke();
        } else
          bars(g, L + c * cw + 16, y + 56, cw - 40, 2, {
            gap: 34,
            h: 12,
            color: '#d3dcf5',
            seed: 30 + r + c,
          });
      }
    });
    g.fillStyle = NAVY;
    g.font = '700 46px "Segoe UI", Arial, sans-serif';
    g.fillText('Score  38 / 50', L, 1288);
    footer(g, L, R, 21);
  },
  // 11: dashboard cards and notices
  (g, L, R) => {
    header(g, L, 'Home', 'This week');
    const cw = (R - L - 40) / 3;
    [
      ['12', 'Active', ROYAL],
      ['4', 'Due soon', ACCENT],
      ['91%', 'Attendance', NAVY],
    ].forEach(([v, t, c], i) => {
      const x = L + i * (cw + 20);
      g.fillStyle = MIST;
      rr(g, x, 290, cw, 190, 22);
      g.fill();
      g.fillStyle = c;
      rr(g, x, 290, 10, 190, 5);
      g.fill();
      g.fillStyle = NAVY;
      g.font = '700 70px "Segoe UI", Arial, sans-serif';
      g.fillText(v, x + 34, 400);
      g.fillStyle = '#6372b4';
      g.font = '500 26px "Segoe UI", Arial, sans-serif';
      g.fillText(t, x + 34, 450);
    });
    g.fillStyle = NAVY;
    g.font = '700 38px "Segoe UI", Arial, sans-serif';
    g.fillText('Notifications', L, 580);
    for (let i = 0; i < 5; i++) {
      const y = 620 + i * 128;
      g.fillStyle = i === 0 ? '#fff3d1' : PAPER;
      rr(g, L, y, R - L, 108, 18);
      g.fill();
      g.strokeStyle = LINE;
      g.lineWidth = 3;
      rr(g, L, y, R - L, 108, 18);
      g.stroke();
      g.fillStyle = i === 0 ? ACCENT : ROYAL;
      g.beginPath();
      g.arc(L + 54, y + 54, 22, 0, Math.PI * 2);
      g.fill();
      bars(g, L + 104, y + 34, R - L - 150, 2, { gap: 32, h: 14, color: '#aab7e2', seed: 40 + i });
    }
    footer(g, L, R, 22);
  },
];

export const FACE_COUNT = DRAW.length;

/** Draws face `i` on a new canvas. */
export function drawFace(i) {
  const c = document.createElement('canvas');
  c.width = FACE_W;
  c.height = FACE_H;
  const g = c.getContext('2d');
  g.fillStyle = PAPER;
  g.fillRect(0, 0, FACE_W, FACE_H);
  const right = i % 2 === 0;
  // margins: more room on the gutter side
  const inner = 120,
    outer = 84;
  const L = right ? inner : outer;
  const R = FACE_W - (right ? outer : inner);
  g.textBaseline = 'alphabetic';
  DRAW[i % DRAW.length](g, L, R);
  // paper: a faint grain and the shade of the gutter
  const gut = g.createLinearGradient(right ? 0 : FACE_W, 0, right ? 190 : FACE_W - 190, 0);
  gut.addColorStop(0, 'rgba(9, 14, 80, 0.34)');
  gut.addColorStop(0.45, 'rgba(9, 14, 80, 0.1)');
  gut.addColorStop(1, 'rgba(9, 14, 80, 0)');
  g.fillStyle = gut;
  g.fillRect(0, 0, FACE_W, FACE_H);
  const edge = g.createLinearGradient(right ? FACE_W : 0, 0, right ? FACE_W - 60 : 60, 0);
  edge.addColorStop(0, 'rgba(9, 14, 80, 0.09)');
  edge.addColorStop(1, 'rgba(9, 14, 80, 0)');
  g.fillStyle = edge;
  g.fillRect(0, 0, FACE_W, FACE_H);
  return c;
}
