import { sql } from "drizzle-orm"
import { text, integer, index, sqliteTable } from "drizzle-orm/sqlite-core"

export const INTEGRATION_PROVIDERS = ["github", "vercel", "stripe", "sentry"] as const
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number]

export const integrations = sqliteTable("integrations", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  provider: text("provider", { enum: INTEGRATION_PROVIDERS }).notNull(),
  // GitHub/Stripe webhook 签名密钥；Sentry 为 URL token；Vercel 为 Bearer token
  secret: text("secret").notNull(),
  targetType: text("target_type", { enum: ["endpoint", "group"] }).notNull(),
  targetId: text("target_id").notNull(),
  // 可选消息模板（JSON，占位符 ${body.xxx}），为空时按目标 endpoint 自身 rule 渲染
  rule: text("rule"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (t) => ({
  userIdIdx: index("integrations_user_id_idx").on(t.userId),
  providerIdx: index("integrations_provider_idx").on(t.provider),
}))

export type Integration = typeof integrations.$inferSelect
export type NewIntegration = typeof integrations.$inferInsert
