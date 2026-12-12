import { NextRequest, NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { integrations } from "@/lib/db/schema/integrations"
import { requireUser, zodErrorResponse } from "@/lib/api-auth"
import { targetOwnedByUser } from "@/lib/target-ownership"
import { generateId } from "@/lib/utils"
import { z } from "zod"
import { NO_STORE_HEADERS } from "@/lib/no-store"

const patchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  secret: z.string().min(8).optional(),
  rotateSecret: z.boolean().optional(),
  targetType: z.enum(["endpoint"]).optional(),
  targetId: z.string().min(1).optional(),
  rule: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
})

async function owned(userId: string, id: string) {
  const db = getDb()
  return db.query.integrations.findFirst({
    where: and(eq(integrations.id, id), eq(integrations.userId, userId)),
  })
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId
  const { id } = await params
  const row = await owned(userId, id)
  if (!row) return NextResponse.json({ error: "集成不存在" }, { status: 404 })
  return NextResponse.json(row, { headers: { ...NO_STORE_HEADERS } })
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId
  const { id } = await params
  const row = await owned(userId, id)
  if (!row) return NextResponse.json({ error: "集成不存在" }, { status: 404 })
  try {
    const parsed = patchSchema.parse(await request.json())
    const db = getDb()
    if (parsed.targetId !== undefined && !(await targetOwnedByUser(db, userId, parsed.targetId))) {
      return NextResponse.json({ error: "推送目标不存在" }, { status: 400 })
    }
    const updates: Record<string, any> = { updatedAt: new Date().toISOString() }
    if (parsed.name !== undefined) updates.name = parsed.name
    if (parsed.targetType !== undefined) updates.targetType = parsed.targetType
    if (parsed.targetId !== undefined) updates.targetId = parsed.targetId
    if (parsed.rule !== undefined) updates.rule = parsed.rule
    if (parsed.isActive !== undefined) updates.isActive = parsed.isActive
    if (parsed.rotateSecret) updates.secret = generateId() + generateId()
    else if (parsed.secret !== undefined) updates.secret = parsed.secret
    await db.update(integrations).set(updates).where(eq(integrations.id, id))
    return NextResponse.json(await owned(userId, id), { headers: { ...NO_STORE_HEADERS } })
  } catch (error) {
    if (error instanceof z.ZodError) return zodErrorResponse(error)
    console.error("[INTEGRATIONS_PATCH]", error)
    return NextResponse.json({ error: "更新失败" }, { status: 500 })
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId
  const { id } = await params
  const row = await owned(userId, id)
  if (!row) return NextResponse.json({ error: "集成不存在" }, { status: 404 })
  const db = getDb()
  await db.delete(integrations).where(eq(integrations.id, id))
  return NextResponse.json({ ok: true })
}