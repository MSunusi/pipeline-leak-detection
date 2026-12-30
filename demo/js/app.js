import { toLab, grow, sheetCorners, measure, orderCorners } from "./measure.js";
import { detect } from "./detector.js";
import * as db from "./store.js";

const $ = id => document.getElementById(id), STEPS = ["Photo", "Check", "Measure", "Evidence", "Report"];
const framed = (() => { try { return self !== top; } catch { return true; } })();
const REFS = { a4: { name: "A4 sheet (29.7 × 21 cm)", w: .297, h: .21 }, a3: { name: "A3 sheet (42 × 29.7 cm)", w: .42, h: .297 }, m1: { name: "1 metre square frame", w: 1, h: 1 }, own: { name: "Other rectangle", w: .6, h: .4 } };
const NEED = [
  ["wide", "Wide view", "The whole spill with the sheet beside it. This is your first photo."],
  ["close", "Close-up of the release point", "The hole, crack, valve or joint, if it is safe to reach."],
  ["near", "Surroundings", "Nearest water, farm, home or road."],
  ["tag", "Pipeline marker or tag", "The number that identifies the line or section."]];
const SIGNS = ["Smooth round hole", "Torn or dented metal", "Rust or thin wall", "Leaking valve, flange or joint", "Clamp or attached hose", "Recent digging", "Oil still flowing"];
const WW = 800;
let S = null, bmp = null, lab = null, mw = 0, mh = 0, k = 1, mode = "add", undo = [], last = null, drag = -1, lasso = null, scenes = [], full = null, sel = null, map, layer, tiles;

/* ---------- helpers ---------- */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = a => a == null ? "Not measured" : a < 10 ? a.toFixed(2) + " m²" : a < 100 ? a.toFixed(1) + " m²" : Math.round(a).toLocaleString() + " m²";
const when = t => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
let tt; const toast = m => { $("toast").textContent = m; $("toast").hidden = false; clearTimeout(tt); tt = setTimeout(() => $("toast").hidden = true, 4200); };
let st; const keep = () => { clearTimeout(st); st = setTimeout(() => S && db.saveDraft(S).catch(() => { }), 350); };
const urls = new Map(); const url = b => { if (!urls.has(b)) urls.set(b, URL.createObjectURL(b)); return urls.get(b); };
const refOf = () => S.ref === "own" ? { w: S.own[0], h: S.own[1] } : REFS[S.ref];

/* ---------- start ---------- */
async function begin(blob, scene) {
  let b; try { b = await createImageBitmap(blob); } catch { return toast("This file is not a photo the browser can open. Choose a JPEG or PNG."); }
  const now = new Date(), day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, "0")).join("");
  const id = `SM-${day}-` + [...crypto.getRandomValues(new Uint8Array(2))].map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase();
  S = { id, step: 1, created: now.toISOString(), scene: scene?.id || null, truth: scene?.true_area_m2 ?? null, ref: "a4", own: [.6, .4], corners: null, auto: false, mask: null, tol: 22, seeds: [], f35: await db.focal35(blob), det: null, detOff: false, photos: { wide: blob }, hashes: { wide: await db.sha256(blob) }, signs: [], signsChecked: false, f: { site: scene ? "Practice scene: " + scene.title.toLowerCase() : "", lat: "", lon: "", acc: null, by: "", present: "", weather: "", notes: "" } };
  undo = []; await setImage(b); go(1); keep();
}
async function setImage(b) {
  const m = 1600 / Math.max(b.width, b.height), c = document.createElement("canvas");
  if (m < 1) { c.width = Math.round(b.width * m); c.height = Math.round(b.height * m); const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(b, 0, 0, c.width, c.height); bmp = c; } else bmp = b;
  k = Math.max(1, Math.max(bmp.width, bmp.height) / WW); mw = Math.round(bmp.width / k); mh = Math.round(bmp.height / k); full = null;
  const d = document.createElement("canvas"); d.width = mw; d.height = mh; const g = d.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; g.drawImage(bmp, 0, 0, mw, mh);
  lab = toLab(g.getImageData(0, 0, mw, mh).data); if (S.mask?.length !== mw * mh) S.mask = null;
  $("cv").width = bmp.width; $("cv").height = bmp.height;
}
const fullLab = () => { if (!full) { const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(bmp, 0, 0); full = toLab(g.getImageData(0, 0, c.width, c.height).data); } return full; };

