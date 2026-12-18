import type { Tx } from "@a2z/core-sdk";

/** Minimal HTTP client so connectors can be tested with recorded fixtures (blueprint 8). */
export interface HttpRequest {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}
export interface HttpResponse {
  status: number;
  json: unknown;
}
export type HttpClient = (req: HttpRequest) => Promise<HttpResponse>;

export const fetchHttp: HttpClient = async (req) => {
  const res = await fetch(req.url, {
    method: req.method,
    headers: { "content-type": "application/json", accept: "application/json", ...req.headers },
    body: req.body === undefined ? undefined : JSON.stringify(req.body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
};

/** Error carrying the outside system's response, so the sync log shows what really failed. */
export class ConnectorHttpError extends Error {
  constructor(
    readonly provider: string,
    readonly status: number,
    readonly detail: unknown,
  ) {
    super(`${provider} returned HTTP ${status}: ${JSON.stringify(detail).slice(0, 500)}`);
  }
}

/** Access tokens come from Nango; adapters never store tokens themselves. */
export interface TokenProvider {
  accessToken(provider: string, nangoConnectionId: string): Promise<string>;
}

/**
 * Nango-backed token provider.
 * NOTE: confirm the endpoint and response shape against the current Nango API docs before
 * production use; only this class needs to change if they differ.
 */
export class NangoTokenProvider implements TokenProvider {
  constructor(
    private readonly secretKey: string,
    private readonly http: HttpClient = fetchHttp,
    private readonly baseUrl = "https://api.nango.dev",
  ) {}

  async accessToken(provider: string, nangoConnectionId: string): Promise<string> {
    const res = await this.http({
      method: "GET",
      url: `${this.baseUrl}/connection/${encodeURIComponent(nangoConnectionId)}?provider_config_key=${encodeURIComponent(provider)}`,
      headers: { authorization: `Bearer ${this.secretKey}` },
    });
    const token = (res.json as { credentials?: { access_token?: string } } | null)?.credentials?.access_token;
    if (res.status !== 200 || !token) throw new ConnectorHttpError("nango", res.status, res.json);
    return token;
  }
}

export interface Connection {
  id: string;
  provider: string;
  status: "connected" | "error" | "disconnected";
  external_account_id: string | null;
  nango_connection_id: string | null;
  settings: Record<string, unknown>;
}

/** The company's live connection to a provider, or null if it isn't connected. */
export async function getConnection(tx: Tx, companyId: string, provider: string): Promise<Connection | null> {
  const { rows } = await tx.query<Connection>(
    `select id, provider, status, external_account_id, nango_connection_id, settings
       from core.connections where company_id = $1 and provider = $2`,
    [companyId, provider],
  );
  const c = rows[0];
  return c && c.status === "connected" ? c : null;
}

export async function markConnectionSynced(tx: Tx, connectionId: string): Promise<void> {
  await tx.query("update core.connections set last_synced_at = now(), last_error = null where id = $1", [connectionId]);
}
