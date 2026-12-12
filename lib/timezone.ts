import { eq } from "drizzle-orm"
import { appSettings } from "@/lib/db/schema/push-history"
import type { PushDb } from "@/lib/push"

export const DEFAULT_TIMEZONE = "Asia/Singapore"
export const TIMEZONE_SETTING_KEY = "app_timezone"

export interface ZoneParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

export interface WallTime {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second?: number
}

let activeTimezone = DEFAULT_TIMEZONE

export function setActiveTimezone(timezone: string): void {
  activeTimezone = normalizeTimezone(timezone)
}

export function getActiveTimezone(): string {
  return activeTimezone
}

export function isValidTimezone(timezone: string): boolean {
  if (typeof timezone !== "string" || !timezone.trim()) return false
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: timezone })
    return true
  } catch {
    return false
  }
}

export function normalizeTimezone(raw: string | null | undefined): string {
  const timezone = typeof raw === "string" ? raw.trim() : ""
  return isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE
}

export async function getTimezone(db: PushDb): Promise<string> {
  try {
    const row = await db.query.appSettings.findFirst({
      where: eq(appSettings.key, TIMEZONE_SETTING_KEY),
    })
    return normalizeTimezone(row?.value)
  } catch (error) {
    console.warn("[timezone] read timezone failed", error)
    return DEFAULT_TIMEZONE
  }
}

export async function setTimezone(db: PushDb, timezone: string): Promise<void> {
  const value = normalizeTimezone(timezone)
  const now = new Date().toISOString()
  await db
    .insert(appSettings)
    .values({ key: TIMEZONE_SETTING_KEY, value, updatedAt: now })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: now } })
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>()

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = partsFormatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
    partsFormatters.set(timeZone, formatter)
  }
  return formatter
}

export function zoneParts(timeZone: string, date: Date): ZoneParts {
  const parts = partsFormatter(normalizeTimezone(timeZone)).formatToParts(date)
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0)
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour"),
    minute: pick("minute"),
    second: pick("second"),
  }
}

export function getZoneOffsetMs(timeZone: string, date: Date): number {
  const parts = zoneParts(timeZone, date)
  const wallAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  return wallAsUtc - Math.floor(date.getTime() / 1000) * 1000
}

export function gmtOffsetLabel(timeZone: string, at: Date = new Date()): string {
  const offsetMinutes = Math.round(getZoneOffsetMs(timeZone, at) / 60000)
  const sign = offsetMinutes < 0 ? "-" : "+"
  const abs = Math.abs(offsetMinutes)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `GMT${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

export function formatZoneDate(date: Date | string, timeZone?: string): string {
  return formatInZone(date, timeZone, false)
}

export function formatZoneDateTime(date: Date | string, timeZone?: string): string {
  return formatInZone(date, timeZone, true)
}

function formatInZone(date: Date | string, timeZone: string | undefined, withSeconds: boolean): string {
  if (date === null || date === undefined || date === "") return "未知时间"
  const d = typeof date === "string" ? new Date(date) : date
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return "未知时间"
  const parts = zoneParts(timeZone ?? activeTimezone, d)
  const pad = (n: number) => String(n).padStart(2, "0")
  const base = `${parts.year}-${pad(parts.month)}-${pad(parts.day)} ${pad(parts.hour)}:${pad(parts.minute)}`
  return withSeconds ? `${base}:${pad(parts.second)}` : base
}

export function formatWallInput(timeZone: string, date: Date): string {
  const parts = zoneParts(timeZone, date)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`
}

export function parseWallTime(input: string): WallTime | null {
  if (typeof input !== "string") return null
  const match = input
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/)
  if (!match) return null
  const wall = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: match[6] !== undefined ? Number(match[6]) : 0,
  }
  if (wall.month < 1 || wall.month > 12 || wall.day < 1 || wall.day > 31) return null
  if (wall.hour > 23 || wall.minute > 59 || (wall.second ?? 0) > 59) return null
  return wall
}

export function zonedDateTimeToUtc(timeZone: string, wall: WallTime | string): Date | null {
  const parsed = typeof wall === "string" ? parseWallTime(wall) : wall
  if (!parsed) return null
  const zone = normalizeTimezone(timeZone)
  const wallAsUtc = Date.UTC(
    parsed.year,
    parsed.month - 1,
    parsed.day,
    parsed.hour,
    parsed.minute,
    parsed.second ?? 0,
  )
  let instant = wallAsUtc
  let previous = Number.NaN
  for (let i = 0; i < 6; i++) {
    const offset = getZoneOffsetMs(zone, new Date(instant))
    const next = wallAsUtc - offset
    if (next === instant) break
    if (next === previous) {
      instant = Math.max(instant, next)
      break
    }
    previous = instant
    instant = next
  }
  const result = new Date(instant)
  return Number.isNaN(result.getTime()) ? null : result
}

