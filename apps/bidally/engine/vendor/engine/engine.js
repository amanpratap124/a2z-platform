// Guava PDF engine: the PDF engine the app talks to.
// Copyright (c) 2026 A2Z Millwork Design LLC. All rights reserved.
//
// Pure JavaScript for everything that is objects and bytes (core.js); PDFium (BSD-3/Apache-2.0,
// Google) for drawing pages, reading their text and drawing, flattening, redaction and encryption.
// The API follows the one the app was written against, so the app's own code is unchanged.
import * as C from './core.js';
import { STD, WINANSI, ZAPF } from './stdfonts.js';
import { encodeJPEG, decodeJPEG } from './jpeg.js';
import { zlibSync, unzlibSync } from './fflate.js';
const { PName, PString, PRef, PArray, PDict, PStream, N } = C;

// ================================================================ PDFium
let W, H;   // wrapped functions, raw module (heaps, malloc)
{
  const inBrowser = typeof window === 'object' || typeof WorkerGlobalScope !== 'undefined';
  const url = new URL('./pdfium.wasm', import.meta.url);
  let wasmBinary;
  if (inBrowser) wasmBinary = await (await fetch(url)).arrayBuffer();
  else { const fs = await import('fs'); const b = fs.readFileSync(globalThis.GP_PDFIUM_WASM || url); wasmBinary = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }
  const mod = inBrowser ? await import('./pdfium.js') : await import(globalThis.GP_PDFIUM_NODE || './pdfium-node.js');
  W = await mod.init({ wasmBinary });
  H = W.pdfium;
  W.PDFiumExt_Init();
  // call the compiled functions directly (the generic wrapper checks and converts every argument,
  // which costs more than the work itself for small calls); functions taking text keep the wrapper
  const viaWrapper = new Set(["EPDFAction_CreateGoToNamed", "EPDFAction_CreateURI", "EPDFAnnot_SetIntent", "EPDFAnnot_SetLinkedAnnot", "EPDFAnnot_SetNumberValue", "EPDFAttachment_GetIntegerValue", "EPDFAttachment_SetSubtype", "EPDFNamedDest_Remove", "EPDFNamedDest_SetDest", "EPDF_HasMetaText", "EPDF_SetEncryption", "EPDF_SetMetaText", "EPDF_UnlockOwnerPermissions", "FPDFAnnot_GetLinkedAnnot", "FPDFAnnot_GetNumberValue", "FPDFAnnot_GetStringValue", "FPDFAnnot_GetValueType", "FPDFAnnot_HasKey", "FPDFAnnot_SetStringValue", "FPDFAttachment_GetStringValue", "FPDFAttachment_GetValueType", "FPDFAttachment_HasKey", "FPDFAttachment_SetStringValue", "FPDFAvail_GetDocument", "FPDFPageObjMark_GetParamBlobValue", "FPDFPageObjMark_GetParamFloatValue", "FPDFPageObjMark_GetParamIntValue", "FPDFPageObjMark_GetParamStringValue", "FPDFPageObjMark_GetParamValueType", "FPDFPageObjMark_RemoveParam", "FPDFPageObjMark_SetBlobParam", "FPDFPageObjMark_SetFloatParam", "FPDFPageObjMark_SetIntParam", "FPDFPageObjMark_SetStringParam", "FPDFPageObj_AddMark", "FPDFPageObj_NewTextObj", "FPDFPageObj_SetBlendMode", "FPDFText_LoadCidType2Font", "FPDFText_LoadStandardFont", "FPDF_GetMetaText", "FPDF_GetNamedDestByName", "FPDF_ImportPages", "FPDF_LoadCustomDocument", "FPDF_LoadDocument", "FPDF_LoadMemDocument", "FPDF_LoadMemDocument64", "FPDF_StructElement_Attr_GetValue", "FPDF_StructElement_GetStringAttribute", "FPDF_VIEWERREF_GetName"]);
  const ex = H.wasmExports || H.asm || {};
  const fast = {};
  for (const k of Object.keys(W)) {
    const f = ex[k];
    fast[k] = typeof f === 'function' && !viaWrapper.has(k) ? f : W[k];
  }
  fast.pdfium = H;
  W = fast;
}
const malloc = n => H._malloc(Math.max(1, n)), free = p => H._free(p);
const F64 = (p, i) => H.HEAPF64[(p >> 3) + i], F32 = (p, i) => H.HEAPF32[(p >> 2) + i], I32 = (p, i) => H.HEAP32[(p >> 2) + i];
// scratch memory for calls into PDFium: one block, used like a stack (no allocation per call)
const SCR_SIZE = 1 << 16; let SCR = 0, scrTop = 0;
function withMem(n, fn) {
  n = (n + 7) & ~7;
  if (!SCR) SCR = malloc(SCR_SIZE);
  if (scrTop + n > SCR_SIZE) { const p = malloc(n); try { return fn(p); } finally { free(p); } }
  const p = SCR + scrTop; scrTop += n;
  try { return fn(p); } finally { scrTop -= n; }
}
function putMatrix(p, m) { for (let i = 0; i < 6; i++) H.HEAPF32[(p >> 2) + i] = m[i]; }
function pfSave(h, flags = 0) {
  const fw = W.PDFiumExt_OpenFileWriter();
  try {
    if (!W.PDFiumExt_SaveAsCopy(h, fw)) throw new Error('could not save');
    const n = W.PDFiumExt_GetFileWriterSize(fw), p = malloc(n);
    try { W.PDFiumExt_GetFileWriterData(fw, p, n); return H.HEAPU8.slice(p, p + n); } finally { free(p); }
  } finally { W.PDFiumExt_CloseFileWriter(fw); }
}
class PfDoc {
  constructor(bytes, password) {
    this.mem = malloc(bytes.length); H.HEAPU8.set(bytes, this.mem);
    this.h = W.FPDF_LoadMemDocument(this.mem, bytes.length, password || '');
    if (!this.h) { const err = W.FPDF_GetLastError(); free(this.mem); this.mem = 0; const e = new Error(err === 4 ? 'password' : 'cannot open document'); e.code = err; throw e; }
    this.pages = new Map(); this.texts = new Map();
  }
  page(i) {
    let p = this.pages.get(i);
    if (!p) { p = W.FPDF_LoadPage(this.h, i); if (!p) throw new Error('cannot load page ' + (i + 1)); this.pages.set(i, p); if (this.pages.size > 24) this._drop(this.pages.keys().next().value); }
    return p;
  }
  text(i) {
    let t = this.texts.get(i);
    if (!t) { t = W.FPDFText_LoadPage(this.page(i)); this.texts.set(i, t); }
    return t;
  }
  _drop(i) { const t = this.texts.get(i); if (t) { W.FPDFText_ClosePage(t); this.texts.delete(i); } const p = this.pages.get(i); if (p) { W.FPDF_ClosePage(p); this.pages.delete(i); } }
  reloadPage(i) { this._drop(i); }
  close() { if (!this.h) return; for (const i of [...this.pages.keys()]) this._drop(i); W.FPDF_CloseDocument(this.h); this.h = 0; if (this.mem) free(this.mem); this.mem = 0; }
  save() { return pfSave(this.h); }
}

// ================================================================ geometry
export const Matrix = {
  identity: [1, 0, 0, 1, 0, 0],
  scale: (sx, sy) => [sx, 0, 0, sy, 0, 0],
  translate: (tx, ty) => [1, 0, 0, 1, tx, ty],
  rotate: d => { while (d < 0) d += 360; while (d >= 360) d -= 360; let s = 0, c = 0; if (Math.abs(d) < 1e-6) c = 1; else if (Math.abs(d - 90) < 1e-6) s = 1; else if (Math.abs(d - 180) < 1e-6) c = -1; else if (Math.abs(d - 270) < 1e-6) s = -1; else { s = Math.sin(d * Math.PI / 180); c = Math.cos(d * Math.PI / 180); } return [c, s, -s, c, 0, 0]; },
  concat: (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]],
  invert: m => { const det = m[0] * m[3] - m[1] * m[2]; if (!det) return m.slice(); const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det; return [a, b, c, d, -m[4] * a - m[5] * c, -m[4] * b - m[5] * d]; },
};
export const Rect = {
  empty: [0x80000000, 0x80000000, 0x7fffff80, 0x7fffff80],
  transform: (r, m) => { const p = [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]].map(q => tp(q, m)); return [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))]; },
  isEmpty: r => r[0] >= r[2] || r[1] >= r[3],
};
export const Point = { transform: (p, m) => tp(p, m) };
const tp = (p, m) => [p[0] * m[0] + p[1] * m[2] + m[4], p[0] * m[1] + p[1] * m[3] + m[5]];
const normR = r => [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];

// ================================================================ Buffer
export class Buffer {
  constructor(arg) { this.b = arg instanceof Uint8Array ? arg : typeof arg === 'string' ? C.utf8(arg) : arg instanceof ArrayBuffer ? new Uint8Array(arg) : new Uint8Array(0); this.parts = null; }
  _flat() { if (this.parts) { const n = this.parts.reduce((s, p) => s + p.length, this.b.length), o = new Uint8Array(n); o.set(this.b); let k = this.b.length; for (const p of this.parts) { o.set(p, k); k += p.length; } this.b = o; this.parts = null; } return this.b; }
  getLength() { return this._flat().length; }
  readByte(i) { return this._flat()[i]; }
  write(s) { (this.parts || (this.parts = [])).push(typeof s === 'string' ? C.utf8(s) : s); }
  writeLine(s) { this.write(s + '\n'); }
  writeBuffer(b) { this.write(b instanceof Buffer ? b.asUint8Array() : b); }
  writeByte(c) { this.write(Uint8Array.of(c)); }
  asUint8Array() { return this._flat(); }
  asString() { return C.fromUtf8(this._flat()); }
  slice(a, b) { return new Buffer(this._flat().slice(a, b)); }
  destroy() { }
}
const toBytes = b => b instanceof Buffer ? b.asUint8Array() : b instanceof Uint8Array ? b : b instanceof ArrayBuffer ? new Uint8Array(b) : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : typeof b === 'string' ? C.utf8(b) : new Uint8Array(0);

// ================================================================ colour spaces
export class ColorSpace {
  constructor(name, n) { this.name = name; this.n = n; }
  getName() { return this.name; } getNumberOfComponents() { return this.n; }
  isGray() { return this.n === 1; } isRGB() { return this.name === 'DeviceRGB'; } isCMYK() { return this.n === 4; }
  toString() { return '[ColorSpace ' + this.name + ']'; }
  destroy() { }
}
ColorSpace.DeviceGray = new ColorSpace('DeviceGray', 1);
ColorSpace.DeviceRGB = new ColorSpace('DeviceRGB', 3);
ColorSpace.DeviceBGR = new ColorSpace('DeviceBGR', 3);
ColorSpace.DeviceCMYK = new ColorSpace('DeviceCMYK', 4);

// ================================================================ PDF objects
/** stamp the indirect object that owns a direct container (so a change marks it changed) */
function own(node, num) {
  if (num == null || node == null || typeof node !== 'object' || node instanceof PRef || node instanceof PName || node instanceof PString) return;
  if (node._own === num) return;
  node._own = num;
  if (node instanceof PArray) node.items.forEach(x => own(x, num));
  else if (node instanceof PDict) node.map.forEach(x => own(x, num));
  else if (node instanceof PStream) own(node.dict, num);
}
export class PDFObject {
  constructor(doc, node, owner) {
    this._doc = doc; this.__pdfnode = node === undefined ? null : node;
    if (owner != null) own(node, owner);
  }
  get _n() { return this.__pdfnode; }
  get _r() { const n = this.__pdfnode; return n instanceof PRef ? this._doc._store.get(n) : n; }
  _ownerNum() { const n = this.__pdfnode; if (n instanceof PRef) return n.num; return n && n._own; }
  _touch() { const s = this._doc._store, o = this._ownerNum(); s.touch(o == null ? undefined : o); }
  _wrap(node) { const n = this.__pdfnode; const o = n instanceof PRef ? n.num : n && n._own; return new PDFObject(this._doc, node, o); }
  isNull() { return this._r == null; }
  isIndirect() { return this.__pdfnode instanceof PRef; }
  isBoolean() { return typeof this._r === 'boolean'; }
  isInteger() { return Number.isInteger(this._r); }
  isReal() { return typeof this._r === 'number' && !Number.isInteger(this._r); }
  isNumber() { return typeof this._r === 'number'; }
  isName() { return this._r instanceof PName; }
  isString() { return this._r instanceof PString; }
  isArray() { return this._r instanceof PArray; }
  isDictionary() { const r = this._r; return r instanceof PDict || r instanceof PStream; }
  isStream() { return this._r instanceof PStream; }
  asIndirect() { const n = this.__pdfnode; return n instanceof PRef ? n.num : 0; }
  asBoolean() { return this._r === true; }
  asNumber() { const r = this._r; return typeof r === 'number' ? r : 0; }
  asName() { const r = this._r; return r instanceof PName ? r.n : ''; }
  asString() { const r = this._r; return r instanceof PString ? C.decodeText(r.b) : r instanceof PName ? r.n : ''; }
  asByteString() { const r = this._r; return r instanceof PString ? r.b.slice() : new Uint8Array(0); }
  resolve() { const n = this.__pdfnode; if (!(n instanceof PRef)) return this; return new PDFObject(this._doc, this._doc._store.get(n), n.num); }
  _dictOf() { const r = this._r; return r instanceof PStream ? r.dict : r instanceof PDict ? r : null; }
  get length() { const r = this._r; return r instanceof PArray ? r.items.length : r instanceof PDict ? r.map.size : r instanceof PStream ? r.dict.map.size : 0; }
  _get1(k) {
    const r = this._r, own = this.__pdfnode instanceof PRef ? this.__pdfnode.num : this.__pdfnode && this.__pdfnode._own;
    let v = null;
    if (r instanceof PArray) { const i = typeof k === 'number' ? k : parseInt(k, 10); v = r.items[i]; }
    else { const d = r instanceof PStream ? r.dict : r; if (d instanceof PDict) v = d.map.get(k instanceof PDFObject ? k.asName() : String(k)); }
    return new PDFObject(this._doc, v === undefined ? null : v, own);
  }
  get(...path) { let o = this; for (const k of path) { o = o._get1(k); } return o; }
  getInheritable(key) {
    let o = this, k = 0;
    while (o && !o.isNull() && k++ < 32) { const v = o.get(key); if (!v.isNull()) return v; o = o.get('Parent'); }
    return new PDFObject(this._doc, null);
  }
  _node(v) {
    let x = v instanceof PDFObject ? v.__pdfnode : C.fromJS(v);
    if (v instanceof PDFObject && v._doc !== this._doc && v._doc) x = this._doc._graft(v);
    return x;
  }
  put(key, value) {
    const r = this._r, x = this._node(value), o = this._ownerNum();
    if (r instanceof PArray) { const i = typeof key === 'number' ? key : parseInt(key, 10); r.items[i] = x; }
    else { const d = r instanceof PStream ? r.dict : r; if (!(d instanceof PDict)) throw new Error('not a dictionary'); d.map.set(key instanceof PDFObject ? key.asName() : String(key), x); }
    if (o != null) own(x, o);
    this._touch();
    return value;
  }
  push(value) {
    const r = this._r; if (!(r instanceof PArray)) throw new Error('not an array');
    const x = this._node(value); r.items.push(x); const o = this._ownerNum(); if (o != null) own(x, o); this._touch();
  }
  delete(key) {
    const r = this._r;
    if (r instanceof PArray) r.items.splice(typeof key === 'number' ? key : parseInt(key, 10), 1);
    else { const d = r instanceof PStream ? r.dict : r; if (d instanceof PDict) d.map.delete(key instanceof PDFObject ? key.asName() : String(key)); }
    this._touch();
  }
  forEach(fn) {
    const r = this._r;
    if (r instanceof PArray) r.items.forEach((x, i) => fn(this._get1(i), i, this));
    else { const d = this._dictOf(); if (d) for (const k of [...d.map.keys()]) fn(this._get1(k), k, this); }
  }
  readStream() { const r = this._r; if (!(r instanceof PStream)) throw new Error('not a stream'); return new Buffer(C.decodeStream(r.raw, r.dict, x => this._doc._store.get(x))); }
  readRawStream() { const r = this._r; if (!(r instanceof PStream)) throw new Error('not a stream'); return new Buffer(r.raw.slice()); }
  writeStream(buf) {
    const r = this._r; if (!(r instanceof PStream)) throw new Error('not a stream');
    r.raw = toBytes(buf instanceof Buffer ? buf.asUint8Array() : buf); r.dict.map.delete('Filter'); r.dict.map.delete('DecodeParms'); r.dict.map.set('Length', r.raw.length);
    this._touch();
  }
  writeRawStream(buf) { const r = this._r; if (!(r instanceof PStream)) throw new Error('not a stream'); r.raw = toBytes(buf); r.dict.map.set('Length', r.raw.length); this._touch(); }
  writeObject(obj) { const n = this.__pdfnode; if (n instanceof PRef) this._doc._store.set(n.num, this._node(obj)); }
  valueOf() { const r = this._r; if (r == null) return null; if (typeof r === 'number' || typeof r === 'boolean') return r; if (r instanceof PName) return r.n; if (r instanceof PString) return C.decodeText(r.b); return this; }
  toString(tight = true) { const n = this.__pdfnode; return n instanceof PRef ? n.num + ' 0 R' : C.serialize(n, null, tight); }
  asJS(seen) {
    const r = this._r;
    if (r == null || typeof r !== 'object') return r;
    if (r instanceof PName) return r.n;
    if (r instanceof PString) return C.decodeText(r.b);
    seen = seen || new Set();
    if (this.__pdfnode instanceof PRef) { if (seen.has(this.__pdfnode.num)) return null; seen.add(this.__pdfnode.num); }
    if (r instanceof PArray) return r.items.map((x, i) => this._get1(i).asJS(seen));
    const o = {}; this.forEach((v, k) => { o[k] = v.asJS(seen); }); return o;
  }
  destroy() { }
}
const nullObj = doc => new PDFObject(doc, null);

// ================================================================ documents
const isStd = n => !!STD[n];
const STD_ALIAS = { Helv: 'Helvetica', TiRo: 'Times-Roman', Cour: 'Courier', Arial: 'Helvetica', 'Times': 'Times-Roman', 'Times New Roman': 'Times-Roman', ZaDb: 'ZapfDingbats', Symb: 'Symbol' };
const pdfDate = d => { const z = n => String(n).padStart(2, '0'); return `D:${d.getUTCFullYear()}${z(d.getUTCMonth() + 1)}${z(d.getUTCDate())}${z(d.getUTCHours())}${z(d.getUTCMinutes())}${z(d.getUTCSeconds())}Z`; };
const parseDate = s => {
  const m = /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Z+\-'])?(\d{2})?'?(\d{2})?/.exec(s || '');
  if (!m) return null;
  let t = Date.UTC(+m[1], (+m[2] || 1) - 1, +m[3] || 1, +m[4] || 0, +m[5] || 0, +m[6] || 0);
  if (m[7] === '+' || m[7] === '-') t -= (m[7] === '+' ? 1 : -1) * ((+m[8] || 0) * 60 + (+m[9] || 0)) * 60000;
  return new Date(t);
};

export class Document {
  static openDocument(from, magic) {
    if (typeof from === 'string') throw new Error('opening by file name is not supported here');
    return new PDFDocument(toBytes(from));
  }
  isPDF() { return true; }
  asPDF() { return this instanceof PDFDocument ? this : null; }
  destroy() { }
}

