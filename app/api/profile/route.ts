import { NextRequest, NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getValidUser } from "@/lib/auth-guard"
import { getDb } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { updateProfile } from "@/lib/profile-service"

export async function POST(request: NextRequest) {
  const authed = await getValidUser()
  if (!authed) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const body = (await request.json().catch(() => null)) as { name?: unknown; username?: unknown } | null
  const name = typeof body?.name === "string" ? body.name : undefined
  const username = typeof body?.username === "string" ? body.username : undefined
  if (name === undefined && username === undefined) {
    return NextResponse.json({ error: "没有可保存的内容" }, { status: 400 })
  }
  const db = getDb()
  const result = await updateProfile(db, authed.user, { name, username })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
  const updated = await db.query.users.findFirst({
    where: eq(users.id, authed.user.id),
    columns: { name: true, username: true },
  })
  return NextResponse.json({ name: updated?.name ?? null, username: updated?.username ?? null })
}
