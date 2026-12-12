import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1"
import { eq } from "drizzle-orm"
import * as schema from "@/lib/db/schema"
import { channels } from "@/lib/db/schema/channels"
import { processInboundText } from "@/lib/commands/engine"
import { flushMutedStash } from "@/lib/commands/reply"
import { parseWeixinConfig, stringifyWeixinConfig, weixinAccountFromChannel, type WeixinChannelConfig } from "./config"
import { pollUpdates, sendText } from "./ilink"
import { getWeixinRuntimeEnv } from "./transport"

const BATCH_SIZE = 5

export function extractWeixinText(message: Record<string, unknown>): string {
  const items = Array.isArray(message.item_list) ? message.item_list : []
  const parts: string[] = []
  for (const item of items) {
    if (
      item &&
      typeof item === "object" &&
      (item as Record<string, unknown>).type === 1 &&
      typeof (item as Record<string, unknown>).text_item === "object"
    ) {
      const text = (item as Record<string, Record<string, unknown>>).text_item?.text
      if (typeof text === "string") parts.push(text)
    }
  }
  return parts.join("").trim()
}

type AppDb = DrizzleD1Database<typeof schema>

export async function refreshWeixinChannelContext(channel: typeof channels.$inferSelect, env?: CloudflareEnv) {
  const account = weixinAccountFromChannel(channel)
  if (!account.botToken || !account.baseUrl) {
    throw new Error("account_send_not_configured")
  }

  const runtimeEnv = env
    ? { WEIXIN_CHANNEL_VERSION: env.WEIXIN_CHANNEL_VERSION, WEIXIN_APP_ID: env.WEIXIN_APP_ID }
    : getWeixinRuntimeEnv()

  const updates = await pollUpdates(account, runtimeEnv)
  const extra = parseWeixinConfig(channel.config)
  let changed = updates.getUpdatesBuf !== extra.getUpdatesBuf
  extra.getUpdatesBuf = updates.getUpdatesBuf

  for (const message of updates.messages) {
    if (
      message &&
      message.from_user_id === account.defaultRecipient &&
      typeof message.context_token === "string" &&
      message.context_token.length > 0 &&
      message.context_token.length <= 8192 &&
      message.context_token !== extra.contextToken
    ) {
      extra.contextToken = message.context_token
      changed = true
    }
  }

  return { extra, changed, hasContext: Boolean(extra.contextToken) }
}

async function persistWeixinConfig(db: AppDb, channelId: string, extra: WeixinChannelConfig) {
  const config = stringifyWeixinConfig(extra)
  await db.update(channels)
    .set({ config })
    .where(eq(channels.id, channelId))
  return config
}

export async function syncWeixinChannelRecord(
  db: AppDb,
  channel: typeof channels.$inferSelect,
  env?: CloudflareEnv,
) {
  const { extra, changed, hasContext } = await refreshWeixinChannelContext(channel, env)
  const config = changed
    ? await persistWeixinConfig(db, channel.id, extra)
    : stringifyWeixinConfig(extra)
  return { extra, config, hasContext, changed }
}

export async function clearWeixinChannelContext(
  db: AppDb,
  channel: typeof channels.$inferSelect,
) {
  const extra = parseWeixinConfig(channel.config)
  extra.contextToken = ""
  const config = await persistWeixinConfig(db, channel.id, extra)
  return { extra, config }
}

export async function pollWeixinChannels(env: CloudflareEnv) {
  const db = drizzle(env.DB, { schema })
  const list = await db.query.channels.findMany({
    where: eq(channels.type, "weixin"),
  })

  for (let index = 0; index < list.length; index += BATCH_SIZE) {
    await Promise.all(list.slice(index, index + BATCH_SIZE).map(async (channel) => {
      try {
        const account = weixinAccountFromChannel(channel)
        if (!account.botToken || !account.baseUrl) return
        const runtimeEnv = {
          WEIXIN_CHANNEL_VERSION: env.WEIXIN_CHANNEL_VERSION,
          WEIXIN_APP_ID: env.WEIXIN_APP_ID,
        }
        const updates = await pollUpdates(account, runtimeEnv)
        const extra = parseWeixinConfig(channel.config)
        extra.getUpdatesBuf = updates.getUpdatesBuf

        const inboundTexts: string[] = []
        for (const message of updates.messages) {
          if (!message || typeof message !== "object") continue
          const record = message as Record<string, unknown>
          if (
            record.from_user_id === account.defaultRecipient &&
            typeof record.context_token === "string" &&
            record.context_token.length > 0 &&
            record.context_token.length <= 8192 &&
            record.context_token !== extra.contextToken
          ) {
            extra.contextToken = record.context_token
          }
          if (record.from_user_id === account.defaultRecipient) {
            const text = extractWeixinText(record)
            if (text) inboundTexts.push(text)
          }
        }

        await persistWeixinConfig(db, channel.id, extra)
        if (inboundTexts.length === 0) return

        for (const text of inboundTexts) {
          try {
            const outcome = await processInboundText({
              db,
              env,
              channel: { id: channel.id, name: channel.name, type: channel.type },
              userId: channel.userId,
              senderId: account.defaultRecipient,
              boundRecipientId: account.defaultRecipient,
              text,
              reply: async (replyText) => {
                await sendText(
                  {
                    botToken: account.botToken,
                    baseUrl: account.baseUrl,
                    defaultRecipient: account.defaultRecipient,
                    contextToken: extra.contextToken,
                  },
                  replyText,
                  getWeixinRuntimeEnv(),
                )
              },
            })
            if (outcome.handled && outcome.flushStash) {
              await flushMutedStash(db, env)
            }
          } catch (error) {
            console.warn("weixin_command_failed", channel.id, error)
          }
        }
      } catch (error) {
        const code = error instanceof Error ? error.message : "weixin_updates_failed"
        console.warn("weixin_updates_poll_failed", channel.id, code)
      }
    }))
  }
}
