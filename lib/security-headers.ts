export const NONCE_HEADER = "x-nonce"

export const STATIC_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-content-type-options": "nosniff",
}

export function contentSecurityPolicy(nonce: string, dev: boolean): string {
  const scriptSrc = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])]
  const connectSrc = ["'self'", ...(dev ? ["ws:", "wss:"] : [])]
  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connectSrc.join(" ")}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ")
}

export function generateNonce(): string {
  return crypto.randomUUID().replace(/-/g, "")
}

export function applySecurityHeaders(headers: Headers, nonce: string, dev: boolean): void {
  headers.set("content-security-policy", contentSecurityPolicy(nonce, dev))
  for (const [name, value] of Object.entries(STATIC_SECURITY_HEADERS)) {
    headers.set(name, value)
  }
}
