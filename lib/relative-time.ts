import { formatZoneDate, zoneParts } from "@/lib/timezone"

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

export const RELATIVE_DAY_LIMIT = 15

export function relativeTimeText(
  at: string | Date | null | undefined,
  timezone: string,
  now: Date = new Date(),
): string | null {
  if (at === null || at === undefined || at === "") return null
  const date = typeof at === "string" ? new Date(at) : at
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return null
  const diff = now.getTime() - date.getTime()
  if (diff < MINUTE_MS) return "刚刚"
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)} 分钟前`
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)} 小时前`

  const nowParts = zoneParts(timezone, now)
  const atParts = zoneParts(timezone, date)
  const zoneDays = Math.round(
    (Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day) -
      Date.UTC(atParts.year, atParts.month - 1, atParts.day)) /
      DAY_MS,
  )
  const days = Math.max(zoneDays, Math.floor(diff / DAY_MS))
  if (days <= RELATIVE_DAY_LIMIT) return `${days} 天前`
  return formatZoneDate(date, timezone).slice(0, 10)
}
