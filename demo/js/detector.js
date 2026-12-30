// Runs the YOLO11 leak model inside the browser. No photo leaves the device.
// Swap in a retrained model by replacing model/leak-detector.onnx and CLASSES.
export const CLASSES = ["crack", "gas", "leak", "no leak", "water"];
const NAMES = { crack: "Possible crack", gas: "Possible gas or vapour leak", leak: "Possible leak", water: "Possible water leak" };
const SIZE = 640;
let session, ort;

export async function load() {
  if (session) return session;
  ort = await import("../vendor/ort/ort.wasm.min.mjs");
  ort.env.wasm.wasmPaths = new URL("../vendor/ort/", import.meta.url).href;
  ort.env.wasm.numThreads = 1;            // GitHub Pages cannot enable threads
  const bytes = await (await fetch(new URL("../model/leak-detector.onnx", import.meta.url))).arrayBuffer();
  session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] });
  return session;
}

export async function detect(bitmap, minConf = .25) {
  await load();
  const W = bitmap.width, H = bitmap.height, k = Math.min(SIZE / W, SIZE / H), nw = Math.round(W * k), nh = Math.round(H * k);
  const px = Math.floor((SIZE - nw) / 2), py = Math.floor((SIZE - nh) / 2);
  const c = document.createElement("canvas"); c.width = c.height = SIZE;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "rgb(114,114,114)"; g.fillRect(0, 0, SIZE, SIZE); g.imageSmoothingQuality = "high"; g.drawImage(bitmap, px, py, nw, nh);
  const d = g.getImageData(0, 0, SIZE, SIZE).data, n = SIZE * SIZE, x = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { x[i] = d[i * 4] / 255; x[n + i] = d[i * 4 + 1] / 255; x[2 * n + i] = d[i * 4 + 2] / 255; }
  const t0 = performance.now();
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", x, [1, 3, SIZE, SIZE]) });
  const ms = performance.now() - t0, o = out[session.outputNames[0]], [, , m] = o.dims, v = o.data, all = [];
  for (let i = 0; i < m; i++) {
    let b = 0, s = 0;
    CLASSES.forEach((_, j) => { const q = v[(4 + j) * m + i]; if (q > s) { s = q; b = j; } });
    if (s < minConf) continue;
    const w = v[2 * m + i], h = v[3 * m + i];
    all.push({ cls: CLASSES[b], conf: s, box: [(v[i] - w / 2 - px) / k, (v[m + i] - h / 2 - py) / k, w / k, h / k] });
  }
  all.sort((a, b) => b.conf - a.conf);
  const keep = [];
  for (const a of all) if (!keep.some(b => b.cls === a.cls && iou(a.box, b.box) > .5)) keep.push(a);
  return { ms, found: keep.filter(q => NAMES[q.cls]).map(q => ({ ...q, name: NAMES[q.cls] })) };
}
function iou(a, b) {
  const x = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])), y = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  return x * y / (a[2] * a[3] + b[2] * b[3] - x * y);
}
