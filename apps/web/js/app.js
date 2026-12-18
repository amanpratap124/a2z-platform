/* A2Z Platform - shell, sign-in, projects and the Documents tab. */
import { api, session, supabaseSignIn } from "./api.js";
import { openViewer } from "./viewer.js";

/** Build DOM safely: strings become text nodes, never HTML. */
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

export function toast(msg, kind = "") {
  const t = h("div", { class: `toast ${kind}`, role: "status" }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 4200);
}

const STAGES = { issued: "Issued", afm: "Approved for field measure", fv: "Field verified", released: "Released" };
const STAGE_SHORT = { issued: "Issued", afm: "AFM", fv: "FV", released: "Released" };
export const stageLabel = (s) => STAGES[s] || s || "";

const root = () => document.getElementById("app");
let me = null;
let config = null;

// ------------------------------------------------------------------ shell

function shell(crumbs, body) {
  const email = me?.user?.email || "";
  const company = me?.companies?.[0]?.name || "";
  root().replaceChildren(
    h("header", { class: "top" },
      h("a", { class: "brand", href: "#/" }, h("span", { class: "logo" }, "A"), h("span", {}, "A2Z Platform")),
      h("nav", { class: "crumbs" }, ...crumbs.flatMap((c, i) => [i ? h("span", { class: "sep" }, "/") : null, c.href ? h("a", { href: c.href }, c.label) : h("span", {}, c.label)])),
      h("div", { class: "who" }, h("span", { class: "co" }, company), h("span", { class: "muted" }, email),
        h("button", { class: "ghost sm", onclick: () => { session.clear(); me = null; location.hash = "#/signin"; } }, "Sign out"))),
    h("main", { class: "main" }, body),
  );
}

// ------------------------------------------------------------------ sign-in

function signInPage() {
  const err = h("p", { class: "err", role: "alert" });
  const form = h("form", { class: "card signin" },
    h("div", { class: "brand big" }, h("span", { class: "logo" }, "A"), h("span", {}, "A2Z Platform")),
    h("p", { class: "muted" }, "Bids, takeoff, submittals and field work for millwork manufacturers, on one set of drawings."));

  if (config?.supabase_url && config?.supabase_anon_key) {
    const email = h("input", { type: "email", name: "email", required: true, autocomplete: "username", placeholder: "you@company.com" });
    const pw = h("input", { type: "password", name: "password", required: true, autocomplete: "current-password", placeholder: "Password" });
    form.append(h("label", {}, "Email", email), h("label", {}, "Password", pw), h("button", { class: "primary", type: "submit" }, "Sign in"));
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); err.textContent = "";
      try { session.set(await supabaseSignIn(config, email.value.trim(), pw.value)); await boot(); }
      catch (x) { err.textContent = x.message; }
    });
  } else if (config?.dev_login) {
    const uid = h("input", { name: "user_id", required: true, placeholder: "User id (uuid)", pattern: "[0-9a-fA-F\\-]{36}" });
    form.append(h("p", { class: "note" }, "Development sign-in: enter the id of a user who is a member of a company. Real sign-in turns on when SUPABASE_URL and SUPABASE_ANON_KEY are set."),
      h("label", {}, "User id", uid), h("button", { class: "primary", type: "submit" }, "Sign in"));
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); err.textContent = "";
      try { const t = await api.devLogin(uid.value.trim(), ""); session.set({ access_token: t.access_token }); await boot(); }
      catch (x) { err.textContent = x.message; }
    });
  } else {
    form.append(h("p", { class: "err" }, "Sign-in is not set up on this server yet (SUPABASE_URL and SUPABASE_ANON_KEY)."));
  }
  form.append(err);
  root().replaceChildren(h("main", { class: "center" }, form));
}

// ------------------------------------------------------------------ projects

