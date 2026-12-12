import { eq } from "drizzle-orm"
import { appSettings } from "@/lib/db/schema/push-history"
import type { PushDb } from "@/lib/push"

export const AI_COMMAND_ENABLED_KEY = "ai_command_enabled"
export const MUTE_UNTIL_KEY = "command_mute_until"
export const MUTE_STASH_KEY = "command_mute_stash"
export const CONFIRMED_INCIDENTS_KEY = "command_confirmed_incidents"

export const MAX_STASHED_PUSHES = 20
export const RATE_LIMIT_WINDOW_MS = 60_000
export const RATE_LIMIT_MAX = 6

export function rateLimitKey(channelId: string): string {
  return `command_rl.${channelId}`
}

async function readSetting(db: PushDb, key: string): Promise<string | null> {
  try {
    const row = await db.query.appSettings.findFirst({ where: eq(appSettings.key, key) })
    return row?.value ?? null
  } catch (error) {
    console.warn(`[commands] read setting ${key} failed`, error)
    return null
  }
}

async function writeSetting(db: PushDb, key: string, value: string): Promise<void> {
  const now = new Date().toISOString()
  await db
    .insert(appSettings)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: now } })
}

export async function isAiCommandEnabled(db: PushDb): Promise<boolean> {
  const raw = await readSetting(db, AI_COMMAND_ENABLED_KEY)
  return raw === null ? true : raw !== "0" && raw !== "false"
}

export async function setAiCommandEnabled(db: PushDb, enabled: boolean): Promise<void> {
  await writeSetting(db, AI_COMMAND_ENABLED_KEY, enabled ? "1" : "0")
}

export async function getMuteUntil(db: PushDb): Promise<number | null> {
  const raw = await readSetting(db, MUTE_UNTIL_KEY)
  if (!raw) return null
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : null
}

export async function isGlobalMuted(db: PushDb, now = Date.now()): Promise<boolean> {
  const until = await getMuteUntil(db)
  return until !== null && until > now
}

export async function setMuteUntil(db: PushDb, until: number): Promise<void> {
  await writeSetting(db, MUTE_UNTIL_KEY, new Date(until).toISOString())
}

export async function clearMute(db: PushDb): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, MUTE_UNTIL_KEY))
}

export interface StashedPush {
  title: string
  summary: string
  sourceLabel: string
  at: string
}

export async function stashMutedPush(db: PushDb, entry: StashedPush): Promise<void> {
  const raw = await readSetting(db, MUTE_STASH_KEY)
  let list: StashedPush[] = []
  try {
    const parsed = raw ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) list = parsed
  } catch {
    list = []
  }
  list.push(entry)
  if (list.length > MAX_STASHED_PUSHES) list = list.slice(-MAX_STASHED_PUSHES)
  await writeSetting(db, MUTE_STASH_KEY, JSON.stringify(list))
}

export async function takeMutedStash(db: PushDb): Promise<StashedPush[]> {
  const raw = await readSetting(db, MUTE_STASH_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as StashedPush[]) : []
  } catch {
    return []
  }
}

export async function clearMutedStash(db: PushDb): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, MUTE_STASH_KEY))
}

export async function getConfirmedIncidents(db: PushDb): Promise<Record<string, string>> {
  const raw = await readSetting(db, CONFIRMED_INCIDENTS_KEY)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, string>
  } catch {
    // 落空则视为无记录
  }
  return {}
}

export async function markIncidentsConfirmed(db: PushDb, ids: string[], now = new Date()): Promise<void> {
  const confirmed = await getConfirmedIncidents(db)
  for (const id of ids) confirmed[id] = now.toISOString()
  await writeSetting(db, CONFIRMED_INCIDENTS_KEY, JSON.stringify(confirmed))
}

export async function isRateLimited(db: PushDb, channelId: string, now = Date.now()): Promise<boolean> {
  const raw = await readSetting(db, rateLimitKey(channelId))
  let stamps: number[] = []
  try {
    const parsed = raw ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) stamps = parsed.filter((n) => typeof n === "number")
  } catch {
    stamps = []
  }
  const recent = stamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS)
  if (recent.length >= RATE_LIMIT_MAX) return true
  recent.push(now)
  await writeSetting(db, rateLimitKey(channelId), JSON.stringify(recent))
  return false
}
