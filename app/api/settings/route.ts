import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireUserId } from "@/lib/api-auth"
import { getDb } from "@/lib/db"
import { getRetentionDays, setRetentionDays } from "@/lib/push-history"

const updateSchema = z.object({
  pushHistoryRetentionDays: z.number().int().min(1, "保留天数至少 1 天").max(3650, "保留天数不能超过 3650 天"),
})

export async function GET() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  return NextResponse.json({ pushHistoryRetentionDays: await getRetentionDays(db) })
}

export async function POST(request: NextRequest) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  try {
    const parsed = updateSchema.parse(await request.json())
    const db = getDb()
    await setRetentionDays(db, parsed.pushHistoryRetentionDays)
    return NextResponse.json({ pushHistoryRetentionDays: parsed.pushHistoryRetentionDays })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[SETTINGS_POST]", error)
    return NextResponse.json({ error: "保存失败" }, { status: 500 })
  }
}
