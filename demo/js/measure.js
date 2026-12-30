// Ground-area measurement from one photo and one flat reference of known size.
// Pure functions, no page access, so tools/test_measure.mjs can run them in Node.

/** Order four points around their centre so that they form a simple quadrilateral. */
export function orderCorners(pts) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4, cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  return [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
}

function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** Homography from image pixels to ground metres. Swapping the sheet's long and
 *  short sides does not change any area, so the user need not say which is which. */
export function homography(corners, w, h) {
  const q = orderCorners(corners), g = [[0, 0], [w, 0], [w, h], [0, h]], A = [], b = [];
  const S = 1000;                         // keeps the numbers well scaled
  q.forEach(([x0, y0], i) => {
    const x = x0 / S, y = y0 / S, [u, v] = g[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  });
  const s = solve(A, b);
  if (!s) return null;
  const H = [s[0] / S, s[1] / S, s[2], s[3] / S, s[4] / S, s[5], s[6] / S, s[7] / S, 1];
  const det = H[0] * (H[4] * H[8] - H[5] * H[7]) - H[1] * (H[3] * H[8] - H[5] * H[6]) + H[2] * (H[3] * H[7] - H[4] * H[6]);
  const side = Math.sign(H[6] * q[0][0] + H[7] * q[0][1] + 1);
  return { H, det: Math.abs(det), side };
}

const mul = (A, B) => { const o = Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j]; return o; };
const inv3 = m => { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C; return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(x => x / D); };
const rot = v => { const t = Math.hypot(...v); if (t < 1e-9) return [1, 0, 0, 0, 1, 0, 0, 0, 1]; const [x, y, z] = v.map(q => q / t), c = Math.cos(t), s = Math.sin(t), k = 1 - c; return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k]; };

/**
 * Camera pose from one flat rectangle and the lens' focal length in pixels.
 * A small sheet alone leaves the camera's tilt loose. Knowing the lens and the
 * sheet's true shape holds it. Returns the same kind of ground map as homography().
 */
export function pose(corners, w, h, f, cx, cy, start) {
  const q = orderCorners(corners), g = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  let R, t;
  if (start) { R = start.R; t = start.t; }
  else {
    const m = homography(q, w, h); if (!m) return null;
    const P = mul([1 / f, 0, -cx / f, 0, 1 / f, -cy / f, 0, 0, 1], mul(inv3(m.H), [1, 0, w / 2, 0, 1, h / 2, 0, 0, 1]));
    let a = [P[0], P[3], P[6]], b = [P[1], P[4], P[7]], c = [P[2], P[5], P[8]];
    const n = Math.sign(c[2]) * 2 / (Math.hypot(...a) + Math.hypot(...b)); [a, b, c] = [a, b, c].map(v => v.map(x => x * n));
    const l = Math.hypot(...a); a = a.map(x => x / l); const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; b = b.map((x, i) => x - d * a[i]); const l2 = Math.hypot(...b); b = b.map(x => x / l2);
    const z = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    R = [a[0], b[0], z[0], a[1], b[1], z[1], a[2], b[2], z[2]]; t = c;
  }
  const res = (R, t) => { const o = []; g.forEach(([u, v], i) => { const X = R[0] * u + R[1] * v + t[0], Y = R[3] * u + R[4] * v + t[1], Z = R[6] * u + R[7] * v + t[2]; o.push(f * X / Z + cx - q[i][0], f * Y / Z + cy - q[i][1]); }); return o; };
  const ss = r => r.reduce((s, x) => s + x * x, 0);
  let r = res(R, t), e = ss(r), lam = 1e-3;
  for (let it = 0; it < 40; it++) {
    const J = []; const step = k => { const d = [0, 0, 0, 0, 0, 0]; d[k] = 1e-6; return d; };
    const app = d => [mul(rot(d.slice(0, 3)), R), t.map((x, i) => x + d[3 + i])];
    for (let k = 0; k < 6; k++) { const n = res(...app(step(k))); J.push(n.map((x, i) => (x - r[i]) / 1e-6)); }
    const A = J.map((a, i) => J.map((b, j) => a.reduce((s, x, k) => s + x * b[k], 0))), b = J.map(a => -a.reduce((s, x, k) => s + x * r[k], 0));
    let ok = false;
    for (let tr = 0; tr < 6 && !ok; tr++) {
      const d = solve(A.map((a, i) => a.map((x, j) => i === j ? x * (1 + lam) + 1e-9 : x)), b);
      if (d) { const [R2, t2] = app(d), r2 = res(R2, t2), e2 = ss(r2); if (e2 < e) { const gain = e - e2; R = R2; t = t2; r = r2; e = e2; lam /= 5; ok = true; if (gain < 1e-9) it = 99; continue; } }
      lam *= 6;
    }
    if (!ok) break;
  }
  const H = inv3([f * R[0] + cx * R[6], f * R[1] + cx * R[7], f * t[0] + cx * t[2], f * R[3] + cy * R[6], f * R[4] + cy * R[7], f * t[1] + cy * t[2], R[6], R[7], t[2]]);
  const k = H[8], N = H.map(x => x / k), det = N[0] * (N[4] - N[5] * N[7]) - N[1] * (N[3] - N[5] * N[6]) + N[2] * (N[3] * N[7] - N[4] * N[6]);
  return { H: N, det: Math.abs(det), side: Math.sign(N[6] * q[0][0] + N[7] * q[0][1] + 1), rms: Math.sqrt(e / 8), R, t };
}

