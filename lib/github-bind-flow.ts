import { getDb } from "@/lib/db"
import { trustedOrigin } from "@/lib/trusted-origin"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { getValidSession } from "@/lib/auth-guard"
import { isOwnerUser } from "@/lib/owner"
import { saveGithubBinding } from "@/lib/profile-service"
import {
  GH_BIND_STATE_COOKIE,
  bindStateCookie,
  buildGithubAuthorizeUrl,
  clearBindStateCookie,
  exchangeGithubCode,
  fetchGithubIdentity,
  githubBindCallbackUrl,
  githubOAuthConfig,
  readCookie,
} from "@/lib/github-bind"

export async function startGithubBind(request: Request): Promise<Response> {
  const session = await getValidSession()
  const userId = session?.user?.id
  if (!userId) return Response.json({ error: "未授权访问" }, { status: 401 })
  if (!(await isOwnerUser(getDb(), userId))) {
    return Response.json({ error: "仅实例所有者可操作" }, { status: 403 })
  }
  const config = githubOAuthConfig()
  if (!config) {
    return new Response(null, {
      status: 302,
      headers: { location: "/profile?github=error", "cache-control": "no-store" },
    })
  }
  const origin = trustedOrigin(new URL(request.url).origin)
  const state = crypto.randomUUID()
  const secure = origin.startsWith("https://")
  return new Response(null, {
    status: 302,
    headers: {
      location: buildGithubAuthorizeUrl({
        clientId: config.clientId,
        redirectUri: githubBindCallbackUrl(origin),
        state,
      }),
      "set-cookie": bindStateCookie(state, secure),
      "cache-control": "no-store",
    },
  })
}

export async function finishGithubBind(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const origin = trustedOrigin(url.origin)
  const secure = origin.startsWith("https://")
  const clear = clearBindStateCookie(secure)
  const fail = () =>
    new Response(null, {
      status: 302,
      headers: { location: "/profile?github=error", "set-cookie": clear, "cache-control": "no-store" },
    })

  const provided = url.searchParams.get("state") ?? ""
  const saved = readCookie(request.headers.get("cookie"), GH_BIND_STATE_COOKIE) ?? ""
  if (!provided || provided !== saved) return fail()

  const session = await getValidSession()
  const userId = session?.user?.id
  if (!userId) return fail()
  if (!(await isOwnerUser(getDb(), userId))) return fail()

  const config = githubOAuthConfig()
  if (!config) return fail()
  const code = url.searchParams.get("code") ?? ""
  if (!code) return fail()

  const accessToken = await exchangeGithubCode({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    code,
    redirectUri: githubBindCallbackUrl(origin),
  })
  if (!accessToken) return fail()
  const identity = await fetchGithubIdentity(accessToken)
  if (!identity) return fail()

  const db = getDb()
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) })
  if (!user) return fail()
  await saveGithubBinding(db, user, identity)
  return new Response(null, {
    status: 302,
    headers: { location: "/profile?github=bound", "set-cookie": clear, "cache-control": "no-store" },
  })
}
