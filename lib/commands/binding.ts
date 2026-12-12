import { and, eq, sql } from "drizzle-orm"
import { appSettings } from "@/lib/db/schema/push-history"
import { channelKeyBindings } from "@/lib/db/schema/channel-key-bindings"
import { mcpKeys, type McpKey, type McpKeyTier } from "@/lib/db/schema/mcp-keys"
import { verifyMcpKey } from "@/lib/mcp/keys"
import type { PushDb } from "@/lib/push"
import { generateId } from "@/lib/utils"
import type { CommandName } from "./parser"

export const BIND_PENDING_TIMEOUT_MS = 5 * 60_000
export const BIND_MAX_FAILS = 5
export const BIND_CHANNEL_FAILS_MAX = 20
export const BIND_FAIL_WINDOW_MS = 10 * 60_000
export const BIND_LOCK_MS = 10 * 60_000

const BIND_WORD = "绑定"

function pendingKey(channelId: string, senderId: string): string {
  return `bind_pending.${channelId}.${senderId}`
}

function failKey(channelId: string, senderId: string): string {
  return `bind_fail.${channelId}.${senderId}`
}

function channelFailKey(channelId: string): string {
  return `bind_fail_chan.${channelId}`
}

async function readJsonSetting(db: PushDb, key: string): Promise<any | null> {
  try {
    const row = await db.query.appSettings.findFirst({ where: eq(appSettings.key, key) })
    if (!row?.value) return null
    return JSON.parse(row.value)
  } catch {
    return null
  }
}

async function writeJsonSetting(db: PushDb, key: string, value: unknown): Promise<void> {
  const now = new Date().toISOString()
  await db
    .insert(appSettings)
    .values({ key, value: JSON.stringify(value), updatedAt: now })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: JSON.stringify(value), updatedAt: now } })
}

async function removeSetting(db: PushDb, key: string): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, key))
}

export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const hash = async (s: string) => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))
    return new Uint8Array(digest)
  }
  const [ha, hb] = await Promise.all([hash(a), hash(b)])
  if (ha.length !== hb.length) return false
  let diff = 0
  for (let i = 0; i < ha.length; i++) diff |= ha[i] ^ hb[i]
  return diff === 0
}

export const verifyMcpKeyConstantTime = verifyMcpKey

export interface ChannelKeyBindingInfo {
  binding: typeof channelKeyBindings.$inferSelect
  key: McpKey
}

export async function getChannelKeyBinding(
  db: PushDb,
  channelId: string,
  senderId: string,
): Promise<ChannelKeyBindingInfo | null> {
  const binding = await db.query.channelKeyBindings.findFirst({
    where: and(eq(channelKeyBindings.channelId, channelId), eq(channelKeyBindings.senderId, senderId)),
  })
  if (!binding) return null
  const key = await db.query.mcpKeys.findFirst({ where: eq(mcpKeys.id, binding.mcpKeyId) })
  if (!key || !key.enabled) return null
  return { binding, key }
}

export async function createChannelKeyBinding(
  db: PushDb,
  channelId: string,
  senderId: string,
  mcpKeyId: string,
): Promise<void> {
  const now = new Date().toISOString()
  await db
    .insert(channelKeyBindings)
    .values({ id: generateId(), channelId, senderId, mcpKeyId, createdAt: now })
    .onConflictDoUpdate({
      target: [channelKeyBindings.channelId, channelKeyBindings.senderId],
      set: { mcpKeyId, createdAt: now },
    })
}

export async function deleteChannelKeyBinding(db: PushDb, id: string): Promise<void> {
  await db.delete(channelKeyBindings).where(eq(channelKeyBindings.id, id))
}

export async function deleteBindingsByMcpKey(db: PushDb, mcpKeyId: string): Promise<void> {
  await db.delete(channelKeyBindings).where(eq(channelKeyBindings.mcpKeyId, mcpKeyId))
}

export type BindRequest =
  | { kind: "start" }
  | { kind: "key"; key: string }
  | null

export function parseBindRequest(raw: string): BindRequest {
  const text = raw.trim()
  if (!text) return null
  const oneStep = text.match(/^\/\s*bind\s+(\S+)\s*$/i) ?? text.match(new RegExp(`^${BIND_WORD}\\s+(\\S+)\\s*$`))
  if (oneStep) return { kind: "key", key: oneStep[1] }
  const bare = text.match(/^\/\s*bind\s*$/i) ?? text.match(new RegExp(`^${BIND_WORD}\\s*$`))
  if (bare) return { kind: "start" }
  return null
}

