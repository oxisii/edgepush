import { NextRequest, NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { monitors } from "@/lib/db/schema/monitors"
import { requireUserId } from "@/lib/api-auth"
import { z } from "zod"

const patchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  config: z.record(z.any()).optional(),
  intervalMinutes: z.union([z.literal(1), z.literal(5), z.literal(15), z.literal(30), z.literal(60)]).optional(),
  targetType: z.enum(["endpoint", "group"]).nullable().optional(),
  targetId: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
}).partial()

async function ownedMonitor(userId: string, id: string) {
  const db = getDb()
  return db.query.monitors.findFirst({
    where: and(eq(monitors.id, id), eq(monitors.userId, userId)),
  })
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const monitor = await ownedMonitor(userId, id)
  if (!monitor) return NextResponse.json({ error: "监控不存在" }, { status: 404 })
  return NextResponse.json(monitor)
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const monitor = await ownedMonitor(userId, id)
  if (!monitor) return NextResponse.json({ error: "监控不存在" }, { status: 404 })
  try {
    const parsed = patchSchema.parse(await request.json())
    const db = getDb()
    const updates: Record<string, any> = { updatedAt: new Date().toISOString() }
    if (parsed.name !== undefined) updates.name = parsed.name
    if (parsed.config !== undefined) updates.config = JSON.stringify(parsed.config)
    if (parsed.intervalMinutes !== undefined) updates.intervalMinutes = parsed.intervalMinutes
    if (parsed.targetType !== undefined) updates.targetType = parsed.targetType
    if (parsed.targetId !== undefined) updates.targetId = parsed.targetId
    if (parsed.isActive !== undefined) updates.isActive = parsed.isActive
    await db.update(monitors).set(updates).where(eq(monitors.id, id))
    const updated = await ownedMonitor(userId, id)
    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[MONITORS_PATCH]", error)
    return NextResponse.json({ error: "更新失败" }, { status: 500 })
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const monitor = await ownedMonitor(userId, id)
  if (!monitor) return NextResponse.json({ error: "监控不存在" }, { status: 404 })
  const db = getDb()
  await db.delete(monitors).where(eq(monitors.id, id))
  return NextResponse.json({ ok: true })
}