export class PDFDocument extends Document {
  constructor(arg) {
    super();
    this._crypt = null; this._needsPw = false; this._pfc = null; this._pages = null; this._outline = undefined;
    if (arg instanceof Uint8Array || arg instanceof ArrayBuffer || arg instanceof Buffer) this._open(toBytes(arg));
    else this._blank();
  }
  _blank() {
    const s = this._store = new C.Store(null);
    const pages = s.add(new PDict(new Map([['Type', N('Pages')], ['Kids', new PArray([])], ['Count', 0]])));
    const root = s.add(new PDict(new Map([['Type', N('Catalog')], ['Pages', pages]])));
    s.trailer = new PDict(new Map([['Root', root]]));
  }
  _open(bytes) {
    this._orig = bytes;
    let st;
    try { st = new C.Store(bytes); } catch (e) { throw new Error('This file is not a PDF that can be read'); }
    if (st.trailer.get('Encrypt')) {
      this._store = st;
      try { this._decrypt(''); } catch (e) { if (e.code === 4 || e.message === 'password') { this._needsPw = true; this._blankKeep(st); } else throw e; }
    } else this._store = st;
  }
  _blankKeep(st) { const keep = this._orig; this._blank(); this._orig = keep; }
  _decrypt(pw) {
    const pf = new PfDoc(this._orig, pw);
    try {
      const perms = W.FPDF_GetDocPermissions(pf.h);
      const rev = W.FPDF_GetSecurityHandlerRevision(pf.h);
      W.EPDF_RemoveEncryption(pf.h);
      const plain = pf.save();
      this._store = new C.Store(plain);
      this._store.trailer.map.delete('Encrypt');
      this._crypt = { user: pw, owner: pw, perms, rev };
    } finally { pf.close(); }
    this._pages = null; this._dropPf();
  }
  needsPassword() { return this._needsPw; }
  authenticatePassword(pw) {
    if (!this._needsPw) return 1;
    try { this._decrypt(pw || ''); this._needsPw = false; return 2; } catch (e) { return 0; }
  }
  hasPermission(p) { return true; }
  getVersion() { return Math.round(parseFloat(this._store.version) * 10); }
  wasRepaired() { return this._store.repaired; }
  countObjects() { return this._store.count(); }
  getTrailer() { return new PDFObject(this, this._store.trailer); }
  _root() { return this.getTrailer().get('Root'); }
  getLanguage() { return this._root().get('Lang').asString(); }
  setLanguage(l) { this._root().put('Lang', this.newString(l)); }
  // ---- making objects
  newNull() { return nullObj(this); }
  newBoolean(v) { return new PDFObject(this, !!v); }
  newInteger(v) { return new PDFObject(this, Math.trunc(v)); }
  newReal(v) { return new PDFObject(this, +v); }
  newName(v) { return new PDFObject(this, N(String(v))); }
  newString(v) { return new PDFObject(this, new PString(C.encodeText(String(v)))); }
  newByteString(v) { return new PDFObject(this, new PString(toBytes(v).slice())); }
  newIndirect(num) { return new PDFObject(this, new PRef(num, 0)); }
  newArray() { return new PDFObject(this, new PArray([])); }
  newDictionary() { return new PDFObject(this, new PDict(new Map())); }
  newGraftMap() { const map = new Map(); return { graftObject: o => this._graft(o, map), graftPage: (to, src, i) => this.graftPage(to, src, i, map), destroy() { } }; }
  createObject() { return new PDFObject(this, this._store.add(null)); }
  addObject(obj) {
    if (obj instanceof PDFObject && obj.__pdfnode instanceof PRef && obj._doc === this) return obj;
    const node = obj instanceof PDFObject ? (obj._doc === this ? obj.__pdfnode : this._graft(obj)) : C.fromJS(obj);
    const ref = this._store.add(node); own(node, ref.num);
    return new PDFObject(this, ref);
  }
  addStream(buf, obj) { return this._addStream(toBytes(buf).slice(), obj, false); }
  addRawStream(buf, obj) { return this._addStream(toBytes(buf).slice(), obj, true); }
  _addStream(data, obj, raw) {
    let d = obj instanceof PDFObject ? obj._r : C.fromJS(obj || {});
    if (!(d instanceof PDict)) d = new PDict(new Map());
    else d = new PDict(new Map(d.map));
    if (!raw) { d.map.delete('Filter'); d.map.delete('DecodeParms'); }
    d.map.set('Length', data.length);
    const ref = this._store.add(new PStream(d, data)); own(d, ref.num);
    return new PDFObject(this, ref);
  }
  deleteObject(num) { if (num instanceof PDFObject) num = num.asIndirect(); this._store.remove(num); }
  /** copy an object (and everything it refers to) from another document */
  _graft(obj, map) {
    const src = obj._doc; if (src === this) return obj.__pdfnode;
    map = map || new Map();
    const ss = src._store, ds = this._store;
    const copy = v => {
      if (v instanceof PRef) {
        if (map.has(v.num)) return map.get(v.num);
        const ref = ds.add(null); map.set(v.num, ref);
        const val = copy(ss.getRaw(v.num)); ds.set(ref.num, val); own(val, ref.num);
        return ref;
      }
      if (v instanceof PArray) return new PArray(v.items.map(copy));
      if (v instanceof PDict) { const m = new Map(); for (const [k, x] of v.map) { if (k === 'Parent' && v.get('Type') === N('Page')) continue; m.set(k, copy(x)); } return new PDict(m); }
      if (v instanceof PStream) return new PStream(copy(v.dict), v.raw);
      return v;
    };
    return copy(obj.__pdfnode);
  }
  graftObject(obj) { return new PDFObject(this, this._graft(obj)); }
  // ---- pages
  _pageRefs() {
    if (this._pages) return this._pages;
    const s = this._store, out = [], seen = new Set();
    const walk = (ref, depth) => {
      if (depth > 64) return;
      const node = s.get(ref);
      if (!(node instanceof PDict)) return;
      if (ref instanceof PRef) { if (seen.has(ref.num)) return; seen.add(ref.num); }
      const kids = s.get(node.get('Kids'));
      const t = node.get('Type');
      if (kids instanceof PArray && t !== N('Page')) { for (const k of kids.items) walk(k, depth + 1); }
      else if (ref instanceof PRef) out.push(ref);
    };
    walk(s.get(s.trailer.get('Root')) instanceof PDict ? s.get(s.trailer.get('Root')).get('Pages') : null, 0);
    return (this._pages = out);
  }
  countPages() { return this._pageRefs().length; }
  findPage(i) { const r = this._pageRefs()[i]; if (!r) throw new Error('page ' + (i + 1) + ' not found'); return new PDFObject(this, r); }
  loadPage(i) { const r = this._pageRefs()[i]; if (!r) throw new Error('page ' + (i + 1) + ' not found'); return new PDFPage(this, r); }
  _pageIndex(ref) { const l = this._pageRefs(); for (let i = 0; i < l.length; i++) if (l[i].num === ref.num) return i; return -1; }
  /** the page tree as one flat list (inherited entries pushed down to the pages) */
  _flatten() {
    const s = this._store, refs = this._pageRefs().slice();
    const root = s.get(s.trailer.get('Root'));
    let pagesRef = root.get('Pages');
    for (const r of refs) {
      const pg = s.getRaw(r.num);
      for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
        if (pg.map.has(k)) continue;
        const v = new PDFObject(this, r).getInheritable(k);
        if (!v.isNull()) { pg.map.set(k, v.__pdfnode); s.touch(r.num); }
      }
    }
    if (!(pagesRef instanceof PRef)) { pagesRef = s.add(new PDict(new Map([['Type', N('Pages')]]))); root.map.set('Pages', pagesRef); s.touch(s.trailer.get('Root').num); }
    const pages = s.getRaw(pagesRef.num);
    for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate', 'Parent']) pages.map.delete(k);
    this._setKids(pagesRef, refs);
    return pagesRef;
  }
  _setKids(pagesRef, refs) {
    const s = this._store, pages = s.getRaw(pagesRef.num);
    pages.map.set('Kids', new PArray(refs.slice()));
    pages.map.set('Count', refs.length);
    s.touch(pagesRef.num);
    for (const r of refs) { const pg = s.getRaw(r.num); if (pg instanceof PDict) { const p = pg.get('Parent'); if (!(p instanceof PRef) || p.num !== pagesRef.num) { pg.map.set('Parent', pagesRef); s.touch(r.num); } } }
    this._pages = null; this._dropPf();
  }
  addPage(mediabox, rotate, resources, contents) {
    const s = this._store;
    const res = resources instanceof PDFObject ? resources.__pdfnode : C.fromJS(resources || {});
    const body = toBytes(contents || '');
    const cref = s.add(new PStream(new PDict(new Map([['Length', body.length]])), body.slice()));
    const pg = new PDict(new Map([['Type', N('Page')], ['MediaBox', C.fromJS(Array.from(mediabox))], ['Rotate', rotate | 0], ['Resources', res], ['Contents', cref]]));
    const ref = s.add(pg); own(pg, ref.num);
    return new PDFObject(this, ref);
  }
  insertPage(at, obj) {
    const ref = obj.__pdfnode instanceof PRef ? obj.__pdfnode : this.addObject(obj).__pdfnode;
    const pagesRef = this._flatten(), refs = this._pageRefs().slice();
    if (at < 0 || at > refs.length) at = refs.length;
    refs.splice(at, 0, ref);
    this._setKids(pagesRef, refs);
    return obj;
  }
  deletePage(at) { const pagesRef = this._flatten(), refs = this._pageRefs().slice(); refs.splice(at, 1); this._setKids(pagesRef, refs); }
  deletePages(a, b) { for (let i = b - 1; i >= a; i--) this.deletePage(i); }
  rearrangePages(list) {
    const pagesRef = this._flatten(), refs = this._pageRefs().slice(), used = new Set(), out = [];
    for (const i of list) {
      let r = refs[i]; if (!r) continue;
      if (used.has(r.num)) { r = this._store.add(this._cloneNode(this._store.getRaw(r.num))); }
      used.add(r.num); out.push(r);
    }
    this._setKids(pagesRef, out);
    this._fixDestsAfterRearrange && this._fixDestsAfterRearrange();
  }
  _cloneNode(v) { if (v instanceof PArray) return new PArray(v.items.map(x => this._cloneNode(x))); if (v instanceof PDict) return new PDict(new Map([...v.map].map(([k, x]) => [k, this._cloneNode(x)]))); if (v instanceof PStream) return new PStream(this._cloneNode(v.dict), v.raw); return v; }
  graftPage(to, src, srcIndex, map) {
    const sp = src.findPage(srcIndex);
    const node = src._store.getRaw(sp.asIndirect());
    // inherited entries travel with the page
    const d = new PDict(new Map(node.map));
    for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) if (!d.map.has(k)) { const v = sp.getInheritable(k); if (!v.isNull()) d.map.set(k, v.__pdfnode); }
    d.map.delete('Parent'); d.map.delete('B'); d.map.delete('StructParents');
    // links into the source document's other pages cannot follow it
    const tmp = new PDFObject(src, d);
    const copied = this._graft(tmp, map || new Map());
    const ref = this._store.add(copied); own(copied, ref.num);
    // drop annotations whose destinations pointed at pages of the other document (they would be dangling)
    this.insertPage(to, new PDFObject(this, ref));
    return new PDFObject(this, ref);
  }
  // ---- fonts and images
  addSimpleFont(font, encoding) {
    const name = font instanceof Font ? font.getName() : String(font);
    const base = STD_ALIAS[name] || (isStd(name) ? name : null);
    const key = 'font:' + (base || name);
    this._fontCache = this._fontCache || new Map();
    const c = this._fontCache.get(key);
    if (c && this._store.has(c.num)) return new PDFObject(this, c);
    let d;
    if (base) {
      d = new PDict(new Map([['Type', N('Font')], ['Subtype', N('Type1')], ['BaseFont', N(base)]]));
      if (base !== 'Symbol' && base !== 'ZapfDingbats') d.map.set('Encoding', N('WinAnsiEncoding'));
    } else if (font instanceof Font && font._data) d = embedTrueType(this, font);
    else d = new PDict(new Map([['Type', N('Font')], ['Subtype', N('Type1')], ['BaseFont', N('Helvetica')], ['Encoding', N('WinAnsiEncoding')]]));
    const ref = this._store.add(d); own(d, ref.num);
    this._fontCache.set(key, ref);
    return new PDFObject(this, ref);
  }
  addFont(font) { return this.addSimpleFont(font); }
  addCJKFont(font) { return this.addSimpleFont(font); }
  addImage(image) {
    const x = image._toXObject(this);
    const ref = this._store.add(x); own(x, ref.num);
    return new PDFObject(this, ref);
  }
  loadImage(ref) { const o = ref instanceof PDFObject ? ref.resolve() : this.newIndirect(ref).resolve(); return Image._fromXObject(this, o); }
  // ---- embedded files
  addEmbeddedFile(filename, mimetype, contents, created, modified, checksum) {
    const data = toBytes(contents).slice();
    const params = new Map([['Size', data.length]]);
    if (created) params.set('CreationDate', new PString(C.latin1(pdfDate(created))));
    if (modified) params.set('ModDate', new PString(C.latin1(pdfDate(modified))));
    const ef = this._store.add(new PStream(new PDict(new Map([['Type', N('EmbeddedFile')], ['Subtype', N(mimetype || 'application/octet-stream')], ['Params', new PDict(params)], ['Length', data.length]])), data));
    const fs = new PDict(new Map([['Type', N('Filespec')], ['F', new PString(C.encodeText(filename))], ['UF', new PString(C.encodeText(filename))], ['EF', new PDict(new Map([['F', ef], ['UF', ef]]))]]));
    const ref = this._store.add(fs); own(fs, ref.num);
    return new PDFObject(this, ref);
  }
  isEmbeddedFile(fs) { const o = fs.resolve(); return o.get('Type').asName() === 'Filespec' && !o.get('EF').isNull(); }
  getFilespecParams(fs) {
    const o = fs.resolve(), ef = o.get('EF', 'F').isNull() ? o.get('EF', 'UF') : o.get('EF', 'F');
    const p = ef.get('Params');
    return { filename: (o.get('UF').isNull() ? o.get('F') : o.get('UF')).asString(), mimetype: ef.get('Subtype').asName().replace(/#2F/gi, '/'), size: p.get('Size').asNumber() || (ef.isStream() ? ef.readStream().getLength() : 0), creationDate: parseDate(p.get('CreationDate').asString()), modificationDate: parseDate(p.get('ModDate').asString()) };
  }
  getEmbeddedFileContents(fs) { const o = fs.resolve(); const ef = o.get('EF', 'F').isNull() ? o.get('EF', 'UF') : o.get('EF', 'F'); return ef.isStream() ? ef.readStream() : null; }
  _nameTree(tree) {
    const out = {}, seen = new Set();
    const walk = (n, d) => {
      if (n.isNull() || d > 32) return; if (n.isIndirect()) { if (seen.has(n.asIndirect())) return; seen.add(n.asIndirect()); }
      const names = n.get('Names');
      if (names.isArray()) for (let i = 0; i + 1 < names.length; i += 2) out[names.get(i).asString()] = names.get(i + 1);
      const kids = n.get('Kids'); if (kids.isArray()) for (let i = 0; i < kids.length; i++) walk(kids.get(i), d + 1);
    };
    walk(this._root().get('Names', tree), 0);
    return out;
  }
  loadNameTree(t) { return this._nameTree(t); }
  getEmbeddedFiles() { return this._nameTree('EmbeddedFiles'); }
  _writeNameTree(tree, obj) {
    const root = this._root();
    let names = root.get('Names'); if (names.isNull()) { root.put('Names', this.newDictionary()); names = root.get('Names'); }
    const keys = Object.keys(obj).sort();
    if (!keys.length) { names.delete(tree); return; }
    const arr = this.newArray();
    for (const k of keys) { arr.push(this.newString(k)); arr.push(obj[k]); }
    const d = this.addObject({}); d.put('Names', arr);
    names.put(tree, d);
  }
  insertEmbeddedFile(name, fs) { const all = this.getEmbeddedFiles(); all[name] = fs; this._writeNameTree('EmbeddedFiles', all); }
  deleteEmbeddedFile(name) { const all = this.getEmbeddedFiles(); delete all[name]; this._writeNameTree('EmbeddedFiles', all); }
  // ---- metadata
  getMetaData(key) {
    if (key === 'format') return 'PDF ' + this._store.version;
    if (key === 'encryption') return this._crypt ? (this._crypt.rev >= 5 ? 'Standard V5 R6 256-bit AES' : this._crypt.rev === 4 ? 'Standard V4 R4 128-bit AES' : 'Standard RC4') : 'None';
    if (key.startsWith('info:')) { const v = this.getTrailer().get('Info', key.slice(5)); return v.isNull() ? undefined : v.asString(); }
    return undefined;
  }
  setMetaData(key, value) {
    if (!key.startsWith('info:')) return;
    const t = this.getTrailer();
    let info = t.get('Info');
    if (info.isNull()) { info = this.addObject({}); t.put('Info', info); }
    if (value == null || value === '') info.delete(key.slice(5)); else info.put(key.slice(5), this.newString(value));
  }
  // ---- saving
  saveToBuffer(options) { return new Buffer(this._save(typeof options === 'string' ? options : '')); }
  save(name, options) { throw new Error('use saveToBuffer'); }
  _save(opts) {
    const o = {}; String(opts || '').split(',').map(x => x.trim()).filter(Boolean).forEach(x => { const [k, ...v] = x.split('='); o[k] = v.length ? v.join('=') : 'yes'; });
    const garbage = o.garbage ? (o.garbage === 'compact' || o.garbage === 'deduplicate' ? 3 : o.garbage === 'yes' ? 1 : +o.garbage || 1) : 0;
    let bytes = C.write(this._store, { garbage, compact: garbage >= 2, compress: o.compress === 'yes' || o['compress-images'] === 'yes', decompress: o.decompress === 'yes' });
    // encryption: kept unless told otherwise
    let enc = o.encrypt;
    let user = o['user-password'], owner = o['owner-password'], perms = o.permissions != null ? (+o.permissions | 0) : -1;
    if (!enc && this._crypt && o.decrypt !== 'yes') { enc = 'keep'; user = this._crypt.user; owner = this._crypt.owner; perms = this._crypt.perms; }
    if (enc && enc !== 'none' && enc !== 'no' && (user || owner)) {
      const pf = new PfDoc(bytes, '');
      try { if (!W.EPDF_SetEncryption(pf.h, user || '', owner || user || '', perms)) throw new Error('could not encrypt'); bytes = pf.save(); } finally { pf.close(); }
    }
    return bytes;
  }
  // ---- PDFium copy of this document, kept current
  _pf() {
    const v = this._store.ver;
    if (this._pfc && this._pfc.ver === v) return this._pfc.pf;
    this._dropPf();
    const bytes = C.write(this._store, {});
    this._pfc = { ver: v, pf: new PfDoc(bytes, '') };
    return this._pfc.pf;
  }
  _dropPf() { if (this._pfc) { try { this._pfc.pf.close(); } catch (e) { } this._pfc = null; } }
  /** replace this document's objects with PDFium's result (after flattening, redaction) */
  _adopt(bytes) {
    const st = new C.Store(bytes);
    st.ver = this._store.ver + 1;
    st.trailer.map.delete('Encrypt');
    this._store = st; this._pages = null; this._dropPf(); this._outline = undefined;
  }
  // ---- undo journal (the app keeps its own undo)
  enableJournal() { } canUndo() { return false; } canRedo() { return false; } undo() { } redo() { }
  beginOperation() { } beginImplicitOperation() { } endOperation() { } abandonOperation() { }
  hasUnsavedChanges() { return this._store.dirty.size > 0; }
  canBeSavedIncrementally() { return false; }
  isJSSupported() { return false; } enableJS() { } disableJS() { } setJSEventListener() { }
  subsetFonts() { }
}

// ================================================================ page transform (as the app expects it)
function pageCtm(pobj) {
  const box = (k, d) => { const v = pobj.getInheritable(k); return v.isArray() && v.length >= 4 ? normR([0, 1, 2, 3].map(i => v.get(i).asNumber())) : d; };
  const media = box('MediaBox', [0, 0, 612, 792]);
  let crop = box('CropBox', media);
  crop = [Math.max(crop[0], media[0]), Math.max(crop[1], media[1]), Math.min(crop[2], media[2]), Math.min(crop[3], media[3])];
  if (crop[0] >= crop[2] || crop[1] >= crop[3]) crop = media;
  let rot = pobj.getInheritable('Rotate').asNumber() | 0;
  rot = ((Math.round(rot / 90) * 90) % 360 + 360) % 360;
  let ctm = Matrix.concat(Matrix.rotate(-rot), Matrix.scale(1, -1));
  const real = Rect.transform(crop, ctm);
  ctm = Matrix.concat(ctm, Matrix.translate(-real[0], -real[1]));
  return { ctm, media, crop, rot };
}

// ================================================================ links
const fmtG = v => String(Math.round(v * 1000) / 1000);
PDFDocument.prototype.formatLinkURI = function (dest) {
  const p = (dest.page | 0) + 1;
  switch (dest.type) {
    case 'Fit': return `#page=${p}&view=Fit`;
    case 'FitB': return `#page=${p}&view=FitB`;
    case 'FitH': return `#page=${p}&view=FitH,${fmtG(dest.y || 0)}`;
    case 'FitBH': return `#page=${p}&view=FitBH,${fmtG(dest.y || 0)}`;
    case 'FitV': return `#page=${p}&view=FitV,${fmtG(dest.x || 0)}`;
    case 'FitBV': return `#page=${p}&view=FitBV,${fmtG(dest.x || 0)}`;
    case 'FitR': return `#page=${p}&viewrect=${fmtG(dest.x || 0)},${fmtG(dest.y || 0)},${fmtG(dest.width || 0)},${fmtG(dest.height || 0)}`;
    default: return dest.zoom || dest.x || dest.y ? `#page=${p}&zoom=${fmtG(dest.zoom || 100)},${fmtG(dest.x || 0)},${fmtG(dest.y || 0)}` : `#page=${p}`;
  }
};
PDFDocument.prototype.resolveLinkDestination = function (uri) {
  const out = { type: 'XYZ', chapter: 0, page: -1, x: NaN, y: NaN, width: NaN, height: NaN, zoom: NaN };
  if (typeof uri !== 'string') uri = uri && uri.getURI ? uri.getURI() : '';
  if (!uri.startsWith('#')) return out;
  const q = new URLSearchParams(uri.slice(1));
  if (q.get('nameddest')) { const d = this._namedDest(q.get('nameddest')); return d ? this._destToObj(d) : out; }
  if (q.get('page')) out.page = (parseInt(q.get('page'), 10) || 1) - 1;
  else if (/^#\d+/.test(uri)) out.page = parseInt(uri.slice(1), 10) - 1;
  const v = q.get('view'), r = q.get('viewrect'), z = q.get('zoom');
  if (r) { const a = r.split(',').map(Number); Object.assign(out, { type: 'FitR', x: a[0], y: a[1], width: a[2], height: a[3] }); }
  else if (v) { const a = v.split(','); out.type = a[0]; if (/H$/.test(a[0])) out.y = +a[1]; if (/V$/.test(a[0])) out.x = +a[1]; }
  else if (z) { const a = z.split(',').map(Number); Object.assign(out, { type: 'XYZ', zoom: a[0], x: a[1], y: a[2] }); }
  return out;
};
PDFDocument.prototype.resolveLink = function (uri) { if (uri && uri.getURI) uri = uri.getURI(); return this.resolveLinkDestination(uri).page; };
PDFDocument.prototype._namedDest = function (name) {
  const d1 = this._root().get('Dests', name); if (!d1.isNull()) return d1.resolve().isDictionary() ? d1.get('D') : d1;
  const t = this._nameTree('Dests'); const v = t[name]; if (!v) return null; return v.resolve().isDictionary() ? v.get('D') : v;
};
/** a destination array -> {type, page, x, y, ...} in page space */
PDFDocument.prototype._destToObj = function (d) {
  const out = { type: 'XYZ', chapter: 0, page: -1, x: NaN, y: NaN, width: NaN, height: NaN, zoom: NaN };
  d = d.resolve();
  if (d.isString() || d.isName()) { const nd = this._namedDest(d.asString()); if (!nd) return out; d = nd.resolve(); }
  if (!d.isArray() || !d.length) return out;
  const pg = d.get(0);
  out.page = pg.isNumber() ? pg.asNumber() : pg.isIndirect() ? this._pageIndex(pg.__pdfnode) : -1;
  if (out.page < 0) return out;
  const ctm = pageCtm(this.findPage(out.page)).ctm, T = (x, y) => tp([x, y], ctm);
  const kind = d.get(1).asName(), a = k => d.get(k).isNumber() ? d.get(k).asNumber() : NaN;
  out.type = kind || 'XYZ';
  if (kind === 'XYZ') { const p = T(isNaN(a(2)) ? 0 : a(2), isNaN(a(3)) ? 0 : a(3)); out.x = isNaN(a(2)) ? NaN : p[0]; out.y = isNaN(a(3)) ? NaN : p[1]; out.zoom = a(4) ? a(4) * 100 : NaN; }
  else if (kind === 'FitH' || kind === 'FitBH') out.y = T(0, a(2) || 0)[1];
  else if (kind === 'FitV' || kind === 'FitBV') out.x = T(a(2) || 0, 0)[0];
  else if (kind === 'FitR') { const r = normR([...T(a(2), a(3)), ...T(a(4), a(5))]); Object.assign(out, { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1] }); }
  return out;
};
PDFDocument.prototype._destToURI = function (d) { const o = this._destToObj(d); return o.page < 0 ? '' : this.formatLinkURI(o); };
/** a destination array for a '#page=..' link */
PDFDocument.prototype._uriToDest = function (uri) {
  const o = this.resolveLinkDestination(uri);
  if (o.page < 0 || o.page >= this.countPages()) return null;
  const ref = this._pageRefs()[o.page], inv = Matrix.invert(pageCtm(this.findPage(o.page)).ctm), T = (x, y) => tp([x, y], inv);
  if (o.type === 'FitR') { const a = T(o.x, o.y + o.height), b = T(o.x + o.width, o.y); const r = normR([...a, ...b]); return new PArray([ref, N('FitR'), ...r]); }
  if (o.type === 'FitH' || o.type === 'FitBH') return new PArray([ref, N(o.type), T(0, o.y || 0)[1]]);
  if (o.type === 'FitV' || o.type === 'FitBV') return new PArray([ref, N(o.type), T(o.x || 0, 0)[0]]);
  if (o.type === 'XYZ' && (!isNaN(o.x) || !isNaN(o.y) || !isNaN(o.zoom))) { const p = T(o.x || 0, o.y || 0); return new PArray([ref, N('XYZ'), isNaN(o.x) ? null : p[0], isNaN(o.y) ? null : p[1], isNaN(o.zoom) ? null : o.zoom / 100]); }
  return new PArray([ref, N(o.type === 'XYZ' ? 'Fit' : o.type)]);
};
/** the URI a link annotation or outline item goes to */
PDFDocument.prototype._actionURI = function (o) {
  const dest = o.get('Dest');
  if (!dest.isNull()) return this._destToURI(dest);
  const a = o.get('A'); if (a.isNull()) return '';
  const s = a.get('S').asName();
  if (s === 'URI') return a.get('URI').asString();
  if (s === 'GoTo') return this._destToURI(a.get('D'));
  if (s === 'GoToR' || s === 'Launch') { const f = a.get('F'); const fn = f.isString() ? f.asString() : f.get('UF').isNull() ? f.get('F').asString() : f.get('UF').asString(); return 'file:' + fn; }
  if (s === 'Named') return '#' + a.get('N').asName();
  return '';
};
export class Link {
  constructor(page, obj) { this._page = page; this._obj = obj; }
  getBounds() { const r = this._obj.get('Rect'); return Rect.transform([0, 1, 2, 3].map(i => r.get(i).asNumber()), this._page.getTransform()); }
  setBounds(rect) { const inv = Matrix.invert(this._page.getTransform()); this._obj.put('Rect', Rect.transform(rect, inv)); }
  getURI() { return this._page._doc._actionURI(this._obj); }
  setURI(uri) { this._page._setLinkTarget(this._obj, uri); }
  isExternal() { return !/^#/.test(this.getURI()); }
  destroy() { }
}

// ================================================================ outline
export class OutlineIterator {
  constructor(doc) { this._doc = doc; this._tree = doc._readOutline(); this._list = this._tree; this._stack = []; this._i = 0; }
  _cur() { return this._list[this._i] || null; }
  item() { const c = this._cur(); return c ? { title: c.title, uri: c.uri, open: c.open } : null; }
  next() { if (this._i >= this._list.length) return -1; this._i++; return this._cur() ? 0 : 1; }
  prev() { if (this._i <= 0) return -1; this._i--; return 0; }
  up() { if (!this._stack.length) return -1; const s = this._stack.pop(); this._list = s.list; this._i = s.i; return 0; }
  down() { const c = this._cur(); if (!c) return -1; this._stack.push({ list: this._list, i: this._i }); c.down = c.down || []; this._list = c.down; this._i = 0; return this._list.length ? 0 : 1; }
  insert(item) { this._list.splice(this._i, 0, { title: item.title || '', uri: item.uri || '', open: !!item.open, down: [] }); this._i++; this._doc._writeOutline(this._tree); return this._cur() ? 0 : 1; }
  update(item) { const c = this._cur(); if (!c) return; Object.assign(c, { title: item.title, uri: item.uri, open: !!item.open }); this._doc._writeOutline(this._tree); }
  delete() { if (!this._cur()) return -1; this._list.splice(this._i, 1); this._doc._writeOutline(this._tree); return this._cur() ? 0 : 1; }
  destroy() { }
}
PDFDocument.prototype._readOutline = function () {
  const seen = new Set();
  const read = (first, d) => {
    const out = []; let o = first;
    while (!o.isNull() && d < 64) {
      if (o.isIndirect()) { if (seen.has(o.asIndirect())) break; seen.add(o.asIndirect()); }
      const uri = this._actionURI(o);
      const it = { title: o.get('Title').asString(), uri, open: o.get('Count').asNumber() > 0, down: read(o.get('First'), d + 1) };
      out.push(it);
      o = o.get('Next');
    }
    return out;
  };
  return read(this._root().get('Outlines', 'First'), 0);
};
PDFDocument.prototype.outlineIterator = function () { return new OutlineIterator(this); };
PDFDocument.prototype.loadOutline = function () {
  const conv = l => l.map(it => { const o = { title: it.title, uri: it.uri, open: it.open }; const pg = it.uri && it.uri[0] === '#' ? this.resolveLink(it.uri) : -1; if (pg >= 0) o.page = pg; if (it.down && it.down.length) o.down = conv(it.down); return o; });
  return conv(this._readOutline());
};
PDFDocument.prototype._writeOutline = function (tree) {
  const root = this._root();
  if (!tree.length) { root.delete('Outlines'); return; }
  const top = this.addObject({ Type: 'Outlines' });
  const make = (list, parent) => {
    const refs = list.map(() => this.addObject({}));
    let total = 0;
    list.forEach((it, k) => {
      const o = refs[k];
      o.put('Title', this.newString(it.title || ''));
      o.put('Parent', parent);
      if (k > 0) o.put('Prev', refs[k - 1]);
      if (k < list.length - 1) o.put('Next', refs[k + 1]);
      if (it.uri && it.uri[0] === '#') { const d = this._uriToDest(it.uri); if (d) o.put('Dest', new PDFObject(this, d)); }
      else if (it.uri) o.put('A', { S: 'URI', URI: '(' + it.uri + ')' });
      if (it.down && it.down.length) {
        const n = make(it.down, o);
        o.put('First', n.first); o.put('Last', n.last); o.put('Count', it.open ? n.count : -n.count);
        if (it.open) total += n.count;
      }
      total++;
    });
    return { first: refs[0], last: refs[refs.length - 1], count: total };
  };
  const n = make(tree, top);
  top.put('First', n.first); top.put('Last', n.last); top.put('Count', n.count);
  root.put('Outlines', top);
};

// ================================================================ page labels
const roman = n => { const v = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]; let s = ''; for (const [k, r] of v) while (n >= k) { s += r; n -= k; } return s; };
const alpha = n => { const c = String.fromCharCode(97 + (n - 1) % 26); return c.repeat(Math.floor((n - 1) / 26) + 1); };
PDFDocument.prototype._labelNums = function () {
  const out = [], seen = new Set();
  const walk = (n, d) => {
    if (n.isNull() || d > 32) return; if (n.isIndirect()) { if (seen.has(n.asIndirect())) return; seen.add(n.asIndirect()); }
    const nums = n.get('Nums'); if (nums.isArray()) for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums.get(i).asNumber(), nums.get(i + 1)]);
    const kids = n.get('Kids'); if (kids.isArray()) for (let i = 0; i < kids.length; i++) walk(kids.get(i), d + 1);
  };
  walk(this._root().get('PageLabels'), 0);
  return out.sort((a, b) => a[0] - b[0]);
};
PDFDocument.prototype._pageLabel = function (i) {
  const nums = this._labelNums();
  if (!nums.length) return String(i + 1);
  let e = null; for (const x of nums) if (x[0] <= i) e = x;
  if (!e) return String(i + 1);
  const d = e[1], st = d.get('St').isNumber() ? d.get('St').asNumber() : 1, n = st + i - e[0];
  const s = d.get('S').asName(), p = d.get('P').asString();
  const body = s === 'D' ? String(n) : s === 'R' ? roman(n).toUpperCase() : s === 'r' ? roman(n) : s === 'A' ? alpha(n).toUpperCase() : s === 'a' ? alpha(n) : '';
  return p + body;
};
PDFDocument.prototype._writeLabels = function (nums) {
  const root = this._root();
  if (!nums.length) { root.delete('PageLabels'); return; }
  const arr = this.newArray();
  for (const [k, d] of nums.sort((a, b) => a[0] - b[0])) { arr.push(k); arr.push(d); }
  const pl = this.addObject({}); pl.put('Nums', arr);
  root.put('PageLabels', pl);
};
PDFDocument.prototype.setPageLabels = function (index, style = 'D', prefix = '', start = 1) {
  const nums = this._labelNums().filter(x => x[0] !== index);
  // pages before the first range are numbered plainly
  if (index > 0 && !nums.some(x => x[0] === 0)) { const z = this.newDictionary(); z.put('S', 'D'); nums.push([0, z]); }
  const d = this.newDictionary();
  if (style && style !== ' ') d.put('S', style);
  if (prefix) d.put('P', this.newString(prefix));
  if (start !== 1) d.put('St', start);
  nums.push([index, d]);
  this._writeLabels(nums);
};
PDFDocument.prototype.deletePageLabels = function (index) { this._writeLabels(this._labelNums().filter(x => x[0] !== index)); };

