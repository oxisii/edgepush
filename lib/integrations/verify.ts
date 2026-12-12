async function hmacSha256Hex(key: string, data: string): Promise<string> {
  const encoder = new TextEncoder()
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(data))
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

/** GitHub: X-Hub-Signature-256: sha256=<hex hmac of raw body> */
export async function verifyGithubSignature(rawBody: string, header: string | null, secret: string): Promise<boolean> {
  if (!header || !header.startsWith("sha256=")) return false
  const expected = await hmacSha256Hex(secret, rawBody)
  return timingSafeEqualHex(header.slice("sha256=".length), expected)
}

export const STRIPE_TIMESTAMP_TOLERANCE_MS = 5 * 60_000

export function parseStripeTimestamp(header: string | null): number | null {
  if (!header) return null
  let t: string | null = null
  const v1s: string[] = []
  for (const part of header.split(",")) {
    const [k, v] = part.split("=")
    if (k === "t") t = v
    if (k === "v1") v1s.push(v)
  }
  if (t === null || v1s.length === 0) return null
  const ts = Number(t)
  if (!Number.isInteger(ts) || ts <= 0) return null
  return ts
}

/** Stripe: Stripe-Signature: t=<ts>,v1=<hex hmac of `${t}.${raw}`> */
export async function verifyStripeSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  now = Date.now(),
): Promise<boolean> {
  const ts = parseStripeTimestamp(header)
  if (ts === null) return false
  if (Math.abs(now - ts * 1000) > STRIPE_TIMESTAMP_TOLERANCE_MS) return false
  const t = String(ts)
  const v1s: string[] = []
  for (const part of header!.split(",")) {
    const [k, v] = part.split("=")
    if (k === "v1") v1s.push(v)
  }
  const expected = await hmacSha256Hex(secret, `${t}.${rawBody}`)
  return v1s.some((v1) => timingSafeEqualHex(v1, expected))
}

function hexEncode(value: string): string {
  return Array.from(new TextEncoder().encode(value))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

export function verifyBearerToken(header: string | null, secret: string): boolean {
  if (!header) return false
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : header
  return timingSafeEqualHex(hexEncode(token), hexEncode(secret))
}

export function verifyTokenParam(token: string | null, secret: string): boolean {
  if (!token) return false
  return timingSafeEqualHex(hexEncode(token), hexEncode(secret))
}

export const SENTRY_TOKEN_HEADER = "x-onpush-token"

export function verifySentryToken(
  headerToken: string | null,
  paramToken: string | null,
  secret: string,
): boolean {
  if (headerToken) return verifyTokenParam(headerToken, secret)
  return verifyTokenParam(paramToken, secret)
}
