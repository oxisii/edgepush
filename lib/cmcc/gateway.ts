import { createGatewayClient } from "@/lib/gateway-client"

const CMCC_GATEWAY_INTERNAL_BASE = "https://cmcc-gateway.internal"

interface CmccPendingSend {
  id: string
  kind: string
  to: string
  attempts: number
  status: string
  lastError: string | null
  createdAt: number
  updatedAt: number
}

interface CmccGatewayStatus {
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

const CMCC_API_KEY_HEADER = "X-CMCC-API-Key"

const client = createGatewayClient<string>({
  internalBase: CMCC_GATEWAY_INTERNAL_BASE,
  bindingName: "CMCC_GATEWAY",
  prefix: "cmcc",
  bindingOf: (env) => env.CMCC_GATEWAY,
  applyAuth: (headers, apiKey) => {
    headers.set(CMCC_API_KEY_HEADER, apiKey)
  },
})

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
  return client.fetchGateway(channelId, apiKey, path, init, env)
}

export async function getCmccGatewayStatus(channelId: string, apiKey: string, env?: CloudflareEnv): Promise<CmccGatewayStatus> {
  const response = await client.fetchGateway(channelId, apiKey, "/health", undefined, env)
  return (await response.json()) as CmccGatewayStatus
}

export async function connectCmccGateway(channelId: string, apiKey: string, env?: CloudflareEnv): Promise<{ ok: boolean; connected: boolean; authenticated: boolean; message?: string }> {
  const data = (await (await client.fetchGateway(channelId, apiKey, "/connect", { method: "POST" }, env)).json()) as { ok?: boolean; connected?: boolean; authenticated?: boolean; message?: string }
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
  return (await client.pushJson(channelId, apiKey, "/push", payload, env)) as CmccGatewayResult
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
  return (await client.pushJson(channelId, apiKey, "/api/media/send", payload, env)) as CmccGatewayResult
}
