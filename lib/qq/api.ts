// QQ 官方机器人 OpenAPI 客户端（纯函数，便于本地替身实测）
// 文档核查（2026-12，bot.q.qq.com/wiki，api-v2）：
// - 2026-08-10 起官方接口域名统一为 https://api.bot.qq.com（旧域名 api.sgroup.qq.com 仍可用，沙箱 sandbox.api.sgroup.qq.com）
// - 换 token：POST /app/getAppAccessToken {appId, clientSecret} -> {access_token, expires_in}
// - 调用头：Authorization: QQBot <access_token>
// - 网关：GET /gateway -> {url: wss://...}
// - 发私聊：POST /v2/users/{user_openid}/messages {msg_type: 0, content, msg_id?, msg_seq?}
// - 机器人详情：GET /users/@me -> User {id, username, avatar, ...}
// - 加好友分享链接：POST /v2/generate_url_link -> {data: {url}}（url 内含 robot_appid 与 robot_uin）

export const QQ_DEFAULT_TOKEN_URL = "https://api.bot.qq.com/app/getAppAccessToken"
export const QQ_DEFAULT_API_BASE = "https://api.bot.qq.com"
export const QQ_SANDBOX_API_BASE = "https://sandbox.api.sgroup.qq.com"

// GROUP_AND_C2C_EVENT，覆盖 C2C_MESSAGE_CREATE（私聊）与 GROUP_AT_MESSAGE_CREATE（群@）
export const QQ_INTENT_GROUP_AND_C2C = 1 << 25

// 纯文本单条上限（官方文档 2000-4000 字量级，超长拆条）
export const QQ_MAX_TEXT_LENGTH = 4000

export interface QqRuntimeEndpoints {
  tokenUrl?: string
  apiBase?: string
}

export interface QqCredentials {
  appId: string
  appSecret: string
}

export class QqApiError extends Error {
  readonly status: number
  readonly code: number | null

  constructor(message: string, status = 0, code: number | null = null) {
    super(message)
    this.name = "QqApiError"
    this.status = status
    this.code = code
  }
}

export function resolveQqEndpoints(endpoints: QqRuntimeEndpoints = {}): Required<QqRuntimeEndpoints> {
  const tokenUrl = String(endpoints.tokenUrl || "").trim() || QQ_DEFAULT_TOKEN_URL
  const apiBase = String(endpoints.apiBase || "").trim().replace(/\/+$/, "") || QQ_DEFAULT_API_BASE
  return { tokenUrl, apiBase }
}

async function readJson(response: Response, limit = 256 * 1024): Promise<Record<string, unknown>> {
  const text = await response.text()
  if (text.length > limit) {
    throw new QqApiError("qq_response_too_large", response.status)
  }
  try {
    const value = JSON.parse(text) as unknown
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>
    }
    return { data: value }
  } catch {
    throw new QqApiError(`qq_invalid_json (HTTP ${response.status})`, response.status)
  }
}

function toErrorPayload(body: Record<string, unknown>, status: number): QqApiError {
  const code = typeof body.err_code === "number" ? body.err_code : typeof body.code === "number" ? body.code : null
  const message = typeof body.message === "string" && body.message ? body.message : typeof body.err_msg === "string" && body.err_msg ? body.err_msg : `HTTP ${status}`
  return new QqApiError(`QQ API ${message} (code=${code ?? "-"}, HTTP ${status})`, status, code)
}

export interface QqAccessToken {
  accessToken: string
  expiresIn: number
  expiresAt: number
}

export async function fetchAppAccessToken(
  credentials: QqCredentials,
  endpoints: QqRuntimeEndpoints = {},
  fetchImpl: typeof fetch = fetch,
): Promise<QqAccessToken> {
  const { tokenUrl } = resolveQqEndpoints(endpoints)
  const response = await fetchImpl(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appId: credentials.appId, clientSecret: credentials.appSecret }),
  })
  const body = await readJson(response)
  if (!response.ok || typeof body.access_token !== "string" || !body.access_token) {
    throw toErrorPayload(body, response.status)
  }
  const expiresIn = typeof body.expires_in === "number" ? body.expires_in : 7200
  return {
    accessToken: body.access_token,
    expiresIn,
    expiresAt: Date.now() + Math.max(0, expiresIn - 60) * 1000,
  }
}

export function qqAuthHeader(accessToken: string): string {
  return `QQBot ${accessToken}`
}