async function projectsPage() {
  const list = h("div", { class: "list" }, h("p", { class: "muted" }, "Loading projects…"));
  const name = h("input", { required: true, maxlength: 300, placeholder: "Project name, e.g. Riverside Medical Office TI" });
  const source = h("select", {},
    h("option", { value: "manual" }, "Entered by hand"), h("option", { value: "email" }, "Bid invitation email"),
    h("option", { value: "procore" }, "Procore"), h("option", { value: "buildingconnected" }, "BuildingConnected"), h("option", { value: "other" }, "Other"));
  const companySel = me.companies.length > 1 ? h("select", {}, ...me.companies.map((c) => h("option", { value: c.id }, c.name))) : null;
  const form = h("form", { class: "card newproj" },
    h("h2", {}, "New project"),
    h("p", { class: "muted" }, "Each project gets its project code automatically. Every app uses the same code and the same documents."),
    h("div", { class: "row" }, name, source, companySel, h("button", { class: "primary", type: "submit" }, "Create project")));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const p = await api.createProject({ name: name.value.trim(), source: source.value, ...(companySel ? { company_id: companySel.value } : {}) });
      toast(`Created ${p.code}`, "ok");
      location.hash = `#/p/${p.id}`;
    } catch (x) { toast(x.message, "err"); }
  });

  shell([{ label: "Projects" }], h("div", { class: "page" }, form, h("h2", { class: "sec" }, "Projects"), list));
  try {
    const { projects } = await api.projects();
    list.replaceChildren(projects.length
      ? h("table", { class: "grid" },
          h("thead", {}, h("tr", {}, h("th", {}, "Code"), h("th", {}, "Project"), h("th", {}, "Source"), h("th", {}, "Status"), h("th", { class: "num" }, "Sheets"))),
          h("tbody", {}, ...projects.map((p) => h("tr", { class: "click", tabindex: 0, onclick: () => (location.hash = `#/p/${p.id}`), onkeydown: (e) => e.key === "Enter" && (location.hash = `#/p/${p.id}`) },
            h("td", { class: "mono" }, p.code || p.number), h("td", {}, h("b", {}, p.name)), h("td", { class: "muted" }, sourceLabel(p.source)),
            h("td", {}, h("span", { class: `pill ${p.status}` }, p.status)), h("td", { class: "num" }, p.sheets)))))
      : h("div", { class: "empty" }, h("p", {}, "No projects yet."), h("p", { class: "muted" }, "Create one above, then upload its drawings.")));
  } catch (x) { list.replaceChildren(h("p", { class: "err" }, x.message)); }
}

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

function sourceLabel(s) {
  const k = s?.kind || "manual";
  return { manual: "By hand", email: "Email", procore: "Procore", buildingconnected: "BuildingConnected", other: "Other" }[k] || k;
}

// ------------------------------------------------------------------ one project

const TABS = [
  ["documents", "Documents"],
  ["estimate", "Bid & estimate"],
  ["submittals", "Submittals"],
  ["field", "Field"],
  ["production", "Production"],
];

const COMING = {
  estimate: ["Bidally inside the project", "Takeoff runs on the sheets in Documents, and the estimate and proposal are saved to this project. Phase 2."],
  submittals: ["One submittal register", "Build packages from sheet and page subsets, send them to the architect and GC, and track approvals. Phase 3."],
  field: ["Guava Field", "Tasks, punch lists, RFIs, daily logs and field dimensions on the same sheets, offline on a tablet. Phase 3."],
  production: ["Release to production", "Field-verified sheets that pass the release checklist go to the shop. Phase 4."],
};

async function projectPage(id, tab = "documents") {
  const body = h("div", { class: "page" }, h("p", { class: "muted" }, "Loading…"));
  shell([{ label: "Projects", href: "#/" }, { label: "…" }], body);
  let data;
  try { data = await api.project(id); } catch (x) { body.replaceChildren(h("p", { class: "err" }, x.message)); return; }
  const p = data.project;
  shell([{ label: "Projects", href: "#/" }, { label: `${p.code || p.number} ${p.name}` }], body);

  const tabs = h("nav", { class: "tabs", role: "tablist" }, ...TABS.map(([k, label]) =>
    h("a", { href: `#/p/${id}/${k}`, role: "tab", class: k === tab ? "on" : "", "aria-selected": k === tab ? "true" : "false" }, label)));
  const head = h("div", { class: "phead" },
    h("div", {}, h("div", { class: "code mono" }, p.code || p.number), h("h1", {}, p.name)),
    h("div", { class: "muted small" }, `${plural(data.sheets.length, "sheet")} · ${plural(data.files.length, "file")} · from ${sourceLabel(p.source)}`));

  if (tab !== "documents") {
    const [title, text] = COMING[tab] || ["", ""];
    body.replaceChildren(head, tabs, h("div", { class: "card empty" }, h("h2", {}, title), h("p", { class: "muted" }, text)));
    return;
  }
  body.replaceChildren(head, tabs, documentsTab(id, data, () => projectPage(id, "documents")));
}

