import { asc, eq, inArray } from "drizzle-orm"
import { channelHoldQueue, channels } from "@/lib/db/schema/channels"
import { PUSH_SOURCE_TYPES, type PushSourceType } from "@/lib/db/schema/push-history"
import { sendToChannels, type PushDb } from "@/lib/push"
import { isInSilentPeriod, CHANNEL_EVENT_LABELS, type ChannelEventType } from "@/lib/channels/events"
import { getTimezone } from "@/lib/timezone"

export interface HeldMessage {
  eventType: string
  payload: string
  source: string | null
}

function parseSource(raw: string | null, fallbackUserId: string) {
  if (!raw) return { type: "endpoint" as PushSourceType, label: "", userId: fallbackUserId }
  try {
    const parsed = JSON.parse(raw) as { type?: string; label?: string; userId?: string }
    const type = (PUSH_SOURCE_TYPES as readonly string[]).includes(parsed.type ?? "")
      ? (parsed.type as PushSourceType)
      : "endpoint"
    return { type, label: parsed.label ?? "", userId: parsed.userId ?? fallbackUserId }
  } catch {
    return { type: "endpoint" as PushSourceType, label: "", userId: fallbackUserId }
  }
}

function payloadTitle(payload: string): { title: string; url: string | null } {
  try {
    const parsed = JSON.parse(payload) as Record<string, any>
    const title =
      (typeof parsed.title === "string" && parsed.title.trim() !== "" && parsed.title) ||
      (typeof parsed.text === "string" && parsed.text.trim() !== "" && parsed.text) ||
      (typeof parsed.body === "string" && parsed.body.split("\n")[0]) ||
      "（无标题）"
    const url = typeof parsed.url === "string" ? parsed.url : null
    const firstLine = String(title).split("\n")[0]
    return { title: firstLine.replace(/^【[^】]*】/, ""), url }
  } catch {
    return { title: "（无标题）", url: null }
  }
}

export function composeHoldMessage(rows: HeldMessage[], now: Date): Record<string, any> | null {
  if (rows.length === 0) return null
  const lines = rows.map((row) => {
    const label = CHANNEL_EVENT_LABELS[row.eventType as ChannelEventType] ?? row.eventType
    const { title, url } = payloadTitle(row.payload)
    return `· 【${label}】${title}` + (url ? `\n  ${url}` : "")
  })
  const title = `【补发】静默期间 ${rows.length} 条暂存消息`
  const body = lines.join("\n")
  return {
    event: "hold_flush",
    type: "hold_flush",
    title,
    body,
    text: body,
    count: rows.length,
    time: now.toISOString(),
  }
}

export async function flushChannelHolds(db: PushDb, now = new Date()): Promise<{
  flushedChannels: number
  flushedMessages: number
}> {
  const rows = await db.query.channelHoldQueue.findMany({
    orderBy: [asc(channelHoldQueue.createdAt)],
  })
  if (rows.length === 0) return { flushedChannels: 0, flushedMessages: 0 }

  const channelIds = [...new Set(rows.map((r) => r.channelId))]
  const channelRows = await db.query.channels.findMany({
    where: inArray(channels.id, channelIds),
  })
  const channelById = new Map(channelRows.map((c) => [c.id, c]))
  const timeZone = await getTimezone(db)

  let flushedChannels = 0
  let flushedMessages = 0
  for (const [channelId, channel] of channelById) {
    if (isInSilentPeriod(timeZone, now, channel)) continue
    const held = rows.filter((r) => r.channelId === channelId)
    const first = held[0]
    const source = parseSource(first.source, channel.userId)
    const message = composeHoldMessage(held, now)
    if (!message) continue
    const result = await sendToChannels(
      db,
      [channel],
      message,
      {
        type: source.type,
        label: `静默补发·${source.label || channel.name}`,
        userId: source.userId,
      },
      { event: first.eventType as ChannelEventType },
    )
    if (result.successCount > 0) {
      await db.delete(channelHoldQueue).where(eq(channelHoldQueue.channelId, channelId))
      flushedChannels += 1
      flushedMessages += held.length
    } else {
      console.warn(`[hold-queue] flush failed for ${channel.name}`, result.message)
    }
  }
  return { flushedChannels, flushedMessages }
}
