// Hamster vs. Croissant: The Wordless Rescue
// Fully procedural, deterministic, stdlib-only renderer (own PNG encoder).
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const W = 1024, H = 1024;
const px = new Float32Array(W * H * 3);

// ---------- colour helpers ----------
const C = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
// deterministic pseudo-random from an integer seed
const rnd = (n) => { let x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

function blend(x, y, col, alpha) {
  if (alpha <= 0 || x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3, a = clamp01(alpha);
  px[i] += (col[0] - px[i]) * a;
  px[i + 1] += (col[1] - px[i + 1]) * a;
  px[i + 2] += (col[2] - px[i + 2]) * a;
}
// paint a shape given by signed distance fn d(x,y) (<0 inside); col may be fn(x,y)
function paint(x0, y0, x1, y1, d, col, alpha = 1) {
  const xa = Math.max(0, Math.floor(x0)), xb = Math.min(W - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
    const cov = clamp01(0.5 - d(x + 0.5, y + 0.5));
    if (cov > 0) blend(x, y, typeof col === "function" ? col(x, y) : col, cov * alpha);
  }
}
function ellipse(cx, cy, rx, ry, rot, col, alpha = 1) {
  const cs = Math.cos(rot), sn = Math.sin(rot), R = Math.max(rx, ry) + 3;
  paint(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cs + dy * sn) / rx, v = (-dx * sn + dy * cs) / ry;
    return (Math.sqrt(u * u + v * v) - 1) * Math.min(rx, ry);
  }, col, alpha);
}
function circle(cx, cy, r, col, alpha = 1) { ellipse(cx, cy, r, r, 0, col, alpha); }
function capsule(x1, y1, x2, y2, r, col, alpha = 1) {
  paint(Math.min(x1, x2) - r - 3, Math.min(y1, y2) - r - 3, Math.max(x1, x2) + r + 3, Math.max(y1, y2) + r + 3, (x, y) => {
    const vx = x2 - x1, vy = y2 - y1;
    const t = clamp01(((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy));
    return Math.hypot(x - (x1 + vx * t), y - (y1 + vy * t)) - r;
  }, col, alpha);
}
function rrect(x0, y0, x1, y1, r, col, alpha = 1) {
  paint(x0 - 3, y0 - 3, x1 + 3, y1 + 3, (x, y) => {
    const qx = Math.abs(x - (x0 + x1) / 2) - ((x1 - x0) / 2 - r);
    const qy = Math.abs(y - (y0 + y1) / 2) - ((y1 - y0) / 2 - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  }, col, alpha);
}
function poly(pts, col, alpha = 1) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  paint(x0 - 3, y0 - 3, x1 + 3, y1 + 3, (x, y) => {
    let inside = false, dmin = 1e9;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [ax, ay] = pts[j], [bx, by] = pts[i];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      const vx = bx - ax, vy = by - ay;
      const t = clamp01(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1));
      dmin = Math.min(dmin, Math.hypot(x - (ax + vx * t), y - (ay + vy * t)));
    }
    return inside ? -dmin : dmin;
  }, col, alpha);
}
// stroked arc (angles in radians, y down)
function arc(cx, cy, r, a1, a2, w, col, alpha = 1) {
  const R = r + w + 3;
  paint(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    let a = Math.atan2(y - cy, x - cx);
    // normalise a into [a1, a1+2pi)
    while (a < a1) a += Math.PI * 2;
    while (a >= a1 + Math.PI * 2) a -= Math.PI * 2;
    const dd = Math.hypot(x - cx, y - cy);
    if (a <= a2) return Math.abs(dd - r) - w / 2;
    const ex1 = cx + r * Math.cos(a1), ey1 = cy + r * Math.sin(a1);
    const ex2 = cx + r * Math.cos(a2), ey2 = cy + r * Math.sin(a2);
    return Math.min(Math.hypot(x - ex1, y - ey1), Math.hypot(x - ex2, y - ey2)) - w / 2;
  }, col, alpha);
}

// ---------- palette ----------
const INK = C("#5a3421");        // warm brown outline
const WALL_T = C("#f9e7c8"), WALL_B = C("#f0c491");
const WOOD_T = C("#c98a52"), WOOD_B = C("#9a5f33");

