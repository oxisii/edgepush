import { eq, inArray } from "drizzle-orm"
import { appSettings, pushHistory, type PushSourceType } from "@/lib/db/schema/push-history"
import { followings, followingItems } from "@/lib/db/schema/followings"
import { channels } from "@/lib/db/schema/channels"
import { incidents, monitors } from "@/lib/db/schema/monitors"
import { sendToChannels, type PushDb } from "@/lib/push"
import { isWeeklyTimeDue, isValidHHMM, parseHHMM, zoneDateKey } from "@/lib/channels/events"
import { addLocalDaysUtc, getTimezone, zoneParts } from "@/lib/timezone"

export const WEEKLY_REPORT_ENABLED_KEY = "weekly_report_enabled"
export const WEEKLY_REPORT_WEEKDAY_KEY = "weekly_report_weekday"
export const WEEKLY_REPORT_TIME_KEY = "weekly_report_time"
export const WEEKLY_REPORT_CHANNELS_KEY = "weekly_report_channels"
export const WEEKLY_REPORT_LAST_DATE_KEY = "weekly_report_last_date"

export const DEFAULT_WEEKLY_REPORT: {
  enabled: boolean
  weekday: number
  time: string
  channelIds: string[]
} = { enabled: false, weekday: 1, time: "09:00", channelIds: [] }

export const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]

export const WEEKLY_SOURCE_LABELS: Record<PushSourceType, string> = {
  endpoint: "接口推送",
  bark: "Bark",
  mcp: "MCP 推送",
  following: "追踪推送",
  monitor: "监控通知",
  schedule: "定时推送",
  integration: "集成事件",
  channel_test: "通道测试",
  digest: "每日摘要",
  weekly_report: "每周报告",
  command: "渠道指令",
}

export interface WeeklyReportConfig {
  enabled: boolean
  weekday: number
  time: string
  channelIds: string[]
}

async function readSetting(db: PushDb, key: string): Promise<string | null> {
  const row = await db.query.appSettings.findFirst({ where: eq(appSettings.key, key) })
  return row?.value ?? null
}

async function writeSetting(db: PushDb, key: string, value: string): Promise<void> {
  const now = new Date().toISOString()
  await db
    .insert(appSettings)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: now } })
}

export async function getWeeklyReportConfig(db: PushDb): Promise<WeeklyReportConfig> {
  try {
    const [enabled, weekday, time, channelIds] = await Promise.all([
      readSetting(db, WEEKLY_REPORT_ENABLED_KEY),
      readSetting(db, WEEKLY_REPORT_WEEKDAY_KEY),
      readSetting(db, WEEKLY_REPORT_TIME_KEY),
      readSetting(db, WEEKLY_REPORT_CHANNELS_KEY),
    ])
    const parsedWeekday = Number.parseInt(weekday ?? "", 10)
    let parsedChannels: string[] = []
    try {
      const list = channelIds ? JSON.parse(channelIds) : []
      if (Array.isArray(list)) parsedChannels = list.filter((x) => typeof x === "string")
    } catch {
      parsedChannels = []
    }
    return {
      enabled: enabled === "true",
      weekday:
        Number.isFinite(parsedWeekday) && parsedWeekday >= 0 && parsedWeekday <= 6
          ? parsedWeekday
          : DEFAULT_WEEKLY_REPORT.weekday,
      time: parseHHMM(time, DEFAULT_WEEKLY_REPORT.time),
      channelIds: parsedChannels,
    }
  } catch (error) {
    console.warn("[weekly-report] read config failed", error)
    return { ...DEFAULT_WEEKLY_REPORT }
  }
}

export async function setWeeklyReportConfig(db: PushDb, config: WeeklyReportConfig): Promise<void> {
  await writeSetting(db, WEEKLY_REPORT_ENABLED_KEY, String(config.enabled))
  await writeSetting(db, WEEKLY_REPORT_WEEKDAY_KEY, String(config.weekday))
  await writeSetting(db, WEEKLY_REPORT_TIME_KEY, config.time)
  await writeSetting(db, WEEKLY_REPORT_CHANNELS_KEY, JSON.stringify(config.channelIds))
}

async function getWeeklyReportLastDate(db: PushDb): Promise<string | null> {
  return readSetting(db, WEEKLY_REPORT_LAST_DATE_KEY)
}

export interface WeeklyStats {
  pushes: Array<{ sourceType: PushSourceType; total: number; ok: number; failed: number }>
  followingItems: number
  monitorDown: number
  monitorUp: number
  heartbeatTimeouts: number
}

