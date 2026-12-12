import { getCloudflareContext } from "@opennextjs/cloudflare"
import { channels } from "@/lib/db/schema/channels"
import { CHANNEL_TYPES } from "@/lib/channels"
import { fetchCmccGateway } from "@/lib/cmcc/gateway"
import { fetchQqGateway } from "@/lib/qq/gateway"
import type { PushDb } from "@/lib/push"
import { processInboundText } from "./engine"
import { flushMutedStash, replyViaChannel } from "./reply"

type ChannelRow = typeof channels.$inferSelect

interface GatewayInboundMessage {
  from?: string
  content?: string
}

/** 推送完成后顺带拉取该 Claw 渠道的积压入站并按指令处理 */
export async function drainAndProcessInbox(
  db: PushDb,
  channel: ChannelRow,
  userId: string,
  env?: CloudflareEnv,
): Promise<void> {
  if (channel.type !== CHANNEL_TYPES.QQ && channel.type !== CHANNEL_TYPES.CMCC) return
  const target = env ?? (getCloudflareContext().env as CloudflareEnv)

  if (channel.type === CHANNEL_TYPES.QQ) {
    const credentials = { appId: String(channel.botToken || "").trim(), appSecret: String(channel.secret || "").trim() }
    if (!credentials.appId || !credentials.appSecret) return
    const recipientRes = await fetchQqGateway(channel.id, credentials, "/api/recipient", undefined, target)
    const recipientData = (await recipientRes.json()) as { recipient?: { id?: string } | null }
    const boundId = recipientData.recipient?.id ?? String(channel.chatId || "").trim()
    const drainRes = await fetchQqGateway(channel.id, credentials, "/api/inbox/drain", { method: "POST" }, target)
    const drained = (await drainRes.json()) as { messages?: GatewayInboundMessage[] }
    await processMessages(db, target, channel, userId, boundId, drained.messages ?? [])
    return
  }

  const apiKey = String(channel.secret || "").trim()
  if (!apiKey) return
  const recipientRes = await fetchCmccGateway(channel.id, apiKey, "/api/recipient", undefined, target)
  const recipientData = (await recipientRes.json()) as { recipient?: { id?: string } | null }
  const boundId = recipientData.recipient?.id ?? String(channel.chatId || "").trim()
  const drainRes = await fetchCmccGateway(channel.id, apiKey, "/api/inbox/drain", { method: "POST" }, target)
  const drained = (await drainRes.json()) as { messages?: GatewayInboundMessage[] }
  await processMessages(db, target, channel, userId, boundId, drained.messages ?? [])
}

async function processMessages(
  db: PushDb,
  env: CloudflareEnv,
  channel: ChannelRow,
  userId: string,
  boundRecipientId: string,
  messages: GatewayInboundMessage[],
): Promise<void> {
  for (const message of messages) {
    const text = String(message.content ?? "").trim()
    if (!text || !message.from) continue
    try {
      const outcome = await processInboundText({
        db,
        env,
        channel: { id: channel.id, name: channel.name, type: channel.type },
        userId,
        senderId: String(message.from),
        boundRecipientId,
        text,
        reply: (t) => replyViaChannel(env, channel, t),
      })
      if (outcome.handled && outcome.flushStash) {
        await flushMutedStash(db, env)
      }
    } catch (error) {
      console.warn(`[commands] inbox message failed on ${channel.type}`, error)
    }
  }
}
