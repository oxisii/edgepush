import { sql } from "drizzle-orm"
import { text, integer, sqliteTable, index } from "drizzle-orm/sqlite-core"
import { createInsertSchema } from "drizzle-zod"
import { z } from "zod"
import { CHANNEL_TYPES } from "@/lib/channels"

export const channels = sqliteTable("channels", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type", { enum: Object.values(CHANNEL_TYPES) as [string, ...string[]] }).notNull(),
  webhook: text("webhook"),
  secret: text("secret"),
  corpId: text("corp_id"),
  agentId: text("agent_id"),
  botToken: text("bot_token"),
  chatId: text("chat_id"),
  config: text("config"),
  status: text("status", { enum: ["active", "inactive"] }).notNull().default("active"),
  // 事件订阅：JSON 数组（CHANNEL_EVENT_TYPES 子集），空值视为全订阅
  subscribedEvents: text("subscribed_events"),
  // 静默时段（新加坡时间，可跨午夜）
  silentEnabled: integer("silent_enabled", { mode: "boolean" }).notNull().default(false),
  silentStart: text("silent_start"),
  silentEnd: text("silent_end"),
  userId: text("user_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  userIdIdx: index("channels_user_id_idx").on(table.userId),
}))

export const insertChannelSchema = createInsertSchema(channels).extend({
  name: z.string().min(1, "名称不能为空").max(50, "名称不能超过50个字符"),
  type: z.nativeEnum(CHANNEL_TYPES),
  webhook: z.string().optional(),
  secret: z.string().optional(),
  corpId: z.string().optional(),
  agentId: z.string().optional(),
  userId: z.string().optional(),
  id: z.string().optional(),
  botToken: z.string().optional(),
  chatId: z.string().optional(),
  config: z.string().optional(),
  subscribedEvents: z.string().nullable().optional(),
  silentEnabled: z.boolean().optional(),
  silentStart: z.string().nullable().optional(),
  silentEnd: z.string().nullable().optional(),
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.WECOM_APP) {
    return !!data.corpId
  }
  return true
}, {
  message: "企业微信应用必须提供企业ID",
  path: ["corpId"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.WECOM_APP) {
    return !!data.agentId
  }
  return true
}, {
  message: "企业微信应用必须提供应用ID",
  path: ["agentId"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.WECOM_APP) {
    return !!data.secret
  }
  return true
}, {
  message: "企业微信应用必须提供应用Secret",
  path: ["secret"],
}).refine((data) => {
  if (![CHANNEL_TYPES.WECOM_APP, CHANNEL_TYPES.TELEGRAM, CHANNEL_TYPES.FEISHU, CHANNEL_TYPES.BARK, CHANNEL_TYPES.WEBHOOK, CHANNEL_TYPES.WEIXIN, CHANNEL_TYPES.CMCC, CHANNEL_TYPES.QQ].includes(data.type as any)) {
    if (!data.webhook) return false
    try {
      new URL(data.webhook)
      return true
    } catch {
      return false
    }
  }
  return true
}, {
  message: "请输入有效的 Webhook 地址",
  path: ["webhook"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.WEBHOOK) {
    if (!data.webhook) return false
    try {
      new URL(data.webhook)
      return true
    } catch {
      return false
    }
  }
  return true
}, {
  message: "通用 Webhook 必须提供有效的 URL 地址",
  path: ["webhook"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.FEISHU) {
    if (!data.webhook) return false
    try {
      new URL(data.webhook)
      return true
    } catch {
      return false
    }
  }
  return true
}, {
  message: "飞书机器人必须提供有效的 Webhook 地址",
  path: ["webhook"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.BARK) {
    if (!data.webhook) return false
    try {
      new URL(data.webhook)
      return true
    } catch {
      return false
    }
  }
  return true
}, {
  message: "Bark 必须提供有效的服务器地址",
  path: ["webhook"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.TELEGRAM) {
    return !!data.botToken
  }
  return true
}, {
  message: "Telegram 机器人必须提供 Bot Token",
  path: ["botToken"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.TELEGRAM) {
    return !!data.chatId
  }
  return true
}, {
  message: "Telegram 机器人必须提供 Chat ID",
  path: ["chatId"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.WEIXIN) {
    return !!data.botToken
  }
  return true
}, {
  message: "请先扫码连接个人微信",
  path: ["botToken"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.WEIXIN) {
    if (!data.webhook) return false
    try {
      return new URL(data.webhook).protocol === "https:"
    } catch {
      return false
    }
  }
  return true
}, {
  message: "请先扫码连接个人微信",
  path: ["webhook"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.WEIXIN) {
    return !!data.chatId
  }
  return true
}, {
  message: "请填写默认收件人 ID",
  path: ["chatId"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.CMCC) {
    return !!data.secret
  }
  return true
}, {
  message: "请填写本通道的 CMCC_API_KEY",
  path: ["secret"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.QQ) {
    return !!data.botToken
  }
  return true
}, {
  message: "请填写 QQ 机器人的 AppID",
  path: ["botToken"],
}).refine((data) => {
  if (data.type === CHANNEL_TYPES.QQ) {
    return !!data.secret
  }
  return true
}, {
  message: "请填写 QQ 机器人的 AppSecret",
  path: ["secret"],
})

export type Channel = typeof channels.$inferSelect
export type ChannelFormData = z.infer<typeof insertChannelSchema>

export const channelHoldQueue = sqliteTable("channel_hold_queue", {
  id: text("id").primaryKey(),
  channelId: text("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  // 渠道事件类型（CHANNEL_EVENT_TYPES）
  eventType: text("event_type").notNull(),
  // 完整消息体 JSON
  payload: text("payload").notNull(),
  // PushSourceMeta JSON
  source: text("source"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  channelIdIdx: index("channel_hold_queue_channel_id_idx").on(table.channelId),
}))