import { drizzle } from "drizzle-orm/d1"
import { eq } from "drizzle-orm"
import * as schema from "@/lib/db/schema"
import { channels } from "@/lib/db/schema/channels"
import { CHANNEL_TYPES } from "@/lib/channels"
import { fetchQqGateway } from "@/lib/qq/gateway"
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

export async function pollQqChannels(env: CloudflareEnv) {
  const db = drizzle(env.DB, { schema })
  const list = await db.query.channels.findMany({
    where: eq(channels.type, CHANNEL_TYPES.QQ),
  })

  for (const channel of list) {
    if (channel.status !== "active") continue
    const credentials = {
      appId: String(channel.botToken || "").trim(),
      appSecret: String(channel.secret || "").trim(),
    }
    if (!credentials.appId || !credentials.appSecret) continue
    try {
      const res = await fetchQqGateway(channel.id, credentials, "/short-connect", { method: "POST" }, env)
      const data = (await res.json()) as ShortConnectResult
      if (!data.ok) {
        console.warn(
          `[qq_poll] short-connect failed channel=${channel.id} paused=${Boolean(data.paused)} failures=${data.failures ?? 0} error=${data.lastError ?? "unknown"}`,
        )
        continue
      }
      const messages = data.messages ?? []
      if (messages.length === 0) continue

      const recipientRes = await fetchQqGateway(channel.id, credentials, "/api/recipient", undefined, env)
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
            await flushMutedStash(db, env)
          }
        } catch (error) {
          console.warn(`[qq_poll] command failed channel=${channel.id}`, error)
        }
      }
    } catch (error) {
      console.warn(`[qq_poll] channel=${channel.id} failed`, error)
    }
  }
}
