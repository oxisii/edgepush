import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { requireUser } from "@/lib/api-auth"
import { channels } from "@/lib/db/schema/channels"
import { channelKeyBindings } from "@/lib/db/schema/channel-key-bindings"
import { mcpKeys } from "@/lib/db/schema/mcp-keys"

export async function GET() {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId
  const db = getDb()
  const userChannels = await db.query.channels.findMany({ where: eq(channels.userId, userId) })
  const channelById = new Map(userChannels.map((c) => [c.id, c]))
  const bindings = await db.query.channelKeyBindings.findMany()
  const keys = await db.query.mcpKeys.findMany()
  const keyById = new Map(keys.map((k) => [k.id, k]))
  const list = bindings
    .filter((b) => channelById.has(b.channelId))
    .map((b) => {
      const channel = channelById.get(b.channelId)!
      const key = keyById.get(b.mcpKeyId)
      return {
        id: b.id,
        channelId: b.channelId,
        channelName: channel.name,
        channelType: channel.type,
        senderId: b.senderId,
        mcpKeyId: b.mcpKeyId,
        mcpKeyName: key?.name ?? "（密钥已删除）",
        tier: key?.tier ?? null,
        keyEnabled: key?.enabled ?? false,
        createdAt: b.createdAt,
      }
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  return NextResponse.json(list)
}
