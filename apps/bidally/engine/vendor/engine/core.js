// Guava PDF engine - core: a synchronous PDF object reader and writer.
// Copyright (c) 2026 A2Z Millwork Design LLC. All rights reserved.
//
// Reads a PDF into objects (lazily: an object is parsed the first time it is asked for), lets the
// app change them, and writes the file out again. Untouched objects are copied from the original
// bytes as they were, so saving a large drawing set after a small change is quick.
import { unzlibSync, inflateSync, zlibSync } from './fflate.js';

// ---------------------------------------------------------------- objects
export class PName { constructor(n) { this.n = n; } toString() { return '/' + this.n; } }
const names = new Map();
export const N = n => { let v = names.get(n); if (!v) { v = new PName(n); names.set(n, v); } return v; };
export class PString { constructor(bytes) { this.b = bytes; } }
export class PRef { constructor(num, gen) { this.num = num; this.gen = gen || 0; } }
export class PArray { constructor(items) { this.items = items || []; } }
export class PDict { constructor(map) { this.map = map || new Map(); } get(k) { return this.map.get(k); } set(k, v) { this.map.set(k, v); } }
export class PStream { constructor(dict, raw) { this.dict = dict; this.raw = raw; } }

const TE = new TextEncoder();
export const latin1 = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
export const unlatin1 = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
export const utf8 = s => TE.encode(s);
export const fromUtf8 = b => new TextDecoder('utf-8').decode(b);

// PDFDocEncoding differs from Latin-1 only in 0x18-0x1f and 0x80-0x9f
const PDFDOC_HI = [0x2022, 0x2020, 0x2021, 0x2026, 0x2014, 0x2013, 0x0192, 0x2044, 0x2039, 0x203a, 0x2212, 0x2030, 0x201e, 0x201c, 0x201d, 0x2018, 0x2019, 0x201a, 0x2122, 0xfb01, 0xfb02, 0x0141, 0x0152, 0x0160, 0x0178, 0x017d, 0x0131, 0x0142, 0x0153, 0x0161, 0x017e, 0xfffd];
const PDFDOC_LO = [0x02d8, 0x02c7, 0x02c6, 0x02d9, 0x02dd, 0x02db, 0x02da, 0x02dc];
export function decodeText(b) {
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) { let s = ''; for (let i = 2; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]); return s; }
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) { let s = ''; for (let i = 2; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8)); return s; }
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return fromUtf8(b.subarray(3));
  let s = '';
  for (let i = 0; i < b.length; i++) { const c = b[i]; s += String.fromCharCode(c >= 0x80 && c <= 0x9f ? PDFDOC_HI[c - 0x80] : c >= 0x18 && c <= 0x1f ? PDFDOC_LO[c - 0x18] : c); }
  return s;
}
export function encodeText(s) {
  let plain = true;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c > 0xff || (c >= 0x80 && c <= 0x9f) || (c >= 0x18 && c <= 0x1f)) { plain = false; break; } }
  if (plain) return latin1(s);
  const b = new Uint8Array(2 + s.length * 2); b[0] = 0xfe; b[1] = 0xff;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); b[2 + i * 2] = c >> 8; b[3 + i * 2] = c & 255; }
  return b;
}

// ---------------------------------------------------------------- lexer
const WS = new Uint8Array(256); [0, 9, 10, 12, 13, 32].forEach(c => { WS[c] = 1; });
const DELIM = new Uint8Array(256); '()<>[]{}/%'.split('').forEach(c => { DELIM[c.charCodeAt(0)] = 1; });
const KW = { true: true, false: false, null: null };

