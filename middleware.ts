import { auth } from "@/lib/auth"
import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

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

  if (/^\/(?:moe|admin)(?:\/|$)/.test(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = pathname.replace(/^\/(?:moe|admin)/, "") || "/endpoints"
    return NextResponse.redirect(url, { status: 301 })
  }

  const session = await auth()

  if (pathname === "/") {
    return NextResponse.redirect(
      new URL(session ? "/endpoints" : "/login", request.url),
      { status: 302 },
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
      return NextResponse.json({ error: "未授权访问" }, { status: 401 })
    }
  }

  const isConsoleRoute = CONSOLE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/"),
  )

  if (isConsoleRoute && !session) {
    const loginUrl = new URL("/login", request.url)
    loginUrl.searchParams.set("callbackUrl", pathname)
    return NextResponse.redirect(loginUrl)
  }

  if (
    session &&
    (pathname === "/login" || pathname === "/register")
  ) {
    return NextResponse.redirect(new URL("/endpoints", request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    "/",
    "/moe/:path*",
    "/admin/:path*",
    "/api/channels/:path*",
    "/api/endpoints/:path*",
    "/api/weixin/:path*",
    "/endpoints/:path*",
    "/channels/:path*",
    "/monitors/:path*",
    "/following/:path*",
    "/schedules/:path*",
    "/integrations/:path*",
    "/mcp-keys/:path*",
    "/push-history/:path*",
    "/settings/:path*",
    "/profile/:path*",
    "/login",
    "/register",
  ],
}
