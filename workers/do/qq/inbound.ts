import type { QqConnection } from "./connection"
import {
  LAST_INBOUND_KEY,
  RECIPIENT_KEY,
  type QqLastInbound,
  type QqRecipient,
} from "./protocol"
import { INBOX_KEY, MAX_INBOX, appendInbox, isRecord, trimText } from "../shared"

// 处理网关 Dispatch 事件；第一版只关心 C2C_MESSAGE_CREATE（私聊），用于登记默认接收人
export async function handleDispatch(connection: QqConnection, t: string | null, d: unknown): Promise<void> {
  if (t !== "C2C_MESSAGE_CREATE") return
  if (!isRecord(d)) return
  const author = isRecord(d.author) ? d.author : {}
  const sender = String(author.user_openid ?? author.id ?? "").trim()
  if (!sender) return

  const msgId = typeof d.id === "string" ? d.id : ""
  const content = trimText(d.content, 2000)

  await connection.storage().put(RECIPIENT_KEY, {
    id: sender,
    source: "inbound",
    updatedAt: Date.now(),
    messageId: msgId || undefined,
    lastContent: trimText(d.content, 300),
  } satisfies QqRecipient)

  await connection.storage().put(LAST_INBOUND_KEY, {
    msgId,
    from: sender,
    content,
    at: Date.now(),
    seq: 0,
  } satisfies QqLastInbound)

  const timestamp = typeof d.timestamp === "string" ? Date.parse(d.timestamp) : Number.NaN
  await appendInbox(connection.storage(), INBOX_KEY, {
    id: msgId || `in_${Date.now()}`,
    from: sender,
    content,
    timestamp: Number.isFinite(timestamp) ? timestamp : Date.now(),
    receivedAt: Date.now(),
  }, MAX_INBOX)

  // 绑定窗口内收到的第一条入站消息：记完接收人后结束窗口并断开
  if (connection.isBindingWindowActive()) {
    await connection.finishBindingWindow()
  }
}

// webhook 回调入站（与网关 Dispatch 走同样的人库逻辑，额外带 msg_id 供被动回复）
export async function handleWebhookC2c(
  connection: QqConnection,
  values: { msgId: string; from: string; content: string },
): Promise<void> {
  const sender = values.from.trim()
  if (!sender) return
  const msgId = values.msgId.trim()
  const content = trimText(values.content, 2000)

  await connection.storage().put(RECIPIENT_KEY, {
    id: sender,
    source: "inbound",
    updatedAt: Date.now(),
    messageId: msgId || undefined,
    lastContent: trimText(values.content, 300),
  } satisfies QqRecipient)

  await connection.storage().put(LAST_INBOUND_KEY, {
    msgId,
    from: sender,
    content,
    at: Date.now(),
    seq: 0,
  } satisfies QqLastInbound)

  await appendInbox(connection.storage(), INBOX_KEY, {
    id: msgId || `in_${Date.now()}`,
    from: sender,
    content,
    timestamp: Date.now(),
    receivedAt: Date.now(),
  }, MAX_INBOX)
}
