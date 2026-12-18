import { createHmac, createPublicKey, timingSafeEqual, verify, type JsonWebKey } from "node:crypto";
import { UUID_RE } from "@a2z/contracts";

/**
 * Signed-in users. The web app signs people in with Supabase Auth and sends its access token
 * (a JWT) to the API, which checks it here and then runs every query as that user, so Postgres
 * row-level security decides what they can see. Supports both Supabase signing modes:
 *  - the legacy shared secret (HS256, SUPABASE_JWT_SECRET);
 *  - asymmetric signing keys (ES256 / RS256) published at <SUPABASE_URL>/auth/v1/.well-known/jwks.json.
 */
export interface UserAuth {
  userId: string;
  email: string;
}

const b64 = (s: string) => Buffer.from(s, "base64url");

export function signDevToken(userId: string, email: string, secret: string, ttlSeconds = 8 * 3600): string {
  const head = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ sub: userId, email, role: "authenticated", aud: "authenticated", iat: now, exp: now + ttlSeconds })).toString("base64url");
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

export class JwtVerifier {
  private jwks: Map<string, JsonWebKey> | null = null;
  private jwksAt = 0;

  constructor(private readonly opts: { secret?: string; jwksUrl?: string; fetchImpl?: typeof fetch }) {}

  static fromEnv(env = process.env): JwtVerifier {
    return new JwtVerifier({
      secret: env.SUPABASE_JWT_SECRET || undefined,
      jwksUrl: env.SUPABASE_URL ? `${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/.well-known/jwks.json` : undefined,
    });
  }

  /** The user the token belongs to, or null when it is malformed, expired or not signed by us. */
  async verify(token: string | undefined): Promise<UserAuth | null> {
    const parts = (token ?? "").split(".");
    if (parts.length !== 3) return null;
    const [h, p, s] = parts as [string, string, string];
    let header: { alg?: string; kid?: string }, payload: { sub?: string; email?: string; exp?: number; aud?: string | string[]; role?: string };
    try {
      header = JSON.parse(b64(h).toString("utf8"));
      payload = JSON.parse(b64(p).toString("utf8"));
    } catch {
      return null;
    }
    const data = Buffer.from(`${h}.${p}`);
    const sig = b64(s);
    let ok = false;
    if (header.alg === "HS256" && this.opts.secret) {
      const want = createHmac("sha256", this.opts.secret).update(data).digest();
      ok = want.length === sig.length && timingSafeEqual(want, sig);
    } else if ((header.alg === "ES256" || header.alg === "RS256") && header.kid && this.opts.jwksUrl) {
      const jwk = await this.key(header.kid);
      if (jwk) {
        const key = createPublicKey({ key: jwk, format: "jwk" });
        ok = header.alg === "ES256" ? verify("sha256", data, { key, dsaEncoding: "ieee-p1363" }, sig) : verify("sha256", data, key, sig);
      }
    }
    if (!ok) return null;
    if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return null;
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.includes("authenticated") || payload.role !== "authenticated") return null;
    if (!payload.sub || !UUID_RE.test(payload.sub)) return null;
    return { userId: payload.sub, email: payload.email ?? "" };
  }

  private async key(kid: string): Promise<JsonWebKey | null> {
    if (!this.jwks || Date.now() - this.jwksAt > 10 * 60_000 || !this.jwks.has(kid)) {
      const r = await (this.opts.fetchImpl ?? fetch)(this.opts.jwksUrl!);
      if (!r.ok) return this.jwks?.get(kid) ?? null;
      const body = (await r.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
      this.jwks = new Map((body.keys ?? []).filter((k) => k.kid).map((k) => [k.kid!, k]));
      this.jwksAt = Date.now();
    }
    return this.jwks.get(kid) ?? null;
  }
}