export class Lexer {
  constructor(buf, pos = 0, end = buf.length) { this.b = buf; this.p = pos; this.end = end; }
  skip() {
    const b = this.b;
    for (;;) {
      while (this.p < this.end && WS[b[this.p]]) this.p++;
      if (this.p < this.end && b[this.p] === 37) { while (this.p < this.end && b[this.p] !== 10 && b[this.p] !== 13) this.p++; continue; }
      return;
    }
  }
  /** next token: {t:'num'|'name'|'str'|'kw'|'['|']'|'<<'|'>>'|'eof', v} */
  next() {
    this.skip();
    const b = this.b;
    if (this.p >= this.end) return { t: 'eof' };
    const c = b[this.p];
    if (c === 47) {                                   // name
      let s = ''; this.p++;
      while (this.p < this.end && !WS[b[this.p]] && !DELIM[b[this.p]]) {
        let ch = b[this.p++];
        if (ch === 35 && this.p + 1 < this.end) { const h = parseInt(String.fromCharCode(b[this.p], b[this.p + 1]), 16); if (!isNaN(h)) { ch = h; this.p += 2; } }
        s += String.fromCharCode(ch);
      }
      // names are bytes; most are ASCII, UTF-8 ones are decoded
      if (/[\x80-\xff]/.test(s)) { try { s = fromUtf8(latin1(s)); } catch (e) { } }
      return { t: 'name', v: s };
    }
    if (c === 40) return { t: 'str', v: this.literal() };
    if (c === 60) {
      if (b[this.p + 1] === 60) { this.p += 2; return { t: '<<' }; }
      return { t: 'str', v: this.hex() };
    }
    if (c === 62) { if (b[this.p + 1] === 62) { this.p += 2; return { t: '>>' }; } this.p++; return this.next(); }
    if (c === 91) { this.p++; return { t: '[' }; }
    if (c === 93) { this.p++; return { t: ']' }; }
    if (c === 123 || c === 125) { this.p++; return { t: 'kw', v: String.fromCharCode(c) }; }
    if ((c >= 48 && c <= 57) || c === 43 || c === 45 || c === 46) {
      const st = this.p; this.p++;
      while (this.p < this.end && ((b[this.p] >= 48 && b[this.p] <= 57) || b[this.p] === 46 || b[this.p] === 45)) this.p++;
      let s = unlatin1(b.subarray(st, this.p));
      if (s.indexOf('-', 1) > 0) s = s[0] + s.slice(1).replace(/-/g, '');
      const v = parseFloat(s);
      return { t: 'num', v: isNaN(v) ? 0 : v };
    }
    const st = this.p;
    while (this.p < this.end && !WS[b[this.p]] && !DELIM[b[this.p]]) this.p++;
    if (this.p === st) { this.p++; return this.next(); }
    return { t: 'kw', v: unlatin1(b.subarray(st, this.p)) };
  }
  literal() {
    const b = this.b, out = []; let depth = 1; this.p++;
    while (this.p < this.end) {
      let c = b[this.p++];
      if (c === 40) depth++;
      else if (c === 41) { if (--depth === 0) break; }
      else if (c === 92) {
        c = b[this.p++];
        if (c === 110) c = 10; else if (c === 114) c = 13; else if (c === 116) c = 9; else if (c === 98) c = 8; else if (c === 102) c = 12;
        else if (c === 13) { if (b[this.p] === 10) this.p++; continue; }
        else if (c === 10) continue;
        else if (c >= 48 && c <= 55) {
          let v = c - 48;
          for (let k = 0; k < 2 && b[this.p] >= 48 && b[this.p] <= 55; k++) v = v * 8 + (b[this.p++] - 48);
          c = v & 255;
        }
      } else if (c === 13) { if (b[this.p] === 10) this.p++; c = 10; }
      out.push(c);
    }
    return new PString(Uint8Array.from(out));
  }
  hex() {
    const b = this.b, out = []; this.p++;
    let hi = -1;
    while (this.p < this.end) {
      const c = b[this.p++];
      if (c === 62) break;
      let v = -1;
      if (c >= 48 && c <= 57) v = c - 48; else if (c >= 65 && c <= 70) v = c - 55; else if (c >= 97 && c <= 102) v = c - 87;
      if (v < 0) continue;
      if (hi < 0) hi = v; else { out.push(hi * 16 + v); hi = -1; }
    }
    if (hi >= 0) out.push(hi * 16);
    return new PString(Uint8Array.from(out));
  }
  /** a whole object (refs recognised); first token may be given */
  object(tok) {
    tok = tok || this.next();
    switch (tok.t) {
      case 'num': {
        // n g R ?
        const save = this.p;
        const t2 = this.next();
        if (t2.t === 'num' && Number.isInteger(tok.v) && Number.isInteger(t2.v)) {
          const save2 = this.p; const t3 = this.next();
          if (t3.t === 'kw' && t3.v === 'R') return new PRef(tok.v, t2.v);
          this.p = save2;
        }
        this.p = save;
        return tok.v;
      }
      case 'name': return N(tok.v);
      case 'str': return tok.v;
      case '[': {
        const items = [];
        for (;;) { const t = this.next(); if (t.t === ']' || t.t === 'eof') break; if (t.t === 'kw' && (t.v === 'endobj' || t.v === 'stream')) { this.p -= t.v.length; break; } items.push(this.object(t)); }
        return new PArray(items);
      }
      case '<<': {
        const map = new Map();
        for (;;) {
          const t = this.next();
          if (t.t === '>>' || t.t === 'eof') break;
          if (t.t === 'kw' && (t.v === 'endobj' || t.v === 'stream')) { this.p -= t.v.length; break; }
          if (t.t !== 'name') continue;
          const save = this.p; const vt = this.next();
          if (vt.t === '>>') { map.set(t.v, null); break; }
          if (vt.t === 'name' && false) { this.p = save; }
          map.set(t.v, this.object(vt));
        }
        return new PDict(map);
      }
      case 'kw': if (tok.v in KW) return KW[tok.v]; return null;
      default: return null;
    }
  }
}

