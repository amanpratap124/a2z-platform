/* A2Z Platform - sheet viewer: the one stored PDF page, with every product's markups as layers. */
import { api, openInGuava, publicConfig } from "./api.js";
import { h, stageLabel, toast } from "./app.js";

const SVGNS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}) => {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  return el;
};

let pdfjs = null;
const docs = new Map(); // `${fileId}@${version}` -> PDFDocumentProxy

async function loadPdf(fileId, version) {
  if (!pdfjs) {
    pdfjs = await import("../vendor/pdfjs/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
  }
  const key = `${fileId}@${version}`;
  if (!docs.has(key)) docs.set(key, pdfjs.getDocument({ data: await api.fileBytes(fileId, version) }).promise);
  return docs.get(key);
}

const NEXT = { issued: [["afm", "Approve for field measure"]], afm: [["fv", "Mark field verified"], ["issued", "Back to issued"]], fv: [["released", "Release to production"], ["afm", "Back to AFM"]], released: [] };
const COLORS = { guava: "#c0392b", bidally: "#2463eb", submittals: "#7c3aed", field: "#0f766e", erp: "#a16207", core: "#475569" };

function fmtFeet(ft) {
  const neg = ft < 0; ft = Math.abs(ft);
  let whole = Math.floor(ft), inches = Math.round((ft - whole) * 12 * 16) / 16;
  if (inches >= 12) { whole += 1; inches -= 12; }
  const wi = Math.floor(inches), frac = Math.round((inches - wi) * 16);
  const f = frac ? ` ${frac / gcd(frac, 16)}/${16 / gcd(frac, 16)}` : "";
  return `${neg ? "-" : ""}${whole}'-${wi}${f}"`;
}
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

export async function openViewer(sheet, project, onClose) {
  let revision = { id: sheet.revision_id, file_id: sheet.file_id, file_version: sheet.file_version, page: sheet.page, stage: sheet.stage, rev: sheet.rev, status: "current" };
  let markups = [];
  let hidden = new Set();
  let tool = "select";
  let selected = null;
  let zoom = 1;
  let pageSize = { w: 0, h: 0 };

  const canvas = h("canvas", { class: "page" });
  const svg = s("svg", { class: "overlay" });
  const stageBox = h("div", { class: "stagebox" });
  const layersBox = h("div", { class: "layers" });
  const histBox = h("div", { class: "hist" });
  const selBox = h("div", { class: "selbox" });
  const paper = h("div", { class: "paper" }, canvas, svg);
  const scroller = h("div", { class: "scroller" }, paper);
  const toolBtns = Object.fromEntries([["select", "Select"], ["cloud", "Cloud"], ["note", "Note"], ["length", "Measure"]].map(([k, label]) =>
    [k, h("button", { class: `tool ${k === tool ? "on" : ""}`, "aria-pressed": String(k === tool), onclick: () => setTool(k) }, label)]));

  // Opens the whole PDF in Guava PDF at this page; its saves land on these same sheets, so the
  // markups here are read again whenever this window gets the focus back.
  const guavaBtn = h("button", { class: "ghost", hidden: true, title: "Open the PDF in Guava PDF. Saving there saves to these sheets.",
    onclick: () => { if (!openInGuava(revision.file_id, revision.file_version, revision.page)) toast("Your browser blocked the new window. Allow pop-ups for this site.", "err"); } }, "Open in Guava PDF");
  publicConfig().then((c) => { guavaBtn.hidden = !c.guava; });
  const onFocus = () => { if (dlg.open) loadMarkups().catch(() => {}); };
  window.addEventListener("focus", onFocus);
  const close = () => { window.removeEventListener("focus", onFocus); dlg.close(); dlg.remove(); onClose?.(); };
  const dlg = h("dialog", { class: "viewer", "aria-label": `Sheet ${sheet.number}` },
    h("header", { class: "vhead" },
      h("div", {}, h("b", { class: "mono" }, sheet.number), " ", h("span", {}, sheet.title)),
      h("div", { class: "tools" }, ...Object.values(toolBtns),
        h("span", { class: "sep" }),
        h("button", { class: "ghost", "aria-label": "Zoom out", onclick: () => setZoom(zoom / 1.25) }, "−"),
        h("button", { class: "ghost", "aria-label": "Zoom in", onclick: () => setZoom(zoom * 1.25) }, "+"),
        h("button", { class: "ghost", onclick: () => setZoom(1) }, "Fit"),
        guavaBtn),
      h("button", { class: "ghost", onclick: close }, "Close")),
    h("div", { class: "vbody" }, scroller, h("aside", { class: "side" }, stageBox, selBox, h("h3", {}, "Layers"), layersBox, h("h3", {}, "Revisions"), histBox)));
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  document.body.append(dlg);
  dlg.showModal();

  function setTool(t) {
    tool = t; selected = null;
    for (const [k, b] of Object.entries(toolBtns)) { b.classList.toggle("on", k === t); b.setAttribute("aria-pressed", String(k === t)); }
    paper.dataset.tool = t;
    drawMarkups(); drawSelection();
  }

  async function setZoom(z) { zoom = Math.min(8, Math.max(0.25, z)); await render(); }

  async function render() {
    const doc = await loadPdf(revision.file_id, revision.file_version);
    const page = await doc.getPage(revision.page + 1);
    const base = page.getViewport({ scale: 1 });
    pageSize = { w: base.width, h: base.height };
    const fit = Math.max(0.1, (scroller.clientWidth - 24) / base.width);
    const vp = page.getViewport({ scale: fit * zoom });
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(vp.width * dpr); canvas.height = Math.floor(vp.height * dpr);
    canvas.style.width = `${vp.width}px`; canvas.style.height = `${vp.height}px`;
    paper.style.width = `${vp.width}px`; paper.style.height = `${vp.height}px`;
    svg.setAttribute("viewBox", `0 0 ${base.width} ${base.height}`);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined }).promise;
    drawMarkups();
  }

  // ---------------------------------------------------------- markups
  const layerKey = (m) => `${m.source}:${m.layer || "(none)"}`;
  const editable = () => revision.status === "current" && revision.stage !== "released";

  async function loadMarkups() {
    markups = (await api.markups(revision.id)).markups;
    drawMarkups(); drawLayers(); drawSelection();
  }

  function drawMarkups() {
    svg.replaceChildren();
    const sw = Math.max(1.5, pageSize.w / 900);
    for (const m of markups) {
      if (hidden.has(layerKey(m))) continue;
      const color = m.review === "check" ? "#ea580c" : m.style?.stroke || COLORS[m.source] || "#c0392b";
      const g = s("g", { class: `mk ${selected === m.id ? "sel" : ""}`, "data-id": m.id });
      const geo = m.geometry || {};
      if (geo.rect) {
        const [x1, y1, x2, y2] = geo.rect;
        g.append(s("rect", { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1), fill: m.kind === "cloud" ? "none" : `${color}22`, stroke: color, "stroke-width": sw * 1.4, "stroke-dasharray": m.kind === "cloud" ? `${sw * 6} ${sw * 3}` : null, rx: m.kind === "cloud" ? sw * 6 : 0 }));
      } else if (Array.isArray(geo.points) && geo.points.length) {
        const pts = geo.points.map((p) => p.join(",")).join(" ");
        g.append(s(m.kind === "m_area" || m.kind === "polygon" ? "polygon" : "polyline", { points: pts, fill: m.kind === "m_area" ? `${color}22` : "none", stroke: color, "stroke-width": sw * 1.4 }));
        if (m.kind === "m_count") for (const p of geo.points) g.append(s("circle", { cx: p[0], cy: p[1], r: sw * 4, fill: color }));
      }
      const label = m.measure?.text || m.text;
      const at = geo.rect ? [Math.min(geo.rect[0], geo.rect[2]), Math.min(geo.rect[1], geo.rect[3]) - sw * 3] : geo.points?.[0] ? [geo.points[0][0], geo.points[0][1] - sw * 3] : null;
      if (label && at) { const t = s("text", { x: at[0], y: at[1], fill: color, "font-size": sw * 9, "font-family": "system-ui, sans-serif" }); t.textContent = String(label).slice(0, 200); g.append(t); }
      g.addEventListener("pointerdown", (e) => { if (tool !== "select") return; e.stopPropagation(); selected = m.id; drawMarkups(); drawSelection(); });
      svg.append(g);
    }
  }

  function drawLayers() {
    const keys = [...new Set(markups.map(layerKey))].sort();
    layersBox.replaceChildren(...(keys.length ? keys.map((k) => {
      const [source, layer] = k.split(":");
      const n = markups.filter((m) => layerKey(m) === k).length;
      const cb = h("input", { type: "checkbox", checked: !hidden.has(k), onchange: () => { cb.checked ? hidden.delete(k) : hidden.add(k); drawMarkups(); } });
      return h("label", { class: "layer" }, cb, h("span", { class: "dot", style: `background:${COLORS[source] || "#999"}` }), `${layer} `, h("span", { class: "muted small" }, `${source} · ${n}`));
    }) : [h("p", { class: "muted small" }, "No markups on this sheet yet.")]));
  }

  function drawSelection() {
    const m = markups.find((x) => x.id === selected);
    if (!m) { selBox.replaceChildren(); return; }
    const btns = [];
    if (editable() && m.review === "check") btns.push(h("button", { class: "primary sm", onclick: () => save([{ ...strip(m) }]) }, "Mark checked"));
    if (editable()) btns.push(h("button", { class: "ghost sm danger", onclick: async () => { await api.deleteMarkups(revision.id, [m.id]); selected = null; await loadMarkups(); } }, "Delete"));
    selBox.replaceChildren(h("div", { class: "card tight" },
      h("div", {}, h("b", {}, m.measure?.text || m.text || m.kind)),
      h("div", { class: "muted small" }, `${m.source} · ${m.layer || "no layer"} · ${m.author || "unknown"}`),
      m.review === "check" ? h("p", { class: "warn small" }, "Carried from the previous revision. Check it still applies.") : null,
      h("div", { class: "row" }, ...btns)));
  }

  const strip = (m) => { const { source, review, author, ...rest } = m; return rest; };

  async function save(list) {
    try {
      const r = await api.saveMarkups(revision.id, "guava", list);
      if (r.skipped.length) toast(r.skipped[0].reason, "err");
    } catch (x) { toast(x.message, "err"); }
    await loadMarkups();
  }

  // ---------------------------------------------------------- drawing tools
  const toPage = (e) => { const r = svg.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * pageSize.w, ((e.clientY - r.top) / r.height) * pageSize.h]; };
  let drag = null;
  svg.addEventListener("pointerdown", (e) => {
    if (tool === "select") { selected = null; drawMarkups(); drawSelection(); return; }
    if (!editable()) { toast("Only the current revision can be marked up, and released sheets are locked.", "err"); return; }
    const p = toPage(e);
    if (tool === "note") { noteAt(p); return; }
    drag = { start: p, el: tool === "cloud" ? s("rect", { class: "ghostshape" }) : s("line", { class: "ghostshape" }) };
    svg.append(drag.el); svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const [x, y] = toPage(e), [x0, y0] = drag.start;
    if (tool === "cloud") Object.entries({ x: Math.min(x, x0), y: Math.min(y, y0), width: Math.abs(x - x0), height: Math.abs(y - y0) }).forEach(([k, v]) => drag.el.setAttribute(k, v));
    else Object.entries({ x1: x0, y1: y0, x2: x, y2: y }).forEach(([k, v]) => drag.el.setAttribute(k, v));
  });
  svg.addEventListener("pointerup", async (e) => {
    if (!drag) return;
    const end = toPage(e), start = drag.start; drag.el.remove(); drag = null;
    if (Math.hypot(end[0] - start[0], end[1] - start[1]) < 4) return;
    if (tool === "cloud") await save([{ kind: "cloud", layer: "Review", geometry: { rect: [start[0], start[1], end[0], end[1]] }, text: "" }]);
    else {
      const factor = revisionScale();
      if (!factor) { toast("This sheet has no scale set, so it can't be measured yet.", "err"); return; }
      const ft = Math.hypot(end[0] - start[0], end[1] - start[1]) * factor;
      await save([{ kind: "m_length", label: "Length", layer: "Measure", geometry: { points: [start, end] }, measure: { value: Math.round(ft * 1000) / 1000, unit: "ft", text: fmtFeet(ft), scale: sheet.scale?.label || "" } }]);
    }
  });
  const revisionScale = () => (revision.id === sheet.revision_id ? sheet.scale?.factor : revision.scale?.factor) || null;

  function noteAt(p) {
    const input = h("input", { class: "noteinput", maxlength: 500, placeholder: "Type a note, Enter to save" });
    const r = svg.getBoundingClientRect();
    input.style.left = `${(p[0] / pageSize.w) * r.width}px`; input.style.top = `${(p[1] / pageSize.h) * r.height}px`;
    paper.append(input); input.focus();
    let done = false;
    const finish = async (ok) => { if (done) return; done = true; const text = input.value.trim(); input.remove(); if (ok && text) await save([{ kind: "textbox", layer: "Review", text, geometry: { rect: [p[0], p[1], p[0] + 200, p[1] + 30] } }]); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") { e.stopPropagation(); finish(false); } });
    input.addEventListener("blur", () => finish(true));
  }

  // ---------------------------------------------------------- stage and history
  function drawStage() {
    const btns = revision.status === "current" ? (NEXT[revision.stage] || []).map(([to, label]) =>
      h("button", { class: to === "released" || to === "afm" || to === "fv" ? "primary sm" : "ghost sm", onclick: async () => {
        try { await api.setStage(revision.id, to); revision.stage = to; sheet.stage = to; toast(`${sheet.number}: ${stageLabel(to)}`, "ok"); drawStage(); drawSelection(); }
        catch (x) { toast(x.message, "err"); }
      } }, label)) : [];
    stageBox.replaceChildren(h("div", { class: "card tight" },
      h("div", { class: "muted small" }, revision.status === "current" ? "Current revision" : "Older revision (read only)"),
      h("div", { class: "row" }, h("b", {}, revision.rev ? `Rev ${revision.rev}` : "No revision mark"), h("span", { class: `pill st-${revision.stage}` }, stageLabel(revision.stage))),
      btns.length ? h("div", { class: "row" }, ...btns) : null));
  }

  async function drawHistory() {
    const { revisions } = await api.history(sheet.id);
    histBox.replaceChildren(...revisions.map((r) => h("button", { class: `histrow ${r.id === revision.id ? "on" : ""}`, onclick: async () => {
      revision = { ...r, scale: null }; selected = null; drawStage(); await Promise.all([render(), loadMarkups()]); drawHistory();
    } }, h("span", { class: "mono" }, r.rev ? `Rev ${r.rev}` : "Original"), h("span", { class: "muted small" }, `${new Date(r.created_at).toLocaleDateString()} · ${r.status}`))));
  }

  paper.dataset.tool = tool;
  drawStage();
  try { await Promise.all([render(), loadMarkups(), drawHistory()]); }
  catch (x) { toast(x.message, "err"); }
  new ResizeObserver(() => render().catch(() => {})).observe(scroller);
}
