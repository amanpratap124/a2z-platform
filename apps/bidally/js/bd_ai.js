/* Bidally - the AI that runs in the background.
 *
 * Every file that comes in is processed without anyone asking: the Guava engine reads it, then it is
 * sorted (drawings, specifications, invitation, addendum, contract, quote, insurance certificate),
 * and what matters in it is pulled out - bid dates, spec sections, sheet register, risky contract
 * clauses, quote totals and exclusions, certificate expiry dates and limits, changed sheets. What it
 * finds is offered as suggestions the estimator accepts with one click; nothing changes a bid's dates
 * or an estimate on its own.
 *
 * Two layers, so it works offline and gets better with a key:
 *   - Rules (always on, no internet): pattern reading tuned to construction documents.
 *   - An AI service (Claude, ChatGPT, Gemini or a local OpenAI-compatible model), when one is set up
 *     in Settings > AI. It adds summaries, reads documents the rules can't, writes proposal scope
 *     language and answers questions about the bid. The settings are shared with Guava PDF.
 * Every result says which layer produced it. */
(function () {
  'use strict';
  const BD = window.BD;
  const AI = BD.ai = {};
  const num = BD.num;

  // ---------------------------------------------------------------- the AI service (via the engine)
  AI.config = () => { const GP = BD.engine.GP; return GP && GP.ai ? GP.ai.config() : { provider: '', key: '' }; };
  AI.enabled = () => { const c = AI.config(); return !!(c.provider && (c.key || c.provider === 'custom')) && BD.settings.get('ai_on', true); };
  AI.label = () => { const GP = BD.engine.GP, c = AI.config(); return GP && GP.ai && GP.ai.PROVIDERS[c.provider] ? GP.ai.PROVIDERS[c.provider].label.replace(/ \(.*/, '') : 'AI'; };
  /** Ask the AI service; returns text. json:true parses the first JSON block of the answer. */
  AI.llm = async function (system, user, { json = false, max = 2000 } = {}) {
    const GP = await BD.engine.ready;
    const r = await GP.ai.ask(AI.config(), system, [{ role: 'user', text: user }], null, { tools: false, max_tokens: max });
    const text = (r && r.text) || '';
    if (!json) return text;
    const m = /```(?:json)?\s*([\s\S]*?)```/.exec(text) || /(\{[\s\S]*\}|\[[\s\S]*\])/.exec(text);
    try { return JSON.parse(m ? m[1] : text); } catch (e) { throw new Error('The AI answer was not in the expected format.'); }
  };
  const SYS = 'You are the estimating assistant inside Bidally, a construction bid management, takeoff and estimating platform used by general contractors, subcontractors and specialty contractors in North America. Be precise, never invent numbers, dates or quantities that are not in the text you are given, and answer in plain professional English.';

  // ---------------------------------------------------------------- reading construction text (rules)
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const p2 = n => String(n).padStart(2, '0');
  /** The first date (and time, when given) in a piece of text: 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM'. */
  AI.parseDate = function (s) {
    s = String(s || '');
    let y, mo, d, m;
    if ((m = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /\b(\d{1,2})[\/.-](\d{1,2})[\/.-](20\d\d|\d\d)\b/.exec(s))) { mo = +m[1]; d = +m[2]; y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; }
    else if ((m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)/i.exec(s))) { mo = MONTHS[m[1].toLowerCase()]; d = +m[2]; y = +m[3]; }
    else if ((m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?,?\s+(20\d\d)/i.exec(s))) { d = +m[1]; mo = MONTHS[m[2].toLowerCase()]; y = +m[3]; }
    else return null;
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
    let out = `${y}-${p2(mo)}-${p2(d)}`;
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 60);
    const t = /(\d{1,2})(?::(\d\d))?\s*(a\.?m\.?|p\.?m\.?)/i.exec(after) || /\b(\d{1,2}):(\d\d)\b/.exec(after);
    if (t) { let h = +t[1]; const mi = +(t[2] || 0); const ap = (t[3] || '').toLowerCase(); if (ap.startsWith('p') && h < 12) h += 12; if (ap.startsWith('a') && h === 12) h = 0; if (h < 24 && mi < 60) out += `T${p2(h)}:${p2(mi)}`; }
    return out;
  };
  /** A date that follows one of the phrases (within a short window). */
  function dateAfter(text, phrases) {
    for (const ph of phrases) {
      const re = new RegExp(ph, 'ig'); let m;
      while ((m = re.exec(text))) {
        const win = text.slice(m.index, m.index + 220);
        const d = AI.parseDate(win);
        if (d) return { date: d, excerpt: win.replace(/\s+/g, ' ').slice(0, 160) };
      }
    }
    return null;
  }
  AI.extractDates = function (text) {
    const out = {};
    const due = dateAfter(text, ['bids? (?:are |shall be |will be )?(?:due|received)', 'bid due', 'due date', 'proposals? (?:are |shall be )?due', 'submit(?:tal)? (?:bids?|proposals?)[^.]{0,40}(?:by|before|no later than)', 'bid date', 'deadline']);
    if (due) out.bidDue = due;
    const walk = dateAfter(text, ['pre-?bid (?:meeting|conference|walk)', 'job ?walk', 'site (?:visit|walk)', 'walk-?through']);
    if (walk) out.jobWalk = walk;
    const rfi = dateAfter(text, ['(?:rfis?|questions)[^.]{0,60}(?:due|by|no later than|deadline)', 'last day for (?:rfis?|questions)']);
    if (rfi) out.rfiDue = rfi;
    const start = dateAfter(text, ['(?:anticipated |estimated )?(?:construction )?start', 'notice to proceed']);
    if (start) out.start = start;
    return out;
  };
  /** Spec sections: [{code:'09 21 16', title, page}] */
  AI.specSections = function (pages) {
    const found = new Map();
    pages.forEach((t, i) => {
      const re = /SECTION\s+(\d{2})\s?(\d{2})\s?(\d{2})(?:\.(\d{2}))?\s*[-–—:]?\s*([A-Z][A-Z0-9 ,&\/\-–]{3,70})?/g; let m;
      while ((m = re.exec(t))) {
        const code = `${m[1]} ${m[2]} ${m[3]}`;
        if (found.has(code)) continue;
        let title = (m[5] || '').split('\n')[0].trim();
        if (!title) { const after = t.slice(m.index + m[0].length, m.index + m[0].length + 120).split('\n').map(x => x.trim()).filter(Boolean); title = (after[0] || '').slice(0, 70); }
        found.set(code, { code, title: title.replace(/\s+/g, ' ').replace(/\s*(PART 1.*)$/i, ''), page: i });
      }
    });
    return [...found.values()].sort((a, b) => BD.cmp(a.code, b.code));
  };
  const SECTION_TRADES = [[/^06 1/, 'Rough Carpentry'], [/^06 [2-6]/, 'Millwork & Casework'], [/^09 2[12]/, 'Drywall & Framing'], [/^09 29/, 'Drywall & Framing'], [/^09 5/, 'Acoustical Ceilings'],
    [/^09 6[5-9]/, 'Flooring'], [/^09 30/, 'Tile & Stone'], [/^09 9/, 'Painting'], [/^08 [1-3]/, 'Doors, Frames & Hardware'], [/^08 71/, 'Doors, Frames & Hardware'], [/^08 [4-8]/, 'Glazing & Storefront'],
    [/^10/, 'Specialties'], [/^03/, 'Concrete'], [/^04/, 'Masonry'], [/^05/, 'Misc. Metals'], [/^07 5/, 'Roofing'], [/^07 2/, 'Insulation'], [/^07 [19]/, 'Waterproofing'], [/^21/, 'Fire Protection'],
    [/^22/, 'Plumbing'], [/^23/, 'HVAC'], [/^26/, 'Electrical'], [/^27/, 'Low Voltage'], [/^28/, 'Fire Alarm'], [/^31/, 'Earthwork'], [/^32 1/, 'Site Paving'], [/^32 9/, 'Landscaping'], [/^33/, 'Site Utilities'], [/^12/, 'Window Treatments'], [/^11/, 'Equipment']];
  AI.tradeOfSection = code => { const r = SECTION_TRADES.find(([re]) => re.test(code)); return r ? r[1] : null; };

  /** What kind of document this is, from its text and sheets. */
  AI.classify = function (name, a) {
    const all = a.texts.join('\n'), head = a.texts.slice(0, 3).join('\n').slice(0, 6000), N = a.pages || 1;
    const nm = String(name || '').toLowerCase();
    const sheetPages = (a.sheets || []).filter(s => s.number && /^[A-Z]{1,3}[-.]?\d/i.test(s.number)).length;
    const big = (a.sizes || []).filter(s => Math.max(s.w, s.h) >= 1000).length;            // larger than tabloid
    if (/CERTIFICATE OF (LIABILITY )?INSURANCE|ACORD 25/i.test(head) || /\bcoi\b|insurance cert/.test(nm)) return 'coi';
    // a set of sheets is drawings, even when it is issued as an addendum (it is compared as a revision)
    if ((sheetPages >= Math.max(1, N * 0.5) || big >= Math.max(1, N * 0.5)) && !/\bSECTION\s+\d{2}\s?\d{2}\s?\d{2}/.test(head)) return 'drawings';
    if (/\bADDENDUM\b(\s+(NO\.?|NUMBER|#))?\s*\d+/i.test(head) || /addend/.test(nm)) return 'addendum';
    if (/INVITATION TO BID|REQUEST FOR (PROPOSAL|QUOTATION|BID)|INSTRUCTIONS TO BIDDERS|NOTICE TO BIDDERS|BID FORM|ITB\b/i.test(head) || /\bitb\b|invitation|rfp|bid form/.test(nm)) return 'itb';
    if (/\bSECTION\s+\d{2}\s?\d{2}\s?\d{2}\b/.test(all) && /PART\s+1\b|GENERAL\b/.test(all)) return 'specs';
    if (/SUBCONTRACT|AGREEMENT BETWEEN|TERMS AND CONDITIONS|GENERAL CONDITIONS|AIA DOCUMENT/i.test(head) || /contract|agreement/.test(nm)) return 'contract';
    if (/\b(QUOTE|QUOTATION|PROPOSAL|ESTIMATE)\b/i.test(head) && /\$\s?\d/.test(all)) return 'quote';
    if (sheetPages >= 1) return 'drawings';
    return 'other';
  };
  AI.TYPE_LABEL = { drawings: 'Drawings', specs: 'Specifications', itb: 'Invitation / bid form', addendum: 'Addendum', contract: 'Contract', quote: 'Quote', coi: 'Insurance certificate', other: 'Document' };
  AI.TYPE_FOLDER = { drawings: 'Drawings', specs: 'Specifications', itb: 'Bid forms', addendum: 'Addenda', contract: 'Contract', quote: 'Quotes', coi: 'Correspondence', other: 'Other' };

  AI.risks = function (pages) {
    const out = [];
    pages.forEach((t, i) => {
      const flat = t.replace(/\s+/g, ' ');
      for (const r of BD.ref.RISK_RULES) {
        const m = r.re.exec(flat);
        if (m && !out.some(o => o.id === r.id)) {
          const a = Math.max(0, flat.lastIndexOf('.', m.index) + 1), b = flat.indexOf('.', m.index + m[0].length);
          out.push({ id: r.id, level: r.level, label: r.label, tip: r.tip, page: i, excerpt: flat.slice(a, b < 0 ? a + 260 : Math.min(b + 1, a + 320)).trim() });
        }
      }
    });
    const rank = { high: 0, medium: 1, low: 2 };
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
  };
  const MONEY = /\$\s?([\d,]+(?:\.\d\d)?)/g;
  const moneyIn = s => { const out = []; let m; MONEY.lastIndex = 0; while ((m = MONEY.exec(s))) out.push(num(m[1])); return out; };
  AI.parseQuote = function (text) {
    const flat = text.replace(/[ \t]+/g, ' ');
    let amount = 0;
    const tot = /(?:grand\s+)?total(?:\s+(?:price|bid|amount|quote|lump sum))?\s*[:=]?\s*\$\s?([\d,]+(?:\.\d\d)?)/i.exec(flat) || /lump\s+sum[^$]{0,40}\$\s?([\d,]+(?:\.\d\d)?)/i.exec(flat);
    if (tot) amount = num(tot[1]); else { const all = moneyIn(flat); amount = all.length ? Math.max(...all) : 0; }
    const listAfter = (word) => {
      const m = new RegExp('(?:^|\\n)\\s*' + word + '[^\\n]*\\n([\\s\\S]{0,1500})', 'i').exec(text);
      if (!m) return [];
      const lines = [];
      for (const l of m[1].split('\n')) {
        const t = l.replace(/^\s*(?:[-•*·]|\d+[.)]|[a-z][.)])\s*/i, '').trim();
        if (!t) { if (lines.length) break; else continue; }
        if (/^(inclusions?|exclusions?|clarifications?|notes?|terms|total|sincerely|thank)/i.test(t)) break;
        lines.push(t);
        if (lines.length >= 25) break;
      }
      return lines;
    };
    const valid = /valid (?:for |until |through )?(\d+ days|[^.\n]{0,30}\d{4})/i.exec(flat);
    const vendor = (text.split('\n').map(s => s.trim()).find(s => /[A-Za-z]{3,}/.test(s) && !/quote|proposal|estimate|date|to:|page/i.test(s)) || '').slice(0, 60);
    return { amount, inclusions: listAfter('(?:inclusions?|includes|scope of work|scope)'), exclusions: listAfter('(?:exclusions?|excludes|not included)'), validity: valid ? valid[1] : '', vendor };
  };
  AI.parseCOI = function (text) {
    const flat = text.replace(/\s+/g, ' ');
    const lim = re => { const m = re.exec(flat); return m ? num(m[1]) : 0; };
    const dates = []; const re = /\b(\d{1,2})\/(\d{1,2})\/(20\d\d|\d\d)\b/g; let m;
    while ((m = re.exec(flat))) { const d = AI.parseDate(m[0]); if (d) dates.push(d); }
    dates.sort();
    const glEach = lim(/EACH OCCURRENCE\s*\$\s?([\d,]+)/i), glAgg = lim(/GENERAL AGGREGATE\s*\$\s?([\d,]+)/i), auto = lim(/COMBINED SINGLE LIMIT[^$]{0,30}\$\s?([\d,]+)/i);
    const umb = (() => { const m2 = /UMBRELLA[\s\S]{0,240}?EACH OCCURRENCE\s*\$\s?([\d,]+)/i.exec(flat); return m2 ? num(m2[1]) : 0; })();
    const wc = /WORKERS COMPENSATION|WC STATU|PER STATUTE/i.test(flat);
    const insured = (/INSURED\s*:?\s*([A-Z][A-Za-z0-9&.,' -]{3,60})/.exec(text) || [])[1] || '';
    return { expires: dates.length ? dates[dates.length - 1] : '', issued: dates.length ? dates[0] : '', glEach, glAgg, auto, umbrella: umb, wc, insured: insured.trim() };
  };
  /** Numbered items of an addendum: ["1. Revise sheet A-101 ...", ...] */
  AI.addendumItems = function (text) {
    const out = [];
    const re = /(?:^|\n)\s*(?:item\s*)?(\d{1,2})[.)]\s+([^\n]{8,240})/gi; let m;
    while ((m = re.exec(text))) out.push(m[1] + '. ' + m[2].trim());
    return out.slice(0, 40);
  };

  // ---------------------------------------------------------------- the background queue
  const RUN = { busy: false };
  AI.queue = async function (kind, payload, label) {
    const job = await BD.db.put('jobs', { kind, payload, label: label || kind, status: 'queued', bidId: payload && payload.bidId || null, at: BD.nowIso() });
    AI.pump();
    return job;
  };
  AI.pump = async function () {
    if (RUN.busy) return;
    RUN.busy = true;
    try {
      for (;;) {
        const next = BD.db.all('jobs', j => j.status === 'queued').sort((a, b) => BD.cmp(a.at, b.at))[0];
        if (!next) break;
        next.status = 'running'; next.started = BD.nowIso(); await BD.db.put('jobs', next);
        BD.emit('ai-busy', true, next);
        try {
          const fn = AI.JOBS[next.kind];
          if (!fn) throw new Error('unknown job ' + next.kind);
          next.result = await fn(next.payload, next) || null;
          next.status = 'done';
        } catch (e) { console.error('job', next.kind, e); next.status = 'failed'; next.error = String(e && e.message || e); }
        next.finished = BD.nowIso();
        await BD.db.put('jobs', next);
      }
    } finally { RUN.busy = false; BD.emit('ai-busy', false); }
  };
  AI.busy = () => RUN.busy;
  AI.resume = async function () {
    for (const j of BD.db.all('jobs', j => j.status === 'running')) { j.status = 'queued'; await BD.db.put('jobs', j); }
    // keep the job list short: finished jobs older than two weeks go
    const old = Date.now() - 14 * 86400000;
    await BD.db.delWhere('jobs', j => j.kind !== 'suggestion' && j.status !== 'queued' && new Date(j.finished || j.at).getTime() < old);
    AI.pump();
  };
  /** A suggestion for the estimator (shown on the bid and on Home): accept runs its action. */
  AI.suggest = function (bidId, title, text, action, source) {
    const dup = BD.db.all('jobs', j => j.kind === 'suggestion' && j.bidId === bidId && j.title === title && j.status === 'open');
    if (dup.length) return dup[0];
    return BD.db.put('jobs', { kind: 'suggestion', bidId, title, text, action, source: source || 'Rules', status: 'open', at: BD.nowIso() });
  };

  AI.JOBS = {};
  /** Read a new file (or a new version of one) and act on what is in it. */
  AI.JOBS.ingest = async function ({ docId, v }, job) {
    const doc = BD.db.get('docs', docId); if (!doc) return;
    const ver = doc.versions.find(x => x.v === v); if (!ver) return;
    const bytes = await BD.db.getBlob(ver.blobId);
    const isPdf = bytes && bytes[0] === 0x25 && bytes[1] === 0x50;           // %P
    if (!isPdf) { ver.type = ver.type || 'other'; ver.analyzed = true; await BD.db.put('docs', doc); return { note: 'not a PDF' }; }
    const a = await BD.engine.analyze(bytes, ver.name, t => { job.progress = t; BD.emit('ai-progress', job); });
    const vkey = docId + '@' + v;
    await BD.db.putPages(vkey, a.texts);
    Object.assign(ver, { pages: a.pages, sizes: a.sizes, scales: a.scales, sheets: a.sheets.filter(s => s.number), analyzed: true });
    const type = AI.classify(ver.name, a);
    ver.type = type;
    const facts = { source: 'Rules' };
    const all = a.texts.join('\n');
    if (type === 'specs') { facts.sections = AI.specSections(a.texts); }
    if (type === 'itb' || type === 'addendum') facts.dates = AI.extractDates(all);
    if (type === 'contract' || type === 'itb') facts.risks = AI.risks(a.texts);
    if (type === 'quote') facts.quote = AI.parseQuote(all);
    if (type === 'coi') facts.coi = AI.parseCOI(all);
    if (type === 'addendum') facts.items = AI.addendumItems(all);
    ver.facts = facts;
    if (doc.autoFolder) { doc.folder = AI.TYPE_FOLDER[type] || doc.folder; doc.autoFolder = false; }
    await BD.db.put('docs', doc);
    const bid = BD.db.get('bids', doc.bidId);
    // ---- follow-ups
    if (bid && facts.dates && Object.keys(facts.dates).length) {
      const d = facts.dates, parts = [];
      if (d.bidDue) parts.push('Bid due ' + BD.fmt.dateTime(d.bidDue.date));
      if (d.jobWalk) parts.push('Job walk ' + BD.fmt.dateTime(d.jobWalk.date));
      if (d.rfiDue) parts.push('RFIs due ' + BD.fmt.dateTime(d.rfiDue.date));
      if (parts.length) await AI.suggest(bid.id, 'Dates found in ' + doc.name, parts.join(' · '), { type: 'dates', dates: { bidDue: d.bidDue && d.bidDue.date, jobWalk: d.jobWalk && d.jobWalk.date, rfiDue: d.rfiDue && d.rfiDue.date, start: d.start && d.start.date } });
    }
    if (bid && facts.sections && facts.sections.length) {
      const trades = [...new Set(facts.sections.map(s => AI.tradeOfSection(s.code)).filter(Boolean))];
      await AI.suggest(bid.id, `${facts.sections.length} spec sections found`, 'Trades in the specs: ' + trades.join(', ') + '. Set up bid packages and takeoff conditions for them.', { type: 'trades', trades });
    }
    if (bid && facts.risks && facts.risks.some(r => r.level === 'high')) {
      await AI.suggest(bid.id, 'Contract risks in ' + doc.name, facts.risks.filter(r => r.level === 'high').map(r => r.label).join(', '), { type: 'open', hash: `#/bid/${bid.id}/docs/${doc.id}` });
    }
    if (bid && (ver.sheets || []).length) await AI.JOBS.revisions({ docId, v });
    if (AI.enabled()) await AI.JOBS.summarize({ docId, v }).catch(e => { ver.facts.aiError = String(e.message || e); });
    if (bid) BD.log(bid.id, 'ai', `Read ${doc.name}: ${AI.TYPE_LABEL[type]}, ${a.pages} page${a.pages === 1 ? '' : 's'}${ver.sheets.length ? ', ' + ver.sheets.length + ' sheets' : ''}`);
    return { type, pages: a.pages, sheets: ver.sheets.length };
  };
  /** A short summary and key facts from the AI service (when set up). */
  AI.JOBS.summarize = async function ({ docId, v }) {
    const doc = BD.db.get('docs', docId); const ver = doc && doc.versions.find(x => x.v === v); if (!ver) return;
    const pages = await BD.db.getPages(docId + '@' + v, Math.min(ver.pages || 0, 12));
    const text = pages.join('\n---\n').slice(0, 24000);
    if (text.trim().length < 40) return;
    const r = await AI.llm(SYS, `Document "${doc.name}" (${AI.TYPE_LABEL[ver.type] || 'document'}). Text of its first pages:\n\n${text}\n\nReturn JSON: {"summary": "2-3 sentences for an estimator", "keyFacts": ["short fact", ...up to 8], "scopeNotes": ["things an estimator must price or watch", ...up to 8]}`, { json: true, max: 1200 });
    ver.facts = Object.assign({}, ver.facts, { summary: r.summary || '', keyFacts: r.keyFacts || [], scopeNotes: r.scopeNotes || [], aiBy: AI.label() });
    await BD.db.put('docs', doc);
  };
  /** A new drawing set: which sheets it replaces, and what changed on them. */
  AI.JOBS.revisions = async function ({ docId, v }) {
    const doc = BD.db.get('docs', docId); const ver = doc && doc.versions.find(x => x.v === v); if (!ver || !(ver.sheets || []).length) return;
    // the latest earlier issue of each sheet number in this bid
    const others = BD.db.by('docs', 'bidId', doc.bidId).filter(d => d.id !== doc.id || true);
    const prev = new Map();
    for (const d of others) for (const vv of d.versions) {
      if (d.id === doc.id && vv.v >= v) continue;
      if (d.id !== doc.id && (vv.uploadedAt || '') >= (ver.uploadedAt || '')) continue;
      for (const s of vv.sheets || []) {
        if (!s.number || s.superseded) continue;
        const cur = prev.get(s.number);
        if (!cur || (vv.uploadedAt || '') > (cur.ver.uploadedAt || '')) prev.set(s.number, { doc: d, ver: vv, sheet: s });
      }
    }
    const pairs = [];
    for (const s of ver.sheets) { const p = prev.get(s.number); if (p) pairs.push({ number: s.number, title: s.title, newPage: s.page, old: p }); }
    if (!pairs.length) return { pairs: 0 };
    // compare each pair with the engine
    const GP = await BD.engine.ready;
    const newDoc = GP.GPDocument.create(BD.engine.wrap(await BD.db.getBlob(ver.blobId)), ver.name);
    const opened = new Map();
    const changes = [];
    for (const p of pairs) {
      const key = p.old.doc.id + '@' + p.old.ver.v;
      if (!opened.has(key)) opened.set(key, GP.GPDocument.create(BD.engine.wrap(await BD.db.getBlob(p.old.ver.blobId)), p.old.ver.name));
      let rects = [];
      try { rects = GP.planTools.diffRects(opened.get(key), p.old.sheet.page, newDoc, p.newPage); } catch (e) { console.warn('diff', e); }
      changes.push({ number: p.number, title: p.title, newPage: p.newPage, oldDocId: p.old.doc.id, oldV: p.old.ver.v, oldPage: p.old.sheet.page, rects, changed: rects.length });
      await BD.sleep(0);
    }
    // takeoff conditions measured on the changed sheets
    const affected = new Set();
    for (const c of changes) for (const m of BD.db.all('measures', r => r.docId === c.oldDocId && r.ver === c.oldV && r.page === c.oldPage)) affected.add(m.condId);
    const rev = await BD.db.put('revisions', {
      bidId: doc.bidId, name: ver.setName || doc.setName || ver.name, docId, v, at: BD.nowIso(), changes,
      changedSheets: changes.filter(c => c.changed).length, sameSheets: changes.filter(c => !c.changed).length, affected: [...affected], status: 'open',
    });
    // mark the older sheets superseded
    for (const c of changes) {
      const od = BD.db.get('docs', c.oldDocId), ov = od && od.versions.find(x => x.v === c.oldV);
      const sh = ov && ov.sheets.find(x => x.page === c.oldPage);
      if (sh) { sh.superseded = true; sh.supersededBy = { docId, v, page: c.newPage, revId: rev.id }; await BD.db.put('docs', od); }
    }
    await AI.suggest(doc.bidId, `Revised drawings: ${rev.name}`, `${changes.length} sheet${changes.length === 1 ? '' : 's'} replaced, ${rev.changedSheets} with changes. ${affected.size} takeoff condition${affected.size === 1 ? '' : 's'} measured on them.`, { type: 'open', hash: `#/bid/${doc.bidId}/revisions/${rev.id}` });
    BD.log(doc.bidId, 'revision', `New issue ${rev.name}: ${changes.length} sheets replaced, ${rev.changedSheets} changed`);
    return { pairs: changes.length, changed: rev.changedSheets };
  };

  // ---------------------------------------------------------------- bid health check (rules)
  AI.health = function (bid) {
    const out = [], go = (sub) => `#/bid/${bid.id}/${sub}`;
    const add = (level, text, sub) => out.push({ level, text, hash: sub ? go(sub) : null });
    const n = BD.daysUntil(bid.dates && bid.dates.bidDue);
    if (!bid.dates || !bid.dates.bidDue) add('warn', 'No bid due date set.', 'overview');
    else if (n != null && n < 0 && BD.ref.OPEN.includes(bid.status)) add('bad', 'The bid due date has passed and the bid is still open.', 'overview');
    else if (n != null && n <= 2 && BD.ref.OPEN.includes(bid.status)) add('warn', `Bid is due ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days'}.`, 'overview');
    const docs = BD.db.by('docs', 'bidId', bid.id);
    if (!docs.length) add('warn', 'No documents uploaded yet.', 'docs');
    const draw = docs.filter(d => d.versions.some(v => v.type === 'drawings'));
    const conds = BD.db.by('conditions', 'bidId', bid.id);
    if (draw.length && !conds.length) add('info', 'Drawings are in but no takeoff conditions are set up.', 'takeoff');
    const unscaled = BD.db.all('measures', m => m.bidId === bid.id && m.noScale && !m.superseded);
    if (unscaled.length) add('bad', `${unscaled.length} measurement${unscaled.length === 1 ? ' is' : 's are'} on sheets with no scale set.`, 'takeoff');
    for (const c of conds) { const q = BD.calc.condQty(c); if (!q.qty) add('info', `Condition "${c.name}" has no quantity yet.`, 'takeoff'); }
    const est = AI.currentEstimate(bid.id);
    if (est) {
      const linked = new Set((est.lines || []).filter(l => l.link).map(l => l.link.condId));
      const loose = conds.filter(c => !linked.has(c.id));
      if (loose.length) add('warn', `${loose.length} condition${loose.length === 1 ? ' is' : 's are'} not priced in the estimate (${loose.slice(0, 3).map(c => c.name).join(', ')}${loose.length > 3 ? '...' : ''}).`, 'estimate');
      const r = BD.calc.estimate(est);
      const zero = r.lines.filter(x => !x.l.alt && !x.l.excluded && x.total === 0);
      if (zero.length) add('warn', `${zero.length} estimate line${zero.length === 1 ? ' has' : 's have'} no cost.`, 'estimate');
      if (r.total && r.margin < 5) add('warn', `Margin is only ${BD.fmt.pct(r.margin)} of the bid.`, 'estimate');
      const flagged = BD.db.all('measures', m => m.bidId === bid.id && /Check/.test(m.status || '') && !m.superseded);
      if (flagged.length) add('warn', `${flagged.length} measurement${flagged.length === 1 ? '' : 's'} on revised sheets need checking.`, 'takeoff');
    } else if (conds.length) add('info', 'No estimate yet.', 'estimate');
    for (const p of BD.db.by('packages', 'bidId', bid.id)) {
      const lv = BD.calc.leveling(p);
      if (!lv.length) add('info', `No quotes yet for "${p.name}".`, 'packages');
      else if (lv.length < 3) add('info', `Only ${lv.length} quote${lv.length === 1 ? '' : 's'} for "${p.name}" (aim for 3).`, 'packages');
      if (p.selectedQuoteId) { const q = (p.quotes || []).find(x => x.id === p.selectedQuoteId); const v = q && BD.db.get('vendors', q.vendorId); if (v) { const c = BD.calc.compliance(v); if (c.status !== 'compliant' && c.status !== 'expiring') add('bad', `Selected ${v.company} for "${p.name}" is not compliant (${c.score}%).`, 'packages'); } }
    }
    const revs = BD.db.by('revisions', 'bidId', bid.id).filter(r => r.status === 'open');
    if (revs.length) add('warn', `${revs.length} drawing revision${revs.length === 1 ? '' : 's'} not reviewed yet.`, 'revisions');
    const risks = docs.flatMap(d => d.versions.flatMap(v => (v.facts && v.facts.risks) || [])).filter(r => r.level === 'high');
    if (risks.length) add('warn', `${risks.length} high-risk contract clause${risks.length === 1 ? '' : 's'} found.`, 'docs');
    return out;
  };
  AI.currentEstimate = bidId => BD.db.by('estimates', 'bidId', bidId).sort((a, b) => b.version - a.version)[0] || null;

  // ---------------------------------------------------------------- proposal writing
  AI.draftScope = async function (bid, est, { useAI = true } = {}) {
    const r = BD.calc.estimate(est);
    const groups = BD.groupBy(r.lines.filter(x => !x.l.alt && !x.l.excluded), x => x.l.group || '00');
    const incl = [];
    for (const g of Object.keys(groups).sort()) {
      for (const x of groups[g]) {
        const q = x.qty ? ` (${BD.fmt.num(x.qty, 0)} ${x.l.unit || ''})`.replace(' )', ')') : '';
        incl.push(`Furnish and install ${x.l.desc.replace(/^(furnish( and install)?|install)\s+/i, '').replace(/^\w/, c => c.toLowerCase())}${q}`);
      }
    }
    const ex = BD.ref.EXCLUSIONS.slice();
    // what the selected quotes leave out becomes our exclusion too (unless we priced it)
    for (const p of BD.db.by('packages', 'bidId', bid.id)) {
      const q = (p.quotes || []).find(x => x.id === p.selectedQuoteId);
      for (const e of (q && q.exclusions) || []) if (!ex.some(x => x.toLowerCase() === e.toLowerCase())) ex.push(e);
    }
    const out = { inclusions: incl, exclusions: ex, clarifications: BD.ref.CLARIFICATIONS.slice(), source: 'Rules' };
    if (useAI && AI.enabled()) {
      const specs = BD.db.by('docs', 'bidId', bid.id).flatMap(d => d.versions.flatMap(v => (v.facts && v.facts.sections) || [])).map(s => s.code + ' ' + s.title).slice(0, 60);
      const role = (BD.ref.ROLES.find(x => x[0] === (bid.role || BD.settings.get('company', {}).role)) || [])[1] || 'contractor';
      const prompt = `We are a ${role} bidding "${bid.name}" for ${bid.client && bid.client.company || 'the client'}. Write the scope of our proposal from our estimate.\nEstimate lines (division, description, quantity, unit):\n${r.lines.filter(x => !x.l.alt && !x.l.excluded).map(x => `${x.l.group} | ${x.l.desc} | ${BD.round(x.qty, 1)} | ${x.l.unit}`).join('\n')}\nSpec sections in the bid documents: ${specs.join('; ') || 'none read'}\nStandard exclusions: ${ex.join('; ')}\nReturn JSON {"inclusions": [..clear scope sentences grouped logically, max 25..], "exclusions": [..max 20, keep the standard ones that apply and add trade-specific ones..], "clarifications": [..max 10..]}. Do not invent quantities; you may omit quantities.`;
      try { const j = await AI.llm(SYS, prompt, { json: true, max: 2500 }); if (Array.isArray(j.inclusions) && j.inclusions.length) Object.assign(out, { inclusions: j.inclusions, exclusions: j.exclusions || out.exclusions, clarifications: j.clarifications || out.clarifications, source: AI.label() }); }
      catch (e) { out.aiError = e.message; }
    }
    return out;
  };

  // ---------------------------------------------------------------- takeoff suggestions
  /** Conditions to set up, from the trades found in the specs and sheet titles. */
  AI.suggestConditions = function (bid) {
    const have = new Set(BD.db.by('conditions', 'bidId', bid.id).map(c => c.name.toLowerCase()));
    const trades = new Set(bid.trades || []);
    for (const d of BD.db.by('docs', 'bidId', bid.id)) for (const v of d.versions) for (const s of (v.facts && v.facts.sections) || []) { const t = AI.tradeOfSection(s.code); if (t) trades.add(t); }
    const out = [];
    for (const t of trades) for (const tpl of (BD.ref.COND_TEMPLATES[t] || [])) if (!have.has(tpl[0].toLowerCase())) out.push({ trade: t, tpl });
    return out;
  };

  // ---------------------------------------------------------------- the copilot (needs the AI service)
  AI.context = function (bid) {
    const est = AI.currentEstimate(bid.id), r = est ? BD.calc.estimate(est) : null;
    const docs = BD.db.by('docs', 'bidId', bid.id).map(d => { const v = d.versions[d.versions.length - 1]; return `${d.name} [${AI.TYPE_LABEL[v.type] || '?'}; ${v.pages || '?'} pages${v.sheets && v.sheets.length ? '; sheets ' + v.sheets.map(s => s.number).slice(0, 40).join(', ') : ''}]${v.facts && v.facts.summary ? ' - ' + v.facts.summary : ''}`; });
    const conds = BD.db.by('conditions', 'bidId', bid.id).map(c => { const q = BD.calc.condQty(c); return `${c.name}: ${BD.round(q.qty, 1)} ${q.unit}${q.wall ? ' (' + BD.round(q.wall, 0) + ' SF wall)' : ''}`; });
    const pk = BD.db.by('packages', 'bidId', bid.id).map(p => `${p.name}: ${(p.quotes || []).length} quotes${BD.calc.leveling(p)[0] ? ', low leveled ' + BD.fmt.money(BD.calc.leveling(p)[0].leveled) : ''}`);
    return `BID: ${bid.name} (${bid.number || ''}) for ${bid.client && bid.client.company || '?'}, ${bid.location || ''}. Status ${BD.ref.status(bid.status).label}. Bid due ${bid.dates && bid.dates.bidDue || 'not set'}; job walk ${bid.dates && bid.dates.jobWalk || '-'}; RFIs due ${bid.dates && bid.dates.rfiDue || '-'}. Trades: ${(bid.trades || []).join(', ')}.
DOCUMENTS:\n${docs.join('\n') || 'none'}
TAKEOFF:\n${conds.join('\n') || 'none'}
ESTIMATE: ${r ? `v${est.version}, direct ${BD.fmt.money(r.direct.total)}, total ${BD.fmt.money(r.total)}, margin ${BD.fmt.pct(r.margin)}; by division: ` + Object.values(r.groups).map(g => `${g.code} ${BD.ref.divName(g.code)} ${BD.fmt.money(g.sell)}`).join('; ') : 'none'}
BID PACKAGES:\n${pk.join('\n') || 'none'}
HEALTH CHECK:\n${AI.health(bid).map(h => '- ' + h.text).join('\n') || 'no issues'}`;
  };
  AI.ask = async function (bid, question, history = []) {
    if (!AI.enabled()) throw new Error('Set up an AI service in Settings > AI to ask questions.');
    // relevant page text from the bid's documents, by simple word overlap
    const words = question.toLowerCase().match(/[a-z0-9]{4,}/g) || [];
    const hits = [];
    if (words.length) await BD.db.scanPages((k, t) => {
      const [vk] = k.split('|'); const docId = vk.split('@')[0]; const d = BD.db.get('docs', docId);
      if (!d || d.bidId !== bid.id) return;
      const low = t.toLowerCase(); let score = 0; for (const w of words) if (low.includes(w)) score++;
      if (score) hits.push({ score, name: d.name, page: +k.split('|')[1] + 1, t });
    });
    hits.sort((a, b) => b.score - a.score);
    const ctx = hits.slice(0, 4).map(h => `[${h.name}, page ${h.page}]\n${h.t.slice(0, 3500)}`).join('\n\n');
    const hist = history.slice(-6).map(h => `${h.role === 'user' ? 'Q' : 'A'}: ${h.text}`).join('\n');
    return AI.llm(SYS + ' Answer from the bid data and document excerpts given. Say which document and page an answer comes from. If the answer is not there, say so.', `${AI.context(bid)}\n\nDOCUMENT EXCERPTS:\n${ctx || '(none matched)'}\n\n${hist ? 'EARLIER:\n' + hist + '\n\n' : ''}QUESTION: ${question}`, { max: 1500 });
  };
})();