// ================================================================ layers (optional content)
PDFDocument.prototype._ocgs = function () { const a = this._root().get('OCProperties', 'OCGs'); const out = []; if (a.isArray()) for (let i = 0; i < a.length; i++) out.push(a.get(i)); return out; };
PDFDocument.prototype.countLayers = function () { return this._ocgs().length; };
PDFDocument.prototype.getLayerName = function (i) { const o = this._ocgs()[i]; return o ? o.get('Name').asString() : ''; };
PDFDocument.prototype.isLayerVisible = function (i) {
  const o = this._ocgs()[i]; if (!o) return false;
  const d = this._root().get('OCProperties', 'D'), off = d.get('OFF'), on = d.get('ON'), base = d.get('BaseState').asName() || 'ON';
  const inArr = a => { if (!a.isArray()) return false; for (let k = 0; k < a.length; k++) if (a.get(k).asIndirect() === o.asIndirect()) return true; return false; };
  if (base === 'OFF') return inArr(on);
  return !inArr(off);
};
PDFDocument.prototype.setLayerVisible = function (i, vis) {
  const o = this._ocgs()[i]; if (!o) return;
  const props = this._root().get('OCProperties');
  let d = props.get('D'); if (d.isNull()) { props.put('D', {}); d = props.get('D'); }
  for (const key of ['ON', 'OFF']) {
    let a = d.get(key); if (a.isNull()) { d.put(key, []); a = d.get(key); }
    for (let k = a.length - 1; k >= 0; k--) if (a.get(k).asIndirect() === o.asIndirect()) a.delete(k);
    if ((key === 'OFF') === !vis) a.push(o);
  }
};
PDFDocument.prototype.countLayerConfigs = function () { const c = this._root().get('OCProperties', 'Configs'); return 1 + (c.isArray() ? c.length : 0); };
PDFDocument.prototype.getLayerConfigName = function (i) { return i ? '' : this._root().get('OCProperties', 'D', 'Name').asString(); };
PDFDocument.prototype.getLayerConfigCreator = function () { return ''; };
PDFDocument.prototype.selectLayerConfig = function () { };

// ================================================================ flattening and redaction (through PDFium)
/** run fn(pf) on a PDFium copy whose pages have only the annotations keep() allows, then take
 *  the result back; annotations left out are put back afterwards */
PDFDocument.prototype._throughPdfium = function (pages, keepForPdfium, fn) {
  const s = this._store, held = new Map();
  for (const i of pages) {
    const pr = this._pageRefs()[i], pg = s.getRaw(pr.num), annots = s.get(pg.get('Annots'));
    if (!(annots instanceof PArray)) continue;
    const kept = [], away = [];
    for (const a of annots.items) { const ad = s.get(a); (ad instanceof PDict && keepForPdfium(ad) ? kept : away).push(a); }
    held.set(pr.num, away);
    pg.map.set('Annots', new PArray(kept)); s.touch(pr.num);
  }
  const pf = this._pf();
  let changed = true;
  try { changed = fn(pf) !== false; if (changed) this._adopt(pf.save()); }
  finally { if (changed) this._dropPf(); }
  const s2 = this._store;
  // objects only the held-back annotations used did not travel through PDFium: bring them back
  const bring = (v, depth) => {
    if (depth > 64) return;
    if (v instanceof PRef) { if (s2.has(v.num) || !s.has(v.num)) return; const node = s.getRaw(v.num); s2.set(v.num, node); bring(node, depth + 1); }
    else if (v instanceof PArray) v.items.forEach(x => bring(x, depth + 1));
    else if (v instanceof PDict) v.map.forEach((x, k) => { if (k !== 'P' && k !== 'Parent') bring(x, depth + 1); });
    else if (v instanceof PStream) bring(v.dict, depth + 1);
  };
  for (const away of held.values()) away.forEach(r => bring(r, 0));
  for (const [num, away] of held) {
    if (!away.length) continue;
    const pg = s2.getRaw(num); if (!(pg instanceof PDict)) continue;
    const cur = s2.get(pg.get('Annots'));
    pg.map.set('Annots', new PArray((cur instanceof PArray ? cur.items : []).concat(away)));
    s2.touch(num);
  }
};
PDFDocument.prototype.bake = function (bakeAnnots = true, bakeWidgets = true) {
  const pages = [...Array(this.countPages()).keys()];
  const flat = ad => { const st = ad.get('Subtype'), t = st && st.n; if (t === 'Link' || t === 'Popup') return false; return t === 'Widget' ? bakeWidgets : bakeAnnots; };
  this._throughPdfium(pages, flat, pf => {
    for (const i of pages) {
      const n = W.FPDFPage_GetAnnotCount(pf.page(i));
      if (!n) continue;
      W.FPDFPage_Flatten(pf.page(i), 0);
      pf.reloadPage(i);
    }
  });
  if (bakeWidgets) { try { const af = this._root().get('AcroForm'); if (!af.isNull()) { af.put('Fields', []); } } catch (e) { } }
};

// ================================================================ pages
export class Page { }
export class PDFPage extends Page {
  constructor(doc, ref) { super(); this._doc = doc; this._ref = ref; }
  isPDF() { return true; }
  getObject() { return new PDFObject(this._doc, this._ref); }
  _index() { const i = this._doc._pageIndex(this._ref); if (i < 0) throw new Error('page is no longer in the document'); return i; }
  getTransform() { return pageCtm(this.getObject()).ctm; }
  getBounds(box = 'CropBox') {
    const t = pageCtm(this.getObject());
    if (box === 'CropBox') return Rect.transform(t.crop, t.ctm);
    if (box === 'MediaBox') return Rect.transform(t.media, t.ctm);
    const v = this.getObject().getInheritable(box);
    return Rect.transform(v.isArray() ? normR([0, 1, 2, 3].map(i => v.get(i).asNumber())) : t.crop, t.ctm);
  }
  setPageBox(box, rect) { const inv = Matrix.invert(this.getTransform()); this.getObject().put(box, Rect.transform(rect, inv)); }
  getLabel() { return this._doc._pageLabel(this._index()); }
  update() { return true; }
  destroy() { }
  _annotRefs() { const a = this.getObject().get('Annots'); const out = []; if (a.isArray()) for (let i = 0; i < a.length; i++) out.push(a.get(i)); return out; }
  _annotsArray() { const o = this.getObject(); let a = o.get('Annots'); if (a.isNull() || !a.isArray()) { o.put('Annots', []); a = o.get('Annots'); } return a.isIndirect() ? a.resolve() : a; }
  getAnnotations() { return this._annotRefs().filter(o => { const t = o.get('Subtype').asName(); return o.isDictionary() && t !== 'Link' && t !== 'Widget'; }).map(o => new PDFAnnotation(this, o)); }
  getWidgets() { return this._annotRefs().filter(o => o.get('Subtype').asName() === 'Widget').map(o => new PDFWidget(this, o)); }
  createAnnotation(type) {
    const d = this._doc, now = new PString(C.latin1(pdfDate(new Date())));
    const o = d.addObject({ Type: 'Annot', Subtype: type });
    o.put('P', this.getObject());
    if (type !== 'Popup' && type !== 'Link') { o.put('F', 4); o.put('CreationDate', new PDFObject(d, now)); o.put('M', new PDFObject(d, new PString(now.b.slice()))); }
    const def = { Text: [0, 0, 20, 20], FreeText: [0, 0, 200, 50], Stamp: [0, 0, 190, 50], FileAttachment: [0, 0, 20, 20], Square: [0, 0, 100, 100], Circle: [0, 0, 100, 100], Redact: [0, 0, 100, 20], Caret: [0, 0, 20, 20], Sound: [0, 0, 20, 20], Widget: [0, 0, 100, 20] }[type];
    if (def) o.put('Rect', Rect.transform(def, Matrix.invert(this.getTransform())));
    const col = { Text: [1, 1, 0], Highlight: [1, 1, 0], Underline: [0, 0, 1], StrikeOut: [1, 0, 0], Squiggly: [1, 0, 0], Ink: [1, 0, 0], Square: [1, 0, 0], Circle: [1, 0, 0], Line: [1, 0, 0], Polygon: [1, 0, 0], PolyLine: [1, 0, 0], Redact: [1, 0, 0], FileAttachment: [0, 0, 1] }[type];
    if (col) o.put('C', col);
    if (type === 'Text') o.put('Name', 'Note');
    if (type === 'FileAttachment') o.put('Name', 'PushPin');
    if (type === 'FreeText') o.put('DA', '(/Helv 12 Tf 0 g)');
    this._annotsArray().push(o);
    this._doc._store.touch(this._ref.num);
    return type === 'Widget' ? new PDFWidget(this, o) : new PDFAnnotation(this, o);
  }
  deleteAnnotation(annot) {
    const target = annot instanceof PDFAnnotation ? annot._obj.asIndirect() : annot.asIndirect();
    const a = this._annotsArray(), popup = annot instanceof PDFAnnotation ? annot._obj.get('Popup').asIndirect() : 0;
    for (let i = a.length - 1; i >= 0; i--) { const n = a.get(i).asIndirect(); if (n === target || (popup && n === popup)) a.delete(i); }
    this._doc._store.touch(this._ref.num);
  }
  // ---- links
  getLinks() { return this._annotRefs().filter(o => o.get('Subtype').asName() === 'Link' && o.get('Rect').isArray()).map(o => new Link(this, o)); }
  _setLinkTarget(o, uri) {
    o.delete('A'); o.delete('Dest');
    if (uri && uri[0] === '#') { const d = this._doc._uriToDest(uri); if (d) o.put('Dest', new PDFObject(this._doc, d)); }
    else if (uri) o.put('A', { S: 'URI', URI: '(' + uri + ')' });
  }
  createLink(bbox, uri) {
    const o = this._doc.addObject({ Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0] });
    o.put('Rect', Rect.transform(bbox, Matrix.invert(this.getTransform())));
    this._setLinkTarget(o, uri);
    this._annotsArray().push(o); this._doc._store.touch(this._ref.num);
    return new Link(this, o);
  }
  deleteLink(link) { const a = this._annotsArray(), n = link._obj.asIndirect(); for (let i = a.length - 1; i >= 0; i--) if (a.get(i).asIndirect() === n) a.delete(i); this._doc._store.touch(this._ref.num); }
  // ---- redaction
  applyRedactions(blackBoxes = true, imageMethod = 2, lineArt = 1, textMethod = 0, only) {
    const doc = this._doc, idx = this._index(), inv = Matrix.invert(this.getTransform());
    const reds = this._annotRefs().filter(o => o.get('Subtype').asName() === 'Redact' && (!only || o.asIndirect() === only));
    if (!reds.length) return false;
    const rects = [];
    for (const o of reds) {
      const q = o.get('QuadPoints');
      if (q.isArray() && q.length >= 8) for (let k = 0; k + 7 < q.length; k += 8) { const xs = [0, 2, 4, 6].map(j => q.get(k + j).asNumber()), ys = [1, 3, 5, 7].map(j => q.get(k + j).asNumber()); rects.push({ r: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], o }); }
      else { const r = o.get('Rect'); rects.push({ r: normR([0, 1, 2, 3].map(i => r.get(i).asNumber())), o }); }
    }
    const redNums = new Set(reds.map(o => o.asIndirect()));
    const ctm = this.getTransform(), self = this;
    doc._throughPdfium([idx], () => false, pf => {
      const page = pf.page(idx);
      const hitR = (b) => rects.some(({ r }) => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1]);
      const inR = (b) => rects.some(({ r }) => b[0] >= r[0] && b[2] <= r[2] && b[1] >= r[1] && b[3] <= r[3]);
      const remove = new Set(), blank = [];
      // text: a character goes when the area overlaps its box less a tenth on every side
      const objs = [];
      walkObjects(page, (obj, type, m, parentM) => objs.push([obj, type, parentM]));
      const near = new Set();
      withMem(16, q => { for (const [obj, type] of objs) if (type === 1 && W.FPDFPageObj_GetBounds(obj, q, q + 4, q + 8, q + 12)) { const h = Math.max(2, F32(q, 3) - F32(q, 1)); if (hitR([F32(q, 0) - h, F32(q, 1) - h, F32(q, 2) + h, F32(q, 3) + h])) near.add(obj); } });
      const textObjs = new Map();                       // text object -> {all, hit: [chars]}
      if (textMethod === 0 && near.size) {
        const internal = { keepClipped: true, hidden: [], only: near };
        const st = self.toStructuredText(null, internal), inv = Matrix.invert(ctm);
        const chars = st._lines().flatMap(l => l.chars).filter(c => !c.generated).concat(internal.hidden);
        for (const c of chars) {
          if (!c.to) continue;
          let e = textObjs.get(c.to); if (!e) textObjs.set(c.to, e = { all: 0, hit: [] });
          if (!c.c.trim()) continue;
          e.all++;
          const q = c.quad, pts = [[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]].map(p => tp(p, inv));
          const bx = [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
          const dx = (bx[2] - bx[0]) * 0.1, dy = (bx[3] - bx[1]) * 0.1;
          if (hitR([bx[0] + dx, bx[1] + dy, bx[2] - dx, bx[3] - dy])) e.hit.push(c);
        }
      }
      const topLevel = new Set(); for (let k = 0, n = W.FPDFPage_CountObjects(page); k < n; k++) topLevel.add(W.FPDFPage_GetObject(page, k));
      const partial = [];
      withMem(16, q => {
        for (const [obj, type] of objs) {
          if (!W.FPDFPageObj_GetBounds(obj, q, q + 4, q + 8, q + 12)) continue;
          let b = [F32(q, 0), F32(q, 1), F32(q, 2), F32(q, 3)];
          if (type === 1 && textMethod === 0) {
            const e = textObjs.get(obj);
            if (e && e.all) { if (e.hit.length === e.all) remove.add(obj); else if (e.hit.length) partial.push(...e.hit); }
            else if (!e || !e.all) { const dx = (b[2] - b[0]) * 0.1, dy = (b[3] - b[1]) * 0.1; if (hitR([b[0] + dx, b[1] + dy, b[2] - dx, b[3] - dy])) remove.add(obj); }
          } else if (type === 2 && lineArt) {
            // line work counts its stroke (widened for mitred corners) when deciding it is covered
            const mode = (W.FPDFPath_GetDrawMode(obj, q, q + 4), I32(q, 1));
            if (mode) {
              // drawn straight across and up: measured to the edge of the stroke; anything at an angle or
              // curved gets the margin a mitred corner could need (line width x miter limit)
              const lw = W.FPDFPageObj_GetStrokeWidth(obj, q) ? F32(q, 0) : 1, join = W.FPDFPageObj_GetLineJoin(obj);
              const path = pathOf(obj, objMatrix(obj)), gb = path.getBounds();
              let square = true, last = null;
              for (const c of path.c) { if (c[0] === 'c') { square = false; break; } if (c[0] === 'm' || c[0] === 'l') { if (last && c[0] === 'l' && Math.abs(c[1] - last[0]) > 1e-3 && Math.abs(c[2] - last[1]) > 1e-3) { square = false; break; } last = [c[1], c[2]]; } }
              const w = lw || 1, ex = (square ? w / 2 : w * (join === 0 ? 10 : 1)) - 1e-4;
              b = [gb[0] - ex, gb[1] - ex, gb[2] + ex, gb[3] + ex];
            }
            if (lineArt === 2 ? hitR(b) : inR(b)) remove.add(obj);
          } else if (type === 3 && imageMethod) {
            if (imageMethod === 1 ? hitR(b) : inR(b)) remove.add(obj); else if (hitR(b)) blank.push(obj);
          }
        }
      });
      // characters of words that straddle the edge go one by one, by their own outline
      if (partial.length) {
        const tpg = pf.text(idx), n = W.FPDFText_CountChars(tpg), want = new Set(partial.map(c => c.to));
        const keyOf = c => c.to + ':' + Math.round(c.origin[0] * 10) + ':' + Math.round(c.origin[1] * 10);
        const hitKeys = new Set(partial.map(keyOf));
        withMem(48, q => {
          const targets = [], others = [];
          for (let k = 0; k < n; k++) {
            if (W.FPDFText_IsGenerated(tpg, k) === 1) continue;
            const to = W.FPDFText_GetTextObject(tpg, k);
            if (!W.FPDFText_GetCharBox(tpg, k, q + 16, q + 24, q + 32, q + 40)) continue;
            const t = [F64(q, 2), F64(q, 4), F64(q, 3), F64(q, 5)], w = t[2] - t[0], h = t[3] - t[1];
            if (w <= 0.01 || h <= 0.01) continue;
            let hit = false;
            if (want.has(to)) { W.FPDFText_GetCharOrigin(tpg, k, q, q + 8); const o = tp([F64(q, 0), F64(q, 1)], ctm); hit = hitKeys.has(to + ':' + Math.round(o[0] * 10) + ':' + Math.round(o[1] * 10)); }
            (hit ? targets : others).push(t);
          }
          // aim at a point of the character that no character staying behind covers (PDFium takes
          // out every character a rectangle touches)
          const free = (x, y) => !others.some(o => x > o[0] && x < o[2] && y > o[1] && y < o[3]);
          const aims = [];
          for (const t of targets) {
            let pt = null;
            for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8]) { for (const fy of [0.5, 0.35, 0.65, 0.2, 0.8]) { const x = t[0] + (t[2] - t[0]) * fx, y = t[1] + (t[3] - t[1]) * fy; if (free(x, y)) { pt = [x, y]; break; } } if (pt) break; }
            if (!pt) pt = [(t[0] + t[2]) / 2, (t[1] + t[3]) / 2];
            const e = Math.min(0.05, (t[2] - t[0]) / 10, (t[3] - t[1]) / 10);
            aims.push([pt[0] - e, pt[1] - e, pt[0] + e, pt[1] + e]);
          }
          targets.length = 0; targets.push(...aims);
          // all in one call
          if (targets.length) withMem(targets.length * 32, p => {
            targets.forEach((r, k) => H.HEAPF32.set([r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]], (p >> 2) + k * 8));
            W.EPDFText_RedactInQuads(page, p, targets.length, true, false);
          });
        });
      }
      for (const obj of blank) { const b = withMem(16, q => (W.FPDFPageObj_GetBounds(obj, q, q + 4, q + 8, q + 12), [F32(q, 0), F32(q, 1), F32(q, 2), F32(q, 3)])); for (const { r } of rects) if (b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1]) blankImage(page, obj, r); }
      // take the objects out (those inside drawings are taken out of the drawing that holds them)
      if (!remove.size && !partial.length && !blank.length) return false;
      removeObjects(page, remove, topLevel);
      W.FPDFPage_GenerateContent(page);
    });
    // the redaction marks themselves go; the boxes are drawn where the content was
    const a = new PDFPage(doc, this._ref)._annotsArray();
    for (let i = a.length - 1; i >= 0; i--) if (redNums.has(a.get(i).asIndirect())) a.delete(i);
    if (blackBoxes) {
      let ops = '';
      for (const { r, o } of rects) { const ic = o.get('IC'); const c = ic.isArray() && ic.length === 3 ? [0, 1, 2].map(i => ic.get(i).asNumber()) : [0, 0, 0]; ops += `${c.map(fmtG).join(' ')} rg ${fmtG(r[0])} ${fmtG(r[1])} ${fmtG(r[2] - r[0])} ${fmtG(r[3] - r[1])} re f\n`; }
      appendContent(doc, new PDFPage(doc, this._ref).getObject(), 'q\n' + ops + 'Q\n');
    }
    doc._store.touch(this._ref.num);
    return true;
  }
}
/** remove many objects from a page (and from the drawings in it) */
function removeObjects(page, set, topLevel) {
  if (!set.size) return;
  // front to back: PDFium looks each object up from the front of its list, so taking them out in
  // that order keeps every look-up short
  const visit = (count, get, del, depth) => {
    const list = []; for (let k = 0; k < count; k++) list.push(get(k));
    for (const o of list) {
      if (set.has(o)) { del(o); W.FPDFPageObj_Destroy(o); continue; }
      if (depth < 12 && W.FPDFPageObj_GetType(o) === 5) visit(W.FPDFFormObj_CountObjects(o), j => W.FPDFFormObj_GetObject(o, j), (c) => W.FPDFFormObj_RemoveObject(o, c), depth + 1);
    }
  };
  visit(W.FPDFPage_CountObjects(page), k => W.FPDFPage_GetObject(page, k), o => W.FPDFPage_RemoveObject(page, o), 0);
}
function blankImage(page, obj, r) {
  const bmp = W.FPDFImageObj_GetBitmap(obj); if (!bmp) return;
  try {
    const w = W.FPDFBitmap_GetWidth(bmp), h = W.FPDFBitmap_GetHeight(bmp), st = W.FPDFBitmap_GetStride(bmp), fmt = W.FPDFBitmap_GetFormat(bmp), buf = W.FPDFBitmap_GetBuffer(bmp);
    const m = withMem(24, p => { W.FPDFPageObj_GetMatrix(obj, p); return [0, 1, 2, 3, 4, 5].map(i => F32(p, i)); });
    const inv = Matrix.invert(m), pts = [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]].map(q => tp(q, inv));
    const u0 = Math.min(...pts.map(q => q[0])), u1 = Math.max(...pts.map(q => q[0])), v0 = Math.min(...pts.map(q => q[1])), v1 = Math.max(...pts.map(q => q[1]));
    const x0 = Math.max(0, Math.floor(u0 * w)), x1 = Math.min(w, Math.ceil(u1 * w)), y0 = Math.max(0, Math.floor((1 - v1) * h)), y1 = Math.min(h, Math.ceil((1 - v0) * h));
    const bpp = fmt === 1 ? 1 : fmt === 2 ? 3 : 4;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < bpp; c++) H.HEAPU8[buf + y * st + x * bpp + c] = (bpp === 4 && c === 3) ? 255 : 0;
    withMem(4, pp => { H.HEAP32[pp >> 2] = page; W.FPDFImageObj_SetBitmap(pp, 1, obj, bmp); });
  } finally { W.FPDFBitmap_Destroy(bmp); }
}
/** add a content stream at the end of a page */
function appendContent(doc, pobj, text) {
  const s = doc.addStream(text, {});
  const c = pobj.get('Contents');
  if (c.isNull()) { pobj.put('Contents', s); return; }
  const r = c.resolve();
  if (r.isArray()) r.push(s); else pobj.put('Contents', [c, s]);
}

