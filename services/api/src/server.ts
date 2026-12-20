import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { WonBidRequest, type WonBidResponse } from "@a2z/contracts";
import { asWorker, isEnabled, verifyApiKey, withTx, type ApiKeyAuth, type Db } from "@a2z/core-sdk";
import { estimateIdForBid, receiveWonBid } from "@a2z/mod-bidally";
import { findJobByEstimate } from "@a2z/mod-erp";
import { HttpError, readJson, send } from "./http.js";
import { hubRoutes, type HubOptions } from "./hub.js";

/**
 * The suite's public API (blueprint section 7). Desktop apps and partners call it with an API key;
 * the key decides the company, so a caller can never name another company's data.
 */
async function authenticate(db: Db, req: IncomingMessage, scope?: string): Promise<ApiKeyAuth> {
  const header = req.headers.authorization ?? "";
  const auth = await verifyApiKey(db, header.startsWith("Bearer ") ? header.slice(7).trim() : undefined);
  if (!auth) throw new HttpError(401, "unauthorized", "Missing, wrong or revoked API key");
  if (scope && !auth.scopes.includes(scope)) throw new HttpError(403, "forbidden", `This API key does not allow ${scope}`);
  return auth;
}

async function wonBidStatus(db: Db, auth: ApiKeyAuth, bidId: string): Promise<Pick<WonBidResponse, "job" | "erp_enabled"> & { estimate_id: string | null }> {
  return withTx(db, (tx) =>
    asWorker(tx, auth.companyId, async () => {
      const estimateId = await estimateIdForBid(tx, auth.companyId, bidId);
      const job = estimateId ? await findJobByEstimate(tx, auth.companyId, estimateId) : null;
      return {
        estimate_id: estimateId,
        erp_enabled: await isEnabled(tx, auth.companyId, "erp"),
        job: job ? { number: job.number, status: job.status, budget_cents: job.budget_cents } : null,
      };
    }),
  );
}

async function route(db: Db, hub: HubOptions | undefined, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (req.method === "OPTIONS") {
    // CORS preflight: headers only, no body.
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, content-type, x-file-name",
      "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
      "access-control-max-age": "600",
    });
    res.end();
    return;
  }
  if (req.method === "GET" && path === "/healthz") return send(res, 200, { ok: true });

  if (req.method === "GET" && path === "/v1/ping") {
    const auth = await authenticate(db, req);
    const info = await withTx(db, (tx) =>
      asWorker(tx, auth.companyId, async () => {
        const c = await tx.query<{ name: string }>("select name from core.companies where id = $1", [auth.companyId]);
        const p = await tx.query<{ product: string }>("select product from core.entitlements where company_id = $1 and enabled order by product", [auth.companyId]);
        return { name: c.rows[0]?.name ?? "", products: p.rows.map((r) => r.product) };
      }),
    );
    return send(res, 200, { ok: true, company: { id: auth.companyId, name: info.name }, products: info.products, key: auth.name });
  }

  if (req.method === "POST" && path === "/v1/bidally/won-bids") {
    const auth = await authenticate(db, req, "bidally:write");
    const parsed = WonBidRequest.safeParse(await readJson(req));
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      throw new HttpError(400, "invalid_request", `${first?.path.join(".") || "body"}: ${first?.message ?? "invalid"}`);
    }
    const got = await withTx(db, (tx) =>
      asWorker(tx, auth.companyId, () =>
        receiveWonBid(tx, { companyId: auth.companyId, request: parsed.data, actor: { type: "system", id: `api_key:${auth.keyId}` } }),
      ),
    );
    const status = await wonBidStatus(db, auth, parsed.data.bid.id);
    const body: WonBidResponse = {
      estimate_id: got.estimateId,
      project_id: got.projectId,
      estimate_number: got.estimateNumber,
      total_cents: got.totalCents,
      already_received: got.alreadyReceived,
      job: status.job,
      erp_enabled: status.erp_enabled,
    };
    return send(res, got.alreadyReceived ? 200 : 201, body);
  }

  const m = /^\/v1\/bidally\/won-bids\/([^/]{1,100})$/.exec(path);
  if (req.method === "GET" && m) {
    const auth = await authenticate(db, req, "bidally:write");
    const status = await wonBidStatus(db, auth, decodeURIComponent(m[1]!));
    if (!status.estimate_id) throw new HttpError(404, "not_found", "This bid has not been sent to the ERP");
    return send(res, 200, status);
  }

  if (hub && (await hubRoutes(db, hub, req, res, path, url))) return;

  throw new HttpError(404, "not_found", "No such endpoint");
}

export function createApiServer(db: Db, hub?: HubOptions): Server {
  return createServer((req, res) => {
    route(db, hub, req, res).catch((err) => {
      if (err instanceof HttpError) return send(res, err.status, { error: { code: err.code, message: err.message } });
      // Row-level security refused the write: the caller may read but not change this.
      if ((err as { code?: string })?.code === "42501") return send(res, 403, { error: { code: "forbidden", message: "You can view this but not change it" } });
      console.error("api error", err);
      // Business-rule errors carry a safe message; anything else stays generic.
      const safe = err instanceof Error && (err.name === "EstimateRuleError" || err.name === "DocumentRuleError");
      send(res, safe ? 422 : 500, { error: { code: safe ? "rule" : "internal", message: safe ? err.message : "Something went wrong on the server" } });
    });
  });
}
