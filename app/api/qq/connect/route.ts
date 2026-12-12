import { connectQqGateway, isQqConfigured } from "@/lib/qq/gateway"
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

    const appId = String(channel.botToken || "").trim()
    const appSecret = String(channel.secret || "").trim()
    if (!isQqConfigured(appId, appSecret)) {
      return NextResponse.json(
        {
          ok: false,
          error: "qq_credentials_missing",
          message: "尚未填写本通道的 QQ 机器人 AppID/AppSecret，请在通道表单中填写并保存",
        },
        { status: 409 },
      )
    }

    const result = await connectQqGateway(channelId, { appId, appSecret })
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: "connect_failed", message: result.message || "QQ 网关连接失败" },
        { status: 502 },
      )
    }

    return NextResponse.json({ ok: true, connected: result.connected, ready: result.ready, bindingWindow: result.bindingWindow })
  } catch (error) {
    console.error("[QQ_CONNECT]", error)
    const message = errorText(error, "connect_failed")
    return NextResponse.json({ ok: false, error: "connect_failed", message }, { status: 502 })
  }
}
