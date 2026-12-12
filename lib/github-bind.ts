import type { GithubIdentity } from "@/lib/profile-service"

export const GH_BIND_STATE_COOKIE = "onpush_gh_bind_state"
export const GH_BIND_TTL_SECONDS = 15 * 60

export function githubOAuthConfig() {
  const clientId = process.env.AUTH_GITHUB_ID
  const clientSecret = process.env.AUTH_GITHUB_SECRET
  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}

export function githubBindCallbackUrl(origin: string): string {
  return `${origin}/api/auth/callback/github`
}

export function buildGithubAuthorizeUrl(opts: { clientId: string; redirectUri: string; state: string }): string {
  const url = new URL("https://github.com/login/oauth/authorize")
  url.searchParams.set("client_id", opts.clientId)
  url.searchParams.set("redirect_uri", opts.redirectUri)
  url.searchParams.set("scope", "read:user user:email")
  url.searchParams.set("state", opts.state)
  return url.toString()
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null
  for (const part of header.split(";")) {
    const idx = part.indexOf("=")
    if (idx < 0) continue
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim())
    }
  }
  return null
}

export function bindStateCookie(state: string, secure: boolean): string {
  const parts = [
    `${GH_BIND_STATE_COOKIE}=${encodeURIComponent(state)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${GH_BIND_TTL_SECONDS}`,
  ]
  if (secure) parts.push("Secure")
  return parts.join("; ")
}

export function clearBindStateCookie(secure: boolean): string {
  const parts = [`${GH_BIND_STATE_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"]
  if (secure) parts.push("Secure")
  return parts.join("; ")
}

export async function exchangeGithubCode(opts: {
  clientId: string
  clientSecret: string
  code: string
  redirectUri: string
}): Promise<string | null> {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
      code: opts.code,
      redirect_uri: opts.redirectUri,
    }),
  })
  if (!res.ok) return null
  const data = (await res.json()) as { access_token?: unknown }
  if (typeof data.access_token !== "string" || data.access_token.length === 0) return null
  return data.access_token
}

export async function fetchGithubIdentity(accessToken: string): Promise<GithubIdentity | null> {
  const res = await fetch("https://api.github.com/user", {
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/vnd.github+json" },
  })
  if (!res.ok) return null
  const profile = (await res.json()) as {
    id?: unknown
    login?: unknown
    avatar_url?: unknown
    name?: unknown
    email?: unknown
  }
  const id = String(profile.id ?? "")
  if (!id) return null
  return {
    id,
    login: String(profile.login ?? ""),
    avatarUrl: typeof profile.avatar_url === "string" ? profile.avatar_url : null,
    name: typeof profile.name === "string" ? profile.name : null,
    email: typeof profile.email === "string" ? profile.email : null,
  }
}

export function isGithubBindCallback(request: Request): boolean {
  const url = new URL(request.url)
  if (!url.pathname.endsWith("/api/auth/callback/github")) return false
  if (!url.searchParams.get("code")) return false
  return readCookie(request.headers.get("cookie"), GH_BIND_STATE_COOKIE) != null
}