// ================================================================ annotations
const BE_NAMES = { C: 'Cloudy', S: 'None' }, BS_NAMES = { S: 'Solid', D: 'Dashed', B: 'Beveled', I: 'Inset', U: 'Underline' };
const BS_CODES = { Solid: 'S', Dashed: 'D', Beveled: 'B', Inset: 'I', Underline: 'U' };
const numArr = o => { const out = []; if (o.isArray()) for (let i = 0; i < o.length; i++) out.push(o.get(i).asNumber()); return out; };
export class PDFAnnotation {
  constructor(page, obj) { this._page = page; this._obj = obj.isIndirect() ? obj : obj; this._doc = page._doc; }
  getObject() { return this._obj; }
  _ctm() { return this._page.getTransform(); }
  _inv() { return Matrix.invert(this._ctm()); }
  _set(k, v) { if (v === null || v === undefined) this._obj.delete(k); else this._obj.put(k, v); this._dirty = true; }
  getType() { return this._obj.get('Subtype').asName(); }
  getBounds() { return this.getRect(); }
  getFlags() { return this._obj.get('F').asNumber(); }
  setFlags(f) { this._set('F', f | 0); }
  getContents() { return this._obj.get('Contents').asString(); }
  setContents(t) { this._set('Contents', this._doc.newString(t || '')); }
  getName() { return this._obj.get('NM').asString(); }
  setName(t) { this._set('NM', this._doc.newString(t)); }
  getAuthor() { return this._obj.get('T').asString(); }
  setAuthor(t) { this._set('T', this._doc.newString(t || '')); }
  hasAuthor() { return true; }
  getSubject() { return this._obj.get('Subj').asString(); }
  setSubject(t) { this._set('Subj', this._doc.newString(t || '')); }
  hasSubject() { return true; }
  getCreationDate() { return parseDate(this._obj.get('CreationDate').asString()); }
  setCreationDate(d) { this._set('CreationDate', new PDFObject(this._doc, new PString(C.latin1(pdfDate(d))))); }
  getModificationDate() { return parseDate(this._obj.get('M').asString()); }
  setModificationDate(d) { this._set('M', new PDFObject(this._doc, new PString(C.latin1(pdfDate(d))))); }
  getLanguage() { return this._obj.get('Lang').asString(); }
  setLanguage(l) { this._set('Lang', this._doc.newString(l)); }
  hasRect() { return !['Line', 'Polygon', 'PolyLine', 'Ink', 'Highlight', 'Underline', 'StrikeOut', 'Squiggly'].includes(this.getType()); }
  _pdfRect() { const r = this._obj.get('Rect'); return r.isArray() ? normR(numArr(r)) : [0, 0, 0, 0]; }
  /** /RD of a square or circle: the room round the shape for its border or scallops */
  _rd() { if (!/^(Square|Circle)$/.test(this.getType())) return null; const d = this._obj.get('RD'); if (!d.isArray()) return null; const v = numArr(d); return v.length === 4 && v.some(x => x) ? v : null; }
  getRect() { const r = this._pdfRect(), d = this._rd(); return Rect.transform(d ? [r[0] + d[0], r[1] + d[3], r[2] - d[2], r[3] - d[1]] : r, this._ctm()); }
  setRect(r) { const q = Rect.transform(r, this._inv()), d = this._rd(); this._set('Rect', d ? [q[0] - d[0], q[1] - d[3], q[2] + d[2], q[3] + d[1]] : q); }
  getPopup() { const p = this._obj.get('Popup'); return p.isNull() ? [0, 0, 0, 0] : Rect.transform(normR(numArr(p.get('Rect'))), this._ctm()); }
  setPopup(r) { let p = this._obj.get('Popup'); if (p.isNull()) { p = this._doc.addObject({ Type: 'Annot', Subtype: 'Popup' }); p.put('Parent', this._obj); this._set('Popup', p); this._page._annotsArray().push(p); } p.put('Rect', Rect.transform(r, this._inv())); }
  getIsOpen() { const p = this._obj.get('Popup'); return !p.isNull() && p.get('Open').asBoolean(); }
  setIsOpen(v) { const p = this._obj.get('Popup'); if (!p.isNull()) p.put('Open', !!v); }
  hasOpen() { return true; }
  getHiddenForEditing() { return !!this._hidden; } setHiddenForEditing(v) { this._hidden = !!v; }
  hasIcon() { return ['Text', 'FileAttachment', 'Stamp', 'Sound'].includes(this.getType()); }
  getIcon() { return this._obj.get('Name').asName(); }
  setIcon(n) { this._set('Name', n); }
  getOpacity() { const v = this._obj.get('CA'); return v.isNumber() ? v.asNumber() : 1; }
  setOpacity(v) { this._set('CA', v >= 1 ? null : v); }
  getQuadding() { return this._obj.get('Q').asNumber(); }
  setQuadding(q) { this._set('Q', q | 0); }
  _color(k) { const c = this._obj.get(k); return c.isArray() ? numArr(c) : []; }
  getColor() { return this._color('C'); }
  setColor(c) { this._set('C', c && c.length ? Array.from(c) : null); }
  getInteriorColor() { return this._color('IC'); }
  setInteriorColor(c) { this._set('IC', c && c.length ? Array.from(c) : null); }
  hasInteriorColor() { return ['Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'Redact'].includes(this.getType()); }
  hasBorder() { return ['FreeText', 'Ink', 'Line', 'Polygon', 'PolyLine', 'Square', 'Circle'].includes(this.getType()); }
  getBorderWidth() { const bs = this._obj.get('BS', 'W'); if (bs.isNumber()) return bs.asNumber(); const b = this._obj.get('Border'); if (b.isArray() && b.length >= 3) return b.get(2).asNumber(); return 1; }
  setBorderWidth(w) { this._bs().put('W', w); this._obj.delete('Border'); this._dirty = true; }
  _bs() { let b = this._obj.get('BS'); if (b.isNull()) { this._obj.put('BS', { Type: 'Border' }); b = this._obj.get('BS'); } return b; }
  getBorderStyle() { return BS_NAMES[this._obj.get('BS', 'S').asName()] || 'Solid'; }
  setBorderStyle(s) { this._bs().put('S', BS_CODES[s] || 'S'); this._dirty = true; }
  getBorderDashCount() { return this.getBorderDashPattern().length; }
  getBorderDashItem(i) { return this.getBorderDashPattern()[i]; }
  getBorderDashPattern() { return numArr(this._obj.get('BS', 'D')); }
  setBorderDashPattern(l) { this._bs().put('D', Array.from(l)); this._dirty = true; }
  clearBorderDash() { this._bs().delete('D'); }
  addBorderDashItem(v) { const l = this.getBorderDashPattern(); l.push(v); this.setBorderDashPattern(l); }
  hasBorderEffect() { return ['Square', 'Circle', 'Polygon', 'FreeText'].includes(this.getType()); }
  getBorderEffect() { return BE_NAMES[this._obj.get('BE', 'S').asName()] || 'None'; }
  setBorderEffect(v) { if (v === 'Cloudy') { let be = this._obj.get('BE'); if (be.isNull()) { this._obj.put('BE', {}); be = this._obj.get('BE'); } be.put('S', 'C'); } else this._obj.delete('BE'); this._dirty = true; }
  getBorderEffectIntensity() { return this._obj.get('BE', 'I').asNumber(); }
  setBorderEffectIntensity(v) { let be = this._obj.get('BE'); if (be.isNull()) { this._obj.put('BE', { S: 'S' }); be = this._obj.get('BE'); } be.put('I', v); this._dirty = true; }
  getIntent() { return this._obj.get('IT').asName(); }
  setIntent(v) { this._set('IT', v || null); }
  hasLine() { return this.getType() === 'Line'; }
  getLine() { const l = numArr(this._obj.get('L')); if (l.length < 4) return [[0, 0], [0, 0]]; const m = this._ctm(); return [tp([l[0], l[1]], m), tp([l[2], l[3]], m)]; }
  setLine(a, b) { const m = this._inv(); const p = tp(a, m), q = tp(b, m); this._set('L', [p[0], p[1], q[0], q[1]]); }
  hasLineEndingStyles() { return ['Line', 'PolyLine', 'FreeText'].includes(this.getType()); }
  getLineEndingStyles() { const le = this._obj.get('LE'); return { start: le.isArray() ? le.get(0).asName() || 'None' : 'None', end: le.isArray() ? le.get(1).asName() || 'None' : 'None' }; }
  setLineEndingStyles(s, e) { this._set('LE', [s || 'None', e || 'None']); }
  getLineCaption() { return this._obj.get('Cap').asBoolean(); } setLineCaption(v) { this._set('Cap', !!v); }
  getLineCaptionOffset() { return numArr(this._obj.get('CO')); } setLineCaptionOffset(p) { this._set('CO', p); }
  getLineLeader() { return this._obj.get('LL').asNumber(); } setLineLeader(v) { this._set('LL', v); }
  getLineLeaderExtension() { return this._obj.get('LLE').asNumber(); } setLineLeaderExtension(v) { this._set('LLE', v); }
  getLineLeaderOffset() { return this._obj.get('LLO').asNumber(); } setLineLeaderOffset(v) { this._set('LLO', v); }
  hasCallout() { return this.getType() === 'FreeText'; }
  getCalloutLine() { const l = numArr(this._obj.get('CL')), m = this._ctm(), out = []; for (let i = 0; i + 1 < l.length; i += 2) out.push(tp([l[i], l[i + 1]], m)); return out; }
  setCalloutLine(pts) { const m = this._inv(); this._set('CL', pts && pts.length ? pts.flatMap(p => tp(p, m)) : null); }
  getCalloutPoint() { const l = this.getCalloutLine(); return l[0]; } setCalloutPoint(p) { const l = this.getCalloutLine(); l[0] = p; this.setCalloutLine(l); }
  getCalloutStyle() { return this.getLineEndingStyles().start; } setCalloutStyle(s) { this._set('LE', s); }
  hasVertices() { return ['Polygon', 'PolyLine'].includes(this.getType()); }
  getVertices() { const v = numArr(this._obj.get('Vertices')), m = this._ctm(), out = []; for (let i = 0; i + 1 < v.length; i += 2) out.push(tp([v[i], v[i + 1]], m)); return out; }
  setVertices(list) { const m = this._inv(); this._set('Vertices', list.flatMap(p => tp(p, m))); }
  clearVertices() { this._set('Vertices', []); }
  addVertex(p) { const l = this.getVertices(); l.push(p); this.setVertices(l); }
  hasInkList() { return this.getType() === 'Ink'; }
  getInkList() { const il = this._obj.get('InkList'), m = this._ctm(), out = []; if (il.isArray()) for (let k = 0; k < il.length; k++) { const s = numArr(il.get(k)), st = []; for (let i = 0; i + 1 < s.length; i += 2) st.push(tp([s[i], s[i + 1]], m)); out.push(st); } return out; }
  setInkList(strokes) { const m = this._inv(); this._set('InkList', strokes.map(s => s.flatMap(p => tp(p, m)))); }
  clearInkList() { this._set('InkList', []); }
  addInkListStroke() { const l = this.getInkList(); l.push([]); this.setInkList(l); }
  addInkListStrokeVertex(v) { const l = this.getInkList(); if (!l.length) l.push([]); l[l.length - 1].push(v); this.setInkList(l); }
  hasQuadPoints() { return ['Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Redact', 'Link'].includes(this.getType()); }
  getQuadPoints() { const q = numArr(this._obj.get('QuadPoints')), m = this._ctm(), out = []; for (let i = 0; i + 7 < q.length; i += 8) { const pts = [0, 2, 4, 6].map(j => tp([q[i + j], q[i + j + 1]], m)); out.push(pts.flat()); } return out; }
  setQuadPoints(list) {
    const m = this._inv(), flat = [];
    for (const q of list) for (let j = 0; j < 8; j += 2) flat.push(...tp([q[j], q[j + 1]], m));
    this._set('QuadPoints', flat);
    if (flat.length) { const xs = flat.filter((_, i) => i % 2 === 0), ys = flat.filter((_, i) => i % 2 === 1); this._set('Rect', [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]); }
  }
  clearQuadPoints() { this._set('QuadPoints', []); }
  addQuadPoint(q) { const l = this.getQuadPoints(); l.push(q); this.setQuadPoints(l); }
  setDefaultAppearance(font, size, color) {
    const c = color || [0], col = c.length === 3 ? `${c.map(fmtG).join(' ')} rg` : c.length === 4 ? `${c.map(fmtG).join(' ')} k` : `${fmtG(c[0] || 0)} g`;
    this._set('DA', this._doc.newString(`/${font} ${fmtG(size)} Tf ${col}`));
  }
  getDefaultAppearance() { return parseDA(this._obj.get('DA').isNull() ? (this._doc._root().get('AcroForm', 'DA').asString() || '') : this._obj.get('DA').asString()); }
  hasFilespec() { return this.getType() === 'FileAttachment'; }
  getFileSpec() { return this._obj.get('FS'); }
  setFileSpec(fs) { this._set('FS', fs); }
  hasRichContents() { return ['FreeText', 'Text'].includes(this.getType()); }
  getRichContents() { return this._obj.get('RC').isNull() ? '' : (this._obj.get('RC').isStream() ? this._obj.get('RC').readStream().asString() : this._obj.get('RC').asString()); }
  setRichContents(plain, html) { this.setContents(plain); this._set('RC', this._doc.newString(html)); }
  getRichDefaults() { return this._obj.get('DS').asString(); } setRichDefaults(s) { this._set('DS', this._doc.newString(s)); }
  setStampImage(image) {
    const d = this._doc, r = this._pdfRect(), w = r[2] - r[0], h = r[3] - r[1];
    const im = d.addImage(image);
    const res = d.addObject({ XObject: { I0: im } });
    const ap = d.addStream(`q ${fmtG(w)} 0 0 ${fmtG(h)} 0 0 cm /I0 Do Q`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, w, h], Resources: res });
    this._obj.put('AP', { N: ap });
    this._custom = true; this._dirty = false;
  }
  setAppearance(appearance, state, transform, bbox, resources, contents) {
    const d = this._doc;
    const ap = d.addStream(contents instanceof Buffer ? contents.asUint8Array() : contents || '', { Type: 'XObject', Subtype: 'Form', BBox: Array.from(bbox), Matrix: Array.from(transform || Matrix.identity), Resources: resources || {} });
    let apd = this._obj.get('AP'); if (apd.isNull()) { this._obj.put('AP', {}); apd = this._obj.get('AP'); }
    const key = appearance || 'N';
    if (state) { let sd = apd.get(key); if (sd.isNull() || sd.isStream()) { apd.put(key, {}); sd = apd.get(key); } sd.put(state, ap); }
    else apd.put(key, ap);
    this._obj.put('Rect', Rect.transform(Rect.transform(bbox, transform || Matrix.identity), this._inv()));
    this._custom = true; this._dirty = false;
  }
  setAppearanceFromDisplayList() { throw new Error('not supported'); }
  /** draw the appearance from the annotation's properties (as other PDF programs show it) */
  update() { if (this._custom && !this._dirty) return true; try { makeAppearance(this); } catch (e) { console.warn('appearance', this.getType(), e); } this._dirty = false; this._custom = false; return true; }
  applyRedaction(blackBoxes = 1, imageMethod = 2, lineArt = 1, textMethod = 0) { return this._page.applyRedactions(blackBoxes, imageMethod, lineArt, textMethod, this._obj.asIndirect()); }
  run(device, matrix) { this._page.runPageAnnots(device, matrix, this); }
  toPixmap(matrix, cs, alpha) { const b = this.getRect(), pix = new Pixmap(cs || ColorSpace.DeviceRGB, Rect.transform(b, matrix).map((v, i) => i < 2 ? Math.floor(v) : Math.ceil(v)), alpha); pix.clear(alpha ? 0 : 255); this._page._render(pix, matrix, true, this); return pix; }
  destroy() { }
}
function parseDA(s) {
  const out = { font: 'Helv', size: 12, color: [0] };
  const f = /\/([^\s/]+)\s+([\d.+-]+)\s+Tf/.exec(s); if (f) { out.font = f[1]; out.size = parseFloat(f[2]); }
  let m = /([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s+rg/.exec(s); if (m) out.color = [+m[1], +m[2], +m[3]];
  else if ((m = /([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s+k/.exec(s))) out.color = [+m[1], +m[2], +m[3], +m[4]];
  else if ((m = /([\d.+-]+)\s+g\b/.exec(s))) out.color = [+m[1]];
  return out;
}

// ================================================================ drawing appearances
const g = fmtG;
export function textWidth(s, font = 'Helvetica', size = 1) {
  const f = STD[STD_ALIAS[font] || font] || STD.Helvetica;
  let w = 0; for (const ch of s) { const v = f.w[ch.codePointAt(0)]; w += v != null ? v : (f.w[63] || 500); }
  return w * size / 1000;
}
/** a text string for a content stream, in WinAnsi */
export function winAnsi(s) {
  let out = '(';
  for (const ch of s) {
    const cp = ch.codePointAt(0); let c = WINANSI[cp]; if (c == null) c = cp < 128 ? cp : 63;
    if (c === 40 || c === 41 || c === 92) out += '\\' + String.fromCharCode(c);
    else if (c < 32 || c > 126) out += '\\' + c.toString(8).padStart(3, '0');
    else out += String.fromCharCode(c);
  }
  return out + ')';
}
const colOp = (c, stroke) => { if (!c || !c.length) return ''; if (c.length === 1) return `${g(c[0])} ${stroke ? 'G' : 'g'}`; if (c.length === 4) return `${c.map(g).join(' ')} ${stroke ? 'K' : 'k'}`; return `${c.map(g).join(' ')} ${stroke ? 'RG' : 'rg'}`; };
const ell = (x0, y0, x1, y1) => {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2, k = 0.5523;
  return `${g(cx + rx)} ${g(cy)} m ${g(cx + rx)} ${g(cy + ry * k)} ${g(cx + rx * k)} ${g(cy + ry)} ${g(cx)} ${g(cy + ry)} c ${g(cx - rx * k)} ${g(cy + ry)} ${g(cx - rx)} ${g(cy + ry * k)} ${g(cx - rx)} ${g(cy)} c ${g(cx - rx)} ${g(cy - ry * k)} ${g(cx - rx * k)} ${g(cy - ry)} ${g(cx)} ${g(cy - ry)} c ${g(cx + rx * k)} ${g(cy - ry)} ${g(cx + rx)} ${g(cy - ry * k)} ${g(cx + rx)} ${g(cy)} c h`;
};
/** a cloudy outline round a polygon (PDF space): half-circle scallops on equal chords about two
 *  radii long, bulging outwards - the same cloud the app draws on screen (js/clouds.js) */
const cloudRadius = (intensity, width) => 3.5 * (intensity || 2) + 0.75 * (width || 0);
/** an ellipse as points one scallop apart along its outline (js/clouds.js places them alike) */
function ellipseCloudVerts(r, cr) {
  const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, rx = Math.abs(r[2] - r[0]) / 2, ry = Math.abs(r[3] - r[1]) / 2;
  const N = 720, pts = [], cum = [0];
  for (let i = 0; i <= N; i++) { const t = i / N * 2 * Math.PI; pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]); if (i) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); }
  const P = cum[N], n = Math.max(6, Math.round(P / (2 * cr))), out = [];
  for (let k = 0, j = 0; k < n; k++) {
    const s = P * k / n; while (j < N - 1 && cum[j + 1] < s) j++;
    const u = (s - cum[j]) / ((cum[j + 1] - cum[j]) || 1);
    out.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * u, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * u]);
  }
  return out;
}
function cloud(pts, r) {
  let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  let s = '', first = true;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L < 1e-6) continue;
    // y up here: for a counter-clockwise outline the outside is to the right of travel
    const nx = area > 0 ? dy / L : -dy / L, ny = area > 0 ? -dx / L : dx / L;
    const n = Math.max(1, Math.round(L / (2 * r)));
    for (let k = 0; k < n; k++) {
      const p = [a[0] + dx * k / n, a[1] + dy * k / n], q = [a[0] + dx * (k + 1) / n, a[1] + dy * (k + 1) / n], h = L / n / 2 * 4 / 3;
      if (first) { s += `${g(p[0])} ${g(p[1])} m `; first = false; }
      s += `${g(p[0] + nx * h)} ${g(p[1] + ny * h)} ${g(q[0] + nx * h)} ${g(q[1] + ny * h)} ${g(q[0])} ${g(q[1])} c `;
    }
  }
  return s + 'h';
}
/** a line ending drawn at p, pointing along d (unit, towards p) */
/** a line ending drawn at p, pointing along d (unit, towards p). The sizes are the app's own
 *  (js/annotations.js, ending / arrowHead), so a line looks the same on screen and in the file. */
