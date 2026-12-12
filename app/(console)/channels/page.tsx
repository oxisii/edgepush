import { getValidSession } from "@/lib/auth-guard"
import { redirect } from "next/navigation"
import { ChannelTable } from "@/components/channel-table"
import { getDb } from "@/lib/db"
import { channels } from "@/lib/db/schema/channels"
import { eq } from "drizzle-orm"
import type { Channel } from "@/lib/channels"
import { PageHeader } from "@/components/shell/page-header"
import { buildChannelStatus, type ChannelStatus } from "@/lib/channel-status"
import { getChannelMutes, getLastInboundMap, lastInboundAtOf } from "@/lib/commands/store"
import { getTimezone } from "@/lib/timezone"

export const dynamic = "force-dynamic"

async function getChannels(userId: string) {
  const db = await getDb()
  return db.query.channels.findMany({
    where: eq(channels.userId, userId),
    orderBy: (channels, { desc }) => [desc(channels.createdAt)],
  })
}

export default async function ChannelsPage() {
  const session = await getValidSession()
  if (!session?.user?.id) redirect("/login")
  const db = await getDb()

  const [channelList, timezone, mutes, inbound] = await Promise.all([
    getChannels(session.user.id),
    getTimezone(db),
    getChannelMutes(db),
    getLastInboundMap(db),
  ])

  const now = new Date()
  const statuses: Record<string, ChannelStatus> = {}
  for (const channel of channelList) {
    const mutedUntil = Date.parse(mutes[channel.id] ?? "")
    statuses[channel.id] = buildChannelStatus(
      {
        type: channel.type,
        botToken: channel.botToken,
        secret: channel.secret,
        webhook: channel.webhook,
        chatId: channel.chatId,
        config: channel.config,
        silentEnabled: channel.silentEnabled,
        silentStart: channel.silentStart,
        silentEnd: channel.silentEnd,
        commandMutedUntil: Number.isFinite(mutedUntil) ? mutedUntil : null,
      },
      { timezone, now, lastInboundAt: lastInboundAtOf(inbound, channel.id) },
    )
  }

  return (
    <div>
      <PageHeader title="通知渠道" />
      <ChannelTable channels={channelList as Channel[]} statuses={statuses} />
    </div>
  )
}
