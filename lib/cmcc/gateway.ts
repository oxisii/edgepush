import { getCloudflareContext } from "@opennextjs/cloudflare"

export const CMCC_GATEWAY_INTERNAL_BASE = "https://cmcc-gateway.internal"

export interface CmccGatewayStatus {
  ok: boolean
  service?: string
  configured?: boolean
  connected?: boolean
  authenticated?: boolean
  hasRecipient?: boolean
  recipient?: { id: string; source: string; updatedAt: number | null } | null
  lastConnectAt?: number | null
  lastDisconnectAt?: number | null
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

export function getCmccGatewayStub(env?: CloudflareEnv): DurableObjectStub {
  const target = env ?? getEnv()
  if (!target.CMCC_GATEWAY) {
    throw new Error("CMCC_GATEWAY Durable Object 绑定不存在，请检查 wrangler.jsonc 中的 durable_objects 配置")
  }
  const id = target.CMCC_GATEWAY.idFromName("default")
  return target.CMCC_GATEWAY.get(id)
}

export function isCmccKeyConfigured(env?: CloudflareEnv): boolean {
  const target = env ?? getEnv()
  return Boolean(String(target.CMCC_API_KEY || "").trim())
}

export async function fetchCmccGateway(path: string, init?: RequestInit, env?: CloudflareEnv): Promise<Response> {
  const stub = getCmccGatewayStub(env)
  return stub.fetch(`${CMCC_GATEWAY_INTERNAL_BASE}${path}`, init)
}

export async function getCmccGatewayStatus(env?: CloudflareEnv): Promise<CmccGatewayStatus> {
  const response = await fetchCmccGateway("/health", undefined, env)
  return (await response.json()) as CmccGatewayStatus
}

export async function connectCmccGateway(env?: CloudflareEnv): Promise<{ ok: boolean; connected: boolean; authenticated: boolean; message?: string }> {
  const response = await fetchCmccGateway("/connect", { method: "POST" }, env)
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
  env?: CloudflareEnv,
): Promise<CmccGatewayResult> {
  const response = await fetchCmccGateway(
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
  env?: CloudflareEnv,
): Promise<CmccGatewayResult> {
  const response = await fetchCmccGateway(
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
