import { outboundFetch, validateOutboundPlatformUrl } from "@/lib/outbound"

const TELEGRAM_API_BASE = "https://api.telegram.org"
const TELEGRAM_TEXT_LIMIT = 4000

export interface TelegramApiResponse<T> {
  ok: boolean
  result?: T
  description?: string
}

export interface TelegramCommandEntry {
  command: string
  description: string
}

export interface TelegramCommandScope {
  type: "default" | "all_private_chats" | "all_group_chats" | "chat"
  chat_id?: string
}

export interface TelegramWebhookInfo {
  url?: string
  has_custom_certificate?: boolean
  pending_update_count?: number
  last_error_date?: number
  last_error_message?: string
  max_connections?: number
  allowed_updates?: string[]
}

export async function callTelegramApi<T>(
  botToken: string,
  method: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const token = String(botToken || "").trim()
  if (!token) throw new Error("telegram_bot_token_missing")
  const apiUrl = `${TELEGRAM_API_BASE}/bot${token}/${method}`
  validateOutboundPlatformUrl("telegram", apiUrl)
  const response = await outboundFetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const data = (await response.json().catch(() => ({}))) as TelegramApiResponse<T>
  if (!response.ok || data.ok !== true) {
    throw new Error(data.description || `telegram_${method}_failed`)
  }
  return data.result as T
}

export async function sendTelegramText(botToken: string, chatId: string, text: string): Promise<void> {
  const content = String(text ?? "")
  if (!content.trim()) return
  for (let i = 0; i < content.length; i += TELEGRAM_TEXT_LIMIT) {
    await callTelegramApi(botToken, "sendMessage", {
      chat_id: chatId,
      text: content.slice(i, i + TELEGRAM_TEXT_LIMIT),
      disable_web_page_preview: true,
    })
  }
}

export async function setTelegramWebhook(
  botToken: string,
  url: string,
  secretToken: string,
): Promise<boolean> {
  return callTelegramApi<boolean>(botToken, "setWebhook", {
    url,
    secret_token: secretToken,
    allowed_updates: ["message", "edited_message"],
    drop_pending_updates: false,
  })
}

export async function deleteTelegramWebhook(botToken: string): Promise<boolean> {
  return callTelegramApi<boolean>(botToken, "deleteWebhook", { drop_pending_updates: false })
}

export async function getTelegramWebhookInfo(botToken: string): Promise<TelegramWebhookInfo> {
  return callTelegramApi<TelegramWebhookInfo>(botToken, "getWebhookInfo")
}

export async function setTelegramCommands(
  botToken: string,
  commands: TelegramCommandEntry[],
  scope?: TelegramCommandScope,
): Promise<boolean> {
  return callTelegramApi<boolean>(botToken, "setMyCommands", {
    commands,
    ...(scope ? { scope } : {}),
  })
}

export async function deleteTelegramCommands(
  botToken: string,
  scope?: TelegramCommandScope,
): Promise<boolean> {
  return callTelegramApi<boolean>(botToken, "deleteMyCommands", scope ? { scope } : {})
}
