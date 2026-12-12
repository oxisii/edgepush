import { drizzle } from "drizzle-orm/d1"
import { eq } from "drizzle-orm"
import * as schema from "@/lib/db/schema"
import { channels } from "@/lib/db/schema/channels"
import { CHANNEL_TYPES } from "@/lib/channels"
import { fetchCmccGateway } from "@/lib/cmcc/gateway"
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

/** cron 短连：逐个 CMCC 通道短连网关取入站指令处理后断开；失败退避停损由 DO 内状态兜底 */
export async function pollCmccChannels(env: CloudflareEnv) {
  const db = drizzle(env.DB, { schema })
  const list = await db.query.channels.findMany({
    where: eq(channels.type, CHANNEL_TYPES.CMCC),
  })

  for (const channel of list) {
    if (channel.status !== "active") continue
    const apiKey = String(channel.secret || "").trim()
    if (!apiKey) continue
    try {
      const res = await fetchCmccGateway(channel.id, apiKey, "/short-connect", { method: "POST" }, env)
      const data = (await res.json()) as ShortConnectResult
      if (!data.ok) {
        console.warn(
          `[cmcc_poll] short-connect failed channel=${channel.id} paused=${Boolean(data.paused)} failures=${data.failures ?? 0} error=${data.lastError ?? "unknown"}`,
        )
        continue
      }
      const messages = data.messages ?? []
      if (messages.length === 0) continue

      const recipientRes = await fetchCmccGateway(channel.id, apiKey, "/api/recipient", undefined, env)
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
          console.warn(`[cmcc_poll] command failed channel=${channel.id}`, error)
        }
      }
    } catch (error) {
      console.warn(`[cmcc_poll] channel=${channel.id} failed`, error)
    }
  }
}
