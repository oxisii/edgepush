import type { PushSourceMeta } from "@/lib/push-history"
import { isInDailyWindow, minutesOfDayInZone, zoneParts } from "@/lib/timezone"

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
  daily_digest: "系统日报",
  weekly_report: "每周报告",
  integration: "集成事件",
  scheduled_push: "定时推送",
  endpoint_push: "接口推送",
  mcp_push: "MCP 推送",
}

export const CHANNEL_EVENT_GROUPS = [
  "monitor",
  "heartbeat_timeout",
  "cert_expiry",
  "following_update",
  "report",
  "push",
] as const
export type ChannelEventGroup = (typeof CHANNEL_EVENT_GROUPS)[number]

export const CHANNEL_EVENT_GROUP_LABELS: Record<ChannelEventGroup, string> = {
  monitor: "监控告警",
  heartbeat_timeout: "心跳超时",
  cert_expiry: "证书到期",
  following_update: "追踪更新",
  report: "报告",
  push: "推送",
}

const LEGACY_EVENT_GROUP: Record<ChannelEventType, ChannelEventGroup> = {
  monitor_down: "monitor",
  monitor_up: "monitor",
  heartbeat_timeout: "heartbeat_timeout",
  cert_expiry: "cert_expiry",
  following_update: "following_update",
  daily_digest: "report",
  weekly_report: "report",
  integration: "push",
  scheduled_push: "push",
  endpoint_push: "push",
  mcp_push: "push",
}

export function channelEventGroup(event: ChannelEventType): ChannelEventGroup {
  return LEGACY_EVENT_GROUP[event]
}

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

export function zoneMinutesOfDay(timeZone: string, now: Date): number {
  return minutesOfDayInZone(timeZone, now)
}

export function zoneDayOfWeek(timeZone: string, now: Date): number {
  const parts = zoneParts(timeZone, now)
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay()
}

export function zoneDateKey(timeZone: string, now: Date): string {
  const parts = zoneParts(timeZone, now)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
}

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

export function parseSubscribedEvents(raw: string | null | undefined): ChannelEventGroup[] | null {
  if (raw === null || raw === undefined || raw.trim() === "") return null
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const groups: ChannelEventGroup[] = []
    for (const x of parsed) {
      if (typeof x !== "string") continue
      const group = (CHANNEL_EVENT_GROUPS as readonly string[]).includes(x)
        ? (x as ChannelEventGroup)
        : (CHANNEL_EVENT_TYPES as readonly string[]).includes(x)
          ? LEGACY_EVENT_GROUP[x as ChannelEventType]
          : null
      if (group && !groups.includes(group)) groups.push(group)
    }
    return groups.length > 0 ? groups : null
  } catch {
    return null
  }
}

export function normalizeSubscribedEventsJson(raw: string | null | undefined): string | null {
  const groups = parseSubscribedEvents(raw)
  return groups === null ? null : JSON.stringify(groups)
}

export function isChannelSubscribed(raw: string | null | undefined, event: ChannelEventType): boolean {
  const list = parseSubscribedEvents(raw)
  if (list === null) return true
  return list.includes(channelEventGroup(event))
}

export function isInSilentPeriod(
  timeZone: string,
  now: Date,
  config: Pick<ChannelEventConfig, "silentEnabled" | "silentStart" | "silentEnd">,
): boolean {
  if (!config.silentEnabled) return false
  const start = hhmmToMinutes(parseHHMM(config.silentStart, "22:00"))
  const end = hhmmToMinutes(parseHHMM(config.silentEnd, "08:00"))
  return isInDailyWindow(minutesOfDayInZone(timeZone, now), start, end)
}

export type ChannelSendDecision = "send" | "skip" | "hold"

export function resolveChannelSendDecision(
  timeZone: string,
  config: ChannelEventConfig,
  event: ChannelEventType,
  now: Date,
  opts?: { test?: boolean },
): ChannelSendDecision {
  if (opts?.test) return "send"
  if (!isChannelSubscribed(config.subscribedEvents, event)) return "skip"
  if (isInSilentPeriod(timeZone, now, config)) return "hold"
  return "send"
}

export function isDailyTimeDue(
  timeZone: string,
  now: Date,
  timeHHMM: string,
  lastDateKey: string | null,
): boolean {
  const time = hhmmToMinutes(parseHHMM(timeHHMM, "09:00"))
  return minutesOfDayInZone(timeZone, now) >= time && zoneDateKey(timeZone, now) !== lastDateKey
}

export function isWeeklyTimeDue(
  timeZone: string,
  now: Date,
  weekday: number,
  timeHHMM: string,
  lastDateKey: string | null,
): boolean {
  if (zoneDayOfWeek(timeZone, now) !== weekday) return false
  return isDailyTimeDue(timeZone, now, timeHHMM, lastDateKey)
}