function ending(kind, p, d, s, lw, fillOps) {
  const n = [-d[1], d[0]], at = (u, v) => [p[0] - d[0] * u + n[0] * v, p[1] - d[1] * u + n[1] * v], P = q => `${g(q[0])} ${g(q[1])}`;
  const w = lw || 1, L = Math.max(6, w * 4.5), r = Math.max(2.5, w * 2), ca = Math.cos(Math.PI / 7) * L, sa = Math.sin(Math.PI / 7) * L;
  switch (kind) {
    case 'OpenArrow': return `q 1 J 1 j ${P(at(ca, sa))} m ${P(p)} l ${P(at(ca, -sa))} l S Q`;
    case 'ClosedArrow': return `${P(at(ca, sa))} m ${P(p)} l ${P(at(ca, -sa))} l h ${fillOps}`;
    case 'ROpenArrow': return `q 1 J 1 j ${P(at(-ca, sa))} m ${P(p)} l ${P(at(-ca, -sa))} l S Q`;
    case 'RClosedArrow': return `${P(at(-ca, sa))} m ${P(p)} l ${P(at(-ca, -sa))} l h ${fillOps}`;
    case 'Circle': return ell(p[0] - r, p[1] - r, p[0] + r, p[1] + r) + ' ' + fillOps;
    case 'Square': return `${P(at(r, r))} m ${P(at(r, -r))} l ${P(at(-r, -r))} l ${P(at(-r, r))} l h ${fillOps}`;
    case 'Diamond': { const k = r * 1.3; return `${P(at(k, 0))} m ${P(at(0, -k))} l ${P(at(-k, 0))} l ${P(at(0, k))} l h ${fillOps}`; }
    case 'Butt': return `q 1 J ${P(at(0, r * 1.4))} m ${P(at(0, -r * 1.4))} l S Q`;
    case 'Slash': return `q ${g(w * 1.4)} w 1 J ${P(at(r * 1.2, -r * 1.2))} m ${P(at(-r * 1.2, r * 1.2))} l S Q`;      // (page space is y-up: the screen's side is -v here)
    default: return '';
  }
}
const unit = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
function makeAppearance(a) {
  const o = a._obj, d = a._doc, type = a.getType();
  if (type === 'Widget') return widgetAppearance(new PDFWidget(a._page, o));
  if (type === 'Link' || type === 'Popup') return;
  const lw = (o.get('BS', 'W').isNumber() ? o.get('BS', 'W').asNumber() : (o.get('Border').isArray() && o.get('Border').length >= 3 ? o.get('Border').get(2).asNumber() : 1));
  const col = numArr(o.get('C')), ic = numArr(o.get('IC')), op = o.get('CA').isNumber() ? o.get('CA').asNumber() : 1;
  const dash = o.get('BS', 'S').asName() === 'D' ? numArr(o.get('BS', 'D')) : null;
  const cloudy = o.get('BE', 'S').asName() === 'C', inten = o.get('BE', 'I').asNumber() || 1;
  let r = normR(numArr(o.get('Rect')).concat([0, 0, 0, 0]).slice(0, 4));
  const ops = [], res = { ExtGState: {}, Font: {} };
  const gs = {}; if (op < 1) { gs.CA = op; gs.ca = op; }
  if (type === 'Highlight') gs.BM = 'Multiply';
  if (Object.keys(gs).length) { res.ExtGState.H = gs; ops.push('/H gs'); }
  const stroke = col.length ? colOp(col, true) : '', fill = ic.length ? colOp(ic, false) : '';
  const lineSetup = () => { ops.push(`${g(lw)} w`); if (stroke) ops.push(stroke); if (dash && dash.length) { ops.push(`[${dash.map(g).join(' ')}] 0 d`); if (dash.some(v => v < 0.1)) ops.push('1 J'); } };      // (a dotted pattern's dots are round caps on zero-length dashes)
  const paint = closed => (closed && fill ? (stroke && lw > 0 ? 'b' : 'f') : (stroke && lw > 0 ? (closed ? 's' : 'S') : 'n'));
  let bbox = r;
  const grow = (pts, m) => normR([Math.min(...pts.map(p => p[0])) - m, Math.min(...pts.map(p => p[1])) - m, Math.max(...pts.map(p => p[0])) + m, Math.max(...pts.map(p => p[1])) + m]);
  switch (type) {
    case 'Square': case 'Circle': case 'Redact': {
      lineSetup(); if (fill) ops.push(fill);
      if (type === 'Redact') { const h = lw / 2; ops.push(`${g(r[0] + h)} ${g(r[1] + h)} ${g(r[2] - r[0] - lw)} ${g(r[3] - r[1] - lw)} re S`); break; }
      // the shape stands on the inner rectangle (/Rect less /RD), its border centred on it; /Rect
      // and /RD then make room for the border (or the scallops), as MuPDF and Acrobat do
      const rd = o.get('RD'), had = rd.isArray() ? numArr(rd) : [0, 0, 0, 0];
      const sq = [r[0] + had[0], r[1] + had[3], r[2] - had[2], r[3] - had[1]];
      if (sq[2] - sq[0] < 0.01 || sq[3] - sq[1] < 0.01) return;
      let pad = lw / 2 + 0.5;
      if (cloudy) {
        const cr = cloudRadius(inten, lw); pad = cr + lw;
        const verts = type === 'Square' ? [[sq[0], sq[1]], [sq[2], sq[1]], [sq[2], sq[3]], [sq[0], sq[3]]] : ellipseCloudVerts(sq, cr);
        ops.push(cloud(verts, cr) + ' ' + paint(true));
      }
      else if (type === 'Square') ops.push(`${g(sq[0])} ${g(sq[1])} ${g(sq[2] - sq[0])} ${g(sq[3] - sq[1])} re ${paint(true)}`);
      else ops.push(ell(sq[0], sq[1], sq[2], sq[3]) + ' ' + paint(true));
      bbox = [sq[0] - pad, sq[1] - pad, sq[2] + pad, sq[3] + pad];
      o.put('Rect', bbox); o.put('RD', [pad, pad, pad, pad]);
      break;
    }
    case 'Line': case 'PolyLine': case 'Polygon': {
      let pts;
      if (type === 'Line') { const l = numArr(o.get('L')); pts = [[l[0], l[1]], [l[2], l[3]]]; }
      else { const v = numArr(o.get('Vertices')); pts = []; for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]); }
      if (pts.length < 2 || pts.some(p => p.some(x => !isFinite(x)))) return;
      lineSetup(); if (fill) ops.push(fill);
      const s = Math.max(6, lw * 5);
      if (type === 'Polygon' && cloudy) ops.push(cloud(pts, cloudRadius(inten, lw)) + ' ' + paint(true));
      else ops.push(pts.map((p, i) => `${g(p[0])} ${g(p[1])} ${i ? 'l' : 'm'}`).join(' ') + ' ' + paint(type === 'Polygon'));
      if (type !== 'Polygon') {
        const le = o.get('LE'), st = le.isArray() ? le.get(0).asName() : 'None', en = le.isArray() ? le.get(1).asName() : 'None';
        const efill = (fill || stroke.replace(/RG$/, 'rg').replace(/ G$/, ' g').replace(/ K$/, ' k')) + ' b';
        if (dash) ops.push('[] 0 d');
        if (st && st !== 'None') ops.push(ending(st, pts[0], unit(pts[1], pts[0]), s, lw, ic.length ? 'b' : (stroke ? `q ${stroke.replace(/RG$/, 'rg').replace(/ G$/, ' g').replace(/ K$/, ' k')} b Q` : 'S')));
        if (en && en !== 'None') ops.push(ending(en, pts[pts.length - 1], unit(pts[pts.length - 2], pts[pts.length - 1]), s, lw, ic.length ? 'b' : (stroke ? `q ${stroke.replace(/RG$/, 'rg').replace(/ G$/, ' g').replace(/ K$/, ' k')} b Q` : 'S')));
        void efill;
      }
      bbox = grow(pts, lw + (type === 'Polygon' ? (cloudy ? cloudRadius(inten, lw) * 2 : 0) : s) + 1);
      o.put('Rect', bbox);
      break;
    }
    case 'Ink': {
      const strokes = []; const il = o.get('InkList');
      if (il.isArray()) for (let k = 0; k < il.length; k++) { const v = numArr(il.get(k)), st = []; for (let i = 0; i + 1 < v.length; i += 2) st.push([v[i], v[i + 1]]); if (st.length) strokes.push(st); }
      if (!strokes.length) return;
      lineSetup(); ops.push('1 J 1 j');
      for (const st of strokes) ops.push(st.map((p, i) => `${g(p[0])} ${g(p[1])} ${i ? 'l' : 'm'}`).join(' ') + (st.length === 1 ? ` ${g(st[0][0] + 0.01)} ${g(st[0][1])} l` : '') + ' S');
      bbox = grow(strokes.flat(), lw + 1); o.put('Rect', bbox);
      break;
    }
    case 'Highlight': case 'Underline': case 'StrikeOut': case 'Squiggly': {
      const q = numArr(o.get('QuadPoints')); if (q.length < 8) return;
      const c = col.length ? col : [1, 1, 0];
      for (let i = 0; i + 7 < q.length; i += 8) {
        const ul = [q[i], q[i + 1]], ur = [q[i + 2], q[i + 3]], ll = [q[i + 4], q[i + 5]], lr = [q[i + 6], q[i + 7]];
        const h = Math.hypot(ul[0] - ll[0], ul[1] - ll[1]) || 10;
        const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (type === 'Highlight') ops.push(`${colOp(c, false)} ${g(ul[0])} ${g(ul[1])} m ${g(ur[0])} ${g(ur[1])} l ${g(lr[0])} ${g(lr[1])} l ${g(ll[0])} ${g(ll[1])} l h f`);
        else if (type === 'Underline') { const a1 = mix(ll, ul, 1 / 14), b1 = mix(lr, ur, 1 / 14); ops.push(`${colOp(c, true)} ${g(h / 14)} w ${g(a1[0])} ${g(a1[1])} m ${g(b1[0])} ${g(b1[1])} l S`); }
        else if (type === 'StrikeOut') { const a1 = mix(ll, ul, 0.45), b1 = mix(lr, ur, 0.45); ops.push(`${colOp(c, true)} ${g(h / 14)} w ${g(a1[0])} ${g(a1[1])} m ${g(b1[0])} ${g(b1[1])} l S`); }
        else { const L = Math.hypot(lr[0] - ll[0], lr[1] - ll[1]), n = Math.max(2, Math.round(L / (h / 4))); let s2 = ''; for (let k = 0; k <= n; k++) { const p = mix(mix(ll, lr, k / n), mix(ul, ur, k / n), k % 2 ? 0.12 : 0.02); s2 += `${g(p[0])} ${g(p[1])} ${k ? 'l' : 'm'} `; } ops.push(`${colOp(c, true)} ${g(h / 20)} w ${s2}S`); }
      }
      const pts = []; for (let i = 0; i + 1 < q.length; i += 2) pts.push([q[i], q[i + 1]]);
      bbox = grow(pts, 1); o.put('Rect', bbox);
      break;
    }
    case 'Text': {
      // the app's note icon (js/annotations.js noteIcon), 20 x 20 from the top left
      const x = r[0], top = r[3], W2 = 20, H2 = 20; bbox = [x, top - H2, x + W2, top]; o.put('Rect', bbox);
      const c = col.length ? col : [1, 1, 0], X = v => g(x + v), Yd = v => g(top - v), bh = H2 * 0.78, rr = 2, q2 = 0.4477 * rr;
      ops.push(`${colOp(c, false)} 0.3333 G 0.8 w 1 j`);
      ops.push(`${X(rr)} ${Yd(0)} m ${X(W2 - rr)} ${Yd(0)} l ${X(W2 - q2)} ${Yd(0)} ${X(W2)} ${Yd(q2)} ${X(W2)} ${Yd(rr)} c ${X(W2)} ${Yd(bh - rr)} l ${X(W2)} ${Yd(bh - q2)} ${X(W2 - q2)} ${Yd(bh)} ${X(W2 - rr)} ${Yd(bh)} c ${X(rr)} ${Yd(bh)} l ${X(q2)} ${Yd(bh)} ${X(0)} ${Yd(bh - q2)} ${X(0)} ${Yd(bh - rr)} c ${X(0)} ${Yd(rr)} l ${X(0)} ${Yd(q2)} ${X(q2)} ${Yd(0)} ${X(rr)} ${Yd(0)} c h B`);
      ops.push(`${X(W2 * 0.25)} ${Yd(bh)} m ${X(W2 * 0.25)} ${Yd(H2)} l ${X(W2 * 0.5)} ${Yd(bh)} l h B`);
      ops.push(`${X(3)} ${Yd(H2 * 0.28)} m ${X(W2 - 3)} ${Yd(H2 * 0.28)} l ${X(3)} ${Yd(H2 * 0.5)} m ${X(W2 - 3)} ${Yd(H2 * 0.5)} l S`);
      break;
    }
    case 'FileAttachment': {
      // the app's icon (js/annotations.js): a white tile with a paper clip; drawn from the top left
      const x = r[0], top = r[3], c = col.length ? col : [0, 0, 1], X = v => g(x + v), Yd = v => g(top - v);
      const w = r[2] - r[0], h = r[3] - r[1], k = 0.5523;
      const arc = (cx, cy, R, a0, a1) => {          // screen-space arc as cubics (a0 -> a1, radians, <= 90 degrees per piece)
        let o2 = ''; const n = Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9), da = (a1 - a0) / n, t = 4 / 3 * Math.tan(da / 4);
        for (let i = 0; i < n; i++) {
          const b0 = a0 + da * i, b1 = b0 + da, p0 = [cx + R * Math.cos(b0), cy + R * Math.sin(b0)], p3 = [cx + R * Math.cos(b1), cy + R * Math.sin(b1)];
          const p1 = [p0[0] - t * R * Math.sin(b0), p0[1] + t * R * Math.cos(b0)], p2 = [p3[0] + t * R * Math.sin(b1), p3[1] - t * R * Math.cos(b1)];
          o2 += `${X(p1[0])} ${Yd(p1[1])} ${X(p2[0])} ${Yd(p2[1])} ${X(p3[0])} ${Yd(p3[1])} c `;
        }
        return o2;
      };
      void k;
      const rr = Math.min(2, w / 2, h / 2), q2 = 0.4477 * rr;     // the rounded tile, white, outlined
      ops.push(`1 g ${colOp(c, true)} 1 w ${X(rr)} ${Yd(0)} m ${X(w - rr)} ${Yd(0)} l ${X(w - q2)} ${Yd(0)} ${X(w)} ${Yd(q2)} ${X(w)} ${Yd(rr)} c ${X(w)} ${Yd(h - rr)} l ${X(w)} ${Yd(h - q2)} ${X(w - q2)} ${Yd(h)} ${X(w - rr)} ${Yd(h)} c ${X(rr)} ${Yd(h)} l ${X(q2)} ${Yd(h)} ${X(0)} ${Yd(h - q2)} ${X(0)} ${Yd(h - rr)} c ${X(0)} ${Yd(rr)} l ${X(0)} ${Yd(q2)} ${X(q2)} ${Yd(0)} ${X(rr)} ${Yd(0)} c h B`);
      const R1 = Math.hypot(3.5, 3.5) / 2, R2 = Math.hypot(5.6, 5.6) / 2;
      ops.push(`1.3 w ${X(6)} ${Yd(13)} m ${X(12)} ${Yd(7)} l ` + arc(10.25, 5.25, R1, Math.PI / 4, -3 * Math.PI / 4) + `${X(1.5)} ${Yd(10.5)} l ` + arc(4.3, 13.3, R2, -3 * Math.PI / 4, -7 * Math.PI / 4) + `${X(13.1)} ${Yd(10.1)} l S`);
      break;
    }
    case 'Stamp': {
      const name = o.get('Name').asName() || 'Draft', c = col.length ? col : [0.8, 0.1, 0.1], w = r[2] - r[0], h = r[3] - r[1];
      const label = name.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase(), fs = Math.max(6, Math.min(h * 0.6, (w - 10) / Math.max(1, textWidth(label, 'Helvetica-Bold', 1))));
      res.Font.HeBo = d.addSimpleFont(new Font('Helvetica-Bold'));
      ops.push(`${colOp(c, true)} ${colOp(c, false)} 2 w ${g(r[0] + 2)} ${g(r[1] + 2)} ${g(w - 4)} ${g(h - 4)} re S BT /HeBo ${g(fs)} Tf ${g(r[0] + (w - textWidth(label, 'Helvetica-Bold', fs)) / 2)} ${g(r[1] + (h - fs * 0.7) / 2)} Td ${winAnsi(label)} Tj ET`);
      break;
    }
    case 'FreeText': {
      const da = parseDA(o.get('DA').asString()), font = STD_ALIAS[da.font] || 'Helvetica', size = da.size || 12;
      res.Font[da.font] = d.addSimpleFont(new Font(font));
      if (fill) ops.push(`${fill} ${g(r[0])} ${g(r[1])} ${g(r[2] - r[0])} ${g(r[3] - r[1])} re f`);
      if (stroke && lw > 0) ops.push(`${stroke} ${g(lw)} w ${g(r[0] + lw / 2)} ${g(r[1] + lw / 2)} ${g(r[2] - r[0] - lw)} ${g(r[3] - r[1] - lw)} re S`);
      const lines = wrap(a.getContents(), font, size, r[2] - r[0] - 4), q = o.get('Q').asNumber();
      ops.push(`BT /${da.font} ${g(size)} Tf ${colOp(da.color, false)}`);
      let y = r[3] - 2 - size * 0.85;
      for (const t of lines) { const tw = textWidth(t, font, size), x = q === 1 ? r[0] + (r[2] - r[0] - tw) / 2 : q === 2 ? r[2] - 2 - tw : r[0] + 2; ops.push(`1 0 0 1 ${g(x)} ${g(y)} Tm ${winAnsi(t)} Tj`); y -= size * 1.2; }
      ops.push('ET');
      break;
    }
    case 'Caret': { const c = col.length ? col : [0, 0, 1]; ops.push(`${colOp(c, false)} ${g(r[0])} ${g(r[1])} m ${g((r[0] + r[2]) / 2)} ${g(r[3])} l ${g(r[2])} ${g(r[1])} l h f`); break; }
    default: return;
  }
  if (!Object.keys(res.ExtGState).length) delete res.ExtGState;
  if (!Object.keys(res.Font).length) delete res.Font;
  const ap = d.addStream(ops.join('\n'), { Type: 'XObject', Subtype: 'Form', BBox: bbox, Resources: res });
  o.put('AP', { N: ap });
}
function wrap(text, font, size, width) {
  const out = [];
  for (const para of String(text || '').split(/\r\n|\r|\n/)) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      if (textWidth(line + word, font, size) > width && line.trim()) { out.push(line.trimEnd()); line = word.trimStart(); }
      else line += word;
    }
    out.push(line);
  }
  return out;
}