/** Try the sheet both ways round and keep the way that fits the photo better. */
function bestPose(corners, ref, f, cx, cy) {
  const a = pose(corners, ref.w, ref.h, f, cx, cy), b = ref.w === ref.h ? null : pose(corners, ref.h, ref.w, f, cx, cy);
  if (!a || !b) return { m: a || b, ref };
  return a.rms <= b.rms ? { m: a, ref } : { m: b, ref: { w: ref.h, h: ref.w } };
}

/** Focal length in pixels. 35 mm-equivalent from the photo if present, else a usual phone lens. */
export function focalPixels(W, H, f35) { return { f: (f35 || 27) * Math.hypot(W, H) / 43.27, rel: f35 ? .03 : .08 }; }

/** Ground m² covered by one image pixel at (x, y); Infinity at or past the horizon. */
export function pixelArea(m, x, y) {
  const d = (m.H[6] * x + m.H[7] * y + 1) * m.side;
  return d <= 1e-6 ? Infinity : m.det / (d * d * d);
}

/** Collapse a mask into small cells so that the error estimate runs quickly. */
function cells(mask, w, h, scale, size = 6) {
  const out = [];
  for (let y = 0; y < h; y += size) for (let x = 0; x < w; x += size) {
    let n = 0, sx = 0, sy = 0;
    for (let j = y; j < Math.min(h, y + size); j++) for (let i = x; i < Math.min(w, x + size); i++)
      if (mask[j * w + i]) { n++; sx += i; sy += j; }
    if (n) out.push([(sx / n + .5) * scale, (sy / n + .5) * scale, n * scale * scale]);
  }
  return out;
}
const sum = (cs, m) => { let a = 0; for (const [x, y, n] of cs) a += n * pixelArea(m, x, y); return a; };

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/**
 * Area of a mask in m², with a 95% range for corner placement, lens and outline edge.
 * mask is w×h at reduced size; scale = full-size pixels per mask pixel.
 * The range does not cover sloping or uneven ground.
 */
