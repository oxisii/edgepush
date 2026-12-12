import { and, eq, inArray } from "drizzle-orm"
import { endpoints } from "@/lib/db/schema/endpoints"
import { channels } from "@/lib/db/schema/channels"
import type { PushDb } from "@/lib/push"

export async function targetOwnedByUser(
  db: PushDb,
  userId: string,
  targetId: string | null | undefined,
): Promise<boolean> {
  if (!targetId) return true
  const endpoint = await db.query.endpoints.findFirst({
    where: and(eq(endpoints.id, targetId), eq(endpoints.userId, userId)),
  })
  return Boolean(endpoint)
}

export async function allChannelsOwnedByUser(
  db: PushDb,
  userId: string,
  channelIds: string[],
): Promise<boolean> {
  const unique = [...new Set(channelIds.filter(Boolean))]
  if (unique.length === 0) return true
  const rows = await db.query.channels.findMany({
    where: and(eq(channels.userId, userId), inArray(channels.id, unique)),
  })
  return rows.length === unique.length
}
