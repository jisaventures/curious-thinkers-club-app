import { createPublicKey, createVerify } from "node:crypto";
import { shopifyUserAgent } from "@/lib/shopify/discovery";

type Jwk = JsonWebKey & { kid?: string };

export type IdTokenClaims = {
  iss?: string;
  aud?: string | string[];
  exp?: number;
  nonce?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean;
};

let cachedKeys: { at: number; uri: string; keys: Jwk[] } | null = null;

async function loadKeys(jwksUri: string, force = false) {
  if (!force && cachedKeys && cachedKeys.uri === jwksUri && Date.now() - cachedKeys.at < 60 * 60 * 1000) return cachedKeys.keys;
  const response = await fetch(jwksUri, {
    headers: { "User-Agent": shopifyUserAgent(), Accept: "application/json" },
    next: { revalidate: 3600 },
  });
  if (!response.ok) throw new Error("jwks unavailable");
  const { keys } = (await response.json()) as { keys?: Jwk[] };
  cachedKeys = { at: Date.now(), uri: jwksUri, keys: keys ?? [] };
  return cachedKeys.keys;
}

function decode(part: string) {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
}

export async function verifyIdToken(token: string, jwksUri: string, expected: { issuer: string; clientId: string; nonce: string }) {
  const [headerPart, payloadPart, signaturePart] = token.split(".");
  if (!headerPart || !payloadPart || !signaturePart) throw new Error("id_token malformed");
  const header = decode(headerPart) as { alg?: string; kid?: string };
  if (header.alg !== "RS256" || !header.kid) throw new Error("id_token algorithm");
  let keys = await loadKeys(jwksUri);
  let jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) {
    keys = await loadKeys(jwksUri, true);
    jwk = keys.find((key) => key.kid === header.kid);
  }
  if (!jwk) throw new Error("jwks kid");
  const key = createPublicKey({ format: "jwk", key: jwk } as unknown as Parameters<typeof createPublicKey>[0]);
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${headerPart}.${payloadPart}`);
  const signature = Buffer.from(signaturePart, "base64url");
  if (!verifier.verify(key, signature)) throw new Error("id_token signature");
  const claims = decode(payloadPart) as IdTokenClaims;
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== expected.issuer) throw new Error("id_token issuer");
  if (!audience.includes(expected.clientId)) throw new Error("id_token audience");
  if (!claims.exp || claims.exp * 1000 <= Date.now()) throw new Error("id_token expired");
  if (claims.nonce !== expected.nonce) throw new Error("id_token nonce");
  if (!claims.sub) throw new Error("id_token subject");
  return claims;
}
