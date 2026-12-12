import { QUEUED_RETRY_MESSAGE } from "./send-queue"

export const INBOX_KEY = "inbox"
export const MAX_INBOX = 100

export interface GatewayHost {
  readonly env: CloudflareEnv
  readonly storage: DurableObjectStorage
  readonly connection: { lastError: string | null }
  json(data: unknown, status?: number): Response
  errorMessage(error: unknown): string
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function trimText(value: unknown, max = 4000): string {
  if (value == null) return ""
  const text = String(value)
  return text.length > max ? `${text.slice(0, max)}…` : text
}

export async function appendInbox<T>(
  storage: DurableObjectStorage,
  key: string,
  message: T,
  max: number,
): Promise<void> {
  const inbox = (await storage.get<T[]>(key)) || []
  inbox.unshift(message)
  if (inbox.length > max) inbox.length = max
  await storage.put(key, inbox)
}

export interface StoredRecipient {
  id: string
  source: "env" | "request" | "inbound"
  updatedAt: number | null
  messageId?: unknown
  lastContent?: string
}

export function createRecipientResolver<TRecipient extends StoredRecipient>(config: {
  storageKey: string
  readFallback: (env: CloudflareEnv) => string
  missingError: string
}) {
  async function resolveRecipient(host: GatewayHost, explicitTo: unknown): Promise<TRecipient | null> {
    const direct = String(explicitTo ?? "").trim()
    if (direct) {
      const recipient: StoredRecipient = { id: direct, source: "request", updatedAt: Date.now() }
      return recipient as TRecipient
    }
    const stored = await host.storage.get<TRecipient>(config.storageKey)
    if (stored?.id) return stored
    const fallback = config.readFallback(host.env)
    if (fallback) {
      const recipient: StoredRecipient = { id: fallback, source: "env", updatedAt: null }
      return recipient as TRecipient
    }
    return null
  }

  async function requireRecipient(host: GatewayHost, explicitTo: unknown): Promise<TRecipient> {
    const recipient = await resolveRecipient(host, explicitTo)
    if (!recipient?.id) {
      throw new Error(config.missingError)
    }
    return recipient
  }

  return { resolveRecipient, requireRecipient }
}

export async function inboxResponse(host: GatewayHost, rawLimit: string | null): Promise<Response> {
  const requested = Number.parseInt(rawLimit || "50", 10)
  const limit = Math.max(1, Math.min(Number.isFinite(requested) ? requested : 50, MAX_INBOX))
  const inbox = (await host.storage.get<unknown[]>(INBOX_KEY)) || []
  return host.json({
    ok: true,
    count: Math.min(limit, inbox.length),
    totalStored: inbox.length,
    messages: inbox.slice(0, limit),
  })
}

export function routeNotFound(host: GatewayHost): Response {
  return host.json({ ok: false, code: 404, message: "Not Found" }, 404)
}

export function routeError(host: GatewayHost, error: unknown): Response {
  host.connection.lastError = host.errorMessage(error)
  return host.json({ ok: false, code: 500, message: host.connection.lastError }, 500)
}

export function pushOutcomeResponse(
  host: GatewayHost,
  outcome: { queued: boolean },
  sentStatus: string,
  messageId: string | null,
  fields: Record<string, unknown>,
): Response {
  return host.json({
    ok: true,
    code: 200,
    message: outcome.queued ? QUEUED_RETRY_MESSAGE : "success",
    timestamp: Date.now(),
    data: {
      messageId,
      status: outcome.queued ? "queued" : sentStatus,
      queued: outcome.queued,
      ...fields,
    },
  })
}