export function measure({ mask, w, h, scale, corners, ref, imageWidth, imageHeight, f35, auto = false, runs = 200 }) {
  const cs = cells(mask, w, h, scale);
  if (!cs.length) return { error: "Mark the spill first." };
  const { f, rel } = focalPixels(imageWidth, imageHeight, f35), cx = imageWidth / 2, cy = imageHeight / 2;
  const { m, ref: rr } = bestPose(corners, ref, f, cx, cy);
  if (!m || !isFinite(m.det)) return { error: "The four corners do not form a sheet. Move them onto the sheet's corners." };
  const area = sum(cs, m);
  if (!isFinite(area)) return { error: "Part of the outline is above the horizon. Remove that part." };
  const sigma = Math.max(imageWidth, imageHeight) * (auto ? .0006 : .00125), r = rng(7), got = [];
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(6.283185 * r());
  for (let i = 0; i < runs; i++) {
    const c = orderCorners(corners).map(p => [p[0] + sigma * gauss(), p[1] + sigma * gauss()]), fi = f * (1 + Math.max(-.25, Math.min(.25, rel * gauss())));
    const k = pose(c, rr.w, rr.h, fi, cx, cy, m), a = k ? sum(cs, k) : Infinity;
    got.push(isFinite(a) ? a : area * 10);
  }
  got.sort((a, b) => a - b);
  let edge = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (mask[i] && !(mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w])) edge += scale * scale * pixelArea(m, (x + .5) * scale, (y + .5) * scale);
  }
  const lo = got[Math.floor(runs * .025)], hi = got[Math.floor(runs * .975)];
  const low = Math.max(0, area - Math.hypot(area - lo, edge)), high = area + Math.hypot(hi - area, edge);
  const q = orderCorners(corners), side = Math.min(...q.map((p, i) => Math.hypot(p[0] - q[(i + 1) % 4][0], p[1] - q[(i + 1) % 4][1])));
  const warn = [];
  if (m.rms > imageWidth * .006) warn.push("The corners do not fit a flat sheet of this size. Check the corners and the reference size.");
  if (side < imageWidth * .03) warn.push("The sheet looks small in this photo. Move closer or use a larger reference.");
  if ((high - low) / 2 > area * .25) warn.push("The range is wide. Put the sheet nearer the spill and hold the phone higher.");
  let touch = false;
  for (let x = 0; x < w && !touch; x++) touch = mask[x] || mask[(h - 1) * w + x];
  for (let y = 0; y < h && !touch; y++) touch = mask[y * w] || mask[y * w + w - 1];
  if (touch) warn.push("The spill runs out of the photo, so the true area is larger.");
  return { area, low, high, warn };
}

/** sRGB pixels to CIE Lab, for judging colour difference the way the eye does. */
export function toLab(rgba) {
  const n = rgba.length / 4, L = new Float32Array(n * 3), lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; lut[i] = c > .04045 ? ((c + .055) / 1.055) ** 2.4 : c / 12.92; }
  const f = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + .137931;
  for (let i = 0; i < n; i++) {
    const r = lut[rgba[i * 4]], g = lut[rgba[i * 4 + 1]], b = lut[rgba[i * 4 + 2]];
    const x = f((.4124 * r + .3576 * g + .1805 * b) / .9505), y = f(.2126 * r + .7152 * g + .0722 * b), z = f((.0193 * r + .1192 * g + .9505 * b) / 1.089);
    L[i * 3] = 116 * y - 16; L[i * 3 + 1] = 500 * (x - y); L[i * 3 + 2] = 200 * (y - z);
  }
  return L;
}