function documentsTab(projectId, data, reload) {
  const input = h("input", { type: "file", accept: "application/pdf,.pdf", multiple: true, hidden: true });
  const stage = h("select", { "aria-label": "Stage of the uploaded sheets" },
    h("option", { value: "issued" }, "Architect's set or addendum"), h("option", { value: "afm" }, "Approved shop drawings (AFM)"), h("option", { value: "fv" }, "Field-verified shop drawings (FV)"));
  const status = h("span", { class: "muted small", "aria-live": "polite" });
  const drop = h("div", { class: "drop", tabindex: 0, onclick: () => input.click(), onkeydown: (e) => (e.key === "Enter" || e.key === " ") && input.click() },
    h("b", {}, "Drop PDFs here, or click to choose"),
    h("span", { class: "muted small" }, "Each file is stored once. Its pages become sheets; a sheet number that already exists becomes a new revision."));

  async function send(files) {
    for (const f of files) {
      status.textContent = `Reading ${f.name}…`;
      try {
        const r = await api.upload(projectId, f, { stage: stage.value });
        const rev = r.revised.length ? `, ${r.revised.length} revised (${r.revised.reduce((n, x) => n + x.markups_to_check, 0)} markups to check)` : "";
        toast(`${f.name}: ${r.pages} pages, ${r.added.length} new sheets${rev}`, "ok");
      } catch (x) { toast(`${f.name}: ${x.message}`, "err"); }
    }
    status.textContent = "";
    reload();
  }
  input.addEventListener("change", () => send([...input.files]));
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); send([...e.dataTransfer.files].filter((f) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name))); });

  const filter = h("input", { type: "search", placeholder: "Find a sheet", "aria-label": "Find a sheet" });
  const rows = data.sheets.map((sh) => {
    const tr = h("tr", { class: "click", tabindex: 0, onclick: () => openViewer(sh, data, reload), onkeydown: (e) => e.key === "Enter" && openViewer(sh, data, reload) },
      h("td", { class: "mono" }, h("b", {}, sh.number)), h("td", {}, sh.title || h("span", { class: "muted" }, "untitled")),
      h("td", { class: "mono" }, sh.rev || "-"), h("td", {}, h("span", { class: `pill st-${sh.stage}`, title: stageLabel(sh.stage) }, STAGE_SHORT[sh.stage] || "")),
      h("td", { class: "num" }, sh.open_checks ? h("span", { class: "pill warn" }, `${sh.open_checks} to check`) : ""));
    tr.dataset.q = `${sh.number} ${sh.title}`.toLowerCase();
    return tr;
  });
  filter.addEventListener("input", () => { const q = filter.value.toLowerCase(); for (const r of rows) r.hidden = q && !r.dataset.q.includes(q); });

  return h("div", { class: "docs" },
    h("div", { class: "card upload" }, h("div", { class: "row" }, h("label", { class: "inline" }, "Uploading:", stage), status), drop, input),
    h("div", { class: "row between" }, h("h2", { class: "sec" }, "Sheet register"), filter),
    data.sheets.length
      ? h("table", { class: "grid" }, h("thead", {}, h("tr", {}, h("th", {}, "Sheet"), h("th", {}, "Title"), h("th", {}, "Rev"), h("th", {}, "Stage"), h("th", { class: "num" }, "Review"))), h("tbody", {}, ...rows))
      : h("div", { class: "empty" }, h("p", {}, "No sheets yet. Upload the drawing set to start.")),
  );
}

// ------------------------------------------------------------------ routing

async function route() {
  const hash = location.hash.slice(1) || "/";
  const parts = hash.split("/").filter(Boolean);
  if (parts[0] === "signin" || !session.get()) return signInPage();
  if (!me) {
    try { me = await api.me(); } catch { session.clear(); return signInPage(); }
  }
  if (!me.companies?.length) {
    root().replaceChildren(h("main", { class: "center" }, h("div", { class: "card" }, h("h2", {}, "No company yet"), h("p", { class: "muted" }, "Ask your company's owner to add you."))));
    return;
  }
  if (parts[0] === "p" && parts[1]) return projectPage(parts[1], parts[2] || "documents");
  return projectsPage();
}

async function boot() {
  if (!config) config = await api.config().catch(() => ({}));
  me = null;
  if (location.hash === "#/signin") location.hash = "#/";
  await route();
}

addEventListener("hashchange", route);
boot();
