import { getQqGatewayStatus, isQqConfigured } from "@/lib/qq/gateway"
import { requireChannelUser } from "@/lib/api-auth"
import { loadOwnedChannel } from "@/lib/db/queries"
import { getDb } from "@/lib/db"
import { errorText } from "@/lib/utils"
import { NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  try {
    const userId = await requireChannelUser()
    if (userId instanceof NextResponse) return userId

    const channelId = String(request.nextUrl.searchParams.get("channelId") || "").trim()
    if (!channelId) {
      return NextResponse.json({ ok: false, error: "channel_id_missing" }, { status: 400 })
    }

    const db = await getDb()
    const channel = await loadOwnedChannel(db, channelId, userId)
    if (channel instanceof NextResponse) return channel

    const appId = String(channel.botToken || "").trim()
    const appSecret = String(channel.secret || "").trim()
    if (!isQqConfigured(appId, appSecret)) {
      return NextResponse.json({
        ok: true,
        mode: "on-demand",
        configured: false,
        connected: false,
        ready: false,
        hasRecipient: false,
        recipient: null,
        bot: null,
        bindingWindow: { active: false, until: null, remainingMs: 0 },
        pendingSends: 0,
        retainedSends: [],
        lastError: null,
      })
    }

    const status = await getQqGatewayStatus(channelId, { appId, appSecret })
    return NextResponse.json({ ...status, configured: true })
  } catch (error) {
    console.error("[QQ_STATUS]", error)
    const message = errorText(error, "status_failed")
    return NextResponse.json({ ok: false, error: message }, { status: 502 })
  }
}
