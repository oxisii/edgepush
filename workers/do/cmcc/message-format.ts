export const DEFAULT_CMCC_SERVER = "wss://5gvas01.cmicmaap.com/gtw-ai/openclaw/ws/msg"
export const DEFAULT_CMCC_UPLOAD = "https://5gvas01.cmicmaap.com/gtw-ai/openclaw/api"
export const DEFAULT_CMCC_VERSION = "2.0"

export const RECIPIENT_KEY = "currentRecipient"
export const INBOX_KEY = "inbox"
export const API_KEY_STORAGE_KEY = "cmccApiKey"
export const MAX_INBOX = 100

export const AUTH_TIMEOUT_MS = 10_000
export const HEARTBEAT_INTERVAL_MS = 15_000
export const PONG_TIMEOUT_MS = 45_000
export const RECONNECT_DELAY_MS = 3_000

export interface InboundMessage {
  id: unknown
  type: "text" | "media"
  from: string
  content: string
  timestamp: number
  receivedAt: number
  media?: Record<string, unknown>
}

export interface Recipient {
  id: string
  source: "env" | "request" | "inbound"
  updatedAt: number | null
  messageId?: unknown
  lastContent?: string
}

export function randomId(prefix = "msg"): string {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12)
  return `${prefix}_${Date.now()}_${suffix}`
}

export function trimText(value: unknown, max = 4000): string {
  if (value == null) return ""
  const text = String(value)
  return text.length > max ? `${text.slice(0, max)}…` : text
}

export async function parseFrame(data: unknown): Promise<unknown> {
  let text: string
  if (typeof data === "string") {
    text = data
  } else if (data instanceof Blob) {
    text = await data.text()
  } else if (data instanceof ArrayBuffer) {
    text = new TextDecoder().decode(data)
  } else if (ArrayBuffer.isView(data)) {
    text = new TextDecoder().decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  } else {
    text = String(data)
  }
  return JSON.parse(text) as unknown
}

export function isFrame(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function normalizeInbound(frame: Record<string, unknown>, sender: string): InboundMessage {
  const mediaType = frame.mediaType ?? (isFrame(frame.media) ? frame.media.type : undefined)
  const media = isFrame(frame.media) ? frame.media : {}
  return {
    id: frame.messageId ?? frame.id ?? randomId("in"),
    type: mediaType ? "media" : "text",
    from: sender,
    content: trimText(frame.content ?? frame.text ?? frame.message ?? "", 8000),
    timestamp: Number(frame.timestamp) || Date.now(),
    receivedAt: Date.now(),
    ...(mediaType
      ? {
          media: {
            type: mediaType,
            url: frame.mediaUrl ?? media.url,
            fileName: frame.mediaFileName ?? media.fileName,
            mimeType: frame.mediaMimeType ?? media.mimeType,
            size: frame.mediaSize ?? media.size,
            thumbnailUrl: frame.thumbnailUrl ?? media.thumbnailUrl,
          },
        }
      : {}),
  }
}

export function inferMediaType(mime = ""): string {
  const type = mime.toLowerCase()
  if (type.startsWith("image/")) return "IMAGE"
  if (type.startsWith("video/")) return "VIDEO"
  if (type.startsWith("audio/")) return "AUDIO"
  if (type.startsWith("text/")) return "TEXT"
  return "FILE"
}
