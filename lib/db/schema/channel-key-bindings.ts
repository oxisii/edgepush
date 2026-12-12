import { sql } from "drizzle-orm"
import { text, sqliteTable, index, unique } from "drizzle-orm/sqlite-core"
import { channels } from "./channels"
import { mcpKeys } from "./mcp-keys"

export const channelKeyBindings = sqliteTable("channel_key_bindings", {
  id: text("id").primaryKey(),
  channelId: text("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  senderId: text("sender_id").notNull(),
  mcpKeyId: text("mcp_key_id").notNull().references(() => mcpKeys.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (t) => ({
  channelSenderUidx: unique("channel_key_bindings_channel_sender_uidx").on(t.channelId, t.senderId),
  mcpKeyIdx: index("channel_key_bindings_mcp_key_idx").on(t.mcpKeyId),
}))

export type ChannelKeyBinding = typeof channelKeyBindings.$inferSelect
