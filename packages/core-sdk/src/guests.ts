import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Guest links let GCs, architects, vendors and installers act without an account
 * (blueprint section 4). Tokens are signed, expiring and scoped to one thing.
 * The matching core.guest_links row allows revocation before expiry.
 */
export interface GuestClaims {
  linkId: string;
  companyId: string;
  scopeType: string;
  scopeId: string;
  permissions: string[];
  /** Expiry, seconds since epoch. */
  exp: number;
}

const b64url = (buf: Buffer) => buf.toString("base64url");

function sign(body: string, secret: string): string {
  return b64url(createHmac("sha256", secret).update(body).digest());
}

export function signGuestToken(claims: GuestClaims, secret: string): string {
  if (!secret || secret.length < 32) throw new Error("GUEST_LINK_SECRET must be at least 32 characters");
  const body = b64url(Buffer.from(JSON.stringify(claims)));
  return `${body}.${sign(body, secret)}`;
}

export class GuestTokenError extends Error {}

export function verifyGuestToken(token: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): GuestClaims {
  const [body, sig] = token.split(".");
  if (!body || !sig) throw new GuestTokenError("malformed token");
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new GuestTokenError("bad signature");
  }
  const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as GuestClaims;
  if (claims.exp <= nowSeconds) throw new GuestTokenError("link expired");
  return claims;
}

export function guestCan(claims: GuestClaims, permission: string): boolean {
  return claims.permissions.includes(permission);
}