// ================================================================ form fields
const fieldAttr = (o, k) => { let x = o, n = 0; while (!x.isNull() && n++ < 32) { const v = x.get(k); if (!v.isNull()) return v; x = x.get('Parent'); } return x; };
export class PDFWidget extends PDFAnnotation {
  _field() { let o = this._obj; while (!o.get('Parent').isNull() && o.get('T').isNull()) o = o.get('Parent'); return o; }
  getFieldType() {
    const ft = fieldAttr(this._obj, 'FT').asName(), ff = this.getFieldFlags();
    if (ft === 'Btn') return ff & (1 << 16) ? 'button' : ff & (1 << 15) ? 'radiobutton' : 'checkbox';
    if (ft === 'Tx') return 'text';
    if (ft === 'Ch') return ff & (1 << 17) ? 'combobox' : 'listbox';
    if (ft === 'Sig') return 'signature';
    return '';
  }
  isButton() { return /button|checkbox/.test(this.getFieldType()); } isPushButton() { return this.getFieldType() === 'button'; }
  isCheckbox() { return this.getFieldType() === 'checkbox'; } isRadioButton() { return this.getFieldType() === 'radiobutton'; }
  isText() { return this.getFieldType() === 'text'; } isChoice() { return /box$/.test(this.getFieldType()) && !this.isCheckbox(); }
  isListBox() { return this.getFieldType() === 'listbox'; } isComboBox() { return this.getFieldType() === 'combobox'; }
  getFieldFlags() { return fieldAttr(this._obj, 'Ff').asNumber() | 0; }
  isMultiline() { return !!(this.getFieldFlags() & (1 << 12)); } isPassword() { return !!(this.getFieldFlags() & (1 << 13)); }
  isComb() { return !!(this.getFieldFlags() & (1 << 24)); } isReadOnly() { return !!(this.getFieldFlags() & 1); }
  getName() { const parts = []; let o = this._obj, n = 0; while (!o.isNull() && n++ < 32) { const t = o.get('T'); if (!t.isNull()) parts.unshift(t.asString()); o = o.get('Parent'); } return parts.join('.'); }
  setName(n) { this._field().put('T', this._doc.newString(n)); }
  getLabel() { return fieldAttr(this._obj, 'TU').asString(); }
  getMaxLen() { return fieldAttr(this._obj, 'MaxLen').asNumber(); }
  _onState() { const n = this._obj.get('AP', 'N'); let on = null; if (n.isDictionary() && !n.isStream()) n.forEach((v, k) => { if (k !== 'Off') on = k; }); return on || 'Yes'; }
  getValue() {
    const v = fieldAttr(this._obj, 'V');
    if (this.isCheckbox() || this.isRadioButton()) { const as = this._obj.get('AS').asName(); return as && as !== 'Off' ? as : (v.isName() && v.asName() !== 'Off' && v.asName() === this._onState() ? v.asName() : 'Off'); }
    if (v.isArray()) return v.length ? v.get(0).asString() : '';
    return v.isName() ? v.asName() : v.asString();
  }
  setTextValue(s) { this._field().put('V', this._doc.newString(s == null ? '' : String(s))); widgetAppearance(this); return true; }
  setChoiceValue(s) { this._field().put('V', this._doc.newString(s == null ? '' : String(s))); widgetAppearance(this); return true; }
  getOptions(isExport) { const opt = fieldAttr(this._obj, 'Opt'), out = []; if (opt.isArray()) for (let i = 0; i < opt.length; i++) { const e = opt.get(i); out.push(e.isArray() ? e.get(isExport ? 0 : 1).asString() : e.asString()); } return out; }
  toggle() {
    const on = this._onState(), cur = this._obj.get('AS').asName(), turnOn = !cur || cur === 'Off';
    if (this.isRadioButton()) {
      const parent = this._obj.get('Parent'), kids = parent.isNull() ? null : parent.get('Kids');
      if (kids && kids.isArray()) for (let i = 0; i < kids.length; i++) { const k = kids.get(i); if (k.asIndirect() !== this._obj.asIndirect()) k.put('AS', 'Off'); }
      this._obj.put('AS', on); (parent.isNull() ? this._obj : parent).put('V', on);
    } else { this._obj.put('AS', turnOn ? on : 'Off'); this._field().put('V', turnOn ? on : 'Off'); }
    if (this._obj.get('AP', 'N').isStream() || this._obj.get('AP').isNull()) widgetAppearance(this);
    return true;
  }
  update() { widgetAppearance(this); return true; }
}
function widgetAppearance(w) {
  const o = w._obj, d = w._doc, r = normR(numArr(o.get('Rect')).concat([0, 0, 0, 0]).slice(0, 4)), wd = r[2] - r[0], ht = r[3] - r[1];
  const ft = w.getFieldType(), mk = o.get('MK'), bc = numArr(mk.get('BC')), bg = numArr(mk.get('BG'));
  const frame = [];
  if (bg.length) frame.push(`${colOp(bg, false)} 0 0 ${g(wd)} ${g(ht)} re f`);
  if (bc.length) frame.push(`${colOp(bc, true)} 1 w 0.5 0.5 ${g(wd - 1)} ${g(ht - 1)} re S`);
  const formDict = res => ({ Type: 'XObject', Subtype: 'Form', BBox: [0, 0, wd, ht], Resources: res });
  if (ft === 'checkbox' || ft === 'radiobutton') {
    const n = o.get('AP', 'N');
    if (n.isDictionary() && !n.isStream()) return;              // the field's own on/off pictures
    const on = 'Yes', zapf = d.addSimpleFont(new Font('ZapfDingbats')), s = Math.min(wd, ht) * 0.8;
    const onS = d.addStream(frame.concat(ft === 'radiobutton' ? [`0 g ${ell(wd / 2 - s / 4, ht / 2 - s / 4, wd / 2 + s / 4, ht / 2 + s / 4)} f`] : [`BT /ZaDb ${g(s)} Tf 0 g ${g((wd - s * 0.75) / 2)} ${g((ht - s * 0.7) / 2)} Td (4) Tj ET`]).join('\n'), formDict({ Font: { ZaDb: zapf } }));
    const offS = d.addStream(frame.join('\n'), formDict({}));
    o.put('AP', { N: { [on]: onS, Off: offS } });
    if (o.get('AS').isNull()) o.put('AS', w.getValue() !== 'Off' ? on : 'Off');
    return;
  }
  if (ft === 'button' || ft === 'signature') return;
  const da = parseDA(fieldAttr(o, 'DA').isNull() ? d._root().get('AcroForm', 'DA').asString() : fieldAttr(o, 'DA').asString());
  const fname = da.font || 'Helv', font = STD_ALIAS[fname] || 'Helvetica';
  let size = da.size || Math.max(4, Math.min(12, ht * 0.7));
  const value = w.getValue(), q = fieldAttr(o, 'Q').asNumber();
  const ops = frame.concat(['/Tx BMC', 'q', `1 1 ${g(wd - 2)} ${g(ht - 2)} re W n`, 'BT', `/${fname} ${g(size)} Tf`, colOp(da.color, false)]);
  if (w.isMultiline()) {
    let y = ht - 2 - size;
    for (const t of wrap(value, font, size, wd - 4)) { const tw = textWidth(t, font, size), x = q === 1 ? (wd - tw) / 2 : q === 2 ? wd - 2 - tw : 2; ops.push(`1 0 0 1 ${g(x)} ${g(y)} Tm ${winAnsi(t)} Tj`); y -= size * 1.15; }
  } else {
    const shown = w.isPassword() ? '*'.repeat(value.length) : value, tw = textWidth(shown, font, size);
    const x = q === 1 ? (wd - tw) / 2 : q === 2 ? wd - 2 - tw : 2, y = (ht - size * 0.72) / 2;
    ops.push(`1 0 0 1 ${g(x)} ${g(y)} Tm ${winAnsi(shown)} Tj`);
  }
  ops.push('ET', 'Q', 'EMC');
  const ap = d.addStream(ops.join('\n'), formDict({ Font: { [fname]: d.addSimpleFont(new Font(font)) } }));
  o.put('AP', { N: ap });
}
PDFDocument.prototype.resetForm = function (fields, exclude) {
  for (let i = 0; i < this.countPages(); i++) for (const w of this.loadPage(i).getWidgets()) {
    const f = w._field(), dv = f.get('DV');
    if (dv.isNull()) f.delete('V'); else f.put('V', dv);
    if (w.isCheckbox() || w.isRadioButton()) w._obj.put('AS', dv.isName() ? dv.asName() : 'Off'); else widgetAppearance(w);
  }
};

// ================================================================ pixmaps
export class Pixmap {
  constructor(cs, bbox, alpha) {
    if (cs instanceof Image) { const p = cs.toPixmap(); Object.assign(this, p); return; }
    this.cs = cs || ColorSpace.DeviceRGB; this.alpha = !!alpha; this.n = this.cs.n + (this.alpha ? 1 : 0);
    const b = bbox || [0, 0, 0, 0];
    this.x = Math.floor(b[0]); this.y = Math.floor(b[1]); this.w = Math.max(0, Math.ceil(b[2]) - this.x); this.h = Math.max(0, Math.ceil(b[3]) - this.y);
    this.samples = new Uint8ClampedArray(this.w * this.h * this.n);
    this.xres = 96; this.yres = 96; this._fill = 0;
  }
  getBounds() { return [this.x, this.y, this.x + this.w, this.y + this.h]; }
  getX() { return this.x; } getY() { return this.y; } getWidth() { return this.w; } getHeight() { return this.h; }
  getStride() { return this.w * this.n; } getNumberOfComponents() { return this.n; } getAlpha() { return this.alpha; }
  getColorSpace() { return this.cs; } getXResolution() { return this.xres; } getYResolution() { return this.yres; }
  setResolution(x, y) { this.xres = x; this.yres = y; }
  getPixels() { return this.samples; } getSamples() { return this.samples; }
  clear(value) {
    if (value === undefined) { this.samples.fill(0); this._fill = 'clear'; return; }
    if (!this.alpha) this.samples.fill(value);
    else { const n = this.n; for (let i = 0; i < this.samples.length; i += n) { for (let c = 0; c < n - 1; c++) this.samples[i + c] = value; this.samples[i + n - 1] = 255; } }
    this._fill = value;
  }
  invert() { const n = this.n, a = this.alpha; for (let i = 0; i < this.samples.length; i++) if (!a || (i % n) !== n - 1) this.samples[i] = 255 - this.samples[i]; }
  _rgba() {
    const { w, h, n, cs } = this, out = new Uint8Array(w * h * 4), s = this.samples, nc = cs.n;
    for (let i = 0, j = 0; i < w * h; i++, j += n) {
      let r, gg, b;
      if (nc === 1) r = gg = b = s[j]; else if (nc === 4) { const k = s[j + 3]; r = 255 - Math.min(255, s[j] + k); gg = 255 - Math.min(255, s[j + 1] + k); b = 255 - Math.min(255, s[j + 2] + k); } else if (cs === ColorSpace.DeviceBGR) { r = s[j + 2]; gg = s[j + 1]; b = s[j]; } else { r = s[j]; gg = s[j + 1]; b = s[j + 2]; }
      out[i * 4] = r; out[i * 4 + 1] = gg; out[i * 4 + 2] = b; out[i * 4 + 3] = this.alpha ? s[j + n - 1] : 255;
    }
    return out;
  }
  _fromRgba(rgba) {
    const { w, h, n, cs } = this, s = this.samples, nc = cs.n;
    for (let i = 0, j = 0; i < w * h; i++, j += n) {
      const r = rgba[i * 4], gg = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      if (nc === 1) s[j] = (r * 77 + gg * 151 + b * 28) >> 8;
      else if (nc === 4) { const k = 255 - Math.max(r, gg, b); s[j] = 255 - r - k; s[j + 1] = 255 - gg - k; s[j + 2] = 255 - b - k; s[j + 3] = k; }
      else if (cs === ColorSpace.DeviceBGR) { s[j] = b; s[j + 1] = gg; s[j + 2] = r; }
      else { s[j] = r; s[j + 1] = gg; s[j + 2] = b; }
      if (this.alpha) s[j + n - 1] = rgba[i * 4 + 3];
    }
  }
  convertToColorSpace(cs, keepAlpha) { const p = new Pixmap(cs, this.getBounds(), keepAlpha && this.alpha); p._fromRgba(this._rgba()); return p; }
  asPNG() { return encodePNG(this); }
  asJPEG(quality = 90) { return encodeJPEG({ width: this.w, height: this.h, data: this._rgba() }, quality); }
  asPAM() { return this.asPNG(); }
  /** resample the quadrilateral pts of this picture into a w x h picture */
  warp(pts, w, h) {
    const out = new Pixmap(this.cs, [0, 0, w, h], this.alpha), n = this.n, s = this.samples, d = out.samples, W0 = this.w, H0 = this.h;
    const [p0, p1, p2, p3] = pts;
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        const sx = (1 - u) * (1 - v) * p0[0] + u * (1 - v) * p1[0] + u * v * p2[0] + (1 - u) * v * p3[0];
        const sy = (1 - u) * (1 - v) * p0[1] + u * (1 - v) * p1[1] + u * v * p2[1] + (1 - u) * v * p3[1];
        // area average when shrinking, bilinear otherwise
        const fx = Math.max(1, W0 / w), fy = Math.max(1, H0 / h);
        const x0 = Math.max(0, Math.floor(sx - fx / 2)), x1 = Math.min(W0 - 1, Math.ceil(sx + fx / 2) - 1), y0 = Math.max(0, Math.floor(sy - fy / 2)), y1 = Math.min(H0 - 1, Math.ceil(sy + fy / 2) - 1);
        for (let c = 0; c < n; c++) {
          let acc = 0, cnt = 0;
          for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) { acc += s[(yy * W0 + xx) * n + c]; cnt++; }
          d[(y * w + x) * n + c] = cnt ? acc / cnt : 255;
        }
      }
    }
    return out;
  }
  destroy() { }
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b, c = 0xffffffff) => { for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return c; };
function encodePNG(pix) {
  let { w, h, n } = pix; let s = pix.samples, cs = pix.cs;
  if (cs.n === 4 || cs === ColorSpace.DeviceBGR) { const p = pix.convertToColorSpace(ColorSpace.DeviceRGB, pix.alpha); s = p.samples; n = p.n; cs = p.cs; }
  const ct = cs.n === 1 ? (pix.alpha ? 4 : 0) : (pix.alpha ? 6 : 2);
  const raw = new Uint8Array((w * n + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * n + 1)] = 2; const row = y * (w * n + 1) + 1; for (let i = 0; i < w * n; i++) raw[row + i] = (s[y * w * n + i] - (y ? s[(y - 1) * w * n + i] : 0)) & 255; }
  const z = zlibSync(raw, { level: 6 });
  const chunks = [], chunk = (type, data) => { const b = new Uint8Array(12 + data.length), dv = new DataView(b.buffer); dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i); b.set(data, 8); dv.setUint32(8 + data.length, (crc32(b.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0); chunks.push(b); };
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer); dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = ct;
  chunk('IHDR', ihdr);
  const ppm = Math.round((pix.xres || 96) / 0.0254), phys = new Uint8Array(9), dp = new DataView(phys.buffer); dp.setUint32(0, ppm); dp.setUint32(4, ppm); phys[8] = 1; chunk('pHYs', phys);
  chunk('IDAT', z); chunk('IEND', new Uint8Array(0));
  const sig = [137, 80, 78, 71, 13, 10, 26, 10], len = 8 + chunks.reduce((a, c) => a + c.length, 0), out = new Uint8Array(len);
  out.set(sig); let p = 8; for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}
function decodePNG(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 8, w = 0, h = 0, depth = 8, ct = 0, inter = 0, pal = null, trns = null; const idat = [];
  while (p + 8 <= b.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]), data = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); depth = b[p + 16]; ct = b[p + 17]; inter = b[p + 20]; }
    else if (type === 'PLTE') pal = data; else if (type === 'tRNS') trns = data; else if (type === 'IDAT') idat.push(data); else if (type === 'IEND') break;
    p += 12 + len;
  }
  const all = new Uint8Array(idat.reduce((a, c) => a + c.length, 0)); let k = 0; for (const c of idat) { all.set(c, k); k += c.length; }
  const raw = unzlibSync(all);
  const chans = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct], bpp = Math.max(1, chans * depth / 8);
  const rgba = new Uint8Array(w * h * 4);
  const passes = inter ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
  let off = 0;
  for (const [x0, y0, dx, dy] of passes) {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy); if (pw <= 0 || ph <= 0) continue;
    const stride = Math.ceil(pw * chans * depth / 8);
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const ft = raw[off], src = raw.subarray(off + 1, off + 1 + stride), cur = new Uint8Array(stride); off += stride + 1;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? cur[i - Math.floor(bpp)] : 0, bb = prev[i], c = i >= bpp ? prev[i - Math.floor(bpp)] : 0, x = src[i];
        cur[i] = (ft === 1 ? x + a : ft === 2 ? x + bb : ft === 3 ? x + ((a + bb) >> 1) : ft === 4 ? (() => { const pp = a + bb - c, pa = Math.abs(pp - a), pb = Math.abs(pp - bb), pc = Math.abs(pp - c); return x + (pa <= pb && pa <= pc ? a : pb <= pc ? bb : c); })() : x) & 255;
      }
      prev = cur;
      const sample = (i, ch) => { if (depth === 8) return cur[i * chans + ch]; if (depth === 16) return cur[(i * chans + ch) * 2]; const per = 8 / depth, byte = cur[Math.floor(i * chans / per)], sh = (per - 1 - (i * chans) % per) * depth; return (byte >> sh) & ((1 << depth) - 1); };
      for (let i = 0; i < pw; i++) {
        const X = x0 + i * dx, Y = y0 + y * dy, o = (Y * w + X) * 4;
        if (ct === 3) { const ix = sample(i, 0); rgba[o] = pal[ix * 3]; rgba[o + 1] = pal[ix * 3 + 1]; rgba[o + 2] = pal[ix * 3 + 2]; rgba[o + 3] = trns && ix < trns.length ? trns[ix] : 255; }
        else {
          const sc = v => depth < 8 ? Math.round(v * 255 / ((1 << depth) - 1)) : v;
          if (chans <= 2) { const v = sc(sample(i, 0)); rgba[o] = rgba[o + 1] = rgba[o + 2] = v; rgba[o + 3] = chans === 2 ? sc(sample(i, 1)) : 255; }
          else { rgba[o] = sc(sample(i, 0)); rgba[o + 1] = sc(sample(i, 1)); rgba[o + 2] = sc(sample(i, 2)); rgba[o + 3] = chans === 4 ? sc(sample(i, 3)) : 255; }
        }
      }
    }
  }
  let alpha = false; for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { alpha = true; break; }
  return { w, h, rgba, alpha, gray: ct === 0 || ct === 4 };
}

