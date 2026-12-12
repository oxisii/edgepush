import { eq } from "drizzle-orm"
import { channels } from "@/lib/db/schema/channels"
import { CHANNEL_TYPES } from "@/lib/channels"
import type { PushDb } from "@/lib/push"
import { pushCmccText } from "@/lib/cmcc/gateway"
import { sendTelegramText } from "@/lib/telegram/api"
import { pushQqText } from "@/lib/qq/gateway"
import { sendText } from "@/lib/weixin/ilink"
import { parseWeixinConfig, weixinAccountFromChannel } from "@/lib/weixin/config"
import { getWeixinRuntimeEnv } from "@/lib/weixin/transport"
import {
  clearMute,
  clearMutedStash,
  getMuteUntil,
  isGlobalMuted,
  stashMutedPush,
  takeExpiredChannelMutes,
  takeMutedStash,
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

async function listClawChannels(db: PushDb): Promise<ChannelRow[]> {
  const list = await db.query.channels.findMany({
    where: eq(channels.status, "active"),
  })
  return list.filter(
    (c) =>
      c.type === CHANNEL_TYPES.WEIXIN ||
      c.type === CHANNEL_TYPES.QQ ||
      c.type === CHANNEL_TYPES.CMCC ||
      c.type === CHANNEL_TYPES.TELEGRAM,
  )
}

function buildStashMessage(list: StashedPush[]): string {
  const lines = [`静默期间暂存了 ${list.length} 条推送，现在合并补发：`]
  list.forEach((item, i) => {
    const title = item.title || item.summary || "无标题"
    lines.push(`${i + 1}. [${item.sourceLabel}] ${title.slice(0, 80)}`)
  })
  return lines.join("\n")
}

export async function flushMutedStash(db: PushDb, env: CloudflareEnv): Promise<number> {
  const stash = await takeMutedStash(db)
  await clearMute(db)
  await clearMutedStash(db)
  if (stash.length === 0) return 0
  const text = buildStashMessage(stash)
  const list = await listClawChannels(db)
  for (const channel of list) {
    try {
      await replyViaChannel(env, channel, text)
    } catch (error) {
      console.warn(`[commands] flush stash to ${channel.type} failed`, error)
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
  if (until !== null && until <= now) await flushMutedStash(db, env)
  await resumeExpiredChannelMutes(db, env, now)
}

export async function stashIfMuted(db: PushDb, messageObj: Record<string, any>, sourceLabel: string, now = Date.now()): Promise<boolean> {
  if (!(await isGlobalMuted(db, now))) return false
  const title = typeof messageObj?.title === "string" ? messageObj.title : ""
  const body = String(messageObj?.text ?? messageObj?.body ?? messageObj?.content ?? "").replace(/\s+/g, " ").trim()
  await stashMutedPush(db, { title, summary: body.slice(0, 100), sourceLabel, at: new Date(now).toISOString() })
  return true
}
