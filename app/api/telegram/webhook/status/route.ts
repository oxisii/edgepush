import { NextRequest, NextResponse } from "next/server"
import { requireChannelUser } from "@/lib/api-auth"
import { CHANNEL_TYPES } from "@/lib/channels"
import { getDb } from "@/lib/db"
import { loadOwnedChannel } from "@/lib/db/queries"
import { errorText } from "@/lib/utils"
import { getTelegramWebhookInfo } from "@/lib/telegram/api"
import { isValidSecretFormat, requestOrigin, telegramWebhookUrl } from "@/lib/telegram/webhook"

export async function GET(request: NextRequest) {
  const userId = await requireChannelUser()
  if (userId instanceof NextResponse) return userId

  const channelId = String(request.nextUrl.searchParams.get("channelId") || "").trim()
  if (!channelId) {
    return NextResponse.json({ ok: false, error: "channel_id_missing" }, { status: 400 })
  }

  const db = getDb()
  const channel = await loadOwnedChannel(db, channelId, userId, CHANNEL_TYPES.TELEGRAM)
  if (channel instanceof NextResponse) return channel

  const botToken = String(channel.botToken || "").trim()
  const expectedUrl = telegramWebhookUrl(requestOrigin(request), channelId)
  const secretSet = isValidSecretFormat(String(channel.secret || "").trim())
  if (!botToken) {
    return NextResponse.json({
      ok: true,
      configured: false,
      url: "",
      expectedUrl,
      secretSet,
      pendingUpdateCount: 0,
      lastErrorMessage: null,
      lastErrorDate: null,
    })
  }

  try {
    const info = await getTelegramWebhookInfo(botToken)
    return NextResponse.json({
      ok: true,
      configured: Boolean(info.url),
      url: info.url ?? "",
      expectedUrl,
      secretSet,
      pendingUpdateCount: info.pending_update_count ?? 0,
      lastErrorMessage: info.last_error_message ?? null,
      lastErrorDate: info.last_error_date ?? null,
    })
  } catch (error) {
    console.error("[TELEGRAM_WEBHOOK_STATUS]", error)
    return NextResponse.json(
      { ok: false, error: "status_failed", message: errorText(error, "获取 webhook 状态失败") },
      { status: 502 },
    )
  }
}
