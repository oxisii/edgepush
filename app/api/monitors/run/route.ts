import { NextRequest, NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import { requireOwner } from "@/lib/api-auth"
import { runMonitorSweep, runMinuteSweep } from "@/lib/monitors/run"

/** 手动触发一轮巡检（全实例范围）：?full=1 跑完整监控轮，否则跑每分钟轮，仅实例所有者 */
export async function POST(request: NextRequest) {
  const userId = await requireOwner()
  if (userId instanceof NextResponse) return userId
  const db = getDb()
  const full = request.nextUrl.searchParams.get("full") === "1"
  if (full) {
    await runMonitorSweep(db)
  } else {
    await runMinuteSweep(db)
  }
  return NextResponse.json({ ok: true, full })
}