export async function startBindPending(db: PushDb, channelId: string, senderId: string, now = Date.now()): Promise<void> {
  await writeJsonSetting(db, pendingKey(channelId, senderId), { expiresAt: now + BIND_PENDING_TIMEOUT_MS })
}

export async function getBindPending(db: PushDb, channelId: string, senderId: string, now = Date.now()): Promise<boolean> {
  const pending = await readJsonSetting(db, pendingKey(channelId, senderId))
  if (!pending || typeof pending.expiresAt !== "number") return false
  if (pending.expiresAt <= now) {
    await removeSetting(db, pendingKey(channelId, senderId))
    return false
  }
  return true
}

export async function clearBindPending(db: PushDb, channelId: string, senderId: string): Promise<void> {
  await removeSetting(db, pendingKey(channelId, senderId))
}

interface BindFailState {
  s: number
  c: number
  l: number
  lockedUntil?: number
}

async function readBindFail(db: PushDb, key: string): Promise<BindFailState> {
  const raw = await readJsonSetting(db, key)
  if (raw && typeof raw.l === "number" && typeof raw.c === "number" && typeof raw.s === "number") {
    return { s: raw.s, c: raw.c, l: raw.l }
  }
  if (raw && typeof raw.lockedUntil === "number") {
    return { s: 0, c: 0, l: raw.lockedUntil }
  }
  return { s: 0, c: 0, l: 0 }
}

function isLockedState(state: BindFailState, now: number): boolean {
  return state.l > now
}

export async function isBindLocked(db: PushDb, channelId: string, senderId: string, now = Date.now()): Promise<boolean> {
  return isLockedState(await readBindFail(db, failKey(channelId, senderId)), now)
}

export async function isChannelBindLocked(db: PushDb, channelId: string, now = Date.now()): Promise<boolean> {
  return isLockedState(await readBindFail(db, channelFailKey(channelId)), now)
}

async function consumeBindFailCount(
  db: PushDb,
  key: string,
  max: number,
  now: number,
): Promise<{ count: number; locked: boolean; remaining: number }> {
  const bucket = Math.floor(now / BIND_FAIL_WINDOW_MS)
  const rows = await db.all<{ c: number; l: number }>(sql`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (${key}, json_object('s', ${bucket}, 'c', 1, 'l', 0), ${new Date(now).toISOString()})
    ON CONFLICT (key) DO UPDATE SET
      value = CASE
        WHEN json_extract(app_settings.value, '$.l') > ${now} THEN app_settings.value
        WHEN json_extract(app_settings.value, '$.s') = ${bucket}
          THEN json_set(
            json_set(app_settings.value, '$.c', json_extract(app_settings.value, '$.c') + 1),
            '$.l', CASE WHEN json_extract(app_settings.value, '$.c') + 1 >= ${max}
              THEN ${now + BIND_LOCK_MS} ELSE json_extract(app_settings.value, '$.l') END)
        ELSE json_object('s', ${bucket}, 'c', 1, 'l', 0)
      END,
      updated_at = excluded.updated_at
    RETURNING json_extract(value, '$.c') AS c, json_extract(value, '$.l') AS l
  `)
  const count = Number(rows[0]?.c ?? 1)
  const lockedUntil = Number(rows[0]?.l ?? 0)
  return {
    count,
    locked: lockedUntil > now || count >= max,
    remaining: Math.max(0, max - count),
  }
}

export async function recordBindFailure(
  db: PushDb,
  channelId: string,
  senderId: string,
  now = Date.now(),
): Promise<{ locked: boolean; remaining: number }> {
  const sender = await consumeBindFailCount(db, failKey(channelId, senderId), BIND_MAX_FAILS, now)
  const channel = await consumeBindFailCount(db, channelFailKey(channelId), BIND_CHANNEL_FAILS_MAX, now)
  return { locked: sender.locked || channel.locked, remaining: sender.remaining }
}

export async function clearBindFailures(db: PushDb, channelId: string, senderId: string): Promise<void> {
  await removeSetting(db, failKey(channelId, senderId))
}

const FULL_ONLY_COMMANDS: ReadonlySet<CommandName> = new Set([
  "status",
  "monitor",
  "track",
  "confirm",
  "mute",
  "resume",
])

export function commandAllowedForTier(name: CommandName, tier: McpKeyTier): boolean {
  if (tier === "full") return true
  return !FULL_ONLY_COMMANDS.has(name)
}