// ---------------------------------------------------------------- filters
function predictor(data, parms) {
  const pred = num(parms && parms.get('Predictor'), 1);
  if (pred < 2) return data;
  const colors = num(parms.get('Colors'), 1), bpc = num(parms.get('BitsPerComponent'), 8), cols = num(parms.get('Columns'), 1);
  const bpp = Math.max(1, Math.ceil(colors * bpc / 8)), row = Math.ceil(colors * bpc * cols / 8);
  if (pred === 2) {
    if (bpc !== 8) return data;
    const out = data.slice();
    for (let r = 0; r < out.length; r += row) for (let i = r + bpp; i < r + row && i < out.length; i++) out[i] = (out[i] + out[i - bpp]) & 255;
    return out;
  }
  const rows = Math.floor(data.length / (row + 1)), out = new Uint8Array(rows * row);
  let prev = new Uint8Array(row);
  for (let r = 0; r < rows; r++) {
    const ft = data[r * (row + 1)], src = data.subarray(r * (row + 1) + 1, (r + 1) * (row + 1)), cur = out.subarray(r * row, (r + 1) * row);
    for (let i = 0; i < row; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0, x = src[i];
      let v;
      switch (ft) {
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break; }
        default: v = x;
      }
      cur[i] = v & 255;
    }
    prev = cur;
  }
  return out;
}
function inflate(d) {
  try { return unzlibSync(d); } catch (e) {
    try { return inflateSync(d.subarray(2)); } catch (e2) {
      // a damaged stream: take what can be read
      try { return inflateSync(d.subarray(2), { out: undefined }); } catch (e3) { return new Uint8Array(0); }
    }
  }
}
function lzw(d, early = 1) {
  const out = []; let dict = [], bits = 9, buf = 0, nb = 0, prev = null;
  const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict[i] = [i]; dict[256] = null; dict[257] = null; bits = 9; };
  reset();
  for (let i = 0; i < d.length; i++) {
    buf = (buf << 8) | d[i]; nb += 8;
    while (nb >= bits) {
      const code = (buf >> (nb - bits)) & ((1 << bits) - 1); nb -= bits;
      if (code === 256) { reset(); prev = null; continue; }
      if (code === 257) return Uint8Array.from(out);
      let entry = dict[code];
      if (!entry) entry = prev ? prev.concat([prev[0]]) : [];
      for (const x of entry) out.push(x);
      if (prev) dict.push(prev.concat([entry[0]]));
      prev = entry;
      if (dict.length + early >= (1 << bits) && bits < 12) bits++;
    }
  }
  return Uint8Array.from(out);
}
function ahx(d) { return new Lexer(Uint8Array.from([60, ...d, 62])).hex().b; }
function a85(d) {
  const out = []; let tuple = 0, n = 0;
  for (let i = 0; i < d.length; i++) {
    const c = d[i];
    if (c === 126) break;
    if (WS[c]) continue;
    if (c === 122 && n === 0) { out.push(0, 0, 0, 0); continue; }
    tuple = tuple * 85 + (c - 33); n++;
    if (n === 5) { out.push((tuple >>> 24) & 255, (tuple >>> 16) & 255, (tuple >>> 8) & 255, tuple & 255); tuple = 0; n = 0; }
  }
  if (n > 1) { for (let k = n; k < 5; k++) tuple = tuple * 85 + 84; const bytes = [(tuple >>> 24) & 255, (tuple >>> 16) & 255, (tuple >>> 8) & 255, tuple & 255]; for (let k = 0; k < n - 1; k++) out.push(bytes[k]); }
  return Uint8Array.from(out);
}
function rl(d) {
  const out = [];
  for (let i = 0; i < d.length;) {
    const n = d[i++];
    if (n === 128) break;
    if (n < 128) { for (let k = 0; k <= n && i < d.length; k++) out.push(d[i++]); }
    else { const v = d[i++]; for (let k = 0; k < 257 - n; k++) out.push(v); }
  }
  return Uint8Array.from(out);
}
export const IMAGE_FILTERS = new Set(['DCTDecode', 'DCT', 'JPXDecode', 'CCITTFaxDecode', 'CCF', 'JBIG2Decode']);
/** Decode a stream's data through its filters, stopping before image codecs. */
export function decodeStream(raw, dict, resolve) {
  let f = resolve(dict.get('Filter')), p = resolve(dict.get('DecodeParms') || dict.get('DP'));
  if (!f) return raw;
  const fl = f instanceof PArray ? f.items.map(resolve) : [f];
  const pl = p instanceof PArray ? p.items.map(resolve) : [p];
  let d = raw;
  for (let i = 0; i < fl.length; i++) {
    const name = fl[i] && fl[i].n, parms = pl[i] instanceof PDict ? pl[i] : null;
    if (name === 'FlateDecode' || name === 'Fl') d = predictor(inflate(d), parms);
    else if (name === 'LZWDecode' || name === 'LZW') d = predictor(lzw(d, parms ? num(parms.get('EarlyChange'), 1) : 1), parms);
    else if (name === 'ASCIIHexDecode' || name === 'AHx') d = ahx(d);
    else if (name === 'ASCII85Decode' || name === 'A85') d = a85(d);
    else if (name === 'RunLengthDecode' || name === 'RL') d = rl(d);
    else if (name === 'Crypt') continue;
    else break;                                       // an image codec: leave the rest encoded
  }
  return d;
}
export const deflate = d => zlibSync(d, { level: 6 });
const num = (v, d) => (typeof v === 'number' ? v : d);

