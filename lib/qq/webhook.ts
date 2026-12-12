import { fetchAppAccessToken, sendC2cText, QqApiError, type QqRuntimeEndpoints } from "./api"

export const QQ_SIGNATURE_ED25519_HEADER = "x-signature-ed25519"
export const QQ_SIGNATURE_TIMESTAMP_HEADER = "x-signature-timestamp"

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase()
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error("invalid hex")
  }
  const bytes = new Uint8Array(clean.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

/** QQ 官方机器人回调验签：Ed25519 签名，公钥为机器人的 AppSecret（hex），签名内容为 timestamp + 原始 body */
export async function verifyQqWebhookSignature(
  appSecret: string,
  timestamp: string,
  body: string,
  signatureHex: string,
): Promise<boolean> {
  try {
    if (!appSecret.trim() || !timestamp || !signatureHex.trim()) return false
    const key = await crypto.subtle.importKey(
      "raw",
      hexToBytes(appSecret) as BufferSource,
      { name: "Ed25519" },
      false,
      ["verify"],
    )
    const data = new TextEncoder().encode(`${timestamp}${body}`)
    return await crypto.subtle.verify("Ed25519", key, hexToBytes(signatureHex) as BufferSource, data)
  } catch {
    return false
  }
}

export interface QqWebhookC2c {
  msgId: string
  from: string
  content: string
}

export function parseC2cEvent(payload: unknown): QqWebhookC2c | null {
  if (!payload || typeof payload !== "object") return null
  const record = payload as Record<string, unknown>
  if (record.op !== 0 || record.t !== "C2C_MESSAGE_CREATE") return null
  const d = record.d
  if (!d || typeof d !== "object" || Array.isArray(d)) return null
  const data = d as Record<string, unknown>
  const author = data.author && typeof data.author === "object" ? (data.author as Record<string, unknown>) : {}
  const from = String(author.user_openid ?? author.id ?? "").trim()
  if (!from) return null
  const content = typeof data.content === "string" ? data.content.trim() : ""
  if (!content) return null
  return { msgId: typeof data.id === "string" ? data.id : "", from, content }
}

/** webhook 入站后的被动回复：优先带 msg_id 走被动回复窗口，窗口过期则退化为主动消息 */
export async function sendQqWebhookReply(
  credentials: { appId: string; appSecret: string },
  to: string,
  msgId: string,
  text: string,
  endpoints?: QqRuntimeEndpoints,
): Promise<void> {
  const token = await fetchAppAccessToken(credentials, endpoints)
  try {
    await sendC2cText(to, text, token.accessToken, { msgId, msgSeq: 1, endpoints })
  } catch (error) {
    if (error instanceof QqApiError && error.code === 40034005) {
      await sendC2cText(to, text, token.accessToken, { msgSeq: Math.floor(Math.random() * 1_000_000_000) + 1, endpoints })
      return
    }
    throw error
  }
}
