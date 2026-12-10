import { NextRequest, NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { rsshubSettings } from "@/lib/db/schema/rsshub-settings"
import { requireUserId } from "@/lib/api-auth"
import { normalizeRsshubBaseUrl } from "@/lib/following/rsshub"
import { z } from "zod"

/**
 * RSSHub 实例设置。任何接口都只返回「是否已配置」，绝不返回密钥原文。
 */

function publicShape(row: typeof rsshubSettings.$inferSelect | undefined) {
  return {
    configured: !!row,
    baseUrl: row?.baseUrl ?? null,
    hasAccessKey: !!row?.accessKey,
  }
}

export async function GET() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  const row = await db.query.rsshubSettings.findFirst({
    where: eq(rsshubSettings.userId, userId),
  })
  return NextResponse.json(publicShape(row))
}

const putSchema = z.object({
  baseUrl: z.string().min(1, "请填写实例地址"),
  /** 传空字符串或 null 表示清除密钥；不传表示保留已有密钥 */
  accessKey: z.string().nullish(),
})

export async function PUT(request: NextRequest) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  try {
    const parsed = putSchema.parse(await request.json())
    let baseUrl: string
    try {
      baseUrl = normalizeRsshubBaseUrl(parsed.baseUrl)
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "实例地址无效" }, { status: 400 })
    }
    const db = getDb()
    const existing = await db.query.rsshubSettings.findFirst({
      where: eq(rsshubSettings.userId, userId),
    })
    const accessKey =
      parsed.accessKey === undefined
        ? existing?.accessKey ?? null
        : parsed.accessKey === "" || parsed.accessKey === null
          ? null
          : parsed.accessKey
    const now = new Date().toISOString()
    await db
      .insert(rsshubSettings)
      .values({ userId, baseUrl, accessKey, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: rsshubSettings.userId,
        set: { baseUrl, accessKey, updatedAt: now },
      })
    const row = await db.query.rsshubSettings.findFirst({
      where: eq(rsshubSettings.userId, userId),
    })
    return NextResponse.json(publicShape(row))
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[RSSHUB_SETTINGS_PUT]", error)
    return NextResponse.json({ error: "保存失败" }, { status: 500 })
  }
}

export async function DELETE() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  await db.delete(rsshubSettings).where(eq(rsshubSettings.userId, userId))
  return NextResponse.json(publicShape(undefined))
}
