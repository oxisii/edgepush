import { NextRequest, NextResponse } from "next/server"
import { getValidUser, currentSessionRecordId } from "@/lib/auth-guard"
import { getDb } from "@/lib/db"
import { updatePassword } from "@/lib/profile-service"

export async function POST(request: NextRequest) {
  const authed = await getValidUser()
  if (!authed) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const body = (await request.json().catch(() => null)) as {
    currentPassword?: unknown
    newPassword?: unknown
  } | null
  if (typeof body?.newPassword !== "string" || body.newPassword.length === 0) {
    return NextResponse.json({ error: "请填写新密码" }, { status: 400 })
  }
  const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : undefined
  const currentSessionId = await currentSessionRecordId(authed.session)
  const result = await updatePassword(getDb(), authed.user, { currentPassword, newPassword: body.newPassword }, currentSessionId ?? undefined)
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
  return NextResponse.json({ ok: true })
}
