import { getDb } from "@/lib/db"
import { CHANNEL_TYPES } from "@/lib/channels"
import { requireChannelUser } from "@/lib/api-auth"
import { loadOwnedChannel } from "@/lib/db/queries"
import { errorText } from "@/lib/utils"
import { eq } from "drizzle-orm"
import { channels } from "@/lib/db/schema/channels"
import { NextResponse } from "next/server"
import { stringifyWeixinConfig } from "@/lib/weixin/config"
import { refreshWeixinChannelContext } from "@/lib/weixin/poll"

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

    const { extra, hasContext } = await refreshWeixinChannelContext(channel)
    const config = stringifyWeixinConfig(extra)
    await db.update(channels)
      .set({ config })
      .where(eq(channels.id, channel.id))

    return NextResponse.json({
      ok: true,
      hasContext,
      config,
    })
  } catch (error) {
    console.error("[WEIXIN_POLL]", error)
    const code = errorText(error, "weixin_updates_failed")
    return NextResponse.json({ ok: false, error: code }, { status: 502 })
  }
}
