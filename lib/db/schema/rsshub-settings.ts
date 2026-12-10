import { sql } from "drizzle-orm"
import { text, sqliteTable } from "drizzle-orm/sqlite-core"

/**
 * 每用户的 RSSHub 实例设置。accessKey 只落库，任何接口、日志、报告都不回传原文。
 */
export const rsshubSettings = sqliteTable("rsshub_settings", {
  userId: text("user_id").primaryKey(),
  // 实例地址（base URL），如 https://rsshub.example.com
  baseUrl: text("base_url").notNull(),
  // 实例 ACCESS_KEY（可选，密钥永不外泄）
  accessKey: text("access_key"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
})

export type RsshubSettings = typeof rsshubSettings.$inferSelect
export type NewRsshubSettings = typeof rsshubSettings.$inferInsert
