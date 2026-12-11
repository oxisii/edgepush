import { NextResponse } from "next/server"
import { getCloudflareContext } from "@opennextjs/cloudflare"
import { requireUserId } from "@/lib/api-auth"
import { readRsshubConfig } from "@/lib/following/rsshub-config"
import { testRsshubInstance } from "@/lib/following/rsshub"

/**
 * 测试 RSSHub 实例连接：用部署注入的配置（仓库机密 RSSHUB_BASE_URL /
 * RSSHUB_ACCESS_KEY）GET <base>/healthz。不接受也不返回密钥与带密钥的完整地址。
 */
export async function POST() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  try {
    const config = readRsshubConfig(getCloudflareContext().env)
    if (!config) {
      return NextResponse.json({
        ok: false,
        status: null,
        message: "未配置 RSSHub 实例：请在 GitHub 仓库机密里添加 RSSHUB_BASE_URL 并重新部署",
      })
    }
    const result = await testRsshubInstance(config.baseUrl, config.accessKey)
    return NextResponse.json(result)
  } catch (error) {
    console.error("[RSSHUB_TEST] error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ ok: false, status: null, message: "测试失败" }, { status: 500 })
  }
}
