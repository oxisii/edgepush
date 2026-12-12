import { eq } from "drizzle-orm"
import { NextResponse } from "next/server"
import { requireUser } from "@/lib/api-auth"
import { loadRequestChannel } from "@/lib/db/queries"
import { CHANNEL_TYPES } from "@/lib/channels"
import { getDb } from "@/lib/db"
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

  const channel = await loadRequestChannel(request, userId, { fromBody: true, type: CHANNEL_TYPES.TELEGRAM })
  if (channel instanceof NextResponse) return channel

  const db = getDb()
  const channelId = channel.id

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