// ---------- background: cozy kitchen wall ----------
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const t = y / H;
  let col = mix(WALL_T, WALL_B, smooth(0, 0.72, t));
  const glow = Math.max(0, 1 - Math.hypot(x - 210, y - 230) / 620);
  col = mix(col, C("#fff6dd"), glow * 0.55);
  const i = (y * W + x) * 3;
  px[i] = col[0]; px[i + 1] = col[1]; px[i + 2] = col[2];
}
// subtle wall tiles (bakery backsplash) above counter
for (let gy = 470; gy < 700; gy += 58) capsule(0, gy, W, gy, 1.6, C("#e0aa72"), 0.35);
for (let gx = 30; gx < W; gx += 116) capsule(gx, 470, gx, 700, 1.6, C("#e0aa72"), 0.28);

// arched window, upper left, morning light
rrect(64, 66, 318, 438, 120, C("#8a5a35"));
rrect(80, 82, 302, 422, 106, (x, y) => mix(C("#fdf3d0"), C("#bfe0e8"), smooth(90, 420, y)));
circle(150, 168, 44, C("#ffe89a"));                       // sun
ellipse(238, 150, 62, 24, 0, C("#ffffff"), 0.85);        // clouds
ellipse(272, 172, 46, 19, 0, C("#ffffff"), 0.8);
ellipse(128, 268, 52, 20, 0, C("#ffffff"), 0.7);
capsule(191, 84, 191, 420, 7, C("#8a5a35"));              // muntins
capsule(82, 252, 300, 252, 7, C("#8a5a35"));
rrect(48, 424, 334, 452, 10, C("#a06a3c"));               // sill
// little plant on sill
poly([[262, 424], [306, 424], [298, 386], [270, 386]], C("#c96f4a"));
for (let k = 0; k < 6; k++) {
  const a = -Math.PI / 2 + (k - 2.5) * 0.42;
  capsule(284, 390, 284 + Math.cos(a) * 52, 390 + Math.sin(a) * 52, 7, k % 2 ? C("#5e9e52") : C("#74b866"));
}

// shelf with jars, upper right (muted, no clutter)
capsule(560, 196, 972, 196, 10, C("#a06a3c"));
capsule(586, 206, 586, 238, 6, C("#8a5a35"));
capsule(940, 206, 940, 238, 6, C("#8a5a35"));
const jars = [[612, 74, 108, "#d98e5f"], [712, 60, 88, "#b7c9a8"], [796, 82, 122, "#e3b778"], [900, 56, 82, "#c9a3b8"]];
for (const [jx, jw, jh, jc] of jars) {
  rrect(jx - jw / 2, 190 - jh, jx + jw / 2, 190, 16, C(jc), 0.92);
  rrect(jx - jw / 2 - 3, 190 - jh - 16, jx + jw / 2 + 3, 190 - jh + 4, 8, C("#8a5a35"));
  rrect(jx - jw / 2 + 10, 190 - jh + 18, jx - jw / 2 + 24, 178, 7, C("#ffffff"), 0.35);
}
// hanging utensils silhouettes
capsule(452, 120, 452, 210, 5, C("#b08355"));
ellipse(452, 238, 24, 34, 0, C("#c99a67"));
capsule(512, 120, 512, 196, 5, C("#b08355"));
circle(512, 224, 27, C("#c99a67"));

// ---------- wooden counter ----------
poly([[0, 700], [W, 700], [W, H], [0, H]], (x, y) => mix(WOOD_T, WOOD_B, smooth(700, 1024, y)));
capsule(0, 700, W, 700, 4, C("#7c4a26"));
for (let k = 0; k < 7; k++) { // plank seams fanning slightly
  const y = 742 + k * 44;
  capsule(0, y, W, y - 6, 2, C("#8a552e"), 0.55);
}
for (let k = 0; k < 26; k++) { // wood grain streaks
  const gx = rnd(k * 3 + 1) * W, gy = 716 + rnd(k * 3 + 2) * 290, gl = 60 + rnd(k * 3 + 3) * 150;
  capsule(gx, gy, gx + gl, gy + (rnd(k + 40) - 0.5) * 8, 2.2, k % 2 ? C("#b57a45") : C("#a96f3d"), 0.5);
}
// warm light pool on counter
ellipse(520, 830, 520, 170, 0, C("#ffd9a0"), 0.30);

