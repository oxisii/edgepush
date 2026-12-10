import type { QqHost } from "./connection"
import { RECIPIENT_KEY, type QqRecipient } from "./protocol"

export function fallbackRecipient(env: { QQ_DEFAULT_RECIPIENT?: string }): string {
  return String(env.QQ_DEFAULT_RECIPIENT || "").trim()
}

export async function resolveRecipient(host: QqHost, explicitTo: unknown): Promise<QqRecipient | null> {
  const direct = String(explicitTo ?? "").trim()
  if (direct) {
    return { id: direct, source: "request", updatedAt: Date.now() }
  }
  const stored = await host.storage.get<QqRecipient>(RECIPIENT_KEY)
  if (stored?.id) return stored
  const fallback = fallbackRecipient(host.env)
  if (fallback) {
    return { id: fallback, source: "env", updatedAt: null }
  }
  return null
}

export async function requireRecipient(host: QqHost, explicitTo: unknown): Promise<QqRecipient> {
  const recipient = await resolveRecipient(host, explicitTo)
  if (!recipient?.id) {
    throw new Error("尚无默认接收人。请先用手机 QQ 扫码加机器人为好友并发一条消息，完成绑定后再推送")
  }
  return recipient
}
