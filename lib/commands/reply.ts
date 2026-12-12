import { eq, inArray } from "drizzle-orm"
import { channels } from "@/lib/db/schema/channels"
import { CHANNEL_TYPES } from "@/lib/channels"
import { isChannelSubscribed, CHANNEL_EVENT_TYPES, type ChannelEventType } from "@/lib/channels/events"
import { sendToChannels, type PushDb } from "@/lib/push"
import { pushCmccText } from "@/lib/cmcc/gateway"
import { sendTelegramText } from "@/lib/telegram/api"
import { pushQqText } from "@/lib/qq/gateway"
import { sendText } from "@/lib/weixin/ilink"
import { parseWeixinConfig, weixinAccountFromChannel } from "@/lib/weixin/config"
import { getWeixinRuntimeEnv } from "@/lib/weixin/transport"
import {
  claimMutedStash,
  clearMute,
  getMuteUntil,
  isGlobalMuted,
  stashMutedPush,
  takeExpiredChannelMutes,
  type StashedPush,
} from "./store"

type ChannelRow = typeof channels.$inferSelect

export async function replyViaChannel(env: CloudflareEnv, channel: ChannelRow, text: string): Promise<void> {
  if (channel.type === CHANNEL_TYPES.WEIXIN) {
    const account = weixinAccountFromChannel(channel)
    if (!account.botToken || !account.baseUrl || !account.defaultRecipient) {
      throw new Error("weixin_not_configured")
    }
    await sendText(
      {
        botToken: account.botToken,
        baseUrl: account.baseUrl,
        defaultRecipient: account.defaultRecipient,
        contextToken: parseWeixinConfig(channel.config).contextToken,
      },
      text,
      getWeixinRuntimeEnv(),
    )
    return
  }
  if (channel.type === CHANNEL_TYPES.QQ) {
    const appId = String(channel.botToken || "").trim()
    const appSecret = String(channel.secret || "").trim()
    const result = await pushQqText({ body: text }, channel.id, { appId, appSecret }, env)
    if (!result.ok) throw new Error(result.message || "qq_reply_failed")
    return
  }
  if (channel.type === CHANNEL_TYPES.TELEGRAM) {
    const botToken = String(channel.botToken || "").trim()
    const chatId = String(channel.chatId || "").trim()
    if (!botToken || !chatId) throw new Error("telegram_not_configured")
    await sendTelegramText(botToken, chatId, text)
    return
  }
  if (channel.type === CHANNEL_TYPES.CMCC) {
    const apiKey = String(channel.secret || "").trim()
    const result = await pushCmccText({ body: text }, channel.id, apiKey, env)
    if (!result.ok) throw new Error(result.message || "cmcc_reply_failed")
    return
  }
  throw new Error(`unsupported_channel:${channel.type}`)
}

interface StashScopeGroup {
  key: string
  userId: string
  eventType: ChannelEventType
  channelIds: string[]
  entries: StashedPush[]
}

function groupStashByScope(stash: StashedPush[]): StashScopeGroup[] {
  const groups = new Map<string, StashScopeGroup>()
  for (const entry of stash) {
    if (!entry || typeof entry !== "object") continue
    const userId = typeof entry.userId === "string" ? entry.userId : ""
    const channelIds = Array.isArray(entry.channelIds)
      ? entry.channelIds.filter((id): id is string => typeof id === "string" && id !== "")
      : []
    if (!userId || channelIds.length === 0) continue
    const eventType = (CHANNEL_EVENT_TYPES as readonly string[]).includes(entry.eventType ?? "")
      ? (entry.eventType as ChannelEventType)
      : "endpoint_push"
    const key = `${userId}|${eventType}|${[...channelIds].sort().join(",")}`
    const group = groups.get(key) ?? { key, userId, eventType, channelIds, entries: [] }
    group.entries.push(entry)
    groups.set(key, group)
  }
  return [...groups.values()]
}

function buildStashMessage(list: StashedPush[]): string {
  const lines = [`静默期间暂存了 ${list.length} 条推送，现在合并补发：`]
  list.forEach((item, i) => {
    const title = item.title || item.summary || "无标题"
    lines.push(`${i + 1}. [${item.sourceLabel}] ${title.slice(0, 80)}`)
  })
  return lines.join("\n")
}

export async function flushMutedStash(db: PushDb): Promise<number> {
  const stash = await claimMutedStash(db)
  await clearMute(db)
  if (stash.length === 0) return 0
  const groups = groupStashByScope(stash)
  for (const group of groups) {
    let rows: ChannelRow[]
    try {
      rows = await db.query.channels.findMany({
        where: inArray(channels.id, group.channelIds),
      })
    } catch (error) {
      console.warn("[commands] flush stash load channels failed", error)
      continue
    }
    const valid = rows.filter(
      (channel) =>
        channel.userId === group.userId &&
        channel.status === "active" &&
        isChannelSubscribed(channel.subscribedEvents, group.eventType),
    )
    if (valid.length === 0) continue
    const message = {
      title: `【补发】静默期间 ${group.entries.length} 条暂存消息`,
      body: buildStashMessage(group.entries),
      text: buildStashMessage(group.entries),
    }
    try {
      await sendToChannels(db, valid, message, {
        type: "command",
        label: "静默补发",
        userId: group.userId,
      }, { event: group.eventType })
    } catch (error) {
      console.warn("[commands] flush stash send failed", error)
    }
  }
  return stash.length
}

export async function resumeExpiredChannelMutes(
  db: PushDb,
  env: CloudflareEnv,
  now = Date.now(),
): Promise<string[]> {
  const expired = await takeExpiredChannelMutes(db, now)
  for (const channelId of expired) {
    const channel = await db.query.channels.findFirst({ where: eq(channels.id, channelId) })
    if (!channel) continue
    try {
      await replyViaChannel(env, channel, "本通道静默已到期，恢复推送")
    } catch (error) {
      console.warn(`[commands] channel mute resume notice failed channel=${channelId}`, error)
    }
  }
  return expired
}

export async function maybeAutoResumeMute(db: PushDb, env: CloudflareEnv, now = Date.now()): Promise<void> {
  const until = await getMuteUntil(db)
  if (until !== null && until <= now) await flushMutedStash(db)
  await resumeExpiredChannelMutes(db, env, now)
}

export interface MutedStashScope {
  userId: string
  eventType: ChannelEventType
  channelIds: string[]
}

export async function stashIfMuted(
  db: PushDb,
  messageObj: Record<string, any>,
  sourceLabel: string,
  scope?: MutedStashScope,
  now = Date.now(),
): Promise<boolean> {
  if (!(await isGlobalMuted(db, now))) return false
  const title = typeof messageObj?.title === "string" ? messageObj.title : ""
  const body = String(messageObj?.text ?? messageObj?.body ?? messageObj?.content ?? "").replace(/\s+/g, " ").trim()
  await stashMutedPush(db, {
    title,
    summary: body.slice(0, 100),
    sourceLabel,
    at: new Date(now).toISOString(),
    userId: scope?.userId,
    eventType: scope?.eventType,
    channelIds: scope?.channelIds,
  })
  return true
}