// gingham cloth trailing under the croissant
poly([[372, 742], [952, 716], [996, 836], [330, 876]], (x, y) => {
  const chk = (Math.floor((x + y * 0.35) / 46) + Math.floor((y - x * 0.12) / 40)) % 2 === 0;
  return chk ? C("#f6ead6") : C("#e08a7a");
});
poly([[372, 742], [952, 716], [996, 836], [330, 876]], C("#b85c4c"), 0.0);
capsule(372, 742, 952, 716, 3, C("#c96a58"), 0.8);
capsule(330, 876, 996, 836, 3, C("#c96a58"), 0.8);

// soft shadows
ellipse(668, 800, 330, 52, 0, C("#6e3f1e"), 0.34);
ellipse(252, 838, 130, 30, 0, C("#6e3f1e"), 0.38);

// skid / drag marks + crumb trail behind croissant (to the right)
for (let k = 0; k < 4; k++) capsule(760 + k * 8, 806 + k * 13, 990, 796 + k * 13, 3, C("#8a552e"), 0.45);
for (let k = 0; k < 34; k++) {
  const cxp = 430 + rnd(k * 7 + 1) * 560, cyp = 790 + rnd(k * 7 + 2) * 90;
  circle(cxp, cyp, 2.5 + rnd(k * 7 + 3) * 5, k % 3 ? C("#e0a458") : C("#c47f36"), 0.9);
}

// ---------- THE GIANT CROISSANT ----------
// Crescent of overlapping baked segments along an arc, tips curling down.
const segN = 9;
const segs = [];
for (let k = 0; k < segN; k++) {
  const t = k / (segN - 1);                       // 0 left tip .. 1 right tip
  const cxp = 366 + t * 580;                      // left tip .. right tip
  const cyp = 678 - Math.sin(Math.PI * t) * 122 + Math.pow(Math.abs(t - 0.5) * 2, 3) * 14;
  const bulge = Math.sin(Math.PI * (0.10 + t * 0.80));
  const rx = 50 + bulge * 46;                     // lobe width along the body
  const ry = 42 + bulge * 126;                    // lobe height (fat middle)
  const rot = (t - 0.5) * 0.85;                   // lobes fan toward the tips
  segs.push({ cxp, cyp, rx, ry, rot, t });
}
// draw from tips toward centre so the fat middle overlaps
const order = [0, 8, 1, 7, 2, 6, 3, 5, 4];
for (const idx of order) {
  const s = segs[idx];
  const base = idx % 2 ? C("#e8a34e") : C("#f0b25e");
  const dark = C("#b96f28"), lite = C("#ffd98f");
  ellipse(s.cxp, s.cyp + 5, s.rx + 5, s.ry + 5, s.rot, INK, 0.9);            // outline
  ellipse(s.cxp, s.cyp, s.rx, s.ry, s.rot, (x, y) => {
    const v = clamp01((y - (s.cyp - s.ry)) / (2 * s.ry));
    let col = mix(lite, base, smooth(0.05, 0.55, v));
    col = mix(col, dark, smooth(0.62, 1.0, v));
    return col;
  });
  // flaky layered arcs on each segment
  for (let f = 0; f < 3; f++) {
    const fr = 0.78 - f * 0.2;
    arc(s.cxp, s.cyp - s.ry * 0.28, s.rx * fr * 0.92, Math.PI * 1.15, Math.PI * 1.85, 5 - f, C("#fff0c4"), 0.5 - f * 0.12);
  }
  // toasted speckle
  for (let f = 0; f < 7; f++) {
    const a = rnd(idx * 31 + f * 7) * Math.PI * 2, rr = Math.sqrt(rnd(idx * 17 + f * 3)) * 0.72;
    const sx = s.cxp + Math.cos(a) * s.rx * rr, sy = s.cyp + Math.sin(a) * s.ry * rr;
    ellipse(sx, sy, 7 + rnd(f + idx) * 9, 4 + rnd(f * 2 + idx) * 5, a, C("#c47f36"), 0.35);
  }
}
// deep creases between segments
for (let k = 0; k < segN - 1; k++) {
  const a = segs[k], b = segs[k + 1];
  const mx = (a.cxp + b.cxp) / 2, my = (a.cyp + b.cyp) / 2;
  const tilt = ((a.t + b.t) / 2 - 0.5) * 0.85;
  const ux = Math.sin(tilt), uy = -Math.cos(tilt);
  const hl = Math.min(a.ry, b.ry) * 0.52;
  capsule(mx + ux * hl, my + uy * hl, mx - ux * hl, my - uy * hl, 5, C("#9c5a20"), 0.30);
  capsule(mx + ux * hl + 8, my + uy * hl, mx - ux * hl + 8, my - uy * hl, 3, C("#ffe3a8"), 0.30);
}
// glossy butter sheen across the top
ellipse(620, 448, 140, 36, -0.08, C("#fff3cf"), 0.18);
ellipse(530, 484, 72, 24, -0.3, C("#fff8e2"), 0.20);

