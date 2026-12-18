/* A2Z Platform - talks to the A2Z API. The access token lives in sessionStorage only. */

const KEY = "a2z.session";

export const session = {
  get() {
    try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; }
  },
  set(s) { sessionStorage.setItem(KEY, JSON.stringify(s)); },
  clear() { sessionStorage.removeItem(KEY); },
};

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function request(path, { method, body, bytes, headers } = {}) {
  const s = session.get();
  const r = await fetch(path, {
    method: method || (body !== undefined || bytes ? "POST" : "GET"),
    headers: {
      ...(s?.access_token ? { authorization: `Bearer ${s.access_token}` } : {}),
      ...(bytes ? { "content-type": "application/pdf" } : body !== undefined ? { "content-type": "application/json" } : {}),
      ...(headers || {}),
    },
    body: bytes || (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (r.status === 401 && s) { session.clear(); location.hash = "#/signin"; }
  const type = r.headers.get("content-type") || "";
  if (!r.ok) {
    const j = type.includes("json") ? await r.json().catch(() => null) : null;
    throw new ApiError(r.status, j?.error?.message || `Request failed (${r.status})`);
  }
  if (type.includes("json")) return r.json();
  return new Uint8Array(await r.arrayBuffer());
}

export const api = {
  config: () => request("/v1/config"),
  me: () => request("/v1/me"),
  devLogin: (user_id, email) => request("/v1/dev/login", { body: { user_id, email } }),
  projects: (company) => request(`/v1/projects${company ? `?company=${encodeURIComponent(company)}` : ""}`),
  createProject: (p) => request("/v1/projects", { body: p }),
  project: (id) => request(`/v1/projects/${id}`),
  upload: (projectId, file, opts = {}) => {
    const q = new URLSearchParams();
    if (opts.stage) q.set("stage", opts.stage);
    if (opts.fileId) q.set("file_id", opts.fileId);
    return file.arrayBuffer().then((buf) =>
      request(`/v1/projects/${projectId}/files?${q}`, { bytes: new Uint8Array(buf), headers: { "x-file-name": encodeURIComponent(file.name) } }));
  },
  fileBytes: (fileId, version) => request(`/v1/files/${fileId}/versions/${version}`),
  history: (sheetId) => request(`/v1/sheets/${sheetId}/history`),
  markups: (revisionId) => request(`/v1/revisions/${revisionId}/markups`),
  saveMarkups: (revisionId, source, markups) => request(`/v1/revisions/${revisionId}/markups`, { body: { source, markups } }),
  deleteMarkups: (revisionId, ids) => request(`/v1/revisions/${revisionId}/markups/delete`, { body: { ids } }),
  setStage: (revisionId, to) => request(`/v1/revisions/${revisionId}/stage`, { body: { to } }),
};

/** Supabase Auth over its REST API (email + password), so the app needs no SDK. */
export async function supabaseSignIn(cfg, email, password) {
  const r = await fetch(`${cfg.supabase_url.replace(/\/+$/, "")}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: cfg.supabase_anon_key, "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, j.error_description || j.msg || "Email or password is wrong");
  return { access_token: j.access_token, email };
}
