import { sql } from "drizzle-orm"
import { text, sqliteTable, index, primaryKey } from "drizzle-orm/sqlite-core"
import { createInsertSchema, createSelectSchema } from "drizzle-zod"
import { relations } from "drizzle-orm"
import { z } from "zod"
import { channels } from "./channels"

export const endpoints = sqliteTable("endpoints", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  status: text("status", { enum: ["active", "inactive"] }).notNull().default("active"),
  userId: text("user_id").notNull(),
  channelId: text("channel_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  rule: text("rule").notNull(),
}, (table) => ({
  userIdIdx: index("endpoints_user_id_idx").on(table.userId),
  channelIdIdx: index("endpoints_channel_id_idx").on(table.channelId),
}))

export const endpointChannels = sqliteTable("endpoint_channels", {
  endpointId: text("endpoint_id").notNull().references(() => endpoints.id, { onDelete: "cascade" }),
  channelId: text("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
}, (table) => ({
  pk: primaryKey({ columns: [table.endpointId, table.channelId] }),
  endpointIdIdx: index("endpoint_channels_endpoint_id_idx").on(table.endpointId),
}))

export const endpointsRelations = relations(endpoints, ({ one, many }) => ({
  channel: one(channels, {
    fields: [endpoints.channelId],
    references: [channels.id],
  }),
  endpointChannels: many(endpointChannels),
}))

export const endpointChannelsRelations = relations(endpointChannels, ({ one }) => ({
  endpoint: one(endpoints, {
    fields: [endpointChannels.endpointId],
    references: [endpoints.id],
  }),
  channel: one(channels, {
    fields: [endpointChannels.channelId],
    references: [channels.id],
  }),
}))

export const insertEndpointSchema = createInsertSchema(endpoints).extend({
  name: z.string().min(1, "名称不能为空").max(50, "名称不能超过50个字符"),
  userId: z.string().optional(),
  id: z.string().optional(),
  channelId: z.string().min(1, "请选择推送通知渠道").optional(),
  channelIds: z.array(z.string().min(1)).min(1, "至少选择一个推送通知渠道").optional(),
  rule: z.string().min(1, "消息模版不能为空"),
}).refine((data) => !!data.channelId || !!data.channelIds?.length, {
  message: "请选择推送通知渠道",
  path: ["channelIds"],
})

export const selectEndpointSchema = createSelectSchema(endpoints)

export type Endpoint = typeof endpoints.$inferSelect
export type EndpointChannel = typeof endpointChannels.$inferSelect
export type EndpointChannelSummary = {
  id: string
  name: string
  type: string
}
export type EndpointWithChannels = Endpoint & { channels: EndpointChannelSummary[] }
export type NewEndpoint = z.infer<typeof insertEndpointSchema>
