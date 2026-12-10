import { NextRequest, NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import { requireUserId } from "@/lib/api-auth"
import { runMonitorSweep, runMinuteSweep } from "@/lib/monitors/run"

/** 手动触发一轮巡检：?full=1 跑完整监控轮，否则跑每分钟轮（复查/心跳/定时推送） */
export async function POST(request: NextRequest) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  const full = request.nextUrl.searchParams.get("full") === "1"
  if (full) {
    await runMonitorSweep(db)
  } else {
    await runMinuteSweep(db)
  }
  return NextResponse.json({ ok: true, full })
}
