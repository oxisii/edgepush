import { NextRequest, NextResponse } from "next/server"
import { desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { integrations, INTEGRATION_PROVIDERS } from "@/lib/db/schema/integrations"
import { requireUserId } from "@/lib/api-auth"
import { generateId } from "@/lib/utils"
import { z } from "zod"

const createSchema = z.object({
  name: z.string().min(1, "名称不能为空").max(100),
  provider: z.enum(INTEGRATION_PROVIDERS),
  secret: z.string().min(8).optional(),
  targetType: z.enum(["endpoint", "group"]),
  targetId: z.string().min(1, "请选择推送目标"),
  rule: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
})

export async function GET() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  const list = await db.query.integrations.findMany({
    where: eq(integrations.userId, userId),
    orderBy: [desc(integrations.createdAt)],
  })
  return NextResponse.json(list)
}

export async function POST(request: NextRequest) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  try {
    const parsed = createSchema.parse(await request.json())
    const db = getDb()
    const now = new Date().toISOString()
    const row = {
      id: generateId(),
      userId,
      name: parsed.name,
      provider: parsed.provider,
      secret: parsed.secret ?? generateId() + generateId(),
      targetType: parsed.targetType,
      targetId: parsed.targetId,
      rule: parsed.rule ?? null,
      isActive: parsed.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    }
    await db.insert(integrations).values(row)
    return NextResponse.json(row, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[INTEGRATIONS_POST]", error)
    return NextResponse.json({ error: "创建失败" }, { status: 500 })
  }
}