/** Select the connected patch whose colour is close to the tapped point. */
export function grow(lab, w, h, sx, sy, tol) {
  sx = Math.round(sx); sy = Math.round(sy);
  const mean = [0, 0, 0]; let c = 0;
  for (let y = Math.max(0, sy - 3); y <= Math.min(h - 1, sy + 3); y++) for (let x = Math.max(0, sx - 3); x <= Math.min(w - 1, sx + 3); x++, c++)
    for (let k = 0; k < 3; k++) mean[k] += lab[(y * w + x) * 3 + k];
  for (let k = 0; k < 3; k++) mean[k] /= c;
  const out = new Uint8Array(w * h), st = [sy * w + sx], t2 = tol * tol;
  const near = i => { const a = lab[i * 3] - mean[0], b = lab[i * 3 + 1] - mean[1], d = lab[i * 3 + 2] - mean[2]; return a * a + b * b + d * d <= t2; };
  out[st[0]] = 1;
  while (st.length) {
    const i = st.pop(), x = i % w;
    if (x > 0 && !out[i - 1] && near(i - 1)) { out[i - 1] = 1; st.push(i - 1); }
    if (x < w - 1 && !out[i + 1] && near(i + 1)) { out[i + 1] = 1; st.push(i + 1); }
    if (i >= w && !out[i - w] && near(i - w)) { out[i - w] = 1; st.push(i - w); }
    if (i < w * (h - 1) && !out[i + w] && near(i + w)) { out[i + w] = 1; st.push(i + w); }
  }
  return fillHoles(out, w, h);
}

/** Fill gaps that are fully enclosed by the selection. */
function fillHoles(m, w, h) {
  const bg = new Uint8Array(w * h), st = [];
  const push = i => { if (!m[i] && !bg[i]) { bg[i] = 1; st.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (st.length) {
    const i = st.pop(), x = i % w;
    if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < w * (h - 1)) push(i + w);
  }
  for (let i = 0; i < m.length; i++) m[i] = bg[i] ? 0 : 1;
  return m;
}

/** Four corners of a sheet from its mask: convex hull, then a line fitted to each side. */
export function sheetCorners(mask, w, h) {
  const p = [];
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (a < 0) a = x; b = x; }
    if (a >= 0) p.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]);
  }
  if (p.length < 12) return null;
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = list => { const s = []; for (const q of list) { while (s.length > 1 && cr(s[s.length - 2], s[s.length - 1], q) <= 0) s.pop(); s.push(q); } s.pop(); return s; };
  const hull = [...half(p), ...half([...p].reverse())];
  if (hull.length < 4) return null;
  let q = [...hull];
  while (q.length > 4) {
    let k = 0, best = Infinity;
    q.forEach((b, i) => { const t = Math.abs(cr(q[(i + q.length - 1) % q.length], b, q[(i + 1) % q.length])); if (t < best) { best = t; k = i; } });
    q.splice(k, 1);
  }
  // refine: fit each side to the mask's own edge, then intersect neighbouring sides
  const edge = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (mask[i]) {
    if (!mask[i - 1]) edge.push([x, y + .5]); if (!mask[i + 1]) edge.push([x + 1, y + .5]); if (!mask[i - w]) edge.push([x + .5, y]); if (!mask[i + w]) edge.push([x + .5, y + 1]); } }
  const lines = q.map((a, i) => {
    const b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L;
    const on = edge.filter(e => { const t = (e[0] - a[0]) * dx + (e[1] - a[1]) * dy, d = Math.abs((e[1] - a[1]) * dx - (e[0] - a[0]) * dy); return t > L * .12 && t < L * .88 && d < Math.max(2, L * .05); });
    if (on.length < 6) return [a, [dx, dy]];
    const mx = on.reduce((s, e) => s + e[0], 0) / on.length, my = on.reduce((s, e) => s + e[1], 0) / on.length;
    let xx = 0, xy = 0, yy = 0; for (const e of on) { xx += (e[0] - mx) ** 2; xy += (e[0] - mx) * (e[1] - my); yy += (e[1] - my) ** 2; }
    const th = .5 * Math.atan2(2 * xy, xx - yy); return [[mx, my], [Math.cos(th), Math.sin(th)]];
  });
  const out = lines.map(([p2, d2], i) => {
    const [p1, d1] = lines[(i + 3) % 4], den = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(den) < 1e-3) return q[i];
    const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den;
    return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
  });
  return orderCorners(out);
}
