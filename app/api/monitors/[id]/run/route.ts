import { NextRequest, NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { monitors } from "@/lib/db/schema/monitors"
import { requireUserId } from "@/lib/api-auth"
import { runCheck } from "@/lib/monitors/checks"

/** 手动触发一次检查（仅执行检查动作，不改变状态机，便于调试） */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const db = getDb()
  const monitor = await db.query.monitors.findFirst({
    where: and(eq(monitors.id, id), eq(monitors.userId, userId)),
  })
  if (!monitor) return NextResponse.json({ error: "监控不存在" }, { status: 404 })
  const result = await runCheck(monitor)
  return NextResponse.json(result)
}
