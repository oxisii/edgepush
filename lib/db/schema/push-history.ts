import { sql } from "drizzle-orm"
import { text, integer, index, sqliteTable } from "drizzle-orm/sqlite-core"

export const PUSH_SOURCE_TYPES = [
  "endpoint",
  "bark",
  "mcp",
  "following",
  "monitor",
  "schedule",
  "integration",
  "channel_test",
] as const
export type PushSourceType = (typeof PUSH_SOURCE_TYPES)[number]

export const pushHistory = sqliteTable("push_history", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  sourceType: text("source_type", { enum: PUSH_SOURCE_TYPES }).notNull(),
  sourceLabel: text("source_label").notNull(),
  title: text("title"),
  summary: text("summary").notNull().default(""),
  ok: integer("ok", { mode: "boolean" }).notNull(),
  channels: text("channels").notNull().default("[]"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (t) => ({
  userIdIdx: index("push_history_user_id_idx").on(t.userId),
  createdAtIdx: index("push_history_created_at_idx").on(t.createdAt),
}))

export type PushHistory = typeof pushHistory.$inferSelect
export type NewPushHistory = typeof pushHistory.$inferInsert

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
})

export type AppSetting = typeof appSettings.$inferSelect
export type NewAppSetting = typeof appSettings.$inferInsert
