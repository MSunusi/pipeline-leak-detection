// Checks the measurement code against scenes whose true area is known.
// Run from the project folder:  npm i --no-save sharp && node tools/test_measure.mjs
import fs from "node:fs";
import sharp from "sharp";
import { toLab, grow, sheetCorners, measure } from "../js/measure.js";
const A4 = { w: .297, h: .21 }, W = 800, rows = [];
for (const s of JSON.parse(fs.readFileSync("samples/scenes.json"))) {
  const meta = await sharp(s.file).metadata(), k = meta.width / W, h = Math.round(meta.height / k);
  const px = async w => { const r = await sharp(s.file).resize(w).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return [toLab(r.data), r.info.width, r.info.height]; };
  const [lab, w] = await px(W), [full, fw, fh] = await px(meta.width);
  const c = s.sheet_corners_px.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
  const corners = sheetCorners(grow(full, fw, fh, c[0], c[1], 22), fw, fh);
  const mask = grow(lab, w, h, s.spill_seed_px[0] / k, s.spill_seed_px[1] / k, 22);
  const r = measure({ mask, w, h, scale: k, corners, ref: A4, imageWidth: meta.width, imageHeight: meta.height, auto: true });
  rows.push({ scene: s.id, true_m2: s.true_area_m2, measured: +r.area.toFixed(3), low: +r.low.toFixed(3), high: +r.high.toFixed(3), error_pct: +((r.area / s.true_area_m2 - 1) * 100).toFixed(1), inside: r.low <= s.true_area_m2 && s.true_area_m2 <= r.high, warn: r.warn.length });
}
console.table(rows);
if (rows.some(r => Math.abs(r.error_pct) > 10)) process.exit(1);
