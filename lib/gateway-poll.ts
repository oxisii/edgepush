import { drizzle } from "drizzle-orm/d1"
import { eq } from "drizzle-orm"
import * as schema from "@/lib/db/schema"
import { channels } from "@/lib/db/schema/channels"
import { processInboundText } from "@/lib/commands/engine"
import { flushMutedStash, replyViaChannel } from "@/lib/commands/reply"

interface ShortConnectMessage {
  from?: string
  content?: string
}

interface ShortConnectResult {
  ok: boolean
  paused?: boolean
  failures?: number
  pausedUntil?: number
  lastError?: string | null
  messages?: ShortConnectMessage[]
}

type GatewayCall = (path: string, init?: RequestInit) => Promise<Response>

export async function pollShortConnectChannels(
  env: CloudflareEnv,
  options: {
    type: string
    logTag: string
    callOf: (channel: typeof channels.$inferSelect) => GatewayCall | null
  },
): Promise<void> {
  const db = drizzle(env.DB, { schema })
  const list = await db.query.channels.findMany({
    where: eq(channels.type, options.type),
  })

  for (const channel of list) {
    if (channel.status !== "active") continue
    const call = options.callOf(channel)
    if (!call) continue
    try {
      const res = await call("/short-connect", { method: "POST" })
      const data = (await res.json()) as ShortConnectResult
      if (!data.ok) {
        console.warn(
          `[${options.logTag}] short-connect failed channel=${channel.id} paused=${Boolean(data.paused)} failures=${data.failures ?? 0} error=${data.lastError ?? "unknown"}`,
        )
        continue
      }
      const messages = data.messages ?? []
      if (messages.length === 0) continue

      const recipientRes = await call("/api/recipient", undefined)
      const recipientData = (await recipientRes.json()) as { recipient?: { id?: string } | null }
      const boundRecipientId = recipientData.recipient?.id ?? String(channel.chatId || "").trim()

      for (const message of messages) {
        const text = String(message.content ?? "").trim()
        if (!text || !message.from) continue
        try {
          const outcome = await processInboundText({
            db,
            env,
            channel: { id: channel.id, name: channel.name, type: channel.type },
            userId: channel.userId,
            senderId: String(message.from),
            boundRecipientId,
            text,
            reply: (t) => replyViaChannel(env, channel, t),
          })
          if (outcome.handled && outcome.flushStash) {
            await flushMutedStash(db)
          }
        } catch (error) {
          console.warn(`[${options.logTag}] command failed channel=${channel.id}`, error)
        }
      }
    } catch (error) {
      console.warn(`[${options.logTag}] channel=${channel.id} failed`, error)
    }
  }
}
