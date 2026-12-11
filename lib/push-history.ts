import { desc, eq, lt } from "drizzle-orm"
import {
  appSettings,
  pushHistory,
  PUSH_SOURCE_TYPES,
  type PushSourceType,
} from "@/lib/db/schema/push-history"
import type { PushDb } from "@/lib/push"
import { generateId } from "@/lib/utils"

export const PUSH_HISTORY_RETENTION_KEY = "push_history_retention_days"
export const DEFAULT_RETENTION_DAYS = 30
export const SUMMARY_LENGTH = 100

export interface PushSourceMeta {
  type: PushSourceType
  label?: string
  userId?: string
  ip?: string | null
  userAgent?: string | null
}

export interface PushHistoryChannelResult {
  channelId: string
  channelName: string
  ok: boolean
  message: string
}

export function extractPushContent(messageObj: Record<string, any>): {
  title: string | null
  summary: string
} {
  const rawTitle = typeof messageObj?.title === "string" ? messageObj.title.trim() : ""
  const body = [messageObj?.text, messageObj?.body, messageObj?.content]
    .find((v): v is string => typeof v === "string" && v.length > 0) ?? ""
  const summary = body.replace(/\s+/g, " ").trim().slice(0, SUMMARY_LENGTH)
  return { title: rawTitle || null, summary }
}

/** best-effort：记录失败只打日志，不影响推送返回 */
export async function recordPushHistory(
  db: PushDb,
  params: {
    source?: PushSourceMeta
    messageObj: Record<string, any>
    details: PushHistoryChannelResult[]
    ok: boolean
  },
): Promise<void> {
  try {
    const source = params.source
    if (!source?.userId) return
    const { title, summary } = extractPushContent(params.messageObj)
    await db.insert(pushHistory).values({
      id: generateId(),
      userId: source.userId,
      sourceType: source.type,
      sourceLabel: source.label ?? source.type,
      title,
      summary,
      ok: params.ok,
      channels: JSON.stringify(params.details),
      ip: source.ip ?? null,
      userAgent: source.userAgent ?? null,
      createdAt: new Date().toISOString(),
    })
  } catch (error) {
    console.warn("[push-history] record failed", error)
  }
}

export async function getRetentionDays(db: PushDb): Promise<number> {
  try {
    const row = await db.query.appSettings.findFirst({
      where: eq(appSettings.key, PUSH_HISTORY_RETENTION_KEY),
    })
    const parsed = Number.parseInt(row?.value ?? "", 10)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  } catch (error) {
    console.warn("[push-history] read retention failed", error)
  }
  return DEFAULT_RETENTION_DAYS
}

export async function setRetentionDays(db: PushDb, days: number): Promise<void> {
  await db
    .insert(appSettings)
    .values({
      key: PUSH_HISTORY_RETENTION_KEY,
      value: String(days),
      updatedAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: String(days), updatedAt: new Date().toISOString() },
    })
}

export function retentionCutoff(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString()
}

/** 只删过期历史，不动其他数据 */
export async function cleanupExpiredPushHistory(
  db: PushDb,
  now = new Date(),
): Promise<number> {
  const days = await getRetentionDays(db)
  const result = await db
    .delete(pushHistory)
    .where(lt(pushHistory.createdAt, retentionCutoff(now, days)))
  const meta = (result as any)?.meta ?? {}
  return typeof meta.changes === "number" ? meta.changes : 0
}

export interface PushHistoryFilters {
  sourceType?: PushSourceType
  channel?: string
  ok?: boolean
  limit?: number
}

export async function listPushHistory(
  db: PushDb,
  userId: string,
  filters: PushHistoryFilters = {},
) {
  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500)
  const rows = await db.query.pushHistory.findMany({
    where: eq(pushHistory.userId, userId),
    orderBy: [desc(pushHistory.createdAt)],
    limit: 500,
  })
  const filtered = rows.filter((row) => {
    if (filters.sourceType && row.sourceType !== filters.sourceType) return false
    if (filters.ok !== undefined && row.ok !== filters.ok) return false
    if (filters.channel) {
      try {
        const details = JSON.parse(row.channels || "[]") as PushHistoryChannelResult[]
        return details.some((d) => d.channelName === filters.channel)
      } catch {
        return false
      }
    }
    return true
  })
  return filtered.slice(0, limit)
}

export async function clearPushHistory(db: PushDb, userId: string): Promise<void> {
  await db.delete(pushHistory).where(eq(pushHistory.userId, userId))
}

export { PUSH_SOURCE_TYPES }
