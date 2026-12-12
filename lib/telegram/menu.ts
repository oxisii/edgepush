import { eq } from "drizzle-orm"
import { commandAllowedForTier } from "@/lib/commands/binding"
import type { CommandName } from "@/lib/commands/parser"
import { appSettings } from "@/lib/db/schema/push-history"
import type { McpKeyTier } from "@/lib/db/schema/mcp-keys"
import type { PushDb } from "@/lib/push"
import {
  deleteTelegramCommands,
  setTelegramCommands,
  type TelegramCommandEntry,
  type TelegramCommandScope,
} from "./api"

interface TierMenuEntry extends TelegramCommandEntry {
  name: CommandName
}

const FULL_MENU: TierMenuEntry[] = [
  { name: "status", command: "status", description: "Monitors and trackers overview" },
  { name: "monitor", command: "monitors", description: "Monitor list and status" },
  { name: "track", command: "following", description: "Trackers and latest updates" },
  { name: "confirm", command: "recent", description: "Latest alerts, acknowledge the newest" },
  { name: "test", command: "test", description: "Send a test push to this channel" },
  { name: "mute", command: "mute", description: "Mute for a while, e.g. /mute 30" },
  { name: "resume", command: "resume", description: "End mute early" },
  { name: "help", command: "help", description: "Show all commands" },
]

function toEntry(entry: TierMenuEntry): TelegramCommandEntry {
  return { command: entry.command, description: entry.description }
}

export const TELEGRAM_COMMAND_MENU: TelegramCommandEntry[] = FULL_MENU.map(toEntry)

export const UNBOUND_TELEGRAM_MENU: TelegramCommandEntry[] = [
  { command: "bind", description: "Bind an MCP key" },
  { command: "help", description: "Show all commands" },
]

type TelegramMenuAccess = "owner" | "unbound" | McpKeyTier

export function telegramMenuFor(access: TelegramMenuAccess): TelegramCommandEntry[] {
  if (access === "unbound") return UNBOUND_TELEGRAM_MENU
  if (access === "owner") return TELEGRAM_COMMAND_MENU
  return FULL_MENU.filter((entry) => commandAllowedForTier(entry.name, access)).map(toEntry)
}

export function telegramChatScope(chatId: string): TelegramCommandScope {
  return { type: "chat", chat_id: String(chatId) }
}

export const MENU_ACCESS_KEY = "telegram_menu_access"
export const MAX_MENU_ACCESS_CHATS = 100

type MenuAccessMap = Record<string, { access: string; at: string }>

function menuAccessChatKey(channelId: string, chatId: string): string {
  return `${channelId}:${chatId}`
}

async function readMenuAccessMap(db: PushDb): Promise<MenuAccessMap> {
  try {
    const row = await db.query.appSettings.findFirst({ where: eq(appSettings.key, MENU_ACCESS_KEY) })
    if (!row?.value) return {}
    const parsed = JSON.parse(row.value)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    const map: MenuAccessMap = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const entry = value as { access?: unknown; at?: unknown } | null
      if (!entry || typeof entry.access !== "string" || typeof entry.at !== "string") continue
      map[key] = { access: entry.access, at: entry.at }
    }
    return map
  } catch (error) {
    console.warn("[telegram] read menu access failed", error)
    return {}
  }
}

async function writeMenuAccess(db: PushDb, chatKey: string, access: string): Promise<void> {
  const map = await readMenuAccessMap(db)
  map[chatKey] = { access, at: new Date().toISOString() }
  const kept = Object.entries(map)
    .sort((a, b) => Date.parse(a[1].at) - Date.parse(b[1].at))
    .slice(-MAX_MENU_ACCESS_CHATS)
  const now = new Date().toISOString()
  const value = JSON.stringify(Object.fromEntries(kept))
  await db
    .insert(appSettings)
    .values({ key: MENU_ACCESS_KEY, value, updatedAt: now })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: now } })
}

export async function resetTelegramChatMenu(botToken: string, chatId: string): Promise<boolean> {
  if (!String(botToken || "").trim()) return false
  try {
    await deleteTelegramCommands(botToken, telegramChatScope(chatId))
    return true
  } catch (error) {
    console.warn("[telegram] reset chat menu failed", error)
    return false
  }
}

export async function syncTelegramChatMenu(
  db: PushDb,
  params: { botToken: string; channelId: string; chatId: string; access: TelegramMenuAccess },
): Promise<boolean> {
  if (!String(params.botToken || "").trim()) return false
  const chatKey = menuAccessChatKey(params.channelId, params.chatId)
  const map = await readMenuAccessMap(db)
  if (map[chatKey]?.access === params.access) return false
  try {
    if (params.access === "unbound") {
      await deleteTelegramCommands(params.botToken, telegramChatScope(params.chatId))
    } else {
      await setTelegramCommands(
        params.botToken,
        telegramMenuFor(params.access),
        telegramChatScope(params.chatId),
      )
    }
    await writeMenuAccess(db, chatKey, params.access)
    return true
  } catch (error) {
    console.warn("[telegram] sync chat menu failed", error)
    return false
  }
}
