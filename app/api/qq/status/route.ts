import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { channels } from "@/lib/db/schema/channels"
import { getQqGatewayStatus, isQqConfigured } from "@/lib/qq/gateway"
import { and, eq } from "drizzle-orm"
import { NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
    }

    const channelId = String(request.nextUrl.searchParams.get("channelId") || "").trim()
    if (!channelId) {
      return NextResponse.json({ ok: false, error: "channel_id_missing" }, { status: 400 })
    }

    const db = await getDb()
    const channel = await db.query.channels.findFirst({
      where: and(eq(channels.id, channelId), eq(channels.userId, session.user.id)),
    })
    if (!channel) {
      return NextResponse.json({ ok: false, error: "channel_not_found" }, { status: 404 })
    }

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
    const message = error instanceof Error ? error.message : "status_failed"
    return NextResponse.json({ ok: false, error: message }, { status: 502 })
  }
}
