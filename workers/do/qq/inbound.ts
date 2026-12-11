import type { QqConnection } from "./connection"
import {
  INBOX_KEY,
  LAST_INBOUND_KEY,
  MAX_INBOX,
  RECIPIENT_KEY,
  isRecord,
  trimText,
  type QqInboundMessage,
  type QqLastInbound,
  type QqRecipient,
} from "./protocol"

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

  const inbox = (await connection.storage().get<QqInboundMessage[]>(INBOX_KEY)) || []
  const timestamp = typeof d.timestamp === "string" ? Date.parse(d.timestamp) : Number.NaN
  inbox.unshift({
    id: msgId || `in_${Date.now()}`,
    from: sender,
    content,
    timestamp: Number.isFinite(timestamp) ? timestamp : Date.now(),
    receivedAt: Date.now(),
  })
  if (inbox.length > MAX_INBOX) inbox.length = MAX_INBOX
  await connection.storage().put(INBOX_KEY, inbox)

  // 绑定窗口内收到的第一条入站消息：记完接收人后结束窗口并断开
  if (connection.isBindingWindowActive()) {
    await connection.finishBindingWindow()
  }
}
