import { redirect } from "next/navigation"
import { getValidUser, currentSessionRecordId } from "@/lib/auth-guard"
import { getDb } from "@/lib/db"
import { findGithubBinding, getGithubLogin } from "@/lib/profile-service"
import { listActiveSessions } from "@/lib/session-store"
import { parseUserAgent } from "@/lib/user-agent"
import { ProfileManager } from "./profile-manager"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "个人设置 - OnPush",
}

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ github?: string }>
}) {
  const authed = await getValidUser()
  if (!authed) redirect("/login")
  const db = getDb()
  const binding = await findGithubBinding(db)
  const githubLogin = binding ? await getGithubLogin(db) : null
  const currentId = await currentSessionRecordId(authed.session)
  const rows = await listActiveSessions(db, authed.user.id)
  const sessions = rows.map((row) => ({
    id: row.id,
    current: row.id === currentId,
    createdAt: row.createdAt.toISOString(),
    lastActiveAt: row.lastActiveAt?.toISOString() ?? null,
    ip: row.ip,
    ...parseUserAgent(row.userAgent),
  }))
  const params = await searchParams

  return (
    <ProfileManager
      profile={{
        name: authed.user.name,
        username: authed.user.username,
        email: authed.user.email,
        image: authed.user.image,
        hasPassword: authed.user.password != null,
      }}
      github={{ bound: binding != null, login: githubLogin }}
      initialSessions={sessions}
      githubBanner={params.github === "bound" ? "bound" : params.github === "error" ? "error" : null}
    />
  )
}
