import { connectCmccGateway, isCmccKeyConfigured } from "@/lib/cmcc/gateway"
import { requireChannelUser } from "@/lib/api-auth"
import { loadRequestChannel } from "@/lib/db/queries"
import { errorText } from "@/lib/utils"
import { NextResponse } from "next/server"

export async function POST(request: Request) {
  try {
    const userId = await requireChannelUser()
    if (userId instanceof NextResponse) return userId

    const channel = await loadRequestChannel(request, userId, { fromBody: true })
    if (channel instanceof NextResponse) return channel

    const apiKey = String(channel.secret || "").trim()
    if (!isCmccKeyConfigured(apiKey)) {
      return NextResponse.json(
        {
          ok: false,
          error: "cmcc_key_missing",
          message: "尚未填写本通道的 CMCC_API_KEY，请在通道表单中填写并保存",
        },
        { status: 409 },
      )
    }

    const result = await connectCmccGateway(channel.id, apiKey)
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: "connect_failed", message: result.message || "CMCC 连接失败" },
        { status: 502 },
      )
    }

    return NextResponse.json({ ok: true, connected: result.connected, authenticated: result.authenticated })
  } catch (error) {
    console.error("[CMCC_CONNECT]", error)
    const message = errorText(error, "connect_failed")
    return NextResponse.json({ ok: false, error: "connect_failed", message }, { status: 502 })
  }
}
