import { auth } from "@/lib/auth"
import { ChannelTable } from "@/components/channel-table"
import { getDb } from "@/lib/db"
import { channels } from "@/lib/db/schema/channels"
import { eq } from "drizzle-orm"
import type { Channel } from "@/lib/channels"
import { PageHeader } from "@/components/shell/page-header"

export const dynamic = "force-dynamic"

async function getChannels(userId: string) {
  const db = await getDb()
  return db.query.channels.findMany({
    where: eq(channels.userId, userId),
    orderBy: (channels, { desc }) => [desc(channels.createdAt)],
  })
}

export default async function ChannelsPage() {
  const session = await auth()

  const channelList = await getChannels(session!.user!.id!)

  return (
    <div>
      <PageHeader title="通知渠道" />
      <ChannelTable channels={channelList as Channel[]} />
    </div>
  )
}
