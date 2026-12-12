import { NextResponse } from "next/server"
import { getValidUser } from "@/lib/auth-guard"
import { getDb } from "@/lib/db"
import { canUnbindGithub, unbindGithub } from "@/lib/profile-service"
import { isOwnerUser } from "@/lib/owner"

export async function POST() {
  const authed = await getValidUser()
  if (!authed) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  if (!(await isOwnerUser(getDb(), authed.user.id))) {
    return NextResponse.json({ error: "仅实例所有者可操作" }, { status: 403 })
  }
  if (!canUnbindGithub(authed.user)) {
    return NextResponse.json(
      { error: "解绑后将没有可用的登录方式，请先设置用户名和密码" },
      { status: 400 },
    )
  }
  await unbindGithub(getDb(), authed.user.id)
  return NextResponse.json({ ok: true })
}
