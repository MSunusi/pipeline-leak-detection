// Records live in this browser only (IndexedDB). Falls back to memory if storage is blocked.
let dbp; const mem = { records: new Map(), draft: new Map() };
const open = () => dbp ??= new Promise(ok => {
  try {
    const r = indexedDB.open("spillmark", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("records", { keyPath: "id" }); r.result.createObjectStore("draft"); };
    r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null);
  } catch { ok(null); }
});
const run = async (store, mode, fn, fallback) => {
  const db = await open(); if (!db) return fallback();
  return new Promise((ok, no) => { const t = db.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q.result); t.onerror = () => no(t.error); });
};
export const saveRecord = r => run("records", "readwrite", s => s.put(r), () => mem.records.set(r.id, r));
export const allRecords = () => run("records", "readonly", s => s.getAll(), () => [...mem.records.values()]);
export const deleteRecord = id => run("records", "readwrite", s => s.delete(id), () => mem.records.delete(id));
export const saveDraft = d => run("draft", "readwrite", s => s.put(d, "now"), () => mem.draft.set("now", d));
export const getDraft = () => run("draft", "readonly", s => s.get("now"), () => mem.draft.get("now"));
export const clearDraft = () => run("draft", "readwrite", s => s.delete("now"), () => mem.draft.delete("now"));

export async function sha256(data) {
  const b = data instanceof Blob ? await data.arrayBuffer() : new TextEncoder().encode(data);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map(x => x.toString(16).padStart(2, "0")).join("");
}
/** Same content always gives the same text, whatever order the fields were written in. */
export function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
  return JSON.stringify(v);
}
/** The part of a record that its fingerprint covers: everything except the picture files. */
export const sealed = r => { const { photos, fingerprint, ...rest } = r; return canonical(rest); };

/** 35 mm-equivalent focal length from a JPEG's EXIF block, if the phone wrote one. */
export async function focal35(blob) {
  try {
    const d = new DataView(await blob.slice(0, 262144).arrayBuffer()); if (d.getUint16(0) !== 0xFFD8) return null;
    let p = 2;
    while (p < d.byteLength - 10) {
      const m = d.getUint16(p), n = d.getUint16(p + 2);
      if (m === 0xFFE1 && d.getUint32(p + 4) === 0x45786966) {
        const t = p + 10, le = d.getUint16(t) === 0x4949, u16 = o => d.getUint16(o, le), u32 = o => d.getUint32(o, le);
        const find = (ifd, tag) => { const c = u16(ifd); for (let i = 0; i < c; i++) if (u16(ifd + 2 + i * 12) === tag) return ifd + 2 + i * 12; };
        const e = find(t + u32(t + 4), 0x8769); if (!e) return null;
        const f = find(t + u32(e + 8), 0xA405), v = f && u16(f + 8);
        return v >= 10 && v <= 200 ? v : null;
      }
      if (m === 0xFFDA) return null;
      p += 2 + n;
    }
  } catch { } return null;
}
