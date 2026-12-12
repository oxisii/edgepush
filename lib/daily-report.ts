import { eq, inArray } from "drizzle-orm"
import { appSettings, pushHistory, type PushSourceType } from "@/lib/db/schema/push-history"
import { followings, followingItems } from "@/lib/db/schema/followings"
import { channels, channelHoldQueue } from "@/lib/db/schema/channels"
import { incidents, monitors } from "@/lib/db/schema/monitors"
import { sendToChannels, type PushDb } from "@/lib/push"
import { isDailyTimeDue, isValidHHMM, parseHHMM, zoneDateKey } from "@/lib/channels/events"
import { addLocalDaysUtc, getTimezone, zoneParts, zonedDateTimeToUtc } from "@/lib/timezone"
import { WEEKLY_SOURCE_LABELS } from "@/lib/weekly-report"
import { flushChannelHolds } from "@/lib/hold-queue"

export const DAILY_REPORT_ENABLED_KEY = "daily_report_enabled"
export const DAILY_REPORT_TIME_KEY = "daily_report_time"
export const DAILY_REPORT_CHANNELS_KEY = "daily_report_channels"
export const DAILY_REPORT_LAST_DATE_KEY = "daily_report_last_date"

export const DEFAULT_DAILY_REPORT: {
  enabled: boolean
  time: string
  channelIds: string[]
} = { enabled: false, time: "09:00", channelIds: [] }

export const DAILY_REPORT_FAILED_NAME_LIMIT = 10

export interface DailyReportConfig {
  enabled: boolean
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

export async function getDailyReportConfig(db: PushDb): Promise<DailyReportConfig> {
  try {
    const [enabled, time, channelIds] = await Promise.all([
      readSetting(db, DAILY_REPORT_ENABLED_KEY),
      readSetting(db, DAILY_REPORT_TIME_KEY),
      readSetting(db, DAILY_REPORT_CHANNELS_KEY),
    ])
    let parsedChannels: string[] = []
    try {
      const list = channelIds ? JSON.parse(channelIds) : []
      if (Array.isArray(list)) parsedChannels = list.filter((x) => typeof x === "string")
    } catch {
      parsedChannels = []
    }
    return {
      enabled: enabled === "true",
      time: parseHHMM(time, DEFAULT_DAILY_REPORT.time),
      channelIds: parsedChannels,
    }
  } catch (error) {
    console.warn("[daily-report] read config failed", error)
    return { ...DEFAULT_DAILY_REPORT }
  }
}

export async function setDailyReportConfig(db: PushDb, config: DailyReportConfig): Promise<void> {
  await writeSetting(db, DAILY_REPORT_ENABLED_KEY, String(config.enabled))
  await writeSetting(db, DAILY_REPORT_TIME_KEY, config.time)
  await writeSetting(db, DAILY_REPORT_CHANNELS_KEY, JSON.stringify(config.channelIds))
}

/** 前一个自然日（用户时区 00:00–24:00）：[start, end) 两个 UTC 瞬时 */
export function dailyWindowUtc(
  timeZone: string,
  now: Date,
): { start: Date; end: Date } | null {
  const parts = zoneParts(timeZone, now)
  const end = zonedDateTimeToUtc(timeZone, {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: 0,
    minute: 0,
    second: 0,
  })
  if (!end) return null
  const start = addLocalDaysUtc(timeZone, end, -1)
  if (!start) return null
  return { start, end }
}

export interface DailyStats {
  pushes: Array<{ sourceType: PushSourceType; total: number; ok: number; failed: number }>
  followingItems: number
  monitorDown: number
  monitorUp: number
  failedMonitorNames: string[]
  heartbeatTimeouts: number
  heldMessages: number
}

export async function collectDailyStats(
  db: PushDb,
  userId: string,
  windowStart: Date,
  windowEnd: Date,
): Promise<DailyStats> {
  const startIso = windowStart.toISOString()
  const endIso = windowEnd.toISOString()
  const inWindow = (value: string | null | undefined): boolean =>
    typeof value === "string" && value >= startIso && value < endIso

  const historyRows = await db.query.pushHistory.findMany({
    where: eq(pushHistory.userId, userId),
    limit: 500,
  })
  const recent = historyRows.filter((row) => inWindow(row.createdAt))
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
    followingItemCount = itemRows.filter((row) => inWindow(row.seenAt)).length
  }

  const monitorRows = await db.query.monitors.findMany({
    where: eq(monitors.userId, userId),
    columns: { id: true, name: true },
  })
  let monitorDown = 0
  let monitorUp = 0
  const failedMonitorNames: string[] = []
  if (monitorRows.length > 0) {
    const monitorNames = new Map(monitorRows.map((m) => [m.id, m.name]))
    const incidentRows = await db.query.incidents.findMany({
      where: inArray(incidents.monitorId, monitorRows.map((m) => m.id)),
      columns: { monitorId: true, startedAt: true, endedAt: true },
    })
    const failedIds = new Set<string>()
    for (const row of incidentRows) {
      if (inWindow(row.startedAt)) {
        monitorDown += 1
        failedIds.add(row.monitorId)
      }
      if (row.endedAt !== null && inWindow(row.endedAt)) monitorUp += 1
    }
    for (const id of failedIds) {
      const name = monitorNames.get(id)
      if (name && !failedMonitorNames.includes(name)) failedMonitorNames.push(name)
    }
  }

