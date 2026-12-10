import { NextRequest, NextResponse } from "next/server"
import { and, desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { monitors, monitorChecks } from "@/lib/db/schema/monitors"
import { requireUserId } from "@/lib/api-auth"

export async function GET(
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
  const checks = await db.query.monitorChecks.findMany({
    where: eq(monitorChecks.monitorId, id),
    orderBy: [desc(monitorChecks.checkedAt)],
    limit: 100,
  })
  return NextResponse.json(checks)
}