export async function collectWeeklyStats(
  db: PushDb,
  userId: string,
  now: Date,
): Promise<WeeklyStats> {
  const cutoff = new Date(now.getTime() - 7 * 86_400_000).toISOString()

  const historyRows = await db.query.pushHistory.findMany({
    where: eq(pushHistory.userId, userId),
    limit: 500,
  })
  const recent = historyRows.filter((row) => row.createdAt >= cutoff)
  const bySource = new Map<PushSourceType, { total: number; ok: number; failed: number }>()
  for (const row of recent) {
    const entry = bySource.get(row.sourceType) ?? { total: 0, ok: 0, failed: 0 }
    entry.total += 1
    if (row.ok) entry.ok += 1
    else entry.failed += 1
    bySource.set(row.sourceType, entry)
  }

  const followingRows = await db.query.followings.findMany({
    where: eq(followings.userId, userId),
    columns: { id: true },
  })
  let followingItemCount = 0
  if (followingRows.length > 0) {
    const itemRows = await db.query.followingItems.findMany({
      where: inArray(followingItems.followingId, followingRows.map((f) => f.id)),
      columns: { seenAt: true },
    })
    followingItemCount = itemRows.filter((row) => row.seenAt >= cutoff).length
  }

  const monitorRows = await db.query.monitors.findMany({
    where: eq(monitors.userId, userId),
    columns: { id: true },
  })
  let monitorDown = 0
  let monitorUp = 0
  if (monitorRows.length > 0) {
    const incidentRows = await db.query.incidents.findMany({
      where: inArray(incidents.monitorId, monitorRows.map((m) => m.id)),
      columns: { startedAt: true, endedAt: true },
    })
    for (const row of incidentRows) {
      if (row.startedAt >= cutoff) monitorDown += 1
      if (row.endedAt !== null && row.endedAt >= cutoff) monitorUp += 1
    }
  }

  return {
    pushes: [...bySource.entries()]
      .map(([sourceType, counts]) => ({ sourceType, ...counts }))
      .sort((a, b) => a.sourceType.localeCompare(b.sourceType)),
    followingItems: followingItemCount,
    monitorDown,
    monitorUp,
    heartbeatTimeouts: recent.filter((row) => row.eventType === "heartbeat_timeout").length,
  }
}

function zoneRangeLabel(timeZone: string, now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  const end = zoneParts(timeZone, now)
  const startInstant = addLocalDaysUtc(timeZone, now, -7)
  const start = startInstant ? zoneParts(timeZone, startInstant) : end
  return `${pad(start.month)}/${pad(start.day)} ~ ${pad(end.month)}/${pad(end.day)}`
}

export function buildWeeklyReportMessage(
  timeZone: string,
  stats: WeeklyStats,
  now: Date,
): Record<string, any> | null {
  const totalPush = stats.pushes.reduce((sum, p) => sum + p.total, 0)
  const hasData =
    totalPush > 0 ||
    stats.followingItems > 0 ||
    stats.monitorDown > 0 ||
    stats.monitorUp > 0 ||
    stats.heartbeatTimeouts > 0
  if (!hasData) return null

  const lines: string[] = []
  if (totalPush > 0) {
    const ok = stats.pushes.reduce((sum, p) => sum + p.ok, 0)
    const failed = totalPush - ok
    lines.push(`本周推送 ${totalPush} 条（成功 ${ok}、失败 ${failed}）`)
    for (const p of stats.pushes) {
      lines.push(`· ${WEEKLY_SOURCE_LABELS[p.sourceType] ?? p.sourceType}：${p.total} 条（成功 ${p.ok}、失败 ${p.failed}）`)
    }
  }
  if (stats.followingItems > 0) lines.push(`追踪新条目 ${stats.followingItems} 条`)
  if (stats.monitorDown > 0 || stats.monitorUp > 0) {
    const parts: string[] = []
    if (stats.monitorDown > 0) parts.push(`监控故障 ${stats.monitorDown} 次`)
    if (stats.monitorUp > 0) parts.push(`恢复 ${stats.monitorUp} 次`)
    lines.push(parts.join("、"))
  }
  if (stats.heartbeatTimeouts > 0) lines.push(`心跳超时 ${stats.heartbeatTimeouts} 次`)

  const title = `【每周报告】${zoneRangeLabel(timeZone, now)}`
  const body = lines.join("\n")
  return {
    event: "weekly_report",
    type: "weekly_report",
    title,
    body,
    text: body,
    time: now.toISOString(),
  }
}

export interface WeeklyReportTaskResult {
  sent: boolean
  reason: "disabled" | "no_channels" | "not_due" | "empty" | "ok"
}

export async function runWeeklyReportTask(
  db: PushDb,
  now = new Date(),
): Promise<WeeklyReportTaskResult> {
  const config = await getWeeklyReportConfig(db)
  if (!config.enabled) return { sent: false, reason: "disabled" }
  if (config.channelIds.length === 0) return { sent: false, reason: "no_channels" }
  if (!isValidHHMM(config.time)) return { sent: false, reason: "not_due" }
  const lastDate = await getWeeklyReportLastDate(db)
  const timeZone = await getTimezone(db)
  if (!isWeeklyTimeDue(timeZone, now, config.weekday, config.time, lastDate)) {
    return { sent: false, reason: "not_due" }
  }
  const channelRows = await db.query.channels.findMany({
    where: inArray(channels.id, config.channelIds),
  })
  if (channelRows.length === 0) return { sent: false, reason: "no_channels" }
  const userId = channelRows[0].userId
  const stats = await collectWeeklyStats(db, userId, now)
  const message = buildWeeklyReportMessage(timeZone, stats, now)
  if (message) {
    const result = await sendToChannels(
      db,
      channelRows,
      message,
      { type: "weekly_report", label: `每周报告（${WEEKDAY_LABELS[config.weekday]}）`, userId },
      { event: "weekly_report" },
    )
    if (result.successCount === 0) {
      console.warn("[weekly-report] send failed", result.message)
    }
  }
  await writeSetting(db, WEEKLY_REPORT_LAST_DATE_KEY, zoneDateKey(timeZone, now))
  return { sent: true, reason: "ok" }
}