export async function qqApiRequest(
  path: string,
  accessToken: string,
  init: RequestInit = {},
  endpoints: QqRuntimeEndpoints = {},
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  const { apiBase } = resolveQqEndpoints(endpoints)
  const headers = new Headers(init.headers)
  headers.set("Authorization", qqAuthHeader(accessToken))
  if (init.body != null && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json; charset=utf-8")
  }
  const response = await fetchImpl(`${apiBase}${path}`, { ...init, headers })
  const body = await readJson(response)
  if (!response.ok || (typeof body.err_code === "number" && body.err_code !== 0)) {
    throw toErrorPayload(body, response.status)
  }
  return body
}

export async function getGatewayUrl(
  accessToken: string,
  endpoints?: QqRuntimeEndpoints,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const body = await qqApiRequest("/gateway", accessToken, { method: "GET" }, endpoints, fetchImpl)
  const url = typeof body.url === "string" ? body.url : ""
  if (!url.startsWith("wss://") && !url.startsWith("ws://")) {
    throw new QqApiError("QQ gateway 返回了无效的 wss 地址")
  }
  return url
}

export interface QqBotMe {
  id: string
  username: string
  avatar: string
}

export async function getBotMe(
  accessToken: string,
  endpoints?: QqRuntimeEndpoints,
  fetchImpl: typeof fetch = fetch,
): Promise<QqBotMe> {
  const body = await qqApiRequest("/users/@me", accessToken, { method: "GET" }, endpoints, fetchImpl)
  return {
    id: typeof body.id === "string" ? body.id : "",
    username: typeof body.username === "string" ? body.username : "",
    avatar: typeof body.avatar === "string" ? body.avatar : "",
  }
}

export async function generateShareUrl(
  accessToken: string,
  endpoints?: QqRuntimeEndpoints,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const body = await qqApiRequest("/v2/generate_url_link", accessToken, {
    method: "POST",
    body: JSON.stringify({}),
  }, endpoints, fetchImpl)
  const data = body.data
  const url = data !== null && typeof data === "object" && !Array.isArray(data) && typeof (data as Record<string, unknown>).url === "string"
    ? (data as Record<string, unknown>).url as string
    : ""
  if (!url) {
    throw new QqApiError("QQ generate_url_link 未返回分享链接")
  }
  return url
}

// 从官方分享链接里解析 robot_uin，例如 https://qun.qq.com/qunpro/robot/qunshare?robot_appid=xxx&robot_uin=12345678&data=yyy
export function parseRobotUinFromShareUrl(shareUrl: string): string | null {
  try {
    const url = new URL(shareUrl)
    const uin = url.searchParams.get("robot_uin") || ""
    return /^\d{5,12}$/.test(uin) ? uin : null
  } catch {
    return null
  }
}

// 手机 QQ 内打开机器人名片的公开 scheme（加好友入口）
export function buildAddFriendLink(uin: string): string {
  return `mqqapi://card/show_pslcard?src_type=internal&version=1&uin=${encodeURIComponent(uin)}`
}

export interface QqSendResult {
  id?: string
  timestamp?: string
  raw: Record<string, unknown>
}

export async function sendC2cText(
  userOpenid: string,
  content: string,
  accessToken: string,
  options: { msgId?: string; msgSeq?: number; endpoints?: QqRuntimeEndpoints; fetchImpl?: typeof fetch } = {},
): Promise<QqSendResult> {
  const fetchImpl = options.fetchImpl ?? fetch
  const payload: Record<string, unknown> = { msg_type: 0, content }
  if (options.msgId) {
    payload.msg_id = options.msgId
  }
  // 显式传了 msg_seq 就必须带上：主动消息没有 msg_id，靠 msg_seq 区分，缺省 1 会被 QQ 去重
  if (options.msgId || typeof options.msgSeq === "number") {
    payload.msg_seq = options.msgSeq ?? 1
  }
  const body = await qqApiRequest(
    `/v2/users/${encodeURIComponent(userOpenid)}/messages`,
    accessToken,
    { method: "POST", body: JSON.stringify(payload) },
    options.endpoints,
    fetchImpl,
  )
  return {
    id: typeof body.id === "string" ? body.id : undefined,
    timestamp: typeof body.timestamp === "string" ? body.timestamp : undefined,
    raw: body,
  }
}

// 超长文本拆条，单条不超过 max 字
export function splitText(text: string, max = QQ_MAX_TEXT_LENGTH): string[] {
  const normalized = String(text ?? "")
  if (normalized.length <= max) return normalized.length ? [normalized] : []
  const chunks: string[] = []
  let remaining = normalized
  while (remaining.length > max) {
    chunks.push(remaining.slice(0, max))
    remaining = remaining.slice(max)
  }
  if (remaining.length) chunks.push(remaining)
  return chunks
}