// ================================================================ images
export class Image {
  constructor(data, mask) {
    if (data instanceof Pixmap) { this._pix = data; this.w = data.w; this.h = data.h; return; }
    const b = toBytes(data);
    this._bytes = b;
    if (b[0] === 0x89 && b[1] === 0x50) { const p = decodePNG(b); this._png = p; this.w = p.w; this.h = p.h; }
    else if (b[0] === 0xff && b[1] === 0xd8) { const j = jpegInfo(b); this._jpeg = j; this.w = j.w; this.h = j.h; }
    else throw new Error('Only PNG and JPEG pictures can be added');
  }
  getWidth() { return this.w; } getHeight() { return this.h; }
  getXResolution() { return 96; } getYResolution() { return 96; }
  getNumberOfComponents() { return this._jpeg ? this._jpeg.n : this._png ? (this._png.gray ? 1 : 3) : this._pix ? this._pix.cs.n : 3; }
  getBitsPerComponent() { return 8; }
  getColorSpace() { const n = this.getNumberOfComponents(); return n === 1 ? ColorSpace.DeviceGray : n === 4 ? ColorSpace.DeviceCMYK : ColorSpace.DeviceRGB; }
  getImageMask() { return false; } getMask() { return null; }
  toPixmap() {
    if (this._pix) return this._pix;
    let rgba, alpha = false;
    if (this._png) { rgba = this._png.rgba; alpha = this._png.alpha; }
    else if (this._jpeg) { const d = decodeJPEG(this._bytes, { formatAsRGBA: true }); rgba = d.data; }
    else if (this._samples) { rgba = this._samples; alpha = this._hasAlpha; }
    const p = new Pixmap(ColorSpace.DeviceRGB, [0, 0, this.w, this.h], alpha);
    p._fromRgba(rgba);
    return p;
  }
  _toXObject(doc) {
    const d = new Map([['Type', N('XObject')], ['Subtype', N('Image')], ['Width', this.w], ['Height', this.h], ['BitsPerComponent', 8]]);
    if (this._jpeg) {
      const j = this._jpeg;
      d.set('ColorSpace', N(j.n === 1 ? 'DeviceGray' : j.n === 4 ? 'DeviceCMYK' : 'DeviceRGB'));
      if (j.n === 4 && j.adobe) d.set('Decode', new PArray([1, 0, 1, 0, 1, 0, 1, 0]));
      d.set('Filter', N('DCTDecode')); d.set('Length', this._bytes.length);
      return new PStream(new PDict(d), this._bytes.slice());
    }
    const pix = this._pix || this.toPixmap(), rgba = pix._rgba ? pix._rgba() : pix;
    const n = this._png && this._png.gray ? 1 : 3, data = new Uint8Array(this.w * this.h * n), alpha = new Uint8Array(this.w * this.h);
    let hasA = false;
    for (let i = 0; i < this.w * this.h; i++) { if (n === 1) data[i] = rgba[i * 4]; else { data[i * 3] = rgba[i * 4]; data[i * 3 + 1] = rgba[i * 4 + 1]; data[i * 3 + 2] = rgba[i * 4 + 2]; } alpha[i] = rgba[i * 4 + 3]; if (alpha[i] !== 255) hasA = true; }
    d.set('ColorSpace', N(n === 1 ? 'DeviceGray' : 'DeviceRGB'));
    const z = zlibSync(data, { level: 6 }); d.set('Filter', N('FlateDecode')); d.set('Length', z.length);
    if (hasA) {
      const za = zlibSync(alpha, { level: 6 });
      d.set('SMask', doc._store.add(new PStream(new PDict(new Map([['Type', N('XObject')], ['Subtype', N('Image')], ['Width', this.w], ['Height', this.h], ['BitsPerComponent', 8], ['ColorSpace', N('DeviceGray')], ['Filter', N('FlateDecode')], ['Length', za.length]])), za)));
    }
    return new PStream(new PDict(d), z);
  }
  static _fromXObject(doc, o) {
    const im = Object.create(Image.prototype);
    im.w = o.get('Width').asNumber(); im.h = o.get('Height').asNumber();
    const filt = o.get('Filter'), fl = filt.isArray() ? (filt.length ? filt.get(filt.length - 1).asName() : '') : filt.asName();
    const raw = o.readRawStream().asUint8Array();
    if ((fl === 'DCTDecode' || fl === 'DCT') && !(filt.isArray() && filt.length > 1)) { im._bytes = raw; im._jpeg = jpegInfo(raw); return im; }
    if (fl === 'DCTDecode' || fl === 'DCT') { const dec = C.decodeStream(raw, o._dictOf(), x => doc._store.get(x)); im._bytes = dec; im._jpeg = jpegInfo(dec); return im; }
    if (fl === 'JPXDecode' || fl === 'JBIG2Decode' || fl === 'CCITTFaxDecode' || fl === 'CCF') throw new Error('this kind of picture is kept as it is');
    const samples = o.readStream().asUint8Array(), bpc = o.get('BitsPerComponent').asNumber() || 8;
    let cs = o.get('ColorSpace').resolve(), lookup = null, ncomp = 1;
    const csName = c => c.isName() ? c.asName() : c.isArray() ? c.get(0).asName() : 'DeviceGray';
    let name = csName(cs);
    if (name === 'ICCBased') { ncomp = cs.get(1).get('N').asNumber() || 3; name = ncomp === 1 ? 'DeviceGray' : ncomp === 4 ? 'DeviceCMYK' : 'DeviceRGB'; }
    if (name === 'Indexed') { const base = cs.get(1).resolve(); let bn = csName(base); if (bn === 'ICCBased') bn = base.get(1).get('N').asNumber() === 1 ? 'DeviceGray' : 'DeviceRGB'; const lk = cs.get(3); lookup = { n: bn === 'DeviceGray' ? 1 : bn === 'DeviceCMYK' ? 4 : 3, t: lk.isStream() ? lk.readStream().asUint8Array() : lk.asByteString() }; ncomp = 1; }
    else ncomp = name === 'DeviceGray' || name === 'CalGray' || name === 'Separation' ? 1 : name === 'DeviceCMYK' ? 4 : 3;
    if (o.get('ImageMask').asBoolean()) { ncomp = 1; name = 'DeviceGray'; }
    const rgba = new Uint8Array(im.w * im.h * 4), stride = Math.ceil(im.w * ncomp * bpc / 8);
    const get = (row, i) => { if (bpc === 8) return samples[row * stride + i]; if (bpc === 16) return samples[row * stride + i * 2]; const per = 8 / bpc, byte = samples[row * stride + Math.floor(i / per)], sh = (per - 1 - i % per) * bpc; return (byte >> sh) & ((1 << bpc) - 1); };
    const sc = v => bpc < 8 && !lookup ? Math.round(v * 255 / ((1 << bpc) - 1)) : v;
    for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) {
      const o4 = (y * im.w + x) * 4;
      let c = []; for (let k = 0; k < ncomp; k++) c.push(sc(get(y, x * ncomp + k)));
      if (lookup) { const ix = c[0]; c = []; for (let k = 0; k < lookup.n; k++) c.push(lookup.t[ix * lookup.n + k]); }
      if (c.length === 1) c = [c[0], c[0], c[0]]; else if (c.length === 4) { const k = c[3]; c = [255 - Math.min(255, c[0] + k), 255 - Math.min(255, c[1] + k), 255 - Math.min(255, c[2] + k)]; }
      rgba[o4] = c[0]; rgba[o4 + 1] = c[1]; rgba[o4 + 2] = c[2]; rgba[o4 + 3] = 255;
    }
    im._samples = rgba; im._hasAlpha = false;
    return im;
  }
  destroy() { }
}
function jpegInfo(b) {
  let p = 2, adobe = false;
  while (p + 4 < b.length) {
    if (b[p] !== 0xff) { p++; continue; }
    const m = b[p + 1], len = (b[p + 2] << 8) | b[p + 3];
    if (m === 0xee) adobe = true;
    if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[p + 5] << 8) | b[p + 6], w: (b[p + 7] << 8) | b[p + 8], n: b[p + 9], adobe };
    p += 2 + len;
  }
  throw new Error('not a JPEG picture that can be read');
}

// ================================================================ fonts
export class Font {
  constructor(name, data) { this._name = STD_ALIAS[name] || name || 'Helvetica'; this._data = data ? toBytes(data) : null; }
  getName() { return this._name; }
  isBold() { return /Bold/.test(this._name); } isItalic() { return /Italic|Oblique/.test(this._name); }
  isMono() { return /Courier/.test(this._name); } isSerif() { return /Times/.test(this._name); }
  encodeCharacter(u) { return typeof u === 'string' ? u.codePointAt(0) : u; }
  advanceGlyph(gid) { const f = STD[this._name] || STD.Helvetica; const v = f.w[gid]; return (v != null ? v : (f.w[63] || 500)) / 1000; }
  destroy() { }
}
function embedTrueType(doc, font) {
  // fonts other than the standard 14 are drawn with Helvetica (no font files are carried by the app)
  return new PDict(new Map([['Type', N('Font')], ['Subtype', N('Type1')], ['BaseFont', N('Helvetica')], ['Encoding', N('WinAnsiEncoding')]]));
}

// ================================================================ drawing pages
export class Device { constructor(cb) { this._cb = cb || {}; } close() { } destroy() { } }
export class DrawDevice extends Device { constructor(ctm, pix) { super(); this.ctm = ctm || Matrix.identity; this.pix = pix; } }
export class DisplayListDevice extends Device { }
export class DisplayList {
  constructor(page, annots) { this._page = page; this._annots = annots !== false; }
  getBounds() { return this._page.getBounds(); }
  run(device, matrix) { this._page._runWith(device, matrix || Matrix.identity, this._annots); }
  toPixmap(matrix, cs, alpha) { return this._page.toPixmap(matrix, cs, alpha, this._annots); }
  toStructuredText(o) { return this._page.toStructuredText(o); }
  search(n) { return this._page.search(n); }
  destroy() { }
}
const FPDF_ANNOT = 0x01, FPDF_REVERSE = 0x10;
PDFPage.prototype._pf = function () { const pf = this._doc._pf(); return { pf, i: this._index() }; };
/** draw this page into pix with page space -> pixel matrix m */
PDFPage.prototype._render = function (pix, m, annots) {
  const { pf, i } = this._pf(), page = pf.page(i), w = pix.w, h = pix.h;
  if (!w || !h) return;
  const bmp = W.FPDFBitmap_Create(w, h, pix.alpha ? 1 : 0);
  if (!bmp) throw new Error('out of memory drawing the page');
  try {
    const buf = W.FPDFBitmap_GetBuffer(bmp), stride = W.FPDFBitmap_GetStride(bmp);
    if (typeof pix._fill === 'number' && !pix._drawn) { const v = pix._fill; W.FPDFBitmap_FillRect(bmp, 0, 0, w, h, pix.alpha ? 0xff000000 + v * 0x10101 : (0xff000000 | (v << 16) | (v << 8) | v) >>> 0); }
    else if (pix._fill === 'clear' && !pix._drawn) W.FPDFBitmap_FillRect(bmp, 0, 0, w, h, 0);
    else { const rgba = pix._rgba(); for (let y = 0; y < h; y++) { const row = buf + y * stride; for (let x = 0; x < w; x++) { const s = (y * w + x) * 4, d2 = row + x * 4; H.HEAPU8[d2] = rgba[s + 2]; H.HEAPU8[d2 + 1] = rgba[s + 1]; H.HEAPU8[d2 + 2] = rgba[s]; H.HEAPU8[d2 + 3] = rgba[s + 3]; } } }
    const mm = Matrix.concat(m, Matrix.translate(-pix.x, -pix.y));
    withMem(48, p => {
      putMatrix(p, mm);
      H.HEAPF32.set([0, 0, w, h], (p + 24) >> 2);
      W.FPDF_RenderPageBitmapWithMatrix(bmp, page, p, p + 24, (annots ? FPDF_ANNOT : 0) | FPDF_REVERSE);
    });
    // RGBA now; copy out
    const s = pix.samples, n = pix.n, nc = pix.cs.n, alpha = pix.alpha;
    if (nc === 3 && pix.cs !== ColorSpace.DeviceBGR) {
      for (let y = 0; y < h; y++) { const row = buf + y * stride; let j = y * w * n; for (let x = 0; x < w; x++, j += n) { const q = row + x * 4; s[j] = H.HEAPU8[q]; s[j + 1] = H.HEAPU8[q + 1]; s[j + 2] = H.HEAPU8[q + 2]; if (alpha) s[j + 3] = H.HEAPU8[q + 3]; } }
    } else if (nc === 1) {
      for (let y = 0; y < h; y++) { const row = buf + y * stride; let j = y * w * n; for (let x = 0; x < w; x++, j += n) { const q = row + x * 4; s[j] = (H.HEAPU8[q] * 77 + H.HEAPU8[q + 1] * 151 + H.HEAPU8[q + 2] * 28) >> 8; if (alpha) s[j + 1] = H.HEAPU8[q + 3]; } }
    } else { const rgba = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) rgba.set(H.HEAPU8.subarray(buf + y * stride, buf + y * stride + w * 4), y * w * 4); pix._fromRgba(rgba); }
    pix._drawn = true;
  } finally { W.FPDFBitmap_Destroy(bmp); }
};
PDFPage.prototype.toPixmap = function (matrix, cs, alpha = false, showExtras = true) {
  const b = Rect.transform(this.getBounds(), matrix || Matrix.identity);
  const pix = new Pixmap(cs || ColorSpace.DeviceRGB, [Math.floor(b[0] + 0.001), Math.floor(b[1] + 0.001), Math.ceil(b[2] - 0.001), Math.ceil(b[3] - 0.001)], alpha);
  pix.clear(alpha ? undefined : 255);
  this._render(pix, matrix || Matrix.identity, showExtras !== false);
  return pix;
};
PDFPage.prototype.toDisplayList = function (showExtras = true) { return new DisplayList(this, showExtras); };
PDFPage.prototype._runWith = function (device, matrix, annots) {
  if (device instanceof DrawDevice) return this._render(device.pix, Matrix.concat(matrix, device.ctm), annots);
  if (device instanceof SvgDevice) return device._page(this, matrix);
  return this.runPageContents(device, matrix);
};
PDFPage.prototype.run = function (device, matrix) { this._runWith(device, matrix || Matrix.identity, true); };
PDFPage.prototype.runPageAnnots = function (device, matrix) { if (device instanceof DrawDevice) this._render(device.pix, Matrix.concat(matrix || Matrix.identity, device.ctm), true); };
PDFPage.prototype.runPageWidgets = function () { };

// ---- vector drawing (for snapping, measuring and export)
export class Path {
  constructor() { this.c = []; }
  moveTo(x, y) { this.c.push(['m', x, y]); } lineTo(x, y) { this.c.push(['l', x, y]); }
  curveTo(a, b, c, d, e, f) { this.c.push(['c', a, b, c, d, e, f]); } closePath() { this.c.push(['h']); }
  rect(x0, y0, x1, y1) { this.moveTo(x0, y0); this.lineTo(x1, y0); this.lineTo(x1, y1); this.lineTo(x0, y1); this.closePath(); }
  walk(w) { for (const s of this.c) { if (s[0] === 'm') w.moveTo && w.moveTo(s[1], s[2]); else if (s[0] === 'l') w.lineTo && w.lineTo(s[1], s[2]); else if (s[0] === 'c') w.curveTo && w.curveTo(s[1], s[2], s[3], s[4], s[5], s[6]); else w.closePath && w.closePath(); } }
  getBounds(stroke, ctm) { const pts = []; for (const s of this.c) for (let k = 1; k + 1 < s.length; k += 2) pts.push(tp([s[k], s[k + 1]], ctm || Matrix.identity)); if (!pts.length) return [0, 0, 0, 0]; return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))]; }
  transform(m) { for (const s of this.c) for (let k = 1; k + 1 < s.length; k += 2) { const p = tp([s[k], s[k + 1]], m); s[k] = p[0]; s[k + 1] = p[1]; } }
  destroy() { }
}
export class StrokeState { constructor(o) { Object.assign(this, { lineWidth: 1 }, o || {}); } getLineWidth() { return this.lineWidth; } setLineWidth(w) { this.lineWidth = w; } getLineCap() { return this.lineCap || 0; } getLineJoin() { return this.lineJoin || 0; } getMiterLimit() { return 10; } getDashes() { return this.dashes || null; } }
const objMatrix = obj => withMem(24, p => (W.FPDFPageObj_GetMatrix(obj, p) ? [0, 1, 2, 3, 4, 5].map(i => F32(p, i)) : Matrix.identity.slice()));
const objColor = (obj, fill) => withMem(16, p => ((fill ? W.FPDFPageObj_GetFillColor : W.FPDFPageObj_GetStrokeColor)(obj, p, p + 4, p + 8, p + 12) ? [I32(p, 0) / 255, I32(p, 1) / 255, I32(p, 2) / 255, I32(p, 3) / 255] : [0, 0, 0, 1]));
/** every path, text and picture object of a page, with the matrix to user space */
/** an object's clip as outlines in its parent's space ([clip paths], each a list of closed
 *  polygons; a point is inside a clip path when an odd number of its polygons hold it), or null */
