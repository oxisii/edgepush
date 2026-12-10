import { NextRequest, NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { rsshubSettings } from "@/lib/db/schema/rsshub-settings"
import { requireUserId } from "@/lib/api-auth"
import { normalizeRsshubBaseUrl, testRsshubInstance } from "@/lib/following/rsshub"
import { z } from "zod"

/**
 * 测试 RSSHub 实例连接（GET <base>/healthz，带密钥）。
 * 可传临时 baseUrl/accessKey（不落库），否则用已保存的设置；返回信息不含密钥。
 */
const testSchema = z.object({
  baseUrl: z.string().optional(),
  accessKey: z.string().nullish(),
})

export async function POST(request: NextRequest) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  try {
    const parsed = testSchema.parse(await request.json().catch(() => ({})))
    const db = getDb()
    const saved = await db.query.rsshubSettings.findFirst({
      where: eq(rsshubSettings.userId, userId),
    })

    let baseUrl: string
    if (parsed.baseUrl !== undefined) {
      try {
        baseUrl = normalizeRsshubBaseUrl(parsed.baseUrl)
      } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "实例地址无效" }, { status: 400 })
      }
    } else {
      if (!saved) return NextResponse.json({ error: "请先保存 RSSHub 实例地址" }, { status: 400 })
      baseUrl = saved.baseUrl
    }
    const accessKey =
      parsed.accessKey !== undefined ? (parsed.accessKey === "" ? null : parsed.accessKey) : saved?.accessKey ?? null

    const result = await testRsshubInstance(baseUrl, accessKey)
    return NextResponse.json(result)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[RSSHUB_TEST]", error)
    return NextResponse.json({ ok: false, status: null, message: "测试失败" }, { status: 500 })
  }
}
