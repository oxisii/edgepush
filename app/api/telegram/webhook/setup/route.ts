import { eq } from "drizzle-orm"
import { NextResponse } from "next/server"
import { requireUser } from "@/lib/api-auth"
import { CHANNEL_TYPES } from "@/lib/channels"
import { getDb } from "@/lib/db"
import { loadOwnedChannel } from "@/lib/db/queries"
import { channels } from "@/lib/db/schema/channels"
import { errorText } from "@/lib/utils"
import { NO_STORE_HEADERS } from "@/lib/no-store"
import {
  enableTelegramWebhook,
  generateWebhookSecret,
  isValidSecretFormat,
  requestOrigin,
} from "@/lib/telegram/webhook"

export async function POST(request: Request) {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId

  const body = (await request.json().catch(() => ({}))) as { channelId?: string }
  const channelId = String(body.channelId || "").trim()
  if (!channelId) {
    return NextResponse.json({ ok: false, error: "channel_id_missing" }, { status: 400 })
  }

  const db = getDb()
  const channel = await loadOwnedChannel(db, channelId, userId, CHANNEL_TYPES.TELEGRAM)
  if (channel instanceof NextResponse) return channel

  const botToken = String(channel.botToken || "").trim()
  if (!botToken) {
    return NextResponse.json(
      {
        ok: false,
        error: "telegram_bot_token_missing",
        message: "尚未填写 Bot Token，请在通道表单填写并保存后再设置",
      },
      { status: 409 },
    )
  }

  const saved = String(channel.secret || "").trim()
  const secret = isValidSecretFormat(saved) ? saved : generateWebhookSecret()

  try {
    const result = await enableTelegramWebhook({
      botToken,
      origin: requestOrigin(request),
      channelId,
      secret,
    })
    if (secret !== saved) {
      await db.update(channels).set({ secret }).where(eq(channels.id, channelId))
    }
    return NextResponse.json(
      {
        ok: true,
        url: result.url,
        commands: result.commands,
        commandsOk: result.commandsOk,
        commandsError: result.commandsError,
        info: result.info,
      },
      { headers: { ...NO_STORE_HEADERS } },
    )
  } catch (error) {
    console.error("[TELEGRAM_WEBHOOK_SETUP]", error)
    return NextResponse.json(
      {
        ok: false,
        error: "set_webhook_failed",
        message: errorText(error, "设置 webhook 失败"),
      },
      { status: 502 },
    )
  }
}
