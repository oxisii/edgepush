import { NextRequest, NextResponse } from "next/server"
import { desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { heartbeats } from "@/lib/db/schema/monitors"
import { requireUser, zodErrorResponse } from "@/lib/api-auth"
import { targetOwnedByUser } from "@/lib/target-ownership"
import { isValidCron, cronNextAfter } from "@/lib/monitors/cron"
import { generateId } from "@/lib/utils"
import { z } from "zod"

const createSchema = z.object({
  name: z.string().min(1, "名称不能为空").max(100),
  cron: z.string().min(1, "cron 表达式不能为空"),
  targetType: z.enum(["endpoint"]).optional().nullable(),
  targetId: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
})

export async function GET() {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId
  const db = getDb()
  const list = await db.query.heartbeats.findMany({
    where: eq(heartbeats.userId, userId),
    orderBy: [desc(heartbeats.createdAt)],
  })
  return NextResponse.json(list)
}

export async function POST(request: NextRequest) {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId
  try {
    const parsed = createSchema.parse(await request.json())
    if (!isValidCron(parsed.cron)) {
      return NextResponse.json({ error: "cron 表达式非法（需 5 段：分 时 日 月 周）" }, { status: 400 })
    }
    const now = new Date()
    const next = cronNextAfter(parsed.cron, now)
    if (!next) {
      return NextResponse.json({ error: "cron 表达式无法计算下次触发时间" }, { status: 400 })
    }
    const db = getDb()
    if (!(await targetOwnedByUser(db, userId, parsed.targetId ?? null))) {
      return NextResponse.json({ error: "推送目标不存在" }, { status: 400 })
    }
    const row = {
      id: generateId(),
      userId,
      name: parsed.name,
      cron: parsed.cron.trim(),
      nextDueAt: next.toISOString(),
      targetType: parsed.targetType ?? null,
      targetId: parsed.targetId ?? null,
      isActive: parsed.isActive ?? true,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    }
    await db.insert(heartbeats).values(row)
    return NextResponse.json(row, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) return zodErrorResponse(error)
    console.error("[HEARTBEATS_POST]", error)
    return NextResponse.json({ error: "创建失败" }, { status: 500 })
  }
}
