import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { channels } from "@/lib/db/schema/channels"
import { connectCmccGateway, isCmccKeyConfigured } from "@/lib/cmcc/gateway"
import { and, eq } from "drizzle-orm"
import { NextResponse } from "next/server"

export async function POST(request: Request) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as { channelId?: string }
    const channelId = String(body.channelId || "").trim()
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
    const message = error instanceof Error ? error.message : "connect_failed"
    return NextResponse.json({ ok: false, error: "connect_failed", message }, { status: 502 })
  }
}
