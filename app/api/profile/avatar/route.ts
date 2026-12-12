import { NextRequest, NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getValidUser } from "@/lib/auth-guard"
import { getDb } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { parseAvatarDataUrl } from "@/lib/avatar"
import { generateAvatarUrl } from "@/lib/avatar"

export async function POST(request: NextRequest) {
  const authed = await getValidUser()
  if (!authed) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const body = (await request.json().catch(() => null)) as { image?: unknown } | null
  if (typeof body?.image !== "string" || body.image.length === 0) {
    return NextResponse.json({ error: "请上传图片" }, { status: 400 })
  }
  const parsed = parseAvatarDataUrl(body.image)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  await getDb().update(users).set({ image: parsed.dataUrl }).where(eq(users.id, authed.user.id))
  return NextResponse.json({ image: parsed.dataUrl })
}

export async function DELETE() {
  const authed = await getValidUser()
  if (!authed) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const fallback = generateAvatarUrl(authed.user.name || authed.user.username || "U")
  await getDb().update(users).set({ image: fallback }).where(eq(users.id, authed.user.id))
  return NextResponse.json({ image: fallback })
}
