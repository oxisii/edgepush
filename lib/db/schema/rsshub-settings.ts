import { sql } from "drizzle-orm"
import { text, sqliteTable } from "drizzle-orm/sqlite-core"

/**
 * 【遗留表，代码已不再读写】RSSHub 实例配置已改为部署时从仓库机密
 * （RSSHUB_BASE_URL / RSSHUB_ACCESS_KEY）注入 Worker 环境变量。
 * 旧设置行留置不动（是否清理由维护者决定），本 schema 仅作表结构映射保留。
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