function wallDatePlusDays(wall: WallTime, days: number): WallTime {
  const shifted = new Date(Date.UTC(wall.year, wall.month - 1, wall.day + days))
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: wall.hour,
    minute: wall.minute,
    second: wall.second,
  }
}

function wallWeekday(wall: WallTime): number {
  return new Date(Date.UTC(wall.year, wall.month - 1, wall.day)).getUTCDay()
}

export function addLocalDaysUtc(timeZone: string, instant: Date, days: number): Date | null {
  const zone = normalizeTimezone(timeZone)
  const parts = zoneParts(zone, instant)
  const wall: WallTime = {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  }
  return zonedDateTimeToUtc(zone, wallDatePlusDays(wall, days))
}

export function minutesOfDayInZone(timeZone: string, instant: Date): number {
  const parts = zoneParts(timeZone, instant)
  return parts.hour * 60 + parts.minute
}

export function isInDailyWindow(
  currentMinutes: number,
  startMinutes: number,
  endMinutes: number,
): boolean {
  if (startMinutes === endMinutes) return false
  if (startMinutes < endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes
  }
  return currentMinutes >= startMinutes || currentMinutes < endMinutes
}

export function nextDailyOccurrenceUtc(
  timeZone: string,
  hour: number,
  minute: number,
  after: Date,
): Date | null {
  const zone = normalizeTimezone(timeZone)
  const parts = zoneParts(zone, after)
  const wall: WallTime = { year: parts.year, month: parts.month, day: parts.day, hour, minute, second: 0 }
  let candidate = zonedDateTimeToUtc(zone, wall)
  if (!candidate || candidate.getTime() <= after.getTime()) {
    candidate = zonedDateTimeToUtc(zone, wallDatePlusDays(wall, 1))
  }
  return candidate
}

export function nextWeeklyOccurrenceUtc(
  timeZone: string,
  weekday: number,
  hour: number,
  minute: number,
  after: Date,
): Date | null {
  const zone = normalizeTimezone(timeZone)
  const parts = zoneParts(zone, after)
  let wall: WallTime = { year: parts.year, month: parts.month, day: parts.day, hour, minute, second: 0 }
  let candidate: Date | null = null
  for (let i = 0; i < 9; i++) {
    if (wallWeekday(wall) === weekday) {
      const utc = zonedDateTimeToUtc(zone, wall)
      if (utc && utc.getTime() > after.getTime()) return utc
      candidate = utc ?? candidate
    }
    wall = wallDatePlusDays(wall, 1)
  }
  return candidate
}

const FALLBACK_TIMEZONES = [
  "Pacific/Honolulu",
  "America/Anchorage",
  "America/Los_Angeles",
  "America/Denver",
  "America/Phoenix",
  "America/Chicago",
  "America/New_York",
  "America/Toronto",
  "America/Vancouver",
  "America/Mexico_City",
  "America/Sao_Paulo",
  "America/Argentina/Buenos_Aires",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Lisbon",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Madrid",
  "Europe/Rome",
  "Europe/Amsterdam",
  "Europe/Stockholm",
  "Europe/Warsaw",
  "Europe/Athens",
  "Europe/Helsinki",
  "Europe/Istanbul",
  "Europe/Moscow",
  "Africa/Cairo",
  "Africa/Lagos",
  "Africa/Johannesburg",
  "Africa/Nairobi",
  "Asia/Dubai",
  "Asia/Tehran",
  "Asia/Karachi",
  "Asia/Kolkata",
  "Asia/Kathmandu",
  "Asia/Dhaka",
  "Asia/Yangon",
  "Asia/Bangkok",
  "Asia/Ho_Chi_Minh",
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Macau",
  "Asia/Taipei",
  "Asia/Singapore",
  "Asia/Kuala_Lumpur",
  "Asia/Manila",
  "Asia/Jakarta",
  "Asia/Seoul",
  "Asia/Tokyo",
  "Australia/Perth",
  "Australia/Darwin",
  "Australia/Brisbane",
  "Australia/Sydney",
  "Australia/Melbourne",
  "Australia/Adelaide",
  "Pacific/Auckland",
  "Pacific/Fiji",
  "UTC",
]

export interface TimezoneChoice {
  value: string
  label: string
}

let cachedChoices: TimezoneChoice[] | null = null

export function timezoneChoices(): TimezoneChoice[] {
  if (cachedChoices) return cachedChoices
  const names = supportedZoneNames()
  cachedChoices = names.map((zone) => ({
    value: zone,
    label: `${zone} (${gmtOffsetLabel(zone)})`,
  }))
  return cachedChoices
}

function supportedZoneNames(): string[] {
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] })
      .supportedValuesOf
    if (typeof supported === "function") {
      const zones = supported.call(Intl, "timeZone")
      if (Array.isArray(zones) && zones.length > 0) {
        return zones.includes(DEFAULT_TIMEZONE) ? [...zones] : [DEFAULT_TIMEZONE, ...zones]
      }
    }
  } catch {
    return [...FALLBACK_TIMEZONES]
  }
  return [...FALLBACK_TIMEZONES]
}
