import type { CmccConnection } from "./connection"
import {
  RECIPIENT_KEY,
  normalizeInbound,
  parseFrame,
  type Recipient,
} from "./message-format"
import { INBOX_KEY, MAX_INBOX, appendInbox, isRecord, trimText } from "../shared"

export async function handleInbound(connection: CmccConnection, data: unknown): Promise<void> {
  let parsed: unknown
  try {
    parsed = await parseFrame(data)
  } catch {
    return
  }
  if (!isRecord(parsed)) return

  const type = String(parsed.type || "")

  if (type === "auth_ok") {
    connection.markAuthenticated()
    return
  }

  if (type === "auth_failed") {
    connection.failAuthentication(parsed.message)
    return
  }

  if (type === "pong") {
    connection.markPong()
    return
  }

  if (type === "ping") {
    if (connection.isOpen()) {
      connection.ws.send(JSON.stringify({ type: "pong" }))
    }
    return
  }

  if (type === "text_message" || type === "media_message" || type === "message") {
    const sender = String(parsed.from ?? parsed.phone ?? "").trim()
    if (!sender) return
    const message = normalizeInbound(parsed, sender)
    await connection.storage().put(RECIPIENT_KEY, {
      id: sender,
      source: "inbound",
      updatedAt: Date.now(),
      messageId: message.id,
      lastContent: trimText(message.content, 300),
    } satisfies Recipient)
    await appendInbox(connection.storage(), INBOX_KEY, message, MAX_INBOX)
  }
}
