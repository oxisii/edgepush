import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { channels } from "@/lib/db/schema/channels"
import { getCmccGatewayStatus, isCmccKeyConfigured } from "@/lib/cmcc/gateway"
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

    const apiKey = String(channel.secret || "").trim()
    if (!isCmccKeyConfigured(apiKey)) {
      return NextResponse.json({
        ok: true,
        mode: "on-demand",
        configured: false,
        connected: false,
        authenticated: false,
        hasRecipient: false,
        recipient: null,
        pendingSends: 0,
        retainedSends: [],
        lastError: null,
      })
    }

    const status = await getCmccGatewayStatus(channelId, apiKey)
    return NextResponse.json({ ...status, configured: true })
  } catch (error) {
    console.error("[CMCC_STATUS]", error)
    const message = error instanceof Error ? error.message : "status_failed"
    return NextResponse.json({ ok: false, error: message }, { status: 502 })
  }
}
