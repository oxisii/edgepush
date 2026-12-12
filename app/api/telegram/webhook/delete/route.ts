import { NextResponse } from "next/server"
import { requireUser } from "@/lib/api-auth"
import { loadRequestChannel } from "@/lib/db/queries"
import { CHANNEL_TYPES } from "@/lib/channels"
import { errorText } from "@/lib/utils"
import { deleteTelegramWebhook, getTelegramWebhookInfo } from "@/lib/telegram/api"

export async function POST(request: Request) {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId

  const channel = await loadRequestChannel(request, userId, { fromBody: true, type: CHANNEL_TYPES.TELEGRAM })
  if (channel instanceof NextResponse) return channel

  const botToken = String(channel.botToken || "").trim()
  if (!botToken) {
    return NextResponse.json(
      { ok: false, error: "telegram_bot_token_missing", message: "尚未填写 Bot Token" },
      { status: 409 },
    )
  }

  try {
    await deleteTelegramWebhook(botToken)
    const info = await getTelegramWebhookInfo(botToken).catch(() => null)
    return NextResponse.json({ ok: true, info })
  } catch (error) {
    console.error("[TELEGRAM_WEBHOOK_DELETE]", error)
    return NextResponse.json(
      {
        ok: false,
        error: "delete_webhook_failed",
        message: errorText(error, "删除 webhook 失败"),
      },
      { status: 502 },
    )
  }
}
