import { sql } from "drizzle-orm"
import type { PushDb } from "@/lib/push"

export interface RateLimitRule {
  max: number
  windowMs: number
}

export function rateLimitBucket(now: number, windowMs: number): number {
  return Math.floor(now / windowMs)
}

/** 原子计数限流：单条 upsert + RETURNING，同窗口递增，跨窗口重置 */
export async function consumeRateLimit(
  db: PushDb,
  key: string,
  rule: RateLimitRule,
  now = Date.now(),
): Promise<boolean> {
  const bucket = rateLimitBucket(now, rule.windowMs)
  const rows = await db.all<{ count: number }>(sql`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (${key}, json_object('s', ${bucket}, 'c', 1), ${new Date(now).toISOString()})
    ON CONFLICT (key) DO UPDATE SET
      value = CASE
        WHEN json_extract(app_settings.value, '$.s') = ${bucket}
          THEN json_set(app_settings.value, '$.c', json_extract(app_settings.value, '$.c') + 1)
        ELSE json_object('s', ${bucket}, 'c', 1)
      END,
      updated_at = excluded.updated_at
    RETURNING json_extract(value, '$.c') AS count
  `)
  const count = Number(rows[0]?.count ?? 1)
  return count <= rule.max
}

export const LOGIN_RATE_LIMIT: RateLimitRule = { max: 10, windowMs: 5 * 60_000 }
export const LOGIN_IP_RATE_LIMIT: RateLimitRule = { max: 30, windowMs: 5 * 60_000 }
export const MCP_RATE_LIMIT: RateLimitRule = { max: 120, windowMs: 60_000 }
export const HEARTBEAT_RATE_LIMIT: RateLimitRule = { max: 30, windowMs: 5 * 60_000 }
export const PUSH_ENTRY_RATE_LIMIT: RateLimitRule = { max: 120, windowMs: 60_000 }

export async function allowPushEntry(db: PushDb, endpointId: string, now = Date.now()): Promise<boolean> {
  return consumeRateLimit(db, `rl:push:${endpointId}`, PUSH_ENTRY_RATE_LIMIT, now)
}

export async function allowHeartbeatPing(db: PushDb, heartbeatId: string, now = Date.now()): Promise<boolean> {
  return consumeRateLimit(db, `rl:hb:${heartbeatId}`, HEARTBEAT_RATE_LIMIT, now)
}
