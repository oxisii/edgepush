import { createGatewayClient } from "@/lib/gateway-client"

const QQ_GATEWAY_INTERNAL_BASE = "https://qq-gateway.internal"

const QQ_APP_ID_HEADER = "X-QQ-App-Id"
const QQ_APP_SECRET_HEADER = "X-QQ-App-Secret"

export interface QqCredentials {
  appId: string
  appSecret: string
}

interface QqPendingSend {
  id: string
  kind: string
  to: string
  attempts: number
  status: string
  lastError: string | null
  createdAt: number
  updatedAt: number
}

interface QqShortConnectState {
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

interface QqBotInfoResult {
  ok: boolean
  bot?: QqGatewayStatus["bot"]
  error?: string
}

const client = createGatewayClient<QqCredentials>({
  internalBase: QQ_GATEWAY_INTERNAL_BASE,
  bindingName: "QQ_GATEWAY",
  prefix: "qq",
  bindingOf: (env) => env.QQ_GATEWAY,
  applyAuth: (headers, credentials) => {
    headers.set(QQ_APP_ID_HEADER, credentials.appId)
    headers.set(QQ_APP_SECRET_HEADER, credentials.appSecret)
  },
})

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
  return client.fetchGateway(channelId, credentials, path, init, env)
}

export async function getQqGatewayStatus(channelId: string, credentials: QqCredentials, env?: CloudflareEnv): Promise<QqGatewayStatus> {
  const response = await client.fetchGateway(channelId, credentials, "/health", undefined, env)
  return (await response.json()) as QqGatewayStatus
}

export async function connectQqGateway(channelId: string, credentials: QqCredentials, env?: CloudflareEnv): Promise<{ ok: boolean; connected: boolean; ready: boolean; bindingWindow?: { active: boolean; until: number | null; remainingMs: number }; message?: string }> {
  const data = (await (await client.fetchGateway(channelId, credentials, "/connect", { method: "POST" }, env)).json()) as {
    ok?: boolean
    connected?: boolean
    ready?: boolean
    bindingWindow?: { active: boolean; until: number | null; remainingMs: number }
    message?: string
  }
  return {
    ok: Boolean(data.ok),
    connected: Boolean(data.connected),
    ready: Boolean(data.ready),
    bindingWindow: data.bindingWindow,
    message: data.message,
  }
}

export async function fetchQqBotInfo(channelId: string, credentials: QqCredentials, env?: CloudflareEnv): Promise<QqBotInfoResult> {
  return (await client.fetchGateway(channelId, credentials, "/bot-info", { method: "GET" }, env)).json() as Promise<QqBotInfoResult>
}

export async function pushQqText(
  payload: { to?: string; title?: string; body: string },
  channelId: string,
  credentials: QqCredentials,
  env?: CloudflareEnv,
): Promise<QqGatewayResult> {
  return (await client.pushJson(channelId, credentials, "/push", payload, env)) as QqGatewayResult
}