// ---------------------------------------------------------------- the store
const findBack = (b, s, from) => { const t = latin1(s); outer: for (let i = Math.min(from, b.length - t.length); i >= 0; i--) { for (let k = 0; k < t.length; k++) if (b[i + k] !== t[k]) continue outer; return i; } return -1; };
const findFwd = (b, s, from, to = b.length) => { const t = latin1(s); outer: for (let i = from; i <= to - t.length; i++) { for (let k = 0; k < t.length; k++) if (b[i + k] !== t[k]) continue outer; return i; } return -1; };

export class Store {
  /** bytes: the file (or null for a new document) */
  constructor(bytes) {
    this.bytes = bytes || null;
    this.xref = new Map();          // num -> {t:1, off, gen} | {t:2, stm, idx}
    this.cache = new Map();         // num -> {v, gen, span:[s,e]|null}
    this.dirty = new Set();         // nums changed since load (written out in full)
    this.deleted = new Set();
    this.trailer = new PDict();
    this.repaired = false;
    this.version = '1.7';
    this.ver = 0;                   // bumped on every change (renderers reload)
    this.max = 0;
    if (bytes) this._load();
    else { this.version = '1.7'; }
  }
  _load() {
    const b = this.bytes;
    const h = findFwd(b, '%PDF-', 0, Math.min(b.length, 1024));
    this.base = h > 0 ? h : 0;
    if (h >= 0) { const m = /^%PDF-(\d\.\d)/.exec(unlatin1(b.subarray(h, h + 8))); if (m) this.version = m[1]; }
    try { this._readXref(); if (!this.trailer.get('Root')) throw new Error('no root'); this._checkRoot(); }
    catch (e) { this._repair(); }
    for (const k of this.xref.keys()) if (k > this.max) this.max = k;
  }
  _checkRoot() { const r = this.get(this.trailer.get('Root')); if (!(r instanceof PDict)) throw new Error('bad root'); }
  _readXref() {
    const b = this.bytes;
    const sx = findBack(b, 'startxref', b.length - 9);
    if (sx < 0) throw new Error('no startxref');
    const lx = new Lexer(b, sx + 9);
    let off = lx.next().v + this.base;
    const seen = new Set(); let first = true;
    while (off != null && !seen.has(off) && off >= 0 && off < b.length) {
      seen.add(off);
      const lex = new Lexer(b, off);
      const t = lex.next();
      let tr;
      if (t.t === 'kw' && t.v === 'xref') tr = this._xrefTable(lex);
      else if (t.t === 'num') tr = this._xrefStream(off);
      else {
        // offsets a little off are common: look nearby
        const near = findFwd(b, 'xref', Math.max(0, off - 32), Math.min(b.length, off + 64));
        if (near >= 0 && !seen.has(near)) { off = near; continue; }
        throw new Error('bad xref');
      }
      if (first) { this.trailer = new PDict(new Map(tr.map)); first = false; }
      else for (const [k, v] of tr.map) if (!this.trailer.map.has(k)) this.trailer.map.set(k, v);
      const xs = tr.get('XRefStm');
      if (typeof xs === 'number' && !seen.has(xs + this.base)) { seen.add(xs + this.base); try { this._xrefStream(xs + this.base); } catch (e) { } }
      const prev = tr.get('Prev');
      off = typeof prev === 'number' ? prev + this.base : null;
    }
    this.trailer.map.delete('Prev'); this.trailer.map.delete('XRefStm');
    for (const k of ['Type', 'W', 'Index', 'Length', 'Filter', 'DecodeParms']) this.trailer.map.delete(k);
  }
  _xrefTable(lex) {
    const b = this.bytes;
    for (;;) {
      const save = lex.p;
      const t = lex.next();
      if (t.t === 'kw' && t.v === 'trailer') return lex.object();
      if (t.t !== 'num') { lex.p = save; const tr = findFwd(b, 'trailer', save); if (tr < 0) throw new Error('no trailer'); lex.p = tr + 7; return lex.object(); }
      const start = t.v, count = lex.next().v;
      lex.skip();
      for (let i = 0; i < count; i++) {
        lex.skip();
        const p = lex.p;
        const line = unlatin1(b.subarray(p, p + 20));
        const m = /^(\d{1,10})\s+(\d{1,5})\s+([nf])/.exec(line);
        if (!m) { lex.p = p; const o = lex.next(), g = lex.next(), k = lex.next(); this._setX(start + i, k.v === 'n' ? { t: 1, off: o.v + this.base, gen: g.v } : { t: 0 }); continue; }
        lex.p = p + m[0].length;
        this._setX(start + i, m[3] === 'n' ? { t: 1, off: +m[1] + this.base, gen: +m[2] } : { t: 0 });
      }
    }
  }
  _setX(n, e) { if (!this.xref.has(n)) this.xref.set(n, e); }
  _xrefStream(off) {
    const { v } = this._parseAt(off);
    if (!(v instanceof PStream)) throw new Error('not an xref stream');
    const d = v.dict, data = decodeStream(v.raw, d, x => this.get(x));
    const W = d.get('W').items, size = d.get('Size');
    const idx = d.get('Index') ? d.get('Index').items : [0, size];
    const rd = (p, n) => { let x = 0; for (let k = 0; k < n; k++) x = x * 256 + data[p + k]; return x; };
    let p = 0; const rw = W[0] + W[1] + W[2];
    for (let s = 0; s < idx.length; s += 2) {
      for (let i = 0; i < idx[s + 1]; i++, p += rw) {
        if (p + rw > data.length) break;
        const type = W[0] ? rd(p, W[0]) : 1, f2 = rd(p + W[0], W[1]), f3 = rd(p + W[0] + W[1], W[2]);
        const n = idx[s] + i;
        if (type === 1) this._setX(n, { t: 1, off: f2 + this.base, gen: f3 });
        else if (type === 2) this._setX(n, { t: 2, stm: f2, idx: f3 });
        else this._setX(n, { t: 0 });
      }
    }
    return d;
  }
  _repair() {
    this.repaired = true;
    const b = this.bytes, s = unlatin1(b);
    this.xref = new Map(); this.cache = new Map();
    const re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
    while ((m = re.exec(s))) this.xref.set(+m[1], { t: 1, off: m.index, gen: +m[2] });
    // object streams
    for (const [n, e] of [...this.xref]) {
      try {
        const v = this._parseAt(e.off).v;
        if (v instanceof PStream && v.dict.get('Type') === N('ObjStm')) {
          const nn = v.dict.get('N'), first = v.dict.get('First'), data = decodeStream(v.raw, v.dict, x => this.get(x));
          const lx = new Lexer(data, 0, first);
          for (let i = 0; i < nn; i++) { const on = lx.next().v; lx.next(); if (!this.xref.has(on)) this.xref.set(on, { t: 2, stm: n, idx: i }); }
        }
      } catch (e2) { }
    }
    let tr = new PDict(); const tre = /trailer/g;
    while ((m = tre.exec(s))) { try { const d = new Lexer(b, m.index + 7).object(); if (d instanceof PDict) for (const [k, v] of d.map) tr.map.set(k, v); } catch (e) { } }
    if (!tr.get('Root') || !(this.get(tr.get('Root')) instanceof PDict)) {
      for (const [n] of this.xref) { try { const v = this.get(new PRef(n)); if (v instanceof PDict && v.get('Type') === N('Catalog')) { tr.map.set('Root', new PRef(n)); break; } } catch (e) { } }
      // a cross-reference stream's dictionary carries the trailer entries
      for (const [n] of this.xref) { try { const v = this.getRaw(n); if (v instanceof PStream && v.dict.get('Type') === N('XRef')) { for (const k of ['Root', 'Info', 'ID', 'Encrypt']) if (v.dict.get(k) && !tr.get(k)) tr.map.set(k, v.dict.get(k)); } } catch (e) { } }
    }
    if (!tr.get('Root')) throw new Error('This file is not a PDF that can be read');
    for (const k of ['Prev', 'XRefStm', 'Type', 'W', 'Index', 'Length', 'Filter', 'DecodeParms', 'Size']) tr.map.delete(k);
    this.trailer = tr;
  }
  _parseAt(off) {
    const b = this.bytes, lex = new Lexer(b, off);
    const n1 = lex.next(), n2 = lex.next(), kw = lex.next();
    if (n1.t !== 'num' || kw.v !== 'obj') throw new Error('object expected at ' + off);
    let v = lex.object();
    lex.skip();
    const save = lex.p;
    const t = lex.next();
    if (t.t === 'kw' && t.v === 'stream' && v instanceof PDict) {
      let p = lex.p;
      if (b[p] === 13) p++;
      if (b[p] === 10) p++;
      let len = v.get('Length');
      if (len instanceof PRef) { try { len = this.get(len); } catch (e) { len = null; } }
      let end = typeof len === 'number' ? p + len : -1;
      const okEnd = e => e >= p && e <= b.length && /^\s*endstream/.test(unlatin1(b.subarray(e, Math.min(b.length, e + 12))));
      if (!okEnd(end)) {
        const es = findFwd(b, 'endstream', p);
        end = es < 0 ? b.length : es;
        while (end > p && (b[end - 1] === 10 || b[end - 1] === 13)) end--;
      }
      v = new PStream(v, b.slice(p, end));
      const ee = findFwd(b, 'endobj', end, Math.min(b.length, end + 64));
      return { v, end: ee >= 0 ? ee + 6 : end };
    }
    lex.p = save;
    const ee = findFwd(b, 'endobj', lex.p, Math.min(b.length, lex.p + 64));
    return { v, end: ee >= 0 ? ee + 6 : lex.p };
  }
  _objStm(n) {
    let c = this._stms && this._stms.get(n);
    if (c) return c;
    const s = this.getRaw(n);
    if (!(s instanceof PStream)) return null;
    const data = decodeStream(s.raw, s.dict, x => this.get(x)), first = s.dict.get('First'), cnt = s.dict.get('N');
    const lx = new Lexer(data, 0, first), offs = [];
    for (let i = 0; i < cnt; i++) { const on = lx.next().v, o = lx.next().v; offs.push([on, o]); }
    c = { data, first, offs };
    (this._stms || (this._stms = new Map())).set(n, c);
    return c;
  }
  /** an indirect object's value (parsed on first use) */
  getRaw(n) {
    const c = this.cache.get(n);
    if (c) return c.v;
    if (this.deleted.has(n)) return null;
    const e = this.xref.get(n);
    if (!e || !this.bytes) return null;
    let v = null, span = null;
    try {
      if (e.t === 1) { const r = this._parseAt(e.off); v = r.v; span = [e.off, r.end]; }
      else if (e.t === 2) {
        const st = this._objStm(e.stm);
        if (st && st.offs[e.idx]) { const lx = new Lexer(st.data, st.first + st.offs[e.idx][1]); v = lx.object(); }
      }
    } catch (err) {
      if (!this.repaired) { try { this._repairOne(n); return this.getRaw(n); } catch (e2) { } }
      v = null;
    }
    this.cache.set(n, { v, gen: e.gen || 0, span });
    return v;
  }
  _repairOne(n) {
    const s = unlatin1(this.bytes), m = new RegExp('(^|[^0-9])' + n + '\\s+\\d+\\s+obj\\b').exec(s);
    if (!m) throw new Error('missing');
    const e = this.xref.get(n);
    const off = m.index + m[1].length;
    if (e && e.t === 1 && e.off === off) throw new Error('same');
    this.xref.set(n, { t: 1, off, gen: 0 });
  }
  get(v) { let k = 0; while (v instanceof PRef && k++ < 32) v = this.getRaw(v.num); return v === undefined ? null : v; }
  has(n) { return this.cache.has(n) ? this.cache.get(n).v != null : (this.xref.has(n) && this.xref.get(n).t !== 0 && !this.deleted.has(n)); }
  /** add a new indirect object; returns its ref */
  add(v) {
    const n = ++this.max;
    this.cache.set(n, { v, gen: 0, span: null });
    this.dirty.add(n); this.ver++;
    return new PRef(n, 0);
  }
  set(n, v) { const c = this.cache.get(n); this.cache.set(n, { v, gen: c ? c.gen : 0, span: null }); this.deleted.delete(n); this.dirty.add(n); if (n > this.max) this.max = n; this.ver++; }
  touch(n) { if (n == null) { this.ver++; return; } if (!this.cache.has(n)) this.getRaw(n); const c = this.cache.get(n); if (c) c.span = null; this.dirty.add(n); this.ver++; }
  remove(n) { this.cache.delete(n); this.deleted.add(n); this.dirty.add(n); this.ver++; }
  count() { return this.max + 1; }
  nums() {
    const s = new Set();
    for (const [n, e] of this.xref) if (e.t !== 0) s.add(n);
    for (const n of this.cache.keys()) s.add(n);
    for (const n of this.deleted) s.delete(n);
    return [...s].filter(n => n > 0).sort((a, b) => a - b);
  }
}

