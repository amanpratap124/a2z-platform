/* Bidally - storage.
 *
 * Everything is kept on this computer in IndexedDB (in the browser and in the desktop app alike), so
 * bids, files and estimates are still there after the app is closed. Records (small JSON) are loaded
 * into memory at start, so the screens read them instantly; every change is written through to disk.
 * File contents (PDFs, spreadsheets, pictures) and the text read out of each page live in their own
 * stores and are read only when needed.
 *
 * The record stores are the same shape a shared server database will have later (one table per
 * store, one row per record, ids are strings), so moving to a team database is a sync job, not a
 * rewrite. Backups are one file (.bidally): every record and every file, gzip-compressed JSON. */
(function () {
  'use strict';
  const BD = window.BD;
  const NAME = 'bidally';
  const VERSION = 1;
  const RECORDS = ['bids', 'activity', 'docs', 'revisions', 'conditions', 'measures', 'estimates', 'packages', 'vendors', 'compliance', 'proposals', 'library', 'jobs', 'tasks'];
  const BLOBS = 'blobs', PAGES = 'pages';
  let db = null;
  const mem = {};               // store -> Map(id -> record)

  function open() {
    return new Promise((resolve, reject) => {
      const rq = indexedDB.open(NAME, VERSION);
      rq.onupgradeneeded = () => {
        const d = rq.result;
        for (const s of RECORDS) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
        if (!d.objectStoreNames.contains(BLOBS)) d.createObjectStore(BLOBS);
        if (!d.objectStoreNames.contains(PAGES)) d.createObjectStore(PAGES);
      };
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => reject(rq.error);
    });
  }
  const tx = (store, mode = 'readonly') => db.transaction(store, mode).objectStore(store);
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  const DB = BD.db = {
    RECORDS,
    async init() {
      db = await open();
      for (const s of RECORDS) {
        const all = await req(tx(s).getAll());
        mem[s] = new Map(all.map(r => [r.id, r]));
      }
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
    },
    /** All records of a store (optionally filtered). Reads are from memory. */
    all(store, filter) { const l = [...(mem[store] || new Map()).values()]; return filter ? l.filter(filter) : l; },
    get(store, id) { return id == null ? null : (mem[store] && mem[store].get(id)) || null; },
    by(store, field, value) { return DB.all(store, r => r[field] === value); },
    /** Save a record (creates its id and timestamps when missing). */
    async put(store, rec) {
      if (!rec.id) rec.id = BD.uid(store.slice(0, 2));
      if (!rec.createdAt) rec.createdAt = BD.nowIso();
      rec.updatedAt = BD.nowIso();
      mem[store].set(rec.id, rec);
      await req(tx(store, 'readwrite').put(rec));
      BD.emit('data', store, rec);
      return rec;
    },
    async putMany(store, list) {
      const s = tx(store, 'readwrite');
      for (const rec of list) { if (!rec.id) rec.id = BD.uid(store.slice(0, 2)); if (!rec.createdAt) rec.createdAt = BD.nowIso(); rec.updatedAt = BD.nowIso(); mem[store].set(rec.id, rec); s.put(rec); }
      await new Promise((res, rej) => { s.transaction.oncomplete = res; s.transaction.onerror = () => rej(s.transaction.error); });
      BD.emit('data', store, null);
    },
    async del(store, id) {
      mem[store].delete(id);
      await req(tx(store, 'readwrite').delete(id));
      BD.emit('data', store, { id, deleted: true });
    },
    async delWhere(store, filter) {
      const ids = DB.all(store, filter).map(r => r.id);
      if (!ids.length) return 0;
      const s = tx(store, 'readwrite');
      for (const id of ids) { mem[store].delete(id); s.delete(id); }
      await new Promise(res => { s.transaction.oncomplete = res; });
      BD.emit('data', store, null);
      return ids.length;
    },
    // ---- file contents
    async putBlob(bytes, id) { id = id || BD.uid('bl'); await req(tx(BLOBS, 'readwrite').put(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), id)); return id; },
    async getBlob(id) { if (!id) return null; const v = await req(tx(BLOBS).get(id)); return v ? new Uint8Array(v) : null; },
    async delBlob(id) { if (id) await req(tx(BLOBS, 'readwrite').delete(id)); },
    // ---- page text (for search and the AI): key "<versionKey>|<page>"
    async putPages(vkey, pages) {
      const s = tx(PAGES, 'readwrite');
      pages.forEach((t, i) => s.put(t, vkey + '|' + i));
      await new Promise(res => { s.transaction.oncomplete = res; });
    },
    async getPages(vkey, count) {
      const out = [];
      const s = tx(PAGES);
      for (let i = 0; i < count; i++) out.push((await req(s.get(vkey + '|' + i))) || '');
      return out;
    },
    /** Every page text, for full-text search: [{key, text}] */
    async scanPages(fn) {
      return new Promise((res, rej) => {
        const r = tx(PAGES).openCursor();
        r.onsuccess = () => { const c = r.result; if (!c) return res(); fn(c.key, c.value); c.continue(); };
        r.onerror = () => rej(r.error);
      });
    },

    // ---- backup / restore
    async backup() {
      const out = { app: 'Bidally', version: BD.VERSION, at: BD.nowIso(), records: {}, blobs: {}, pages: {} };
      for (const s of RECORDS) out.records[s] = DB.all(s);
      await new Promise((res, rej) => { const r = tx(BLOBS).openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return res(); out.blobs[c.key] = BD.b64(new Uint8Array(c.value)); c.continue(); }; r.onerror = rej; });
      await DB.scanPages((k, v) => { out.pages[k] = v; });
      const json = new TextEncoder().encode(JSON.stringify(out));
      const gz = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      return new Uint8Array(gz);
    },
    async restore(bytes, { merge = false } = {}) {
      const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      const data = JSON.parse(text);
      if (data.app !== 'Bidally') throw new Error('This is not a Bidally backup file.');
      if (!merge) for (const s of RECORDS.concat([BLOBS, PAGES])) await req(tx(s, 'readwrite').clear());
      for (const s of RECORDS) { const list = data.records[s] || []; if (!merge) mem[s] = new Map(); if (list.length) await DB.putMany(s, list); }
      for (const [k, v] of Object.entries(data.blobs || {})) await DB.putBlob(BD.unb64(v), k);
      const ps = tx(PAGES, 'readwrite'); for (const [k, v] of Object.entries(data.pages || {})) ps.put(v, k);
      await new Promise(res => { ps.transaction.oncomplete = res; });
      BD.emit('data', '*', null);
    },
    async wipe() { for (const s of RECORDS.concat([BLOBS, PAGES])) await req(tx(s, 'readwrite').clear()); for (const s of RECORDS) mem[s] = new Map(); BD.emit('data', '*', null); },
  };

  /** Log what happened on a bid (shown on the bid's activity feed and on Home). */
  BD.log = function (bidId, kind, text, extra) {
    return DB.put('activity', Object.assign({ bidId, kind, text, who: BD.user(), at: BD.nowIso() }, extra || {}));
  };
})();
