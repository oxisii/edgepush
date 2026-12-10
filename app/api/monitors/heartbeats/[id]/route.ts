import { NextRequest, NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { heartbeats } from "@/lib/db/schema/monitors"
import { requireUserId } from "@/lib/api-auth"
import { isValidCron, cronNextAfter } from "@/lib/monitors/cron"
import { z } from "zod"

const patchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  cron: z.string().min(1).optional(),
  targetType: z.enum(["endpoint", "group"]).nullable().optional(),
  targetId: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
})

async function owned(userId: string, id: string) {
  const db = getDb()
  return db.query.heartbeats.findFirst({
    where: and(eq(heartbeats.id, id), eq(heartbeats.userId, userId)),
  })
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const hb = await owned(userId, id)
  if (!hb) return NextResponse.json({ error: "心跳不存在" }, { status: 404 })
  return NextResponse.json(hb)
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const hb = await owned(userId, id)
  if (!hb) return NextResponse.json({ error: "心跳不存在" }, { status: 404 })
  try {
    const parsed = patchSchema.parse(await request.json())
    const db = getDb()
    const updates: Record<string, any> = { updatedAt: new Date().toISOString() }
    if (parsed.name !== undefined) updates.name = parsed.name
    if (parsed.targetType !== undefined) updates.targetType = parsed.targetType
    if (parsed.targetId !== undefined) updates.targetId = parsed.targetId
    if (parsed.isActive !== undefined) updates.isActive = parsed.isActive
    if (parsed.cron !== undefined) {
      if (!isValidCron(parsed.cron)) {
        return NextResponse.json({ error: "cron 表达式非法" }, { status: 400 })
      }
      const next = cronNextAfter(parsed.cron, new Date())
      updates.cron = parsed.cron.trim()
      if (next) updates.nextDueAt = next.toISOString()
    }
    await db.update(heartbeats).set(updates).where(eq(heartbeats.id, id))
    return NextResponse.json(await owned(userId, id))
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[HEARTBEATS_PATCH]", error)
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
  const hb = await owned(userId, id)
  if (!hb) return NextResponse.json({ error: "心跳不存在" }, { status: 404 })
  const db = getDb()
  await db.delete(heartbeats).where(eq(heartbeats.id, id))
  return NextResponse.json({ ok: true })
}
