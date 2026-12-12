import { isRecord, trimText } from "../shared"

export const DEFAULT_CMCC_SERVER = "wss://5gvas01.cmicmaap.com/gtw-ai/openclaw/ws/msg"
export const DEFAULT_CMCC_UPLOAD = "https://5gvas01.cmicmaap.com/gtw-ai/openclaw/api"
export const DEFAULT_CMCC_VERSION = "2.0"

export const RECIPIENT_KEY = "currentRecipient"
export const API_KEY_STORAGE_KEY = "cmccApiKey"

export const AUTH_TIMEOUT_MS = 10_000
// 按需连接：发完后空闲这么久自动断开
export const IDLE_DISCONNECT_MS = 25_000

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

export function normalizeInbound(frame: Record<string, unknown>, sender: string): InboundMessage {
  const mediaType = frame.mediaType ?? (isRecord(frame.media) ? frame.media.type : undefined)
  const media = isRecord(frame.media) ? frame.media : {}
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
