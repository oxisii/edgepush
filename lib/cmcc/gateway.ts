import { getCloudflareContext } from "@opennextjs/cloudflare"

export const CMCC_GATEWAY_INTERNAL_BASE = "https://cmcc-gateway.internal"

export interface CmccPendingSend {
  id: string
  kind: string
  to: string
  attempts: number
  status: string
  lastError: string | null
  createdAt: number
  updatedAt: number
}

export interface CmccGatewayStatus {
  ok: boolean
  service?: string
  mode?: string
  configured?: boolean
  connected?: boolean
  authenticated?: boolean
  hasRecipient?: boolean
  recipient?: { id: string; source: string; updatedAt: number | null } | null
  pendingSends?: number
  retainedSends?: CmccPendingSend[]
  lastConnectAt?: number | null
  lastDisconnectAt?: number | null
  lastActivityAt?: number | null
  lastPongAt?: number | null
  lastError?: string | null
  timestamp?: number
}

export interface CmccGatewayResult {
  ok: boolean
  code?: number
  message?: string
  data?: {
    messageId?: string
    status?: string
    to?: string
    recipientSource?: string
    mediaUrl?: unknown
  }
}

function getEnv(): CloudflareEnv {
  const { env } = getCloudflareContext()
  return env as CloudflareEnv
}

export const CMCC_API_KEY_HEADER = "X-CMCC-API-Key"

export function getCmccGatewayStub(channelId: string, env?: CloudflareEnv): DurableObjectStub {
  const target = env ?? getEnv()
  if (!target.CMCC_GATEWAY) {
    throw new Error("CMCC_GATEWAY Durable Object 绑定不存在，请检查 wrangler.jsonc 中的 durable_objects 配置")
  }
  const id = target.CMCC_GATEWAY.idFromName(`cmcc-${channelId}`)
  return target.CMCC_GATEWAY.get(id)
}

export function isCmccKeyConfigured(apiKey?: string | null): boolean {
  return Boolean(String(apiKey || "").trim())
}

export async function fetchCmccGateway(
  channelId: string,
  apiKey: string,
  path: string,
  init?: RequestInit,
  env?: CloudflareEnv,
): Promise<Response> {
  const stub = getCmccGatewayStub(channelId, env)
  const headers = new Headers(init?.headers)
  headers.set(CMCC_API_KEY_HEADER, apiKey)
  return stub.fetch(`${CMCC_GATEWAY_INTERNAL_BASE}${path}`, { ...init, headers })
}

export async function getCmccGatewayStatus(channelId: string, apiKey: string, env?: CloudflareEnv): Promise<CmccGatewayStatus> {
  const response = await fetchCmccGateway(channelId, apiKey, "/health", undefined, env)
  return (await response.json()) as CmccGatewayStatus
}

export async function connectCmccGateway(channelId: string, apiKey: string, env?: CloudflareEnv): Promise<{ ok: boolean; connected: boolean; authenticated: boolean; message?: string }> {
  const response = await fetchCmccGateway(channelId, apiKey, "/connect", { method: "POST" }, env)
  const data = (await response.json()) as { ok?: boolean; connected?: boolean; authenticated?: boolean; message?: string }
  return {
    ok: Boolean(data.ok),
    connected: Boolean(data.connected),
    authenticated: Boolean(data.authenticated),
    message: data.message,
  }
}

export async function pushCmccText(
  payload: { to?: string; title?: string; body: string },
  channelId: string,
  apiKey: string,
  env?: CloudflareEnv,
): Promise<CmccGatewayResult> {
  const response = await fetchCmccGateway(
    channelId,
    apiKey,
    "/push",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    env,
  )
  return (await response.json()) as CmccGatewayResult
}

export async function pushCmccMedia(
  payload: {
    to?: string
    mediaType: string
    content?: string
    mediaUrl: string
    thumbnailUrl?: string
    mediaFileName?: string
    mediaSize?: number
    mediaMimeType?: string
  },
  channelId: string,
  apiKey: string,
  env?: CloudflareEnv,
): Promise<CmccGatewayResult> {
  const response = await fetchCmccGateway(
    channelId,
    apiKey,
    "/api/media/send",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    env,
  )
  return (await response.json()) as CmccGatewayResult
}
