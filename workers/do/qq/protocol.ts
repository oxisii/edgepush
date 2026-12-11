// QQ 官方机器人网关（WebSocket）协议常量与纯函数
// 文档：bot.q.qq.com/wiki，api-v2 事件订阅与通知 / 使用 Websocket 接入

export const OP_DISPATCH = 0
export const OP_HEARTBEAT = 1
export const OP_IDENTIFY = 2
export const OP_RESUME = 6
export const OP_RECONNECT = 7
export const OP_INVALID_SESSION = 9
export const OP_HELLO = 10
export const OP_HEARTBEAT_ACK = 11

// GROUP_AND_C2C_EVENT (1<<25)，覆盖 C2C_MESSAGE_CREATE 与 GROUP_AT_MESSAGE_CREATE
export const INTENT_GROUP_AND_C2C = 1 << 25

export const CREDENTIALS_KEY = "qqCredentials"
export const ACCESS_TOKEN_KEY = "qqAccessToken"
export const RECIPIENT_KEY = "currentRecipient"
export const LAST_INBOUND_KEY = "lastInbound"
// 主动消息的 msg_seq 持久化计数器：QQ 按 msg_seq 去重，每次主动发送都要用新序号，否则重复发送报 40054005
export const MSG_SEQ_KEY = "sendMsgSeq"
export const INBOX_KEY = "inbox"
export const BOT_INFO_KEY = "botInfo"

export const MAX_INBOX = 100
export const MAX_TEXT_LENGTH = 4000
// 被动回复窗口官方文档为 60 分钟，留 5 分钟余量
export const PASSIVE_REPLY_WINDOW_MS = 55 * 60_000

export const HELLO_TIMEOUT_MS = 15_000
export const READY_TIMEOUT_MS = 15_000
export const TOKEN_REFRESH_LEEWAY_MS = 60_000
// 按需连接：平时不连网关，换接收人时开一个绑定窗口，窗口内收一条入站即记接收人
export const BINDING_WINDOW_KEY = "bindingWindow"
export const BINDING_WINDOW_MS = 10 * 60_000

export interface QqBindingWindow {
  until: number
}

export interface GatewayFrame {
  op: number
  s: number | null
  t: string | null
  d: unknown
}

export function parseGatewayFrame(data: unknown): GatewayFrame | null {
  let text: string
  if (typeof data === "string") {
    text = data
  } else if (data instanceof ArrayBuffer) {
    text = new TextDecoder().decode(data)
  } else if (ArrayBuffer.isView(data)) {
    text = new TextDecoder().decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  } else if (typeof Blob !== "undefined" && data instanceof Blob) {
    return null
  } else {
    text = String(data)
  }
  try {
    const value = JSON.parse(text) as Record<string, unknown>
    if (value === null || typeof value !== "object" || Array.isArray(value)) return null
    return {
      op: typeof value.op === "number" ? value.op : -1,
      s: typeof value.s === "number" ? value.s : null,
      t: typeof value.t === "string" ? value.t : null,
      d: value.d ?? null,
    }
  } catch {
    return null
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function trimText(value: unknown, max = 4000): string {
  if (value == null) return ""
  const text = String(value)
  return text.length > max ? `${text.slice(0, max)}…` : text
}

export interface QqCredentials {
  appId: string
  appSecret: string
}

export interface QqStoredToken {
  accessToken: string
  expiresAt: number
}

export interface QqRecipient {
  id: string
  source: "env" | "request" | "inbound"
  updatedAt: number | null
  messageId?: string
  lastContent?: string
}

export interface QqInboundMessage {
  id: string
  from: string
  content: string
  timestamp: number
  receivedAt: number
}

export interface QqLastInbound {
  msgId: string
  from: string
  content: string
  at: number
  seq: number
}

export interface QqBotInfo {
  id: string
  name: string
  avatar: string
  uin: string | null
  shareUrl: string
  addFriendLink: string | null
  fetchedAt: number
}