function go(n) {
  if (!S) { $("start").hidden = false; $("rec").hidden = true; return; }
  if (n === 0) { $("start").hidden = false; $("rec").hidden = true; return; }
  S.step = n; $("start").hidden = true; $("rec").hidden = false;
  $("steps").innerHTML = STEPS.map((s, i) => `<li><button id="step-${i}" ${i === n ? 'aria-current="step"' : ""}>${s}</button></li>`).join("");
  STEPS.forEach((_, i) => $("step-" + i).onclick = () => go(i));
  $("cv").classList.toggle("edit", n === 2);
  [, check, measureStep, evidence, report][n](); draw(); keep(); scrollTo(0, 0);
}

/* ---------- step 1: detector ---------- */
async function check() {
  const P = $("panel");
  P.innerHTML = `<h2>Automatic leak check</h2><p id="ds" role="status">${S.det ? "" : "Checking the photo on this device. The first check loads a 25 MB model."}</p><div id="dl" style="display:grid;gap:10px"></div>
  <p class="quiet">This model is experimental. It was not trained on crude oil and can miss clear leaks, so its answer is saved as a hint and never decides anything.</p>
  <button class="go" id="next">Measure the spill</button>`;
  $("next").onclick = () => go(2);
  const show = () => {
    if (!$("ds") || S.step !== 1) return;
    if (S.detOff) { $("ds").textContent = "The automatic check could not run here. You can still measure the spill and complete the record."; return; }
    const hits = S.det.found.filter(d => d.conf >= .5), weak = S.det.found.filter(d => d.conf < .5);
    $("ds").textContent = `${hits.length ? "The model marked something in this photo." : weak.length ? "Not sure. The model saw something but its confidence is low." : "The model marked nothing in this photo. That does not mean there is no leak."} It took ${(S.det.ms / 1000).toFixed(2)} seconds on this device.`;
    $("dl").innerHTML = [...hits, ...weak].slice(0, 4).map(d => `<div class="warn"><b>${esc(d.name)}</b>, ${Math.round(d.conf * 100)}% confidence${d.conf < .5 ? " (not sure)" : ""}</div>`).join("");
    draw();
  };
  if (!S.det && !S.detOff) { const id = S.id; let r; try { r = await detect(bmp); } catch (e) { console.warn(e); } if (S?.id !== id) return; if (r) S.det = r; else S.detOff = true; keep(); }
  show();
}

