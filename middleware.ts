import { auth } from "@/lib/auth"
import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import {
  applySecurityHeaders,
  contentSecurityPolicy,
  generateNonce,
  NONCE_HEADER,
} from "@/lib/security-headers"

const CONSOLE_PREFIXES = [
  "/endpoints",
  "/channels",
  "/monitors",
  "/following",
  "/schedules",
  "/integrations",
  "/mcp-keys",
  "/push-history",
  "/settings",
  "/profile",
]

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  const nonce = generateNonce()
  const dev = process.env.NODE_ENV !== "production"
  const csp = contentSecurityPolicy(nonce, dev)
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set(NONCE_HEADER, nonce)
  requestHeaders.set("content-security-policy", csp)
  const withSecurityHeaders = (response: NextResponse) => {
    applySecurityHeaders(response.headers, nonce, dev)
    return response
  }

  if (/^\/(?:moe|admin)(?:\/|$)/.test(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = pathname.replace(/^\/(?:moe|admin)/, "") || "/endpoints"
    return withSecurityHeaders(NextResponse.redirect(url, { status: 301 }))
  }

  const session = await auth()

  if (pathname === "/") {
    return withSecurityHeaders(
      NextResponse.redirect(
        new URL(session ? "/endpoints" : "/login", request.url),
        { status: 302 },
      ),
    )
  }

  if (pathname.startsWith("/api/")) {
    const protectedApis = [
      "/api/channels",
      "/api/endpoints",
      "/api/weixin",
    ]

    const isProtectedApi = protectedApis.some((api) => pathname.startsWith(api))

    if (isProtectedApi && !session) {
      return withSecurityHeaders(NextResponse.json({ error: "未授权访问" }, { status: 401 }))
    }
  }

  const isConsoleRoute = CONSOLE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/"),
  )

  if (isConsoleRoute && !session) {
    const loginUrl = new URL("/login", request.url)
    loginUrl.searchParams.set("callbackUrl", pathname)
    return withSecurityHeaders(NextResponse.redirect(loginUrl))
  }

  if (
    session &&
    (pathname === "/login" || pathname === "/register")
  ) {
    return withSecurityHeaders(NextResponse.redirect(new URL("/endpoints", request.url)))
  }

  return withSecurityHeaders(NextResponse.next({ request: { headers: requestHeaders } }))
}

export const config = {
  matcher: [
    "/((?!api/|_next/static/|_next/image/|favicon.ico).*)",
  ],
}
