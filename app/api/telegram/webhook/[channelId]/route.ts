import { getCloudflareContext } from "@opennextjs/cloudflare"
import { and, eq } from "drizzle-orm"
import { NextResponse } from "next/server"
import { CHANNEL_TYPES } from "@/lib/channels"
import { getDb } from "@/lib/db"
import { channels } from "@/lib/db/schema/channels"
import { handleTelegramUpdate, type TelegramUpdate } from "@/lib/telegram/inbound"
import { authorizeTelegramUpdate, TELEGRAM_SECRET_HEADER } from "@/lib/telegram/webhook"

export async function POST(
  request: Request,
  { params }: { params: Promise<{ channelId: string }> },
) {
  const { channelId } = await params
  const db = getDb()
  const channel = await db.query.channels.findFirst({
    where: and(eq(channels.id, channelId), eq(channels.type, CHANNEL_TYPES.TELEGRAM)),
  })
  if (!channel) {
    return NextResponse.json({ ok: false, error: "channel_not_found" }, { status: 404 })
  }
  if (!authorizeTelegramUpdate(channel, request.headers.get(TELEGRAM_SECRET_HEADER))) {
    return NextResponse.json({ ok: false, error: "invalid_secret" }, { status: 401 })
  }
  if (channel.status !== "active") {
    return NextResponse.json({ ok: true, skipped: "inactive" })
  }

  const update = (await request.json().catch(() => null)) as TelegramUpdate | null
  if (!update) {
    return NextResponse.json({ ok: true, skipped: "invalid_update" })
  }

  try {
    const env = getCloudflareContext().env as CloudflareEnv
    const outcome = await handleTelegramUpdate(db, env, channel, update)
    return NextResponse.json({
      ok: true,
      handled: Boolean(outcome?.handled),
      command: outcome?.handled ? outcome.command : null,
    })
  } catch (error) {
    console.error("[TELEGRAM_WEBHOOK]", error)
    return NextResponse.json({ ok: true, handled: false })
  }
}
