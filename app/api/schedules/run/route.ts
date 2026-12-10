import { NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import { requireUserId } from "@/lib/api-auth"
import { runScheduledPushes } from "@/lib/monitors/run"

/** 手动触发一次到期定时推送（本地调试用，cron 每分钟也会跑） */
export async function POST() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  await runScheduledPushes(db)
  return NextResponse.json({ ok: true })
}
