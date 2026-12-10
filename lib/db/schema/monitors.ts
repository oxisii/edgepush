import { sql } from "drizzle-orm"
import { text, integer, index, sqliteTable } from "drizzle-orm/sqlite-core"

export const MONITOR_TYPES = ["http", "tcp", "dns", "api"] as const
export type MonitorType = (typeof MONITOR_TYPES)[number]

export const MONITOR_STATUSES = ["unknown", "pending", "up", "down"] as const
export type MonitorStatus = (typeof MONITOR_STATUSES)[number]

export const CHECK_KINDS = ["check", "recheck"] as const

export const monitors = sqliteTable("monitors", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  type: text("type", { enum: MONITOR_TYPES }).notNull().default("http"),
  // JSON: http={url,method,headers,body,expectedStatus,keywords,timeoutMs}
  // tcp={host,port,timeoutMs} dns={domain,recordType,expected,timeoutMs}
  // api={steps:[{name,method,url,headers,body,expectStatus,keywords,extract:{path,as}}],timeoutMs}
  config: text("config").notNull().default("{}"),
  intervalMinutes: integer("interval_minutes").notNull().default(5),
  targetType: text("target_type", { enum: ["endpoint", "group"] }),
  targetId: text("target_id"),
  status: text("status", { enum: MONITOR_STATUSES }).notNull().default("unknown"),
  pendingRecheckAt: text("pending_recheck_at"),
  lastCheckAt: text("last_check_at"),
  lastStatusChangeAt: text("last_status_change_at"),
  certExpiry: text("cert_expiry"),
  domainExpiry: text("domain_expiry"),
  expiryCheckedAt: text("expiry_checked_at"),
  certWarnedAt: text("cert_warned_at"),
  domainWarnedAt: text("domain_warned_at"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (t) => ({
  userIdIdx: index("monitors_user_id_idx").on(t.userId),
  statusIdx: index("monitors_status_idx").on(t.status),
}))

export const monitorChecks = sqliteTable("monitor_checks", {
  id: text("id").primaryKey(),
  monitorId: text("monitor_id").notNull().references(() => monitors.id, { onDelete: "cascade" }),
  checkedAt: text("checked_at").notNull(),
  kind: text("kind", { enum: CHECK_KINDS }).notNull().default("check"),
  ok: integer("ok", { mode: "boolean" }).notNull(),
  latencyMs: integer("latency_ms"),
  statusCode: integer("status_code"),
  detail: text("detail"),
}, (t) => ({
  monitorIdIdx: index("monitor_checks_monitor_id_idx").on(t.monitorId),
  checkedAtIdx: index("monitor_checks_checked_at_idx").on(t.checkedAt),
}))

export const incidents = sqliteTable("incidents", {
  id: text("id").primaryKey(),
  monitorId: text("monitor_id").notNull().references(() => monitors.id, { onDelete: "cascade" }),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at"),
  status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
  summary: text("summary"),
  downNotifiedAt: text("down_notified_at"),
  upNotifiedAt: text("up_notified_at"),
  durationSeconds: integer("duration_seconds"),
}, (t) => ({
  monitorIdIdx: index("incidents_monitor_id_idx").on(t.monitorId),
  statusIdx: index("incidents_status_idx").on(t.status),
}))

export const heartbeats = sqliteTable("heartbeats", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  cron: text("cron").notNull(),
  nextDueAt: text("next_due_at").notNull(),
  lastPingAt: text("last_ping_at"),
  missedNotifiedAt: text("missed_notified_at"),
  targetType: text("target_type", { enum: ["endpoint", "group"] }),
  targetId: text("target_id"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (t) => ({
  userIdIdx: index("heartbeats_user_id_idx").on(t.userId),
}))

export type Monitor = typeof monitors.$inferSelect
export type NewMonitor = typeof monitors.$inferInsert
export type MonitorCheck = typeof monitorChecks.$inferSelect
export type Incident = typeof incidents.$inferSelect
export type Heartbeat = typeof heartbeats.$inferSelect
