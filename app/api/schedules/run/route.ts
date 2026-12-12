import { NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import { requireOwner } from "@/lib/api-auth"
import { runScheduledPushes } from "@/lib/schedules/run"

/** 手动触发一次到期定时推送（本地调试用，cron 每分钟也会跑），仅实例所有者 */
export async function POST() {
  const userId = await requireOwner()
  if (userId instanceof NextResponse) return userId
  const db = getDb()
  await runScheduledPushes(db)
  return NextResponse.json({ ok: true })
}
