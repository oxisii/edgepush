import { getCloudflareContext } from "@opennextjs/cloudflare"

export const QQ_GATEWAY_INTERNAL_BASE = "https://qq-gateway.internal"

export const QQ_APP_ID_HEADER = "X-QQ-App-Id"
export const QQ_APP_SECRET_HEADER = "X-QQ-App-Secret"

export interface QqCredentials {
  appId: string
  appSecret: string
}

export interface QqPendingSend {
  id: string
  kind: string
  to: string
  attempts: number
  status: string
  lastError: string | null
  createdAt: number
  updatedAt: number
}

export interface QqShortConnectState {
  failures: number
  pausedUntil: number
  lastSuccessAt: number | null
  lastError: string | null
}

export interface QqGatewayStatus {
  ok: boolean
  service?: string
  mode?: string
  configured?: boolean
  connected?: boolean
  ready?: boolean
  hasRecipient?: boolean
  recipient?: { id: string; source: string; updatedAt: number | null } | null
  bot?: {
    id: string
    name: string
    avatar: string
    uin: string | null
    shareUrl: string
    addFriendLink: string | null
    fetchedAt: number
  } | null
  bindingWindow?: { active: boolean; until: number | null; remainingMs: number }
  shortConnect?: QqShortConnectState
  pendingSends?: number
  retainedSends?: QqPendingSend[]
  lastConnectAt?: number | null
  lastDisconnectAt?: number | null
  lastHeartbeatAckAt?: number | null
  lastError?: string | null
  timestamp?: number
}

export interface QqGatewayResult {
  ok: boolean
  code?: number
  message?: string
  data?: {
    messageId?: string
    status?: string
    mode?: string
    to?: string
    recipientSource?: string
  }
}

export interface QqBotInfoResult {
  ok: boolean
  bot?: QqGatewayStatus["bot"]
  error?: string
}

function getEnv(): CloudflareEnv {
  const { env } = getCloudflareContext()
  return env as CloudflareEnv
}

export function getQqGatewayStub(channelId: string, env?: CloudflareEnv): DurableObjectStub {
  const target = env ?? getEnv()
  if (!target.QQ_GATEWAY) {
    throw new Error("QQ_GATEWAY Durable Object 绑定不存在，请检查 wrangler.jsonc 中的 durable_objects 配置")
  }
  const id = target.QQ_GATEWAY.idFromName(`qq-${channelId}`)
  return target.QQ_GATEWAY.get(id)
}

export function isQqConfigured(appId?: string | null, appSecret?: string | null): boolean {
  return Boolean(String(appId || "").trim() && String(appSecret || "").trim())
}

export async function fetchQqGateway(
  channelId: string,
  credentials: QqCredentials,
  path: string,
  init?: RequestInit,
  env?: CloudflareEnv,
): Promise<Response> {
  const stub = getQqGatewayStub(channelId, env)
  const headers = new Headers(init?.headers)
  headers.set(QQ_APP_ID_HEADER, credentials.appId)
  headers.set(QQ_APP_SECRET_HEADER, credentials.appSecret)
  return stub.fetch(`${QQ_GATEWAY_INTERNAL_BASE}${path}`, { ...init, headers })
}

export async function getQqGatewayStatus(channelId: string, credentials: QqCredentials, env?: CloudflareEnv): Promise<QqGatewayStatus> {
  const response = await fetchQqGateway(channelId, credentials, "/health", undefined, env)
  return (await response.json()) as QqGatewayStatus
}

export async function connectQqGateway(channelId: string, credentials: QqCredentials, env?: CloudflareEnv): Promise<{ ok: boolean; connected: boolean; ready: boolean; bindingWindow?: { active: boolean; until: number | null; remainingMs: number }; message?: string }> {
  const response = await fetchQqGateway(channelId, credentials, "/connect", { method: "POST" }, env)
  const data = (await response.json()) as { ok?: boolean; connected?: boolean; ready?: boolean; bindingWindow?: { active: boolean; until: number | null; remainingMs: number }; message?: string }
  return {
    ok: Boolean(data.ok),
    connected: Boolean(data.connected),
    ready: Boolean(data.ready),
    bindingWindow: data.bindingWindow,
    message: data.message,
  }
}

export async function fetchQqBotInfo(channelId: string, credentials: QqCredentials, env?: CloudflareEnv): Promise<QqBotInfoResult> {
  const response = await fetchQqGateway(channelId, credentials, "/bot-info", { method: "GET" }, env)
  return (await response.json()) as QqBotInfoResult
}

export async function pushQqText(
  payload: { to?: string; title?: string; body: string },
  channelId: string,
  credentials: QqCredentials,
  env?: CloudflareEnv,
): Promise<QqGatewayResult> {
  const response = await fetchQqGateway(
    channelId,
    credentials,
    "/push",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    env,
  )
  return (await response.json()) as QqGatewayResult
}
