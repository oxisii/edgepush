import type { CmccConnection } from "./connection"
import { randomId } from "./message-format"

export async function sendText(connection: CmccConnection, to: string, content: string): Promise<string> {
  await connection.ensureConnected()
  if (!connection.isOpen()) throw new Error("CMCC WebSocket 尚未连接")
  const messageId = randomId("msg")
  connection.ws.send(JSON.stringify({ type: "send", apiKey: connection.cmccApiKey, to, content, messageId }))
  return messageId
}

export async function sendMedia(
  connection: CmccConnection,
  message: {
    to: string
    mediaType: unknown
    content?: unknown
    mediaUrl: unknown
    thumbnailUrl?: unknown
    mediaFileName?: unknown
    mediaSize?: unknown
    mediaMimeType?: unknown
  },
): Promise<{ messageId: string }> {
  await connection.ensureConnected()
  if (!connection.isOpen()) throw new Error("CMCC WebSocket 尚未连接")
  const messageId = randomId("msg")
  const payload: Record<string, unknown> = {
    type: "send",
    apiKey: connection.cmccApiKey,
    to: message.to,
    mediaType: message.mediaType,
    content: message.content || "",
    mediaUrl: message.mediaUrl,
    messageId,
  }
  for (const field of ["thumbnailUrl", "mediaFileName", "mediaSize", "mediaMimeType"] as const) {
    const value = message[field]
    if (value != null && value !== "") payload[field] = value
  }
  connection.ws.send(JSON.stringify(payload))
  return { messageId }
}

export async function uploadMedia(connection: CmccConnection, file: File): Promise<{ mediaUrl: unknown }> {
  if (!connection.cmccApiKey) {
    throw new Error("CMCC_API_KEY 未配置。请在 Worker Secret 中设置 CMCC_API_KEY")
  }
  const form = new FormData()
  form.append("file", file, file.name || "upload.bin")
  form.append("apiKey", connection.cmccApiKey)
  const response = await fetch(`${connection.uploadBaseUrl}/upload`, { method: "POST", body: form })
  let result: Record<string, unknown>
  try {
    result = (await response.json()) as Record<string, unknown>
  } catch {
    throw new Error(`CMCC upload 返回非 JSON，HTTP ${response.status}`)
  }
  if (!response.ok || Number(result.code) !== 10200 || !result.data) {
    throw new Error(`CMCC upload 失败：HTTP ${response.status}, code=${String(result.code ?? "unknown")}, message=${String(result.message ?? "unknown")}`)
  }
  return { mediaUrl: result.data }
}
