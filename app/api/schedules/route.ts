import { NextRequest, NextResponse } from "next/server"
import { desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { scheduledPushes, SCHEDULE_REPEATS } from "@/lib/db/schema/schedules"
import { requireUserId } from "@/lib/api-auth"
import { generateId } from "@/lib/utils"
import { z } from "zod"

const createSchema = z.object({
  targetType: z.enum(["endpoint", "group"]),
  targetId: z.string().min(1, "请选择推送目标"),
  title: z.string().max(200).default(""),
  content: z.string().default(""),
  fireAt: z.string().min(1, "请填写触发时间"),
  repeat: z.enum(SCHEDULE_REPEATS).default("none"),
})

export async function GET() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  const list = await db.query.scheduledPushes.findMany({
    where: eq(scheduledPushes.userId, userId),
    orderBy: [desc(scheduledPushes.createdAt)],
  })
  return NextResponse.json(list)
}

export async function POST(request: NextRequest) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  try {
    const parsed = createSchema.parse(await request.json())
    const fireAt = new Date(parsed.fireAt)
    if (Number.isNaN(fireAt.getTime())) {
      return NextResponse.json({ error: "触发时间格式非法" }, { status: 400 })
    }
    const db = getDb()
    const row = {
      id: generateId(),
      userId,
      targetType: parsed.targetType,
      targetId: parsed.targetId,
      title: parsed.title,
      content: parsed.content,
      fireAt: fireAt.toISOString(),
      repeat: parsed.repeat,
      status: "pending" as const,
      createdAt: new Date().toISOString(),
    }
    await db.insert(scheduledPushes).values(row)
    return NextResponse.json(row, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[SCHEDULES_POST]", error)
    return NextResponse.json({ error: "创建失败" }, { status: 500 })
  }
}
