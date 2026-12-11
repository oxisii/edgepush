import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { listEndpointsForUser } from "@/lib/db/queries"
import { channels } from "@/lib/db/schema/channels"
import { eq } from "drizzle-orm"
import { Channel } from "@/lib/channels"
import { EndpointTable } from "@/components/endpoint-table"
import { PageHeader } from "@/components/shell/page-header"

export const dynamic = "force-dynamic"

async function getChannels(userId: string) {
  const db = await getDb()
  return db.query.channels.findMany({
    where: eq(channels.userId, userId),
    orderBy: (channels, { desc }) => [desc(channels.createdAt)],
  })
}

export default async function EndpointsPage() {
  const session = await auth()

  const db = await getDb()
  const [endpointList, channelList] = await Promise.all([
    listEndpointsForUser(db, session!.user!.id!),
    getChannels(session!.user!.id!),
  ])

  return (
    <div>
      <PageHeader title="推送接口" />
      <EndpointTable
        initialEndpoints={endpointList}
        channels={channelList as Channel[]}
      />
    </div>
  )
}