// ---------- rope tied round the left tip ----------
const tip = segs[0];
arc(tip.cxp + 22, tip.cyp - 4, 46, Math.PI * 0.6, Math.PI * 1.75, 13, C("#a9743f"));
arc(tip.cxp + 22, tip.cyp - 4, 46, Math.PI * 0.6, Math.PI * 1.75, 6, C("#c99a5e"));
capsule(404, 662, 374, 650, 11, INK, 0.85);         // rope outline
capsule(408, 692, 370, 684, 11, INK, 0.85);
capsule(404, 662, 374, 650, 8, C("#a9743f"));       // rope to paws
capsule(404, 662, 374, 650, 4, C("#c99a5e"));
capsule(408, 692, 370, 684, 8, C("#a9743f"));
capsule(408, 692, 370, 684, 4, C("#c99a5e"));

// ---------- THE TINY HAMSTER (leaning back, straining) ----------
const FUR = C("#f2b26b"), FUR_D = C("#dd8f45"), CREAM = C("#fff1dc"), PINK = C("#f49ab0");
// dust puffs at braced feet
for (const [dx, dy, dr] of [[150, 824, 30], [196, 842, 24], [318, 836, 22], [108, 800, 20]]) {
  circle(dx, dy, dr, C("#e8c9a0"), 0.55);
  circle(dx + dr * 0.5, dy - dr * 0.3, dr * 0.62, C("#f2dcba"), 0.55);
}
// tail
circle(148, 756, 20, INK, 0.9); circle(148, 756, 16, CREAM);
// back leg braced behind, front leg dug in
capsule(216, 756, 168, 822, 30, INK, 0.9);
capsule(216, 756, 168, 822, 24, FUR_D);
ellipse(158, 830, 34, 15, -0.15, INK, 0.9);
ellipse(158, 828, 30, 12, -0.15, PINK);
capsule(272, 764, 312, 824, 30, INK, 0.9);
capsule(272, 764, 312, 824, 24, FUR);
ellipse(326, 830, 36, 15, 0.1, INK, 0.9);
ellipse(326, 828, 32, 12, 0.1, PINK);
// round body leaning away from the croissant (top tilted left)
ellipse(238, 702, 102, 116, 0.42, INK, 0.92);
ellipse(238, 700, 96, 110, 0.42, (x, y) => mix(C("#f8c887"), FUR, smooth(600, 800, y)));
ellipse(258, 740, 52, 68, 0.42, CREAM);                       // belly
ellipse(196, 640, 34, 52, 0.5, FUR_D, 0.55);                  // back saddle patch
// far arm stretched to the rope
capsule(292, 652, 334, 642, 20, INK, 0.9);
capsule(292, 652, 334, 642, 15, FUR_D);
capsule(334, 642, 374, 650, 19, INK, 0.9);
capsule(334, 642, 374, 650, 14, FUR_D);
// head: big cheek pouches, determined face
circle(196, 572, 86, INK, 0.92);
circle(196, 570, 80, (x, y) => mix(C("#f8c887"), FUR, smooth(500, 650, y)));
ellipse(150, 606, 46, 40, 0.3, CREAM);                        // cheek pouch L
ellipse(252, 612, 44, 38, -0.3, CREAM);                       // cheek pouch R (stuffed!)
circle(268, 596, 17, C("#e8a34e"), 0.8);                      // crumb bulge in pouch
// ears (pinned back with effort)
circle(140, 500, 34, INK, 0.92); circle(140, 500, 29, FUR_D);
circle(140, 502, 17, PINK);
circle(246, 492, 32, INK, 0.92); circle(246, 492, 27, FUR_D);
circle(246, 494, 15, PINK);
// forehead tuft
capsule(196, 494, 186, 468, 6, FUR_D);
capsule(206, 492, 206, 464, 6, FUR_D);
capsule(216, 494, 228, 470, 6, FUR_D);
// squeezed-shut determined eyes + angled brows
arc(162, 566, 17, Math.PI * 0.08, Math.PI * 0.92, 7, INK);
arc(232, 566, 17, Math.PI * 0.08, Math.PI * 0.92, 7, INK);
capsule(140, 532, 182, 546, 8, INK);
capsule(254, 532, 214, 546, 8, INK);
// nose, gritted mouth, buck teeth
ellipse(197, 600, 15, 11, 0, PINK);
ellipse(197, 596, 6, 4, 0, C("#ffd3de"));
arc(197, 612, 24, Math.PI * 0.15, Math.PI * 0.85, 6, INK);
rrect(186, 630, 208, 652, 5, INK, 0.9);
rrect(189, 632, 205, 650, 4, C("#ffffff"));
capsule(197, 633, 197, 649, 2.5, C("#d8c8b8"));
// blush + whiskers
ellipse(128, 606, 20, 12, 0.2, PINK, 0.55);
ellipse(272, 606, 18, 11, -0.2, PINK, 0.5);
for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
  capsule(197 + s * 24, 600 + k * 8, 197 + s * (64 + k * 6), 590 + k * 13, 2.2, C("#8a5a35"), 0.65);
}
// near arm stretched taut to the rope, tiny paws gripping
capsule(296, 692, 332, 706, 22, INK, 0.92);
capsule(296, 692, 332, 706, 17, FUR);
capsule(332, 706, 370, 684, 21, INK, 0.92);
capsule(332, 706, 370, 684, 16, FUR);
circle(374, 650, 20, INK, 0.92); circle(374, 650, 16, CREAM);   // paw 1
circle(370, 684, 19, INK, 0.92); circle(370, 684, 15, CREAM);   // paw 2
for (let k = 0; k < 3; k++) {                                    // toe lines gripping
  capsule(364 + k * 9, 638, 364 + k * 9, 652, 3, INK, 0.8);
  capsule(360 + k * 9, 672, 360 + k * 9, 686, 3, INK, 0.8);
}
// sweat drops flying off + strain marks
for (const [sx, sy, sr, sa] of [[104, 512, 15, -0.7], [84, 566, 12, -1.1], [292, 470, 13, 0.6], [118, 452, 11, -0.4]]) {
  ellipse(sx, sy, sr * 0.72, sr, sa, C("#8fd0e8"), 0.95);
  ellipse(sx - sr * 0.25, sy - sr * 0.3, sr * 0.28, sr * 0.4, sa, C("#e6f6fc"), 0.95);
}
for (let k = 0; k < 3; k++) capsule(104 - k * 4, 656 + k * 32, 140 - k * 6, 650 + k * 32, 5, INK, 0.4); // motion lines
// a few heroic sparkles near the prize
for (const [sx, sy, sr] of [[880, 300, 20], [948, 420, 14], [420, 330, 13]]) {
  poly([[sx, sy - sr], [sx + sr * 0.28, sy - sr * 0.28], [sx + sr, sy], [sx + sr * 0.28, sy + sr * 0.28],
        [sx, sy + sr], [sx - sr * 0.28, sy + sr * 0.28], [sx - sr, sy], [sx - sr * 0.28, sy - sr * 0.28]],
       C("#ffdf8a"), 0.95);
}
// gentle vignette
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const d = Math.hypot(x - 512, y - 500) / 760;
  const v = 1 - 0.16 * smooth(0.62, 1.15, d);
  const i = (y * W + x) * 3;
  px[i] *= v; px[i + 1] *= v; px[i + 2] *= v;
}

// ---------- PNG encoder (CRC32 + zlib) ----------
const crcTable = [];
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3, o = y * (1 + W * 3) + 1 + x * 3;
    raw[o] = Math.max(0, Math.min(255, Math.round(px[i])));
    raw[o + 1] = Math.max(0, Math.min(255, Math.round(px[i + 1])));
    raw[o + 2] = Math.max(0, Math.min(255, Math.round(px[i + 2])));
  }
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
writeFileSync("entry.png", png);
try { mkdirSync("/output", { recursive: true }); writeFileSync("/output/entry.png", png); } catch {}
console.log(`entry.png ${W}x${H} ${png.length} bytes`);
