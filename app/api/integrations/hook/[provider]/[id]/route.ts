import { NextRequest, NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import { INTEGRATION_PROVIDERS, type IntegrationProvider } from "@/lib/db/schema/integrations"
import { handleIntegrationWebhook } from "@/lib/integrations/dispatch"

/** 第三方平台 webhook 接收端点（签名/token 校验在 dispatch 内完成） */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string; id: string }> },
) {
  const { provider, id } = await params
  if (!INTEGRATION_PROVIDERS.includes(provider as IntegrationProvider)) {
    return NextResponse.json({ error: "未知的集成平台" }, { status: 404 })
  }
  const db = getDb()
  const result = await handleIntegrationWebhook(db, provider as IntegrationProvider, id, request)
  return NextResponse.json(result.body, { status: result.status })
}
