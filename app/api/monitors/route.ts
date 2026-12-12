import { NextRequest, NextResponse } from "next/server"
import { desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { monitors, MONITOR_TYPES, type MonitorType } from "@/lib/db/schema/monitors"
import { requireUser, zodErrorResponse } from "@/lib/api-auth"
import { targetOwnedByUser } from "@/lib/target-ownership"
import { generateId } from "@/lib/utils"
import { z } from "zod"

const INTERVALS = [1, 5, 15, 30, 60] as const

const createSchema = z.object({
  name: z.string().min(1, "名称不能为空").max(100),
  type: z.enum(MONITOR_TYPES),
  config: z.record(z.any()).default({}),
  intervalMinutes: z.number().int().refine((n) => (INTERVALS as readonly number[]).includes(n), "间隔仅支持 1/5/15/30/60 分钟").default(5),
  targetType: z.enum(["endpoint"]).optional().nullable(),
  targetId: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
  isPublic: z.boolean().optional(),
})

export async function GET() {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId
  const db = getDb()
  const list = await db.query.monitors.findMany({
    where: eq(monitors.userId, userId),
    orderBy: [desc(monitors.createdAt)],
  })
  return NextResponse.json(list)
}

export async function POST(request: NextRequest) {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId
  try {
    const json = await request.json()
    const parsed = createSchema.parse(json)
    const db = getDb()
    if (!(await targetOwnedByUser(db, userId, parsed.targetId ?? null))) {
      return NextResponse.json({ error: "推送目标不存在" }, { status: 400 })
    }
    const now = new Date().toISOString()
    const row = {
      id: generateId(),
      userId,
      name: parsed.name,
      type: parsed.type as MonitorType,
      config: JSON.stringify(parsed.config ?? {}),
      intervalMinutes: parsed.intervalMinutes,
      targetType: parsed.targetType ?? null,
      targetId: parsed.targetId ?? null,
      isActive: parsed.isActive ?? true,
      isPublic: parsed.isPublic ?? false,
      createdAt: now,
      updatedAt: now,
    }
    await db.insert(monitors).values(row)
    return NextResponse.json(row, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) return zodErrorResponse(error)
    console.error("[MONITORS_POST]", error)
    return NextResponse.json({ error: "创建失败" }, { status: 500 })
  }
}
