import type { CmccHost } from "./connection"
import { RECIPIENT_KEY, type Recipient } from "./message-format"

export function fallbackRecipient(env: CloudflareEnv): string {
  return String(env.CMCC_DEFAULT_RECIPIENT || "").trim()
}

export async function resolveRecipient(host: CmccHost, explicitTo: unknown): Promise<Recipient | null> {
  const direct = String(explicitTo ?? "").trim()
  if (direct) {
    return { id: direct, source: "request", updatedAt: Date.now() }
  }
  const stored = await host.storage.get<Recipient>(RECIPIENT_KEY)
  if (stored?.id) return stored
  const fallback = fallbackRecipient(host.env)
  if (fallback) {
    return { id: fallback, source: "env", updatedAt: null }
  }
  return null
}

export async function requireRecipient(host: CmccHost, explicitTo: unknown): Promise<Recipient> {
  const recipient = await resolveRecipient(host, explicitTo)
  if (!recipient?.id) {
    throw new Error("尚无默认接收人。请先让手机向该新消息 ClawBot 发一条消息，或在通道中填写接收人")
  }
  return recipient
}