  const heldRows = await db.query.channelHoldQueue.findMany({
    where: eq(channelHoldQueue.userId, userId),
    columns: { id: true },
  })

  return {
    pushes: [...bySource.entries()]
      .map(([sourceType, counts]) => ({ sourceType, ...counts }))
      .sort((a, b) => a.sourceType.localeCompare(b.sourceType)),
    followingItems: followingItemCount,
    monitorDown,
    monitorUp,
    failedMonitorNames,
    heartbeatTimeouts: recent.filter((row) => row.eventType === "heartbeat_timeout").length,
    heldMessages: heldRows.length,
  }
}

function zoneDayLabel(timeZone: string, instant: Date): string {
  const parts = zoneParts(timeZone, instant)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${pad(parts.month)}/${pad(parts.day)}`
}

export function buildDailyReportMessage(
  timeZone: string,
  reportedDay: Date,
  stats: DailyStats,
  now: Date,
): Record<string, any> {
  const lines: string[] = []
  const totalPush = stats.pushes.reduce((sum, p) => sum + p.total, 0)
  if (totalPush > 0) {
    const ok = stats.pushes.reduce((sum, p) => sum + p.ok, 0)
    const failed = totalPush - ok
    lines.push(`昨日推送 ${totalPush} 条（成功 ${ok}、失败 ${failed}）`)
    for (const p of stats.pushes) {
      lines.push(`· ${WEEKLY_SOURCE_LABELS[p.sourceType] ?? p.sourceType}：${p.total} 条（成功 ${p.ok}、失败 ${p.failed}）`)
    }
  }
  if (stats.monitorDown > 0 || stats.monitorUp > 0) {
    const parts: string[] = []
    if (stats.monitorDown > 0) parts.push(`监控故障 ${stats.monitorDown} 次`)
    if (stats.monitorUp > 0) parts.push(`恢复 ${stats.monitorUp} 次`)
    lines.push(parts.join("、"))
  }
  if (stats.monitorDown > 0 && stats.failedMonitorNames.length > 0) {
    const names = stats.failedMonitorNames.slice(0, DAILY_REPORT_FAILED_NAME_LIMIT)
    const overflow = stats.failedMonitorNames.length - names.length
    lines.push(`故障名单：${names.join("、")}${overflow > 0 ? ` 等 ${stats.failedMonitorNames.length} 个` : ""}`)
  }
  if (stats.heartbeatTimeouts > 0) lines.push(`心跳超时 ${stats.heartbeatTimeouts} 次`)
  if (stats.followingItems > 0) lines.push(`追踪新条目 ${stats.followingItems} 条`)
  if (stats.heldMessages > 0) lines.push(`静默暂存待补发 ${stats.heldMessages} 条`)
  if (lines.length === 0) lines.push("昨日无推送、无故障、无追踪新条目，一切正常")

  const title = `【系统日报】${zoneDayLabel(timeZone, reportedDay)}`
  const body = lines.join("\n")
  return {
    event: "digest",
    type: "digest",
    title,
    body,
    text: body,
    time: now.toISOString(),
  }
}

export interface DailyReportTaskResult {
  sent: boolean
  reason: "disabled" | "no_channels" | "not_due" | "ok"
}

export async function runDailyReportTask(
  db: PushDb,
  now = new Date(),
): Promise<DailyReportTaskResult> {
  const config = await getDailyReportConfig(db)
  if (!config.enabled) return { sent: false, reason: "disabled" }
  if (config.channelIds.length === 0) return { sent: false, reason: "no_channels" }
  if (!isValidHHMM(config.time)) return { sent: false, reason: "not_due" }
  const lastDate = await readSetting(db, DAILY_REPORT_LAST_DATE_KEY)
  const timeZone = await getTimezone(db)
  if (!isDailyTimeDue(timeZone, now, config.time, lastDate)) {
    return { sent: false, reason: "not_due" }
  }
  const channelRows = await db.query.channels.findMany({
    where: inArray(channels.id, config.channelIds),
  })
  if (channelRows.length === 0) return { sent: false, reason: "no_channels" }
  const userId = channelRows[0].userId
  const window = dailyWindowUtc(timeZone, now)
  const message = window
    ? buildDailyReportMessage(
        timeZone,
        window.start,
        await collectDailyStats(db, userId, window.start, window.end),
        now,
      )
    : null
  if (message) {
    const result = await sendToChannels(
      db,
      channelRows,
      message,
      { type: "digest", label: "系统日报", userId },
      { event: "daily_digest" },
    )
    if (result.successCount === 0) {
      console.warn("[daily-report] send failed", result.message)
    }
  }
  await writeSetting(db, DAILY_REPORT_LAST_DATE_KEY, zoneDateKey(timeZone, now))
  return { sent: true, reason: "ok" }
}

export async function runDailyReportDelivery(
  db: PushDb,
  now = new Date(),
): Promise<{
  flushedChannels: number
  flushedMessages: number
  reportSent: boolean
  reportReason: DailyReportTaskResult["reason"]
}> {
  const flushed = await flushChannelHolds(db, now)
  const report = await runDailyReportTask(db, now)
  return {
    ...flushed,
    reportSent: report.sent,
    reportReason: report.reason,
  }
}