// ---------------------------------------------------------------- writing
const fmtNum = v => {
  if (Number.isInteger(v)) return String(v);
  if (!isFinite(v)) return '0';
  let s = v.toFixed(Math.abs(v) < 1 ? 6 : 4);
  s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
};
const NAME_OK = /^[!-~]*$/;
const fmtName = n => '/' + (NAME_OK.test(n) && !/[#()<>[\]{}/%]/.test(n) ? n : Array.from(utf8(n)).map(c => (c > 32 && c < 127 && !'#()<>[]{}/%'.includes(String.fromCharCode(c))) ? String.fromCharCode(c) : '#' + c.toString(16).padStart(2, '0')).join(''));
function fmtString(b) {
  let bin = 0;
  for (let i = 0; i < b.length; i++) if (b[i] < 32 && b[i] !== 10 && b[i] !== 13 && b[i] !== 9) bin++;
  if (bin > b.length / 4) { let s = '<'; for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0'); return s + '>'; }
  let s = '(';
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === 40 || c === 41 || c === 92) s += '\\' + String.fromCharCode(c);
    else if (c === 13) s += '\\r'; else if (c === 10) s += '\\n';
    else if (c < 32 || c === 127) s += '\\' + c.toString(8).padStart(3, '0');
    else s += String.fromCharCode(c);
  }
  return s + ')';
}
/** an object as PDF text (latin1); map renumbers refs */
export function serialize(v, map, tight) {
  if (v === null || v === undefined) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (typeof v === 'number') return fmtNum(v);
  if (v instanceof PName) return fmtName(v.n);
  if (v instanceof PString) return fmtString(v.b);
  if (v instanceof PRef) { const n = map ? map.get(v.num) : v.num; return n == null ? 'null' : n + ' 0 R'; }
  if (v instanceof PArray) return '[' + v.items.map(x => serialize(x, map, tight)).join(' ') + ']';
  if (v instanceof PDict) {
    let s = '<<';
    for (const [k, x] of v.map) { if (x === null || x === undefined) continue; s += fmtName(k) + ' ' + serialize(x, map, tight); s += tight ? '' : ' '; }
    return s.trimEnd() + '>>';
  }
  if (v instanceof PStream) return serialize(v.dict, map, tight);
  return 'null';
}

/** Write the store out as a complete PDF. opts: {garbage, compact, compress, decompress} */
export function write(store, opts = {}) {
  const parts = [], push = s => { const b = typeof s === 'string' ? latin1(s) : s; parts.push(b); len += b.length; };
  let len = 0;
  push(`%PDF-${opts.version || (store.version > '1.7' ? store.version : '1.7')}\n%\xe2\xe3\xcf\xd3\n`);
  // which objects to write
  let nums;
  const trailer = store.trailer;
  if (opts.garbage) {
    const keep = new Set(), stack = [];
    const visit = v => {
      if (v instanceof PRef) { if (!keep.has(v.num) && store.has(v.num)) { keep.add(v.num); stack.push(store.getRaw(v.num)); } }
      else if (v instanceof PArray) v.items.forEach(visit);
      else if (v instanceof PDict) v.map.forEach(visit);
      else if (v instanceof PStream) v.dict.map.forEach(visit);
    };
    for (const k of ['Root', 'Info']) visit(trailer.get(k));
    while (stack.length) visit(stack.pop());
    nums = [...keep].sort((a, b) => a - b);
  } else nums = store.nums().filter(n => store.has(n) && !(store.getRaw(n) instanceof PStream && isXrefish(store.getRaw(n))));
  const renum = opts.compact || opts.garbage >= 2;
  const map = new Map();
  if (renum) nums.forEach((n, i) => map.set(n, i + 1)); else nums.forEach(n => map.set(n, n));
  const size = renum ? nums.length + 1 : Math.max(0, ...nums) + 1;
  const offs = new Map();
  for (const n of nums) {
    const outN = map.get(n);
    const c = store.cache.get(n);
    // untouched object: copy it as it was
    if (!renum && !opts.compress && !opts.decompress && !store.dirty.has(n) && c && c.span && !(store.xref.get(n) && store.xref.get(n).t === 2)) {
      offs.set(outN, len);
      push(store.bytes.subarray(c.span[0], c.span[1])); push('\n');
      continue;
    }
    if (!renum && !opts.compress && !opts.decompress && !store.dirty.has(n) && !c && store.xref.get(n) && store.xref.get(n).t === 1) {
      store.getRaw(n);
      const c2 = store.cache.get(n);
      if (c2 && c2.span) { offs.set(outN, len); push(store.bytes.subarray(c2.span[0], c2.span[1])); push('\n'); continue; }
    }
    let v = store.getRaw(n);
    offs.set(outN, len);
    if (v instanceof PStream) {
      let data = v.raw, dict = v.dict;
      const filt = store.get(dict.get('Filter'));
      if (opts.decompress && filt) {
        const fl = filt instanceof PArray ? filt.items.map(x => store.get(x)) : [filt];
        if (!fl.some(f => f && IMAGE_FILTERS.has(f.n))) { data = decodeStream(v.raw, dict, x => store.get(x)); dict = new PDict(new Map(dict.map)); dict.map.delete('Filter'); dict.map.delete('DecodeParms'); }
      } else if (opts.compress && !filt && data.length > 32 && !isMetadata(dict)) {
        data = deflate(data); dict = new PDict(new Map(dict.map)); dict.map.set('Filter', N('FlateDecode')); dict.map.delete('DecodeParms');
      }
      const d2 = new PDict(new Map(dict.map)); d2.map.set('Length', data.length);
      push(`${outN} 0 obj\n${serialize(d2, map)}\nstream\n`); push(data); push('\nendstream\nendobj\n');
    } else push(`${outN} 0 obj\n${serialize(v, map)}\nendobj\n`);
  }
  const xo = len;
  let x = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let n = 1; n < size; n++) { const o = offs.get(n); x += o != null ? String(o).padStart(10, '0') + ' 00000 n \n' : '0000000000 00000 f \n'; }
  const tr = new PDict(new Map());
  tr.map.set('Size', size);
  for (const k of ['Root', 'Info', 'ID']) if (trailer.get(k) != null) tr.map.set(k, trailer.get(k));
  if (!tr.get('ID')) { const id = new PString(randomId()); tr.map.set('ID', new PArray([id, id])); }
  if (tr.get('Info') instanceof PRef && !map.has(tr.get('Info').num)) tr.map.delete('Info');
  push(x + `trailer\n${serialize(tr, map)}\nstartxref\n${xo}\n%%EOF\n`);
  const out = new Uint8Array(len); let p = 0; for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}
const isXrefish = s => { const t = s.dict.get('Type'); return t === N('XRef') || t === N('ObjStm'); };
const isMetadata = d => d.get('Type') === N('Metadata');
function randomId() { const b = new Uint8Array(16); (globalThis.crypto || { getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = Math.random() * 256 | 0; return a; } }).getRandomValues(b); return b; }

// ---------------------------------------------------------------- JS values <-> objects
/** a plain JS value as an object, by MuPDF's rules: a string is a name unless it is wrapped in
 *  parentheses (then a text string); arrays and {k: v} objects nest; engine wrappers pass through */
export function fromJS(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && v.__pdfnode !== undefined) return v.__pdfnode;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.length >= 2 && v[0] === '(' && v[v.length - 1] === ')' ? new PString(encodeText(v.slice(1, -1))) : N(v);
  if (v instanceof PName || v instanceof PString || v instanceof PRef || v instanceof PArray || v instanceof PDict || v instanceof PStream) return v;
  if (Array.isArray(v) || ArrayBuffer.isView(v)) return new PArray(Array.from(v, x => fromJS(x)));
  if (typeof v === 'object') { const m = new Map(); for (const k in v) m.set(k, fromJS(v[k])); return new PDict(m); }
  return null;
}