function clipShape(obj) {
  const cp = W.FPDFPageObj_GetClipPath(obj); if (!cp) return null;
  const np = W.FPDFClipPath_CountPaths(cp), out = [];
  withMem(8, q => {
    for (let a = 0; a < np; a++) {
      const ns = W.FPDFClipPath_CountPathSegments(cp, a); if (ns <= 0) continue;
      const polys = []; let cur = null;
      for (let k = 0; k < ns; k++) {
        const seg = W.FPDFClipPath_GetPathSegment(cp, a, k), t = W.FPDFPathSegment_GetType(seg);
        W.FPDFPathSegment_GetPoint(seg, q, q + 4);
        const pt = [F32(q, 0), F32(q, 1)];
        if (t === 2 || !cur) { cur = [pt]; polys.push(cur); } else cur.push(pt);
      }
      out.push(polys.filter(pl => pl.length >= 3));
    }
  });
  return out.filter(c => c.length).length ? out.filter(c => c.length) : null;
}
const inPoly = (p, pl) => { let c = false; for (let i = 0, j = pl.length - 1; i < pl.length; j = i++) { const a = pl[i], b = pl[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
/** is a point (user space) inside every clip in the list? */
const insideClips = (p, clips) => clips.every(polys => polys.reduce((odd, pl) => inPoly(p, pl) ? !odd : odd, false));
const clipToUser = (shape, m) => shape.map(polys => polys.map(pl => pl.map(q => tp(q, m))));
function walkObjects(page, fn, withClips) {
  const visit = (get, count, parentM, depth, clips) => {
    for (let k = 0; k < count; k++) {
      const obj = get(k), type = W.FPDFPageObj_GetType(obj), m = Matrix.concat(objMatrix(obj), parentM);
      if (type === 5 && depth < 12) {
        let inner = clips;
        if (withClips) { const c = clipShape(obj); if (c) inner = clips.concat(clipToUser(c, parentM)); }
        visit(j => W.FPDFFormObj_GetObject(obj, j), W.FPDFFormObj_CountObjects(obj), m, depth + 1, inner);
      }
      else fn(obj, type, m, parentM, clips);
    }
  };
  visit(k => W.FPDFPage_GetObject(page, k), W.FPDFPage_CountObjects(page), Matrix.identity, 0, []);
}
function pathOf(obj, m) {
  const p = new Path(), n = W.FPDFPath_CountSegments(obj);
  let pend = [];
  withMem(8, q => {
    for (let i = 0; i < n; i++) {
      const seg = W.FPDFPath_GetPathSegment(obj, i), t = W.FPDFPathSegment_GetType(seg);
      W.FPDFPathSegment_GetPoint(seg, q, q + 4);
      const pt = tp([F32(q, 0), F32(q, 1)], m);
      if (t === 2) { p.moveTo(pt[0], pt[1]); pend = []; }
      else if (t === 0) p.lineTo(pt[0], pt[1]);
      else if (t === 1) { pend.push(pt); if (pend.length === 3) { p.curveTo(pend[0][0], pend[0][1], pend[1][0], pend[1][1], pend[2][0], pend[2][1]); pend = []; } }
      if (W.FPDFPathSegment_GetClose(seg)) p.closePath();
    }
  });
  return p;
}
PDFPage.prototype.runPageContents = function (device, matrix) {
  if (device instanceof DrawDevice) return this._render(device.pix, Matrix.concat(matrix || Matrix.identity, device.ctm), false);
  const cb = device._cb || device, { pf, i } = this._pf(), page = pf.page(i);
  const ctm = Matrix.concat(this.getTransform(), matrix || Matrix.identity);
  walkObjects(page, (obj, type, m) => {
    if (type === 2) {
      const mode = withMem(8, q => { W.FPDFPath_GetDrawMode(obj, q, q + 4); return [I32(q, 0), I32(q, 1)]; });
      if (!mode[0] && !mode[1]) return;
      const path = pathOf(obj, m);
      if (mode[0] && cb.fillPath) { const c = objColor(obj, true); cb.fillPath(path, mode[0] === 1, ctm, ColorSpace.DeviceRGB, c.slice(0, 3), c[3]); }
      if (mode[1] && cb.strokePath) {
        const c = objColor(obj, false), sc = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
        const lw = withMem(4, q => W.FPDFPageObj_GetStrokeWidth(obj, q) ? F32(q, 0) : 1) * sc;
        const nd = W.FPDFPageObj_GetDashCount(obj), dashes = nd > 0 ? withMem(nd * 4, q => W.FPDFPageObj_GetDashArray(obj, q, nd) ? Array.from({ length: nd }, (_, k) => F32(q, k) * sc) : null) : null;
        cb.strokePath(path, new StrokeState({ lineWidth: lw, dashes }), ctm, ColorSpace.DeviceRGB, c.slice(0, 3), c[3]);
      }
    } else if (type === 3 && cb.fillImage) cb.fillImage(null, Matrix.concat(m, ctm), 1);
  });
};

// ---- text
class StextFont { constructor(name, flags, weight) { this.name = name || 'Helvetica'; this.flags = flags; this.weight = weight; } getName() { return this.name; } isBold() { return this.weight >= 600 || /Bold/i.test(this.name); } isItalic() { return !!(this.flags & 64) || /Italic|Oblique/i.test(this.name); } isMono() { return !!(this.flags & 1) || /Courier|Mono/i.test(this.name); } isSerif() { return !!(this.flags & 2); } }
export class StructuredText {
  constructor(blocks) { this.blocks = blocks; }
  walk(w) {
    for (const b of this.blocks) {
      w.beginTextBlock && w.beginTextBlock(b.bbox);
      for (const l of b.lines) {
        w.beginLine && w.beginLine(l.bbox, 0, l.dir);
        if (w.onChar) for (const c of l.chars) w.onChar(c.c, c.origin, c.font, c.size, c.quad, c.argb);
        w.endLine && w.endLine();
      }
      w.endTextBlock && w.endTextBlock();
    }
  }
  asText() { return this.blocks.map(b => b.lines.map(l => l.chars.map(c => c.c).join('') + '\n').join('')).join('\n'); }
  asJSON(scale = 1) {
    const r = v => Math.round(v * scale * 100) / 100, box = b => ({ x: r(b[0]), y: r(b[1]), w: r(b[2] - b[0]), h: r(b[3] - b[1]) });
    return JSON.stringify({ blocks: this.blocks.map(b => ({ type: 'text', bbox: box(b.bbox), lines: b.lines.map(l => { const c0 = l.chars[0] || {}; const f = c0.font || new StextFont(); return { wmode: 0, bbox: box(l.bbox), font: { name: f.name, family: f.isSerif() ? 'serif' : f.isMono() ? 'monospace' : 'sans-serif', weight: f.isBold() ? 'bold' : 'normal', style: f.isItalic() ? 'italic' : 'normal', size: r(c0.size || 0) }, x: r(c0.origin ? c0.origin[0] : l.bbox[0]), y: r(c0.origin ? c0.origin[1] : l.bbox[3]), text: l.chars.map(c => c.c).join('') }; }) })) });
  }
  _lines() { return this.blocks.flatMap(b => b.lines); }
  search(needle) {
    const out = [], nd = String(needle || '').toLowerCase().replace(/\s+/g, ' ');
    if (!nd) return out;
    for (const l of this._lines()) {
      const text = l.chars.map(c => c.c).join('').toLowerCase().replace(/\s/g, ' ');
      let at = text.indexOf(nd);
      while (at >= 0) { const cs = l.chars.slice(at, at + nd.length); out.push([mergeQuads(cs.map(c => c.quad))]); at = text.indexOf(nd, at + Math.max(1, nd.length)); }
    }
    return out;
  }
  /** where a point falls in reading order: {li, ci} - a line counts the point as on it when it is
   *  within half a font size of the line's middle (measured across the line); above that it is the
   *  line's start, below it the reading moves on to the next line; along the line, a character is
   *  passed once the point is beyond its middle */
  _pos(p) {
    const ls = this._lines();
    // the line the point is on (within half a font size of its middle), nearest along it
    let hit = null, hd = Infinity;
    ls.forEach((l, li) => {
      const cs = l.chars; if (!cs.length) return;
      const d = l.dir || [1, 0], n = [-d[1], d[0]];
      const size = Math.max(...cs.map(c => (c.size || 0) * (c.scale || 1))) || (l.bbox[3] - l.bbox[1]);
      const vs = [[l.bbox[0], l.bbox[1]], [l.bbox[2], l.bbox[3]]].map(c => c[0] * n[0] + c[1] * n[1]);
      const v = p[0] * n[0] + p[1] * n[1];
      // anywhere over the line's own box counts (and a little round it, into the gap to the next
      // line); where two lines would both take the point, the nearer middle wins
      const off = Math.abs(v - (vs[0] + vs[1]) / 2), half = Math.max(size / 2, Math.abs(vs[1] - vs[0]) / 2) + size * 0.35;
      if (off > half) return;
      const us = [[l.bbox[0], l.bbox[1]], [l.bbox[2], l.bbox[3]]].map(c => c[0] * d[0] + c[1] * d[1]), u = p[0] * d[0] + p[1] * d[1];
      const dist = Math.max(0, Math.min(...us) - u, u - Math.max(...us)), score = dist * 10 + off;
      if (score < hd) { hd = score; hit = li; }
    });
    if (hit != null && hd < 720) {
      const l = ls[hit], cs = l.chars, d = l.dir || [1, 0], u = p[0] * d[0] + p[1] * d[1];
      let ci = 0;
      for (let k = 0; k < cs.length; k++) { const q = cs[k].quad, cu = ((q[0] + q[6]) / 2) * d[0] + ((q[1] + q[7]) / 2) * d[1]; if (u > cu) ci = k + 1; }
      return { li: hit, ci };
    }
    for (let li = 0; li < ls.length; li++) {
      const l = ls[li], cs = l.chars; if (!cs.length) continue;
      const d = l.dir || [1, 0], n = [-d[1], d[0]];
      const size = Math.max(...cs.map(c => (c.size || 0) * (c.scale || 1))) || (l.bbox[3] - l.bbox[1]);
      const corners = [[l.bbox[0], l.bbox[1]], [l.bbox[2], l.bbox[3]]].map(c => c[0] * n[0] + c[1] * n[1]);
      const mid = (corners[0] + corners[1]) / 2, v = p[0] * n[0] + p[1] * n[1];
      // n points "up" the page for ordinary text (towards smaller y): above means larger v
      const up = n[1] < 0 || (n[1] === 0 && n[0] > 0);
      const above = up ? v > mid + size / 2 : v < mid - size / 2, below = up ? v < mid - size / 2 : v > mid + size / 2;
      if (above) return { li, ci: 0 };
      if (below) continue;
      const u = p[0] * d[0] + p[1] * d[1];
      let ci = 0;
      for (let k = 0; k < cs.length; k++) { const q = cs[k].quad, cu = ((q[0] + q[6]) / 2) * d[0] + ((q[1] + q[7]) / 2) * d[1]; if (u > cu) ci = k + 1; }
      return { li, ci };
    }
    const last = ls.length - 1;
    return last < 0 ? null : { li: last, ci: ls[last].chars.length };
  }
  _range(a, b) {
    let s = this._pos(a), e = this._pos(b); if (!s || !e) return [];
    if (e.li < s.li || (e.li === s.li && e.ci < s.ci)) [s, e] = [e, s];
    const ls = this._lines(), out = [];
    for (let li = s.li; li <= e.li; li++) { const cs = ls[li].chars.slice(li === s.li ? s.ci : 0, li === e.li ? e.ci : undefined); if (cs.length) out.push(cs); }
    return out;
  }
  highlight(a, b) { return this._range(a, b).map(cs => mergeQuads(cs.map(c => c.quad))); }
  copy(a, b) { return this._range(a, b).map(cs => cs.map(c => c.c).join('')).join('\n'); }
  snap(a, b) { const q = this.highlight(a, b); return q.length ? mergeQuads(q) : [a[0], a[1], b[0], a[1], a[0], b[1], b[0], b[1]]; }
  _charAt(p) { const r = this._pos(p); return r ? [r.li, Math.max(0, r.ci - 1)] : null; }
  destroy() { }
}
function mergeQuads(qs) {
  if (qs.length === 1) return qs[0].slice();
  const f = qs[0], l = qs[qs.length - 1];
  return [f[0], f[1], l[2], l[3], f[4], f[5], l[6], l[7]];
}
PDFPage.prototype.toStructuredText = function (opts, internal) {
  const keepClipped = internal && internal.keepClipped;
  const { pf, i } = this._pf(), tp_ = pf.text(i), n = W.FPDFText_CountChars(tp_), ctm = this.getTransform();
  const lines = []; let cur = null, prev = null;
  const nameBuf = malloc(256);
  const fontCache = new Map(), metric = new Map();
  // every text object: where it is clipped (in its parent's space) and what it says
  const tobj = new Map();
  try {
    walkObjects(pf.page(i), (obj, type, m, parentM, clips) => {
      if (type !== 1) return;
      const own = clipShape(obj), clip = own ? clips.concat(clipToUser(own, parentM)) : clips;
      const text = '';
      const bounds = withMem(16, q => W.FPDFPageObj_GetBounds(obj, q, q + 4, q + 8, q + 12) ? [F32(q, 0), F32(q, 1), F32(q, 2), F32(q, 3)] : null);
      tobj.set(obj, { clip, m, parentM, text, bounds, chars: [] });
    }, true);
  } catch (e) { }
  try {
    withMem(96, q => {
      // what each character is: unicode, whether PDFium added it, its text object
      const info = [];
      for (let k = 0; k < n; k++) { const u = W.FPDFText_GetUnicode(tp_, k), gen = W.FPDFText_IsGenerated(tp_, k) === 1; info.push({ u, gen, to: gen ? 0 : W.FPDFText_GetTextObject(tp_, k) }); }
      const originOf = k => { W.FPDFText_GetCharOrigin(tp_, k, q + 16, q + 24); return [F64(q, 2), F64(q, 3)]; };
      for (let k = 0; k < n; k++) {
        const { u, gen, to } = info[k];
        if (internal && internal.only && !gen && !internal.only.has(to)) { if (cur) { lines.push(cur); cur = null; } prev = null; continue; }
        if (u === 13 || u === 10) { if (cur) { lines.push(cur); cur = null; } prev = null; continue; }
        if (u === 0xfffe || u === 2) continue;
        let ch;
        if (gen) {
          if (!prev || u !== 32) continue;
          // a space PDFium put between words: from the end of the last character, a quarter em wide
          const pq = prev.quad, ux = prev.dir[0], uy = prev.dir[1], wsp = (prev.size || 4) * 0.25 * (prev.scale || 1);
          const ul = [pq[2], pq[3]], ll = [pq[6], pq[7]];
          ch = { c: ' ', origin: [prev.end[0], prev.end[1]], font: prev.font, size: prev.size, quad: [ul[0], ul[1], ul[0] + ux * wsp, ul[1] + uy * wsp, ll[0], ll[1], ll[0] + ux * wsp, ll[1] + uy * wsp], argb: prev.argb, dir: prev.dir, end: [prev.end[0] + ux * wsp, prev.end[1] + uy * wsp], scale: prev.scale, generated: true };
        } else {
          const o = originOf(k);
          // the font: name, flags, ascent and descent, and what is the same for every character of
          // the object (size, matrix, colour)
          let fm = metric.get(to);
          if (!fm) {
            const size0 = W.FPDFText_GetFontSize(tp_, k) || 1;
            W.FPDFText_GetMatrix(tp_, k, q);
            const L0 = [F32(q, 0), F32(q, 1), F32(q, 2), F32(q, 3)];
            const col0 = W.FPDFText_GetFillColor(tp_, k, q, q + 4, q + 8, q + 12) ? ((I32(q, 3) << 24) | (I32(q, 0) << 16) | (I32(q, 1) << 8) | I32(q, 2)) >>> 0 : 0xff000000;
            const flags = withMem(4, fp => { W.FPDFText_GetFontInfo(tp_, k, nameBuf, 255, fp); return I32(fp, 0); });
            const nm = (H.UTF8ToString ? H.UTF8ToString(nameBuf) : W.UTF8ToString(nameBuf)).replace(/^[A-Z]{6}\+/, '');
            const key = nm + '|' + flags;
            let font = fontCache.get(key); if (!font) { font = new StextFont(nm, flags, W.FPDFText_GetFontWeight(tp_, k)); fontCache.set(key, font); }
            const f = W.FPDFTextObj_GetFont(to);
            let asc = 0.9, desc = -0.25;
            if (f) { if (W.FPDFFont_GetAscent(f, 1, q + 32)) asc = F32(q, 8); if (W.FPDFFont_GetDescent(f, 1, q + 36)) desc = F32(q, 9); }
            if (!(asc > 0.2 && asc < 2)) asc = 0.9; if (!(desc < 0 && desc > -1)) desc = -0.25;
            // a standard font the file does not carry is shown with a substitute; its letters' boxes run
            // from 0.3 em below the baseline to 1.075 em above (the proportions the app's symbol search
            // and text selection were tuned with)
            const stdName = STD_ALIAS[nm] || nm.replace(/,(Bold|Italic|BoldItalic)$/, '');
            if (f && (STD[stdName] || /^(Arial|Helvetica|Times|Courier)/.test(nm)) && !W.FPDFFont_GetIsEmbedded(f)) { asc = 1.075; desc = -0.3; }
            const std = STD[STD_ALIAS[nm] || nm.replace(/,(Bold|Italic|BoldItalic)$/, m => ({ ',Bold': '-Bold', ',Italic': '-Oblique', ',BoldItalic': '-BoldOblique' })[m] || '')] ;
            fm = { font, asc, desc, std, size: size0, L: L0, inv: Matrix.invert([L0[0], L0[1], L0[2], L0[3], 0, 0]), col: col0 };
            metric.set(to, fm);
          }
          const size = fm.size, L = fm.L;
          // how far the character advances, in text space
          const inv = fm.inv;
          let adv = null;
          if (fm.std) { const wv = fm.std.w[u]; if (wv != null) adv = wv / 1000 * size; }
          if (adv == null) {
            const nx = info[k + 1];
            if (nx && !nx.gen && nx.to === to) { const o2 = originOf(k + 1); const dlt = tp([o2[0] - o[0], o2[1] - o[1]], inv); if (dlt[0] > 0 && dlt[0] < size * 3) adv = dlt[0]; }
          }
          if (adv == null) {
            W.FPDFText_GetLooseCharBox(tp_, k, q + 48);
            const bx = [F32(q, 12), F32(q, 15), F32(q, 14), F32(q, 13)];
            const xs = [[bx[0], bx[1]], [bx[2], bx[1]], [bx[0], bx[3]], [bx[2], bx[3]]].map(c => tp([c[0] - o[0], c[1] - o[1]], inv)[0]);
            adv = Math.max(0.1, Math.max(...xs));
          }
          const P = (x, y) => tp([o[0] + L[0] * x + L[2] * y, o[1] + L[1] * x + L[3] * y], ctm);
          const asc = fm.asc * size, desc = fm.desc * size;
          const ul = P(0, asc), ur = P(adv, asc), ll = P(0, desc), lr = P(adv, desc), org = P(0, 0), end = P(adv, 0);
          const dx = end[0] - org[0], dy = end[1] - org[1], dl = Math.hypot(dx, dy) || 1;
          const col = fm.col;
          ch = { c: String.fromCodePoint(u), origin: org, font: fm.font, size, quad: [ul[0], ul[1], ur[0], ur[1], ll[0], ll[1], lr[0], lr[1]], argb: col, dir: [dx / dl, dy / dl], end, scale: Math.sqrt(Math.abs(L[0] * L[3] - L[1] * L[2])) || 1 };
          const ti = tobj.get(to);
          if (ti) {
            if (ti.clip.length) {
              const c = [o[0] + L[0] * adv / 2 + L[2] * (asc + desc) / 2, o[1] + L[1] * adv / 2 + L[3] * (asc + desc) / 2];
              if (!insideClips(c, ti.clip)) { if (keepClipped) { ch.to = to; ch.hidden = true; internal.hidden.push(ch); } prev = null; continue; }
            }
            ti.chars.push(ch);
          }
          ch.to = to;
        }
        // a new line when the writing turns
        if (cur && prev && !ch.generated && Math.abs(ch.dir[0] - prev.dir[0]) + Math.abs(ch.dir[1] - prev.dir[1]) > 0.2) { lines.push(cur); cur = null; }
        if (!cur) cur = { chars: [] };
        cur.chars.push(ch); prev = ch;
      }
    });
  } finally { free(nameBuf); }
  if (cur) lines.push(cur);
  for (const [obj, ti] of tobj) {
    if (ti.chars.length || !ti.bounds) continue;
    const near = (a, b) => a && b && a.every((v, k) => Math.abs(v - b[k]) < 0.01);
    const same = [...tobj.values()].find(o => o !== ti && o.chars.length && near(o.m, ti.m) && near(o.bounds, ti.bounds) && near(o.parentM, ti.parentM));
    if (same) lines.push({ chars: same.chars.map(c => Object.assign({}, c)) });
  }
  for (const l of lines) {
    const xs = [], ys = []; for (const c of l.chars) for (let k = 0; k < 8; k += 2) { xs.push(c.quad[k]); ys.push(c.quad[k + 1]); }
    l.bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const d = l.chars.find(c => c.c.trim()) || l.chars[0]; l.dir = d ? [Math.round(d.dir[0] * 1e6) / 1e6, Math.round(d.dir[1] * 1e6) / 1e6] : [1, 0];
    // trailing generated spaces go
    while (l.chars.length && l.chars[l.chars.length - 1].c === ' ' && l.chars.length > 1) l.chars.pop();
  }
  // lines that sit together make a block (a line of nothing but spaces is not text)
  const blocks = [];
  for (const l of lines.filter(x => x.chars.some(c => c.c.trim()))) {
    const b = blocks[blocks.length - 1], last = b && b.lines[b.lines.length - 1];
    const h = l.bbox[3] - l.bbox[1], same = last && last.dir[0] === l.dir[0] && last.dir[1] === l.dir[1] && l.dir[1] === 0 && Math.abs(l.bbox[1] - last.bbox[3]) < h * 0.8 && l.bbox[0] < last.bbox[2] && l.bbox[2] > last.bbox[0];
    if (same) { b.lines.push(l); b.bbox = [Math.min(b.bbox[0], l.bbox[0]), Math.min(b.bbox[1], l.bbox[1]), Math.max(b.bbox[2], l.bbox[2]), Math.max(b.bbox[3], l.bbox[3])]; }
    else blocks.push({ bbox: l.bbox.slice(), lines: [l] });
  }
  return new StructuredText(blocks);
};
PDFPage.prototype.search = function (needle) { return this.toStructuredText().search(needle); };

// ================================================================ writing pages as SVG / HTML
export class DocumentWriter {
  constructor(buf, format, options) { this._buf = buf; this._fmt = String(format || 'svg').toLowerCase(); this._opts = options || ''; this._dev = null; if (!['svg', 'html', 'xhtml'].includes(this._fmt)) throw new Error('cannot write ' + format); }
  beginPage(mediabox) { this._dev = new SvgDevice(this._fmt, mediabox); return this._dev; }
  endPage() { this._buf.write(this._dev._out.join('')); }
  close() { }
  destroy() { }
}
class SvgDevice extends Device {
  constructor(fmt, box) { super(); this._fmt = fmt; this._box = box; this._out = []; }
  _page(page, matrix) {
    const b = this._box, w = b[2] - b[0], h = b[3] - b[1], ctm = Matrix.concat(page.getTransform(), matrix || Matrix.identity), out = this._out;
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    if (this._fmt !== 'svg') {
      const st = page.toStructuredText();
      out.push(`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div style="position:relative;width:${g(w)}pt;height:${g(h)}pt;background:white">`);
      for (const bl of st.blocks) for (const l of bl.lines) { const c0 = l.chars[0]; if (!c0) continue; out.push(`<p style="position:absolute;margin:0;white-space:pre;left:${g(l.bbox[0])}pt;top:${g(l.bbox[1])}pt;font-family:${c0.font.isSerif() ? 'serif' : c0.font.isMono() ? 'monospace' : 'sans-serif'};font-size:${g(c0.size)}pt${c0.font.isBold() ? ';font-weight:bold' : ''}">${esc(l.chars.map(c => c.c).join(''))}</p>`); }
      out.push('</div></body></html>\n');
      return;
    }
    out.push(`<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="${g(w)}pt" height="${g(h)}pt" viewBox="0 0 ${g(w)} ${g(h)}">\n<rect width="100%" height="100%" fill="white"/>\n`);
    const hex = c => '#' + c.slice(0, 3).map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
    const d = path => { let s = ''; path.walk({ moveTo: (x, y) => { const p = tp([x, y], ctm); s += `M${g(p[0])} ${g(p[1])}`; }, lineTo: (x, y) => { const p = tp([x, y], ctm); s += `L${g(p[0])} ${g(p[1])}`; }, curveTo: (a, b2, c, dd, e, f) => { const p1 = tp([a, b2], ctm), p2 = tp([c, dd], ctm), p3 = tp([e, f], ctm); s += `C${g(p1[0])} ${g(p1[1])} ${g(p2[0])} ${g(p2[1])} ${g(p3[0])} ${g(p3[1])}`; }, closePath: () => { s += 'Z'; } }); return s; };
    const scale = Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])) || 1;
    // pictures first (as they sit under line work on drawings), drawn from the page itself
    const { pf, i } = page._pf(), pg = pf.page(i);
    walkObjects(pg, (obj, type, m) => {
      if (type !== 3) return;
      try {
        const bmp = W.FPDFImageObj_GetRenderedBitmap(pf.h, pg, obj); if (!bmp) return;
        try {
          const bw = W.FPDFBitmap_GetWidth(bmp), bh = W.FPDFBitmap_GetHeight(bmp), st = W.FPDFBitmap_GetStride(bmp), buf = W.FPDFBitmap_GetBuffer(bmp), fmt = W.FPDFBitmap_GetFormat(bmp);
          const pix = new Pixmap(ColorSpace.DeviceRGB, [0, 0, bw, bh], true), bpp = fmt === 1 ? 1 : fmt === 2 ? 3 : 4;
          for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const q = buf + y * st + x * bpp, j = (y * bw + x) * 4; if (bpp === 1) { pix.samples[j] = pix.samples[j + 1] = pix.samples[j + 2] = H.HEAPU8[q]; pix.samples[j + 3] = 255; } else { pix.samples[j] = H.HEAPU8[q + 2]; pix.samples[j + 1] = H.HEAPU8[q + 1]; pix.samples[j + 2] = H.HEAPU8[q]; pix.samples[j + 3] = bpp === 4 ? H.HEAPU8[q + 3] : 255; } }
          const png = encodePNG(pix); let b64 = ''; for (let k = 0; k < png.length; k += 8192) b64 += String.fromCharCode.apply(null, png.subarray(k, k + 8192));
          const bb = Rect.transform([0, 0, 1, 1], Matrix.concat(m, ctm));
          out.push(`<image x="${g(bb[0])}" y="${g(bb[1])}" width="${g(bb[2] - bb[0])}" height="${g(bb[3] - bb[1])}" preserveAspectRatio="none" xlink:href="data:image/png;base64,${btoa(b64)}"/>\n`);
        } finally { W.FPDFBitmap_Destroy(bmp); }
      } catch (e) { }
    });
    page.runPageContents({ _cb: {
      fillPath: (path, eo, m2, cs, col, a) => out.push(`<path d="${d(path)}" fill="${hex(col)}"${a < 1 ? ` fill-opacity="${g(a)}"` : ''}${eo ? ' fill-rule="evenodd"' : ''}/>\n`),
      strokePath: (path, st, m2, cs, col, a) => out.push(`<path d="${d(path)}" fill="none" stroke="${hex(col)}" stroke-width="${g(Math.max(0.1, st.lineWidth * scale))}"${a < 1 ? ` stroke-opacity="${g(a)}"` : ''} stroke-linecap="round" stroke-linejoin="round"/>\n`),
    } }, matrix);
    // text, placed character by character so it lines up with the drawing
    const st = page.toStructuredText();
    for (const bl of st.blocks) for (const l of bl.lines) for (const c of l.chars) {
      if (!c.c.trim()) continue;
      const ang = Math.atan2(c.quad[3] - c.quad[1], c.quad[2] - c.quad[0]) * 180 / Math.PI, o = c.origin;
      const fam = c.font.isSerif() ? 'serif' : c.font.isMono() ? 'monospace' : 'sans-serif', col = c.argb & 0xffffff;
      out.push(`<text x="${g(o[0])}" y="${g(o[1])}" font-family="${fam}" font-size="${g(c.size)}"${c.font.isBold() ? ' font-weight="bold"' : ''}${col ? ` fill="#${col.toString(16).padStart(6, '0')}"` : ''}${Math.abs(ang) > 0.5 ? ` transform="rotate(${g(ang)} ${g(o[0])} ${g(o[1])})"` : ''}>${esc(c.c)}</text>\n`);
    }
    out.push('</svg>\n');
  }
}

// ================================================================ the rest
export const emptyStore = () => { };
export const shrinkStore = () => { };
export const installLoadFontFunction = () => { };
export const enableICC = () => { }; export const disableICC = () => { };
export const setUserCSS = () => { };
export const PDFGraftMap = Object;
export const STextPage = StructuredText;
export const Text = class { walk() { } destroy() { } };
export const Shade = class { };
export const Stream = class { };
export const PDFFilespec = Object;