/* ---------- step 2: measure ---------- */
function measureStep() {
  const P = $("panel"), have = !!S.corners;
  P.innerHTML = `<h2>${have ? "Mark the spill" : "Tap the sheet"}</h2>
  <p>${have ? "Tap the oil. The app selects the patch with the same colour. Tap other patches to add them, and check the yellow outline against the photo." : "Tap the middle of the white sheet. The app finds its four corners."}</p>
  ${have ? `<div class="modes" role="group" aria-label="Outline tool">${[["add", "Tap to add"], ["cut", "Tap to remove"], ["draw", "Draw around"]].map(([m, t]) => `<button id="m-${m}" aria-pressed="${mode === m}">${t}</button>`).join("")}</div>
  <label class="f">Colour match: narrow to wide<input type="range" id="tol" min="6" max="60" value="${S.tol}"></label>
  <div class="row"><button class="alt" id="un" ${undo.length ? "" : "disabled"}>Undo</button><button class="alt" id="clr">Clear outline</button><button class="alt" id="re">Mark sheet again</button></div>
  <div class="area" id="out"></div>
  <p class="quiet">Drag the round handles if they are not exactly on the sheet's corners.</p>` : `<button class="alt" id="hand">Place the corners by hand</button>`}
  <label class="f">Reference on the ground<select id="ref">${Object.entries(REFS).map(([i, r]) => `<option value="${i}" ${S.ref === i ? "selected" : ""}>${r.name}</option>`).join("")}</select></label>
  ${S.ref === "own" ? `<div class="pair"><label class="f">Width in metres<input id="ow" inputmode="decimal" value="${S.own[0]}"></label><label class="f">Length in metres<input id="oh" inputmode="decimal" value="${S.own[1]}"></label></div>` : ""}
  <button class="go" id="next">${S.mask ? "Add evidence" : "Skip measuring"}</button>`;
  $("next").onclick = () => go(3);
  $("ref").onchange = e => { S.ref = e.target.value; measureStep(); keep(); };
  for (const [i, n] of [["ow", 0], ["oh", 1]]) if ($(i)) $(i).oninput = e => { const v = parseFloat(e.target.value.replace(",", ".")); if (v > 0) { S.own[n] = v; result(); keep(); } };
  if (!have) { $("hand").onclick = () => { const x = bmp.width, y = bmp.height; S.corners = [[x * .4, y * .45], [x * .6, y * .45], [x * .6, y * .6], [x * .4, y * .6]]; S.auto = false; measureStep(); draw(); }; return; }
  for (const m of ["add", "cut", "draw"]) $("m-" + m).onclick = () => { mode = m; measureStep(); };
  $("tol").onchange = e => { S.tol = +e.target.value; const s = S.seeds.at(-1); if (s && undo.length) { S.mask = undo.at(-1)?.slice() || null; apply(s, false); } };
  $("un").onclick = () => { S.mask = undo.pop() || null; S.seeds.pop(); measureStep(); draw(); keep(); };
  $("clr").onclick = () => { snap(); S.seeds.push(null); S.mask = null; measureStep(); draw(); keep(); };
  $("re").onclick = () => { S.corners = null; measureStep(); draw(); keep(); };
  result();
}
const snap = () => { undo.push(S.mask ? S.mask.slice() : null); if (undo.length > 20) undo.shift(); };
function apply(seed, save = true) {
  if (save) { snap(); S.seeds.push(seed); }
  const g = grow(lab, mw, mh, seed.x, seed.y, S.tol);
  if (!S.mask) S.mask = new Uint8Array(mw * mh);
  for (let i = 0; i < g.length; i++) if (g[i]) S.mask[i] = seed.cut ? 0 : 1;
  measureStep(); draw(); keep();
}
function result() {
  const o = $("out"); last = null;
  if (S.corners && S.mask) { last = measure({ mask: S.mask, w: mw, h: mh, scale: bmp.width / mw, corners: S.corners, ref: refOf(), imageWidth: bmp.width, imageHeight: bmp.height, f35: S.f35, auto: S.auto }); }
  S.result = last && !last.error ? { area: last.area, low: last.low, high: last.high, warn: last.warn } : null;
  if (!o) return;
  if (!last) { o.innerHTML = `<p>No area yet. Tap the oil in the photo.</p>`; return; }
  if (last.error) { o.innerHTML = `<p class="no">${esc(last.error)}</p>`; return; }
  const t = S.truth, e = t && (last.area / t - 1) * 100;
  o.innerHTML = `<span class="big">${fmt(last.area)}</span><p>Likely between ${fmt(last.low)} and ${fmt(last.high)}, if the ground is flat.</p>${t ? `<p style="margin-top:6px"><b>True area of this simulated spill: ${fmt(t)}.</b> The app is ${Math.abs(e).toFixed(1)}% ${e >= 0 ? "above" : "below"} it.</p>` : ""}${last.warn.map(w => `<p class="warn" style="margin-top:8px">${esc(w)}</p>`).join("")}`;
}

/* ---------- photo canvas ---------- */
function draw() {
  if (!bmp || !S) return;
  const c = $("cv"), g = c.getContext("2d"), u = c.width / (c.clientWidth || c.width);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  if (S.step === 1 && S.det) for (const d of S.det.found.slice(0, 4)) { const s = d.conf >= .5; g.lineWidth = 3 * u; g.setLineDash(s ? [] : [10 * u, 7 * u]); g.strokeStyle = "#ffcf0d"; g.strokeRect(...d.box); g.setLineDash([]); const t = `${d.name} ${Math.round(d.conf * 100)}%`; g.font = `700 ${15 * u}px Archivo,sans-serif`; const w = g.measureText(t).width + 12 * u, x = Math.max(0, d.box[0]), y = Math.max(0, d.box[1] - 24 * u); g.fillStyle = "#ffcf0d"; g.fillRect(x, y, w, 24 * u); g.fillStyle = "#0b2529"; g.fillText(t, x + 6 * u, y + 17 * u); }
  if (S.step >= 2 && S.mask) { const m = overlay(); g.imageSmoothingEnabled = false; g.drawImage(m, 0, 0, c.width, c.height); g.imageSmoothingEnabled = true; }
  if (S.step >= 2 && S.corners) {
    g.beginPath(); orderCorners(S.corners).forEach((p, i) => g[i ? "lineTo" : "moveTo"](...p)); g.closePath(); g.lineWidth = 2.5 * u; g.strokeStyle = "#0b6bd3"; g.stroke();
    if (S.step === 2) for (const p of S.corners) { g.beginPath(); g.arc(p[0], p[1], 10 * u, 0, 7); g.fillStyle = "rgba(255,255,255,.35)"; g.fill(); g.lineWidth = 3 * u; g.strokeStyle = "#0b6bd3"; g.stroke(); g.beginPath(); g.arc(p[0], p[1], 1.6 * u, 0, 7); g.fillStyle = "#0b6bd3"; g.fill(); }
  }
  if (lasso?.length > 1) { g.beginPath(); lasso.forEach((p, i) => g[i ? "lineTo" : "moveTo"](...p)); g.lineWidth = 3 * u; g.strokeStyle = "#ffcf0d"; g.stroke(); }
}
function overlay() {
  const c = document.createElement("canvas"); c.width = mw; c.height = mh; const g = c.getContext("2d"), d = g.createImageData(mw, mh), M = S.mask;
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    const i = y * mw + x; if (!M[i]) continue;
    let e = false; for (let a = -1; a <= 1 && !e; a++) for (let b = -1; b <= 1; b++) { const X = x + b, Y = y + a; if (X < 0 || Y < 0 || X >= mw || Y >= mh || !M[Y * mw + X]) { e = true; break; } }
    d.data.set(e ? [255, 207, 13, 255] : [255, 207, 13, 62], i * 4);
  }
  g.putImageData(d, 0, 0); return c;
}
const at = e => { const r = $("cv").getBoundingClientRect(); return [(e.clientX - r.left) * bmp.width / r.width, (e.clientY - r.top) * bmp.height / r.height]; };
$("cv").addEventListener("pointerdown", e => {
  if (S?.step !== 2) return; const p = at(e), u = bmp.width / $("cv").clientWidth;
  if (S.corners) { drag = S.corners.findIndex(c => Math.hypot(c[0] - p[0], c[1] - p[1]) < 26 * u); if (drag >= 0) { $("cv").setPointerCapture(e.pointerId); loupe(p, e); return; } if (mode === "draw") { $("cv").setPointerCapture(e.pointerId); lasso = [p]; } }
});
$("cv").addEventListener("pointermove", e => {
  if (drag >= 0) { S.corners[drag] = at(e); S.auto = false; loupe(S.corners[drag], e); draw(); } else if (lasso) { lasso.push(at(e)); draw(); }
});
$("cv").addEventListener("pointercancel", () => { drag = -1; lasso = null; $("loupe").hidden = true; draw(); });
$("cv").addEventListener("pointerup", e => {
  if (S?.step !== 2) return; $("loupe").hidden = true;
  if (drag >= 0) { drag = -1; result(); draw(); keep(); return; }
  if (lasso) {
    if (lasso.length > 5) { snap(); S.seeds.push(null); const c = document.createElement("canvas"); c.width = mw; c.height = mh; const g = c.getContext("2d"); g.scale(mw / bmp.width, mh / bmp.height); g.beginPath(); lasso.forEach((p, i) => g[i ? "lineTo" : "moveTo"](...p)); g.fill(); const d = g.getImageData(0, 0, mw, mh).data; S.mask ||= new Uint8Array(mw * mh); for (let i = 0; i < S.mask.length; i++) if (d[i * 4 + 3] > 127) S.mask[i] = 1; }
    lasso = null; measureStep(); draw(); keep(); return;
  }
  const p = at(e);
  if (!S.corners) {
    const q = sheetCorners(grow(fullLab(), bmp.width, bmp.height, p[0], p[1], 22), bmp.width, bmp.height), xs = q?.map(c => c[0]), ys = q?.map(c => c[1]);
    if (!q || Math.max(...xs) - Math.min(...xs) > bmp.width * .8 || Math.max(...ys) - Math.min(...ys) > bmp.height * .8 || Math.max(...xs) - Math.min(...xs) < 12) return toast("No sheet found there. Tap the middle of the sheet, or place the corners by hand.");
    S.corners = q; S.auto = true; mode = "add"; measureStep(); draw(); keep(); return;
  }
  apply({ x: Math.min(mw - 1, p[0] * mw / bmp.width), y: Math.min(mh - 1, p[1] * mh / bmp.height), cut: mode === "cut" });
});
function loupe(p, e) {
  const l = $("loupe"), g = l.getContext("2d"), r = $("cv").getBoundingClientRect(), z = 22; l.hidden = false; l.classList.toggle("right", e.clientX - r.left < r.width / 2);
  g.fillStyle = "#000"; g.fillRect(0, 0, 130, 130); g.drawImage(bmp, p[0] - z, p[1] - z, z * 2, z * 2, 0, 0, 130, 130); g.strokeStyle = "#0b6bd3"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(65, 30); g.lineTo(65, 100); g.moveTo(30, 65); g.lineTo(100, 65); g.stroke();
}

/* ---------- step 3: evidence ---------- */
const todo = r => { const f = r.f; return [...NEED.map(([i, t]) => [t, !!(r.photos[i] || r.hashes[i])]), ["Measured area", !!r.result], ["GPS location", f.lat !== "" && f.lon !== "" && isFinite(f.lat) && isFinite(f.lon)], ["Signs at the release point checked", r.signsChecked], ["Inspector's name", !!f.by.trim()], ["People present", !!f.present.trim()]]; };
function evidence() {
  const f = S.f, P = $("panel");
  P.innerHTML = `<h2>Evidence</h2><div><div class="bar"><b id="pb"></b></div><p id="pt" style="margin-top:6px"></p></div>
  <div>${NEED.map(([i, t, d]) => `<div class="item ${S.photos[i] ? "done" : ""}" id="it-${i}"><i></i><b>${t}</b><small>${d}</small>${i === "wide" ? "" : `<label class="alt" tabindex="0">${S.photos[i] ? "Replace" : "Add photo"}<input type="file" accept="image/*" id="ph-${i}" hidden></label>`}</div>`).join("")}</div>
  <label class="f">Site or pipeline section<input id="f-site" value="${esc(f.site)}" autocomplete="off"></label>
  <div><div class="pair"><label class="f">Latitude<input id="f-lat" inputmode="text" value="${esc(f.lat)}" placeholder="5.1234"></label><label class="f">Longitude<input id="f-lon" value="${esc(f.lon)}" placeholder="6.1234"></label></div>
  ${framed ? "" : `<button class="alt" id="gps" style="margin-top:10px;width:100%">Use this phone's location</button>`}<p class="quiet" id="ga">${f.acc ? `Accurate to about ${Math.round(f.acc)} m` : ""}</p></div>
  <fieldset><legend><h3>What can you see at the release point?</h3></legend><p class="quiet">Record only what you see. This app never states the cause of a spill. The joint investigation team decides that.</p>
  <div class="signs">${SIGNS.map((s, i) => `<label><input type="checkbox" id="sg-${i}" ${S.signs.includes(s) ? "checked" : ""}>${s}</label>`).join("")}<label><input type="checkbox" id="sg-ok" ${S.signsChecked ? "checked" : ""}><b>I have checked for all of these signs</b></label></div></fieldset>
  <label class="f">Inspector's name<input id="f-by" value="${esc(f.by)}" autocomplete="name"></label>
  <label class="f">People present and who they represent<textarea id="f-present" rows="2">${esc(f.present)}</textarea></label>
  <label class="f">Weather<input id="f-weather" value="${esc(f.weather)}"></label>
  <label class="f">Notes<textarea id="f-notes" rows="3">${esc(f.notes)}</textarea></label>
  <button class="go" id="next">Review the report</button>`;
  const bar = () => { const t = todo(S), n = t.filter(x => x[1]).length; $("pb").style.width = n / t.length * 100 + "%"; $("pt").innerHTML = n === t.length ? "<b>All evidence collected.</b>" : `<b>${n} of ${t.length} collected.</b> Still missing: ${t.filter(x => !x[1]).map(x => x[0].toLowerCase().replace("gps", "GPS")).join(", ")}.`; };
  bar();
  for (const n of ["site", "lat", "lon", "by", "present", "weather", "notes"]) $("f-" + n).oninput = e => { f[n] = n === "lat" || n === "lon" ? e.target.value.trim().replace(",", ".") : e.target.value; if (n === "lat" || n === "lon") f.acc = null; bar(); keep(); };
  SIGNS.forEach((s, i) => $("sg-" + i).onchange = e => { S.signs = e.target.checked ? [...S.signs, s] : S.signs.filter(x => x !== s); keep(); });
  $("sg-ok").onchange = e => { S.signsChecked = e.target.checked; bar(); keep(); };
  NEED.slice(1).forEach(([i]) => $("ph-" + i).onchange = async e => { const b = e.target.files[0]; if (!b) return; S.photos[i] = b; S.hashes[i] = await db.sha256(b); const y = scrollY; evidence(); scrollTo(0, y); keep(); });
  if ($("gps")) $("gps").onclick = () => { $("ga").textContent = "Finding your location…"; if (!navigator.geolocation) return $("ga").textContent = "This browser has no location service. Type the coordinates."; navigator.geolocation.getCurrentPosition(p => { f.lat = p.coords.latitude.toFixed(6); f.lon = p.coords.longitude.toFixed(6); f.acc = p.coords.accuracy; $("f-lat").value = f.lat; $("f-lon").value = f.lon; $("ga").textContent = `Accurate to about ${Math.round(f.acc)} m`; bar(); keep(); }, () => $("ga").textContent = "Location is off or blocked. Turn it on in the phone's settings, or type the coordinates.", { enableHighAccuracy: true, timeout: 20000 }); };
  $("next").onclick = () => go(4);
}

/* ---------- step 4: report ---------- */
function reportHTML(r) {
  const f = r.f, t = todo(r), miss = t.filter(x => !x[1]), hits = r.det?.found.filter(d => d.conf >= .5) || [];
  return `<div><h2>Incident record ${esc(r.id)}</h2><p>${r.sample ? "Invented sample record. " : r.scene ? "Practice record from a simulated scene. " : ""}Draft for review. Not an official regulator form.</p></div>
  <dl><dt>Site</dt><dd>${esc(f.site) || "Not given"}</dd><dt>Recorded</dt><dd>${when(r.created)}</dd><dt>Location</dt><dd>${f.lat !== "" && f.lon !== "" ? `${esc(f.lat)}, ${esc(f.lon)}${f.acc ? ` (within about ${Math.round(f.acc)} m)` : ""}` : "Not given"}</dd>
  <dt>Affected area</dt><dd><b>${fmt(r.result?.area)}</b>${r.result ? `, likely ${fmt(r.result.low)} to ${fmt(r.result.high)} if the ground is flat` : ""}</dd><dt>Spilled volume</dt><dd>Not estimated. A photo cannot show depth.</dd>
  <dt>Signs seen</dt><dd>${r.signs.length ? r.signs.map(esc).join("; ") : r.signsChecked ? "Checked, none seen" : "Not checked"}</dd><dt>Cause</dt><dd>Not stated by this app. For the joint investigation team.</dd>
  <dt>Automatic check</dt><dd>${r.det ? hits.length ? hits.map(d => `${esc(d.name)} (${Math.round(d.conf * 100)}%)`).join("; ") : "Nothing marked with confidence" : "Not run"}. Experimental hint only.</dd>
  <dt>Inspector</dt><dd>${esc(f.by) || "Not given"}</dd><dt>People present</dt><dd>${esc(f.present) || "Not given"}</dd><dt>Weather</dt><dd>${esc(f.weather) || "Not given"}</dd><dt>Notes</dt><dd>${esc(f.notes) || "None"}</dd></dl>
  <div><h3>${miss.length ? `Evidence still missing (${miss.length} of ${t.length})` : "Evidence complete"}</h3><p>${miss.length ? miss.map(x => x[0]).join(", ") : `All ${t.length} items were collected.`}</p></div>
  <div class="pics">${NEED.filter(([i]) => r.photos[i]).map(([i, n]) => `<figure><img src="${url(r.photos[i])}" alt="${n}"><figcaption>${n}</figcaption></figure>`).join("")}</div>
  ${r.fingerprint ? `<div class="hash"><b>Record fingerprint (SHA-256)</b><br>${r.fingerprint}<br><b>Wide photo fingerprint</b><br>${r.hashes.wide}</div>` : ""}`;
}
const asText = r => { const d = document.createElement("div"); d.innerHTML = reportHTML(r); d.querySelectorAll("dt").forEach(x => x.append(": ")); d.querySelectorAll("dd,h2,h3,p,br").forEach(x => x.after("\n")); return d.textContent.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim(); };
function report() {
  if (S.corners && S.mask && !S.result) result();
  $("panel").innerHTML = reportHTML(S) + `<label class="signs"><span style="display:flex;gap:10px;align-items:center;min-height:44px"><input type="checkbox" id="ok"> I have read this record and it matches what I saw.</span></label><button class="go" id="save" disabled>Save record</button><p class="quiet">Records stay in this browser on this device. Download a copy from the Office view.</p>`;
  $("ok").onchange = e => $("save").disabled = !e.target.checked;
  $("save").onclick = async () => {
    $("save").disabled = true; const { step, mask, seeds, tol, ...r } = S; r.corners = r.corners?.map(c => c.map(x => Math.round(x * 10) / 10)); r.saved = new Date().toISOString(); r.fingerprint = await db.sha256(db.sealed(r));
    try { await db.saveRecord(r); } catch { $("save").disabled = false; return toast("The record was not saved. Free some space on this device and try again."); }
    clearTimeout(st); await db.clearDraft(); S = null; bmp = null; sel = r.id; go(0); view("office"); toast("Record saved");
  };
}

/* ---------- office ---------- */
const SAMPLES = [["Sample A, creek crossing", 4.78, 6.45, 14.2, ["Oil still flowing"], 9, 3], ["Sample B, farm edge", 5.35, 6.95, 3.6, ["Rust or thin wall"], 6, 9], ["Sample C, river bank", 5.6, 5.55, 41, [], 4, 16], ["Sample D, valve station", 10.45, 7.5, .8, ["Leaking valve, flange or joint"], 8, 24]].map(([site, lat, lon, a, signs, n, ago], i) => ({ id: "SAMPLE-" + "ABCD"[i], sample: true, created: new Date(Date.now() - ago * 864e5).toISOString(), photos: {}, hashes: n > 5 ? { wide: "0", close: "0", near: "0" } : { wide: "0" }, signs, signsChecked: n > 5, result: { area: a, low: a * .84, high: a * 1.2 }, det: null, f: { site, lat: String(lat), lon: String(lon), acc: null, by: n > 5 ? "Sample inspector" : "", present: n > 7 ? "Sample community and operator representatives" : "", weather: "", notes: "Invented record, shown so the map is not empty." } }));
async function office() {
  const own = (await db.allRecords()).sort((a, b) => b.created.localeCompare(a.created)), all = [...own, ...SAMPLES];
  if (!all.some(r => r.id === sel)) sel = all[0].id;
  $("list").innerHTML = (own.length ? "" : `<p class="quiet" style="padding-bottom:10px">Your saved records appear here. The four below are invented samples.</p>`) + all.map((r, i) => { const t = todo(r), n = t.filter(x => x[1]).length; return `<button class="rec" id="r-${i}" aria-pressed="${r.id === sel}">${r.photos.wide ? `<img src="${url(r.photos.wide)}" alt="">` : '<span class="ph"></span>'}<b>${esc(r.f.site) || esc(r.id)}</b><em>${fmt(r.result?.area)}</em><small>${r.sample ? "Invented sample, " : r.scene ? "Practice, " : ""}${n} of ${t.length} evidence items</small></button>`; }).join("");
  all.forEach((r, i) => $("r-" + i).onclick = () => { sel = r.id; office(); if (innerWidth < 860) $("report").scrollIntoView(); });
  const r = all.find(x => x.id === sel);
  $("report").innerHTML = reportHTML(r) + `<div class="row noprint">${framed ? "" : `<button class="go" id="prn">Print or save as PDF</button><button class="alt" id="dl">Download data</button>`}<button class="alt" id="cp">Copy text</button>${r.sample ? "" : `<button class="alt" id="del">Delete record</button>`}</div>`;
  if ($("prn")) { $("prn").onclick = () => print(); $("dl").onclick = () => { const { photos, ...d } = r, a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: "application/json" })); a.download = r.id + ".json"; a.click(); }; }
  $("cp").onclick = () => navigator.clipboard.writeText(asText(r)).then(() => toast("Report text copied"), () => toast("Copying is blocked here. Select the text instead."));
  if ($("del")) $("del").onclick = async e => { if (e.target.dataset.sure) { await db.deleteRecord(r.id); office(); toast("Record deleted"); } else { e.target.dataset.sure = 1; e.target.textContent = "Delete for good?"; } };
  await drawMap(all);
}
async function drawMap(all) {
  const L = await import("../vendor/leaflet/leaflet.js");
  if (!map) {
    map = L.map("map", { center: [8.6, 8.2], zoom: 5, minZoom: 4 }); map.attributionControl.setPrefix(""); 
    const g = await (await fetch("data/countries.geojson")).json();
    L.geoJSON(g, { interactive: false, style: x => x.properties.name === "Nigeria" ? { color: "#0c3a41", weight: 2, fillColor: "#fff", fillOpacity: 1 } : { color: "#a9bcbe", weight: 1, fillColor: "#eef3f3", fillOpacity: 1 } }).addTo(map);
    $("tiles").onclick = () => { if (tiles) { tiles.remove(); tiles = null; $("tiles").textContent = "Show street map"; } else { map.createPane("t").style.zIndex = 450; tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { pane: "t", maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map); $("tiles").textContent = "Hide street map"; } };
    $("tiles").hidden = framed; map.createPane("pins").style.zIndex = 620;
  }
  map.invalidateSize(); layer?.remove(); layer = L.layerGroup().addTo(map);
  for (const r of all) { const a = parseFloat(r.f.lat), b = parseFloat(r.f.lon); if (!isFinite(a) || !isFinite(b)) continue; const on = r.id === sel; L.circleMarker([a, b], { pane: "pins", radius: on ? 11 : 7, color: "#0b2529", weight: 2, fillColor: on ? "#ffcf0d" : "#c4532d", fillOpacity: 1 }).on("click", () => { sel = r.id; office(); }).addTo(layer); }
}
$("vfile").onchange = async e => {
  const b = e.target.files[0]; if (!b) return; const h = await db.sha256(b), v = $("vout"); e.target.value = "";
  const m = (await db.allRecords()).find(r => Object.values(r.hashes).includes(h));
  v.className = m ? "good" : "no"; v.textContent = m ? `Exact match. This is the file recorded in ${m.id}.` : "No match. This file was changed after it was recorded, or it was never recorded on this device.";
};
function view(v) { $("field").hidden = v !== "field"; $("office").hidden = v !== "office"; for (const n of ["field", "office"]) $("nav-" + n).toggleAttribute("aria-current", n === v), n === v && $("nav-" + n).setAttribute("aria-current", "page"); if (v === "office") office(); else if (S) draw(); scrollTo(0, 0); }
$("nav-field").onclick = () => view("field"); $("nav-office").onclick = () => view("office");

/* ---------- boot ---------- */
for (const i of ["cam", "file"]) $(i).onchange = e => { const b = e.target.files[0]; e.target.value = ""; if (b) begin(b); };
document.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("label[tabindex]")) { e.preventDefault(); e.target.click(); } });
new ResizeObserver(() => draw()).observe($("stage"));
scenes = await (await fetch("samples/scenes.json")).json();
$("scenes").innerHTML = scenes.map(s => `<button id="sc-${s.id}"><img src="${s.file}" alt=""><span>${esc(s.title)}</span></button>`).join("");
scenes.forEach(s => $("sc-" + s.id).onclick = async () => begin(await (await fetch(s.file)).blob(), s));
try { const d = await db.getDraft(); if (d?.photos?.wide && !S) { S = d; await setImage(await createImageBitmap(d.photos.wide)); go(d.step || 1); toast("Your unfinished record is back"); } } catch (e) { console.warn(e); S = null; }
if (!framed && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
