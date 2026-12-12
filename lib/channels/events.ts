import type { PushSourceMeta } from "@/lib/push-history"

export const CHANNEL_EVENT_TYPES = [
  "monitor_down",
  "monitor_up",
  "heartbeat_timeout",
  "cert_expiry",
  "following_update",
  "daily_digest",
  "weekly_report",
  "integration",
  "scheduled_push",
  "endpoint_push",
  "mcp_push",
] as const
export type ChannelEventType = (typeof CHANNEL_EVENT_TYPES)[number]

export const CHANNEL_EVENT_LABELS: Record<ChannelEventType, string> = {
  monitor_down: "监控故障",
  monitor_up: "监控恢复",
  heartbeat_timeout: "心跳超时",
  cert_expiry: "证书到期",
  following_update: "追踪更新",
  daily_digest: "每日摘要",
  weekly_report: "每周报告",
  integration: "集成事件",
  scheduled_push: "定时推送",
  endpoint_push: "接口推送",
  mcp_push: "MCP 推送",
}

const SGT_OFFSET_MINUTES = 8 * 60

export function isValidHHMM(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export function parseHHMM(value: string | null | undefined, fallback: string): string {
  return typeof value === "string" && isValidHHMM(value) ? value : fallback
}

export function hhmmToMinutes(value: string): number {
  const [h, m] = value.split(":").map((x) => Number.parseInt(x, 10))
  return h * 60 + m
}

/** 新加坡时间（UTC+8，无夏令时）的当天分钟数 */
export function sgtMinutesOfDay(now: Date): number {
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes()
  return (utcMinutes + SGT_OFFSET_MINUTES) % (24 * 60)
}

/** 新加坡时间的星期（0=周日 … 6=周六） */
export function sgtDayOfWeek(now: Date): number {
  const shifted = new Date(now.getTime() + SGT_OFFSET_MINUTES * 60_000)
  return shifted.getUTCDay()
}

/** 新加坡时间日期键 YYYY-MM-DD */
export function sgtDateKey(now: Date): string {
  const shifted = new Date(now.getTime() + SGT_OFFSET_MINUTES * 60_000)
  return shifted.toISOString().slice(0, 10)
}

/** 由消息体与来源推导渠道事件类型 */
export function channelEventFromPayload(
  source: Pick<PushSourceMeta, "type"> | undefined,
  messageObj: Record<string, any>,
): ChannelEventType {
  const event = typeof messageObj?.event === "string" ? messageObj.event : ""
  switch (event) {
    case "following.new":
      return "following_update"
    case "monitor.down":
      return "monitor_down"
    case "monitor.up":
      return "monitor_up"
    case "heartbeat.missed":
      return "heartbeat_timeout"
    case "cert.expiry":
    case "domain.expiry":
      return "cert_expiry"
    case "scheduled":
      return "scheduled_push"
    case "digest":
      return "daily_digest"
    case "weekly_report":
      return "weekly_report"
  }
  switch (source?.type) {
    case "mcp":
      return "mcp_push"
    case "integration":
      return "integration"
    case "following":
      return "following_update"
    case "schedule":
      return "scheduled_push"
    case "digest":
      return "daily_digest"
    case "weekly_report":
      return "weekly_report"
    default:
      return "endpoint_push"
  }
}

export interface ChannelEventConfig {
  subscribedEvents: string | null
  silentEnabled: boolean
  silentStart: string | null
  silentEnd: string | null
}

/** null 或空数组视为全订阅（老渠道迁移后行为不变） */
export function parseSubscribedEvents(raw: string | null | undefined): ChannelEventType[] | null {
  if (raw === null || raw === undefined || raw.trim() === "") return null
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const list = parsed.filter((x): x is ChannelEventType =>
      (CHANNEL_EVENT_TYPES as readonly string[]).includes(x),
    )
    return list.length > 0 ? list : null
  } catch {
    return null
  }
}

export function isChannelSubscribed(raw: string | null | undefined, event: ChannelEventType): boolean {
  const list = parseSubscribedEvents(raw)
  if (list === null) return true
  return list.includes(event)
}

export function isInSilentPeriod(
  now: Date,
  config: Pick<ChannelEventConfig, "silentEnabled" | "silentStart" | "silentEnd">,
): boolean {
  if (!config.silentEnabled) return false
  const start = hhmmToMinutes(parseHHMM(config.silentStart, "22:00"))
  const end = hhmmToMinutes(parseHHMM(config.silentEnd, "08:00"))
  if (start === end) return false
  const current = sgtMinutesOfDay(now)
  if (start < end) return current >= start && current < end
  return current >= start || current < end
}

export type ChannelSendDecision = "send" | "skip" | "hold"

/** 发送层统一过滤：未订阅跳过、静默时段暂存；通道测试永远放行 */
export function resolveChannelSendDecision(
  config: ChannelEventConfig,
  event: ChannelEventType,
  now: Date,
  opts?: { test?: boolean },
): ChannelSendDecision {
  if (opts?.test) return "send"
  if (!isChannelSubscribed(config.subscribedEvents, event)) return "skip"
  if (isInSilentPeriod(now, config)) return "hold"
  return "send"
}

/** 每日到点判定：已过设定时间且当天（新加坡时间）未跑过 */
export function isDailyTimeDue(
  now: Date,
  timeHHMM: string,
  lastDateKey: string | null,
): boolean {
  const time = hhmmToMinutes(parseHHMM(timeHHMM, "09:00"))
  return sgtMinutesOfDay(now) >= time && sgtDateKey(now) !== lastDateKey
}

/** 每周到点判定：星期匹配且当天到点 */
export function isWeeklyTimeDue(
  now: Date,
  weekday: number,
  timeHHMM: string,
  lastDateKey: string | null,
): boolean {
  if (sgtDayOfWeek(now) !== weekday) return false
  return isDailyTimeDue(now, timeHHMM, lastDateKey)
}
