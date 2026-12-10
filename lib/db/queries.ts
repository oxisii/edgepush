import { eq, inArray } from "drizzle-orm"
import type { PushDb } from "@/lib/push"
import { endpoints, endpointChannels, EndpointWithChannels } from "@/lib/db/schema/endpoints"
import { channels } from "@/lib/db/schema/channels"

export async function listEndpointsForUser(
  db: PushDb,
  userId: string,
): Promise<EndpointWithChannels[]> {
  const endpointList = await db.query.endpoints.findMany({
    where: eq(endpoints.userId, userId),
    orderBy: (endpoints, { desc }) => [desc(endpoints.createdAt)],
  })
  if (endpointList.length === 0) return []

  const relations = await db.query.endpointChannels.findMany({
    where: inArray(endpointChannels.endpointId, endpointList.map((e) => e.id)),
    with: { channel: true },
  })
  const channelList = await db.query.channels.findMany({
    where: eq(channels.userId, userId),
  })
  const channelById = new Map(channelList.map((c) => [c.id, c]))

  return endpointList.map((endpoint) => {
    const rels = relations.filter(
      (r) => r.endpointId === endpoint.id && r.channel,
    )
    let channelSummaries = rels.map((r) => ({
      id: r.channel!.id,
      name: r.channel!.name,
      type: r.channel!.type,
    }))
    if (channelSummaries.length === 0) {
      const fallback = channelById.get(endpoint.channelId)
      channelSummaries = fallback
        ? [{ id: fallback.id, name: fallback.name, type: fallback.type }]
        : []
    }
    return { ...endpoint, channels: channelSummaries }
  })
}
