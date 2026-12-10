import { auth } from "@/lib/auth"
import { connectCmccGateway, isCmccKeyConfigured } from "@/lib/cmcc/gateway"
import { NextResponse } from "next/server"

export async function POST() {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
    }

    if (!isCmccKeyConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          error: "cmcc_key_missing",
          message: "尚未配置全局 CMCC_API_KEY。请先在 Worker Secret 中设置 CMCC_API_KEY（wrangler secret put CMCC_API_KEY）",
        },
        { status: 409 },
      )
    }

    const result = await connectCmccGateway()
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: "connect_failed", message: result.message || "CMCC 连接失败" },
        { status: 502 },
      )
    }

    return NextResponse.json({ ok: true, connected: result.connected, authenticated: result.authenticated })
  } catch (error) {
    console.error("[CMCC_CONNECT]", error)
    const message = error instanceof Error ? error.message : "connect_failed"
    return NextResponse.json({ ok: false, error: "connect_failed", message }, { status: 502 })
  }
}
