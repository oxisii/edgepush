import { getDb } from "@/lib/db"
import { CHANNEL_TYPES } from "@/lib/channels"
import { requireChannelUser } from "@/lib/api-auth"
import { loadOwnedChannel } from "@/lib/db/queries"
import { errorText } from "@/lib/utils"
import { NextResponse } from "next/server"
import { weixinAccountFromChannel } from "@/lib/weixin/config"
import { sendText, WeixinSendError } from "@/lib/weixin/ilink"
import { getWeixinRuntimeEnv } from "@/lib/weixin/transport"
import { clearWeixinChannelContext, syncWeixinChannelRecord } from "@/lib/weixin/poll"

const TEST_MESSAGE_TEXT = "你好！这里是 OnPush 个人微信通知。"

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ channelId: string }> },
) {
  try {
    const userId = await requireChannelUser()
    if (userId instanceof NextResponse) return userId

    const { channelId } = await params
    const db = getDb()
    const channel = await loadOwnedChannel(db, channelId, userId, CHANNEL_TYPES.WEIXIN)
    if (channel instanceof NextResponse) return channel

    let config = channel.config
    try {
      const synced = await syncWeixinChannelRecord(db, channel)
      config = synced.config
    } catch (error) {
      console.warn("[WEIXIN_TEST] pre-send poll failed", error)
    }

    const account = weixinAccountFromChannel({ ...channel, config })
    try {
      const result = await sendText(account, TEST_MESSAGE_TEXT, getWeixinRuntimeEnv())
      return NextResponse.json({ ok: true, messageId: result.messageId })
    } catch (error) {
      if (
        (error instanceof WeixinSendError && error.upstreamRet === -2) ||
        (error instanceof Error && error.message === "weixin_context_missing")
      ) {
        await clearWeixinChannelContext(db, { ...channel, config })
        return NextResponse.json({ ok: false, error: "weixin_context_missing" }, { status: 409 })
      }
      throw error
    }
  } catch (error) {
    console.error("[WEIXIN_TEST]", error)
    const code = errorText(error, "weixin_send_failed")
    const status = code === "weixin_context_missing" ? 409 : 502
    return NextResponse.json({ ok: false, error: code }, { status })
  }
}
