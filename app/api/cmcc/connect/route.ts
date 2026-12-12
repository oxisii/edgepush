import { connectCmccGateway, isCmccKeyConfigured } from "@/lib/cmcc/gateway"
import { requireChannelUser } from "@/lib/api-auth"
import { loadOwnedChannel } from "@/lib/db/queries"
import { getDb } from "@/lib/db"
import { errorText } from "@/lib/utils"
import { NextResponse } from "next/server"

export async function POST(request: Request) {
  try {
    const userId = await requireChannelUser()
    if (userId instanceof NextResponse) return userId

    const body = (await request.json().catch(() => ({}))) as { channelId?: string }
    const channelId = String(body.channelId || "").trim()
    if (!channelId) {
      return NextResponse.json({ ok: false, error: "channel_id_missing" }, { status: 400 })
    }

    const db = await getDb()
    const channel = await loadOwnedChannel(db, channelId, userId)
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

    const result = await connectCmccGateway(channelId, apiKey)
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
