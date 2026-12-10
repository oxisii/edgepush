import { ServiceGatewayDO } from "./service-gateway"

const DEFAULT_CMCC_SERVER = "wss://5gvas01.cmicmaap.com/gtw-ai/openclaw/ws/msg"
const DEFAULT_CMCC_UPLOAD = "https://5gvas01.cmicmaap.com/gtw-ai/openclaw/api"
const DEFAULT_CMCC_VERSION = "2.0"

const RECIPIENT_KEY = "currentRecipient"
const INBOX_KEY = "inbox"
const MAX_INBOX = 100

const AUTH_TIMEOUT_MS = 10_000
const HEARTBEAT_INTERVAL_MS = 15_000
const PONG_TIMEOUT_MS = 45_000
const RECONNECT_DELAY_MS = 3_000

interface InboundMessage {
  id: unknown
  type: "text" | "media"
  from: string
  content: string
  timestamp: number
  receivedAt: number
  media?: Record<string, unknown>
}

interface Recipient {
  id: string
  source: "env" | "request" | "inbound"
  updatedAt: number | null
  messageId?: unknown
  lastContent?: string
}

function randomId(prefix = "msg"): string {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12)
  return `${prefix}_${Date.now()}_${suffix}`
}

function trimText(value: unknown, max = 4000): string {
  if (value == null) return ""
  const text = String(value)
  return text.length > max ? `${text.slice(0, max)}…` : text
}

async function parseFrame(data: unknown): Promise<unknown> {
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

function isFrame(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function normalizeInbound(frame: Record<string, unknown>, sender: string): InboundMessage {
  const mediaType = frame.mediaType ?? (isFrame(frame.media) ? frame.media.type : undefined)
  const media = isFrame(frame.media) ? frame.media : {}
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

function inferMediaType(mime = ""): string {
  const type = mime.toLowerCase()
  if (type.startsWith("image/")) return "IMAGE"
  if (type.startsWith("video/")) return "VIDEO"
  if (type.startsWith("audio/")) return "AUDIO"
  if (type.startsWith("text/")) return "TEXT"
  return "FILE"
}

export class CmccGateway extends ServiceGatewayDO {
  ws: WebSocket | null = null
  private authenticated = false
  private connectPromise: Promise<void> | null = null
  private authResolve: (() => void) | null = null
  private authReject: ((reason?: unknown) => void) | null = null
  private authTimeout: ReturnType<typeof setTimeout> | null = null
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private lastPongAt = 0
  private lastConnectAt = 0
  private lastDisconnectAt = 0
  private lastError: string | null = null

  serviceName(): string {
    return "cmcc-message-gateway"
  }

  private get cmccApiKey(): string {
    return String(this.env.CMCC_API_KEY || "").trim()
  }

  private get serverUrl(): string {
    return String(this.env.CMCC_SERVER_URL || "").trim() || DEFAULT_CMCC_SERVER
  }

  private get uploadBaseUrl(): string {
    return (String(this.env.CMCC_UPLOAD_URL || "").trim() || DEFAULT_CMCC_UPLOAD).replace(/\/+$/, "")
  }

  private get cmccVersion(): string {
    return String(this.env.CMCC_VERSION || "").trim() || DEFAULT_CMCC_VERSION
  }

  private get fallbackRecipient(): string {
    return String(this.env.CMCC_DEFAULT_RECIPIENT || "").trim()
  }

  private isOpen(): this is this & { ws: WebSocket } {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN
  }

  protected onAlarmError(error: unknown): void {
    this.lastError = this.errorMessage(error)
  }

  protected async ensureAlive(): Promise<void> {
    await this.ensureConnected()
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname

    try {
      if (path === "/health") {
        return await this.healthResponse()
      }
      if (path === "/connect") {
        await this.ensureConnected()
        return this.json({
          ok: true,
          connected: this.isOpen(),
          authenticated: this.authenticated,
          timestamp: Date.now(),
        })
      }
      if (path === "/api/recipient") {
        const stored = await this.state.storage.get<Recipient>(RECIPIENT_KEY)
        const fallback = this.fallbackRecipient
        const recipient = stored?.id
          ? stored
          : fallback
            ? { id: fallback, source: "env" as const, updatedAt: null }
            : null
        return this.json({ ok: true, recipient, autoRecipient: true, timestamp: Date.now() })
      }
      if (path === "/api/inbox") {
        return await this.inboxResponse(url.searchParams.get("limit"))
      }
      if (path === "/push" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        return await this.handleTextPush({
          to: body.to,
          title: body.title,
          body: body.body ?? body.content ?? body.message,
        })
      }
      if (path === "/push" && request.method === "GET") {
        return await this.handleTextPush({
          to: url.searchParams.get("to") || "",
          title: url.searchParams.get("title") || "",
          body: url.searchParams.get("body") || url.searchParams.get("content") || url.searchParams.get("message") || "",
        })
      }
      if (path === "/api/messages/send" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        return await this.handleTextPush({
          to: body.to,
          title: body.title,
          body: body.body ?? body.content ?? body.message,
        })
      }
      if (path === "/api/media/send" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        return await this.handleMediaSend(body)
      }
      if (path === "/api/media/upload-send" && request.method === "POST") {
        return await this.handleMediaUpload(request)
      }
      return this.json({ ok: false, code: 404, message: "Not Found" }, 404)
    } catch (error) {
      this.lastError = this.errorMessage(error)
      return this.json({ ok: false, code: 500, message: this.lastError }, 500)
    }
  }

  private async healthResponse(): Promise<Response> {
    const recipient = await this.resolveRecipient("")
    return this.json({
      ok: true,
      service: this.serviceName(),
      configured: Boolean(this.cmccApiKey),
      connected: this.isOpen(),
      authenticated: this.authenticated,
      hasRecipient: Boolean(recipient),
      recipient: recipient
        ? { id: recipient.id, source: recipient.source, updatedAt: recipient.updatedAt }
        : null,
      lastConnectAt: this.lastConnectAt || null,
      lastDisconnectAt: this.lastDisconnectAt || null,
      lastPongAt: this.lastPongAt || null,
      lastError: this.lastError,
      timestamp: Date.now(),
    })
  }

  private async inboxResponse(rawLimit: string | null): Promise<Response> {
    const requested = Number.parseInt(rawLimit || "50", 10)
    const limit = Math.max(1, Math.min(Number.isFinite(requested) ? requested : 50, MAX_INBOX))
    const inbox = (await this.state.storage.get<InboundMessage[]>(INBOX_KEY)) || []
    return this.json({
      ok: true,
      count: Math.min(limit, inbox.length),
      totalStored: inbox.length,
      messages: inbox.slice(0, limit),
    })
  }

  private async resolveRecipient(explicitTo: unknown): Promise<Recipient | null> {
    const direct = String(explicitTo ?? "").trim()
    if (direct) {
      return { id: direct, source: "request", updatedAt: Date.now() }
    }
    const stored = await this.state.storage.get<Recipient>(RECIPIENT_KEY)
    if (stored?.id) return stored
    if (this.fallbackRecipient) {
      return { id: this.fallbackRecipient, source: "env", updatedAt: null }
    }
    return null
  }

  private async requireRecipient(explicitTo: unknown): Promise<Recipient> {
    const recipient = await this.resolveRecipient(explicitTo)
    if (!recipient?.id) {
      throw new Error("尚无默认接收人。请先让手机向该新消息 ClawBot 发一条消息，或在通道中填写接收人")
    }
    return recipient
  }

  private async handleTextPush(values: { to?: unknown; title?: unknown; body?: unknown }): Promise<Response> {
    const bodyText = String(values.body ?? "").trim()
    const title = String(values.title ?? "").trim()
    if (!bodyText && !title) {
      return this.json({ ok: false, code: 400, message: "消息内容不能为空" }, 400)
    }
    const recipient = await this.requireRecipient(values.to)
    const content = title && bodyText ? `${title}\n${bodyText}` : title || bodyText
    const messageId = await this.sendText(recipient.id, content)
    return this.json({
      ok: true,
      code: 200,
      message: "success",
      timestamp: Date.now(),
      data: { messageId, status: "ws_written", to: recipient.id, recipientSource: recipient.source },
    })
  }

  private async handleMediaSend(body: Record<string, unknown>): Promise<Response> {
    const recipient = await this.requireRecipient(body.to)
    if (!body.mediaUrl) {
      return this.json({ ok: false, code: 400, message: "mediaUrl 不能为空" }, 400)
    }
    const result = await this.sendMedia({
      to: recipient.id,
      mediaType: body.mediaType || "FILE",
      content: body.content ?? body.title ?? "",
      mediaUrl: body.mediaUrl,
      thumbnailUrl: body.thumbnailUrl,
      mediaFileName: body.mediaFileName ?? body.fileName,
      mediaSize: body.mediaSize,
      mediaMimeType: body.mediaMimeType ?? body.mimeType,
    })
    return this.json({
      ok: true,
      code: 200,
      message: "success",
      timestamp: Date.now(),
      data: { messageId: result.messageId, status: "ws_written", to: recipient.id, recipientSource: recipient.source },
    })
  }

  private async handleMediaUpload(request: Request): Promise<Response> {
    const form = await request.formData()
    const file = form.get("file")
    if (!(file instanceof File)) {
      return this.json({ ok: false, code: 400, message: "multipart/form-data 中缺少 file" }, 400)
    }
    const recipient = await this.requireRecipient(form.get("to"))
    const uploaded = await this.uploadMedia(file)
    const result = await this.sendMedia({
      to: recipient.id,
      mediaType: String(form.get("mediaType") || inferMediaType(file.type)),
      content: String(form.get("content") || ""),
      mediaUrl: uploaded.mediaUrl,
      mediaFileName: file.name,
      mediaSize: file.size,
      mediaMimeType: file.type || undefined,
    })
    return this.json({
      ok: true,
      code: 200,
      message: "success",
      timestamp: Date.now(),
      data: {
        messageId: result.messageId,
        status: "ws_written",
        to: recipient.id,
        recipientSource: recipient.source,
        mediaUrl: uploaded.mediaUrl,
      },
    })
  }

  private async ensureConnected(): Promise<void> {
    if (!this.cmccApiKey) {
      throw new Error("CMCC_API_KEY 未配置。请在 Worker Secret 中设置 CMCC_API_KEY")
    }
    if (this.isOpen() && this.authenticated) return
    if (this.connectPromise) return this.connectPromise

    this.connectPromise = this.connectInternal()
    try {
      await this.connectPromise
    } finally {
      this.connectPromise = null
    }
  }

  private async connectInternal(): Promise<void> {
    this.cleanupSocket(false)
    this.lastError = null

    const upgradeUrl = this.serverUrl.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:")
    const response = await fetch(upgradeUrl, {
      headers: {
        Upgrade: "websocket",
        "X-API-Key": this.cmccApiKey,
      },
    })

    const ws = response.webSocket
    if (!ws) {
      throw new Error(`CMCC WebSocket 握手失败，HTTP ${response.status}`)
    }

    ws.accept()
    this.ws = ws
    this.authenticated = false
    this.lastConnectAt = Date.now()
    this.lastPongAt = Date.now()

    ws.addEventListener("message", (event) => {
      this.state.waitUntil(this.handleSocketMessage(event.data))
    })
    ws.addEventListener("close", (event) => {
      this.handleSocketClose(event)
    })
    ws.addEventListener("error", () => {
      this.lastError = "CMCC WebSocket error"
    })

    const authPromise = new Promise<void>((resolve, reject) => {
      this.authResolve = resolve
      this.authReject = reject
      this.authTimeout = setTimeout(() => {
        this.authTimeout = null
        if (!this.authenticated) {
          const error = new Error("等待 CMCC auth_ok 超时")
          this.authReject?.(error)
          this.authResolve = null
          this.authReject = null
          try {
            this.ws?.close(4001, "auth timeout")
          } catch {}
        }
      }, AUTH_TIMEOUT_MS)
    })

    ws.send(JSON.stringify({ type: "auth", apiKey: this.cmccApiKey, version: this.cmccVersion }))

    await authPromise
    this.startHeartbeat()
    await this.state.storage.setAlarm(Date.now() + 5 * 60_000)
  }

  private startHeartbeat(): void {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      try {
        if (!this.isOpen()) {
          this.stopHeartbeat()
          return
        }
        if (this.lastPongAt && Date.now() - this.lastPongAt > PONG_TIMEOUT_MS) {
          this.lastError = "CMCC pong timeout"
          this.ws.close(4002, "pong timeout")
          return
        }
        this.ws.send(JSON.stringify({ type: "ping" }))
      } catch (error) {
        this.lastError = this.errorMessage(error)
      }
    }, HEARTBEAT_INTERVAL_MS)
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  private cleanupSocket(close: boolean): void {
    this.stopHeartbeat()
    if (this.authTimeout !== null) {
      clearTimeout(this.authTimeout)
      this.authTimeout = null
    }
    if (close && this.ws) {
      try {
        this.ws.close(1000, "reconnect")
      } catch {}
    }
    this.ws = null
    this.authenticated = false
  }

  private handleSocketClose(event: CloseEvent): void {
    this.stopHeartbeat()
    this.ws = null
    this.authenticated = false
    this.lastDisconnectAt = Date.now()
    if (event.code && event.code !== 1000) {
      this.lastError = `WebSocket closed: ${event.code} ${event.reason || ""}`.trim()
    }
    this.state.waitUntil(this.state.storage.setAlarm(Date.now() + RECONNECT_DELAY_MS))
  }

  private async handleSocketMessage(data: unknown): Promise<void> {
    let parsed: unknown
    try {
      parsed = await parseFrame(data)
    } catch {
      return
    }
    if (!isFrame(parsed)) return

    const type = String(parsed.type || "")

    if (type === "auth_ok") {
      this.authenticated = true
      this.lastError = null
      if (this.authTimeout !== null) {
        clearTimeout(this.authTimeout)
        this.authTimeout = null
      }
      this.authResolve?.()
      this.authResolve = null
      this.authReject = null
      return
    }

    if (type === "auth_failed") {
      const error = new Error(parsed.message ? String(parsed.message) : "CMCC authentication failed")
      if (this.authTimeout !== null) {
        clearTimeout(this.authTimeout)
        this.authTimeout = null
      }
      this.authenticated = false
      this.lastError = error.message
      this.authReject?.(error)
      this.authResolve = null
      this.authReject = null
      try {
        this.ws?.close(4003, "auth failed")
      } catch {}
      return
    }

    if (type === "pong") {
      this.lastPongAt = Date.now()
      return
    }

    if (type === "ping") {
      if (this.isOpen()) {
        this.ws.send(JSON.stringify({ type: "pong" }))
      }
      return
    }

    if (type === "text_message" || type === "media_message" || type === "message") {
      const sender = String(parsed.from ?? parsed.phone ?? "").trim()
      if (!sender) return
      const message = normalizeInbound(parsed, sender)
      await this.state.storage.put(RECIPIENT_KEY, {
        id: sender,
        source: "inbound",
        updatedAt: Date.now(),
        messageId: message.id,
        lastContent: trimText(message.content, 300),
      } satisfies Recipient)
      const inbox = (await this.state.storage.get<InboundMessage[]>(INBOX_KEY)) || []
      inbox.unshift(message)
      if (inbox.length > MAX_INBOX) inbox.length = MAX_INBOX
      await this.state.storage.put(INBOX_KEY, inbox)
    }
  }

  private async sendText(to: string, content: string): Promise<string> {
    await this.ensureConnected()
    if (!this.isOpen()) throw new Error("CMCC WebSocket 尚未连接")
    const messageId = randomId("msg")
    this.ws.send(JSON.stringify({ type: "send", apiKey: this.cmccApiKey, to, content, messageId }))
    return messageId
  }

  private async sendMedia(message: {
    to: string
    mediaType: unknown
    content?: unknown
    mediaUrl: unknown
    thumbnailUrl?: unknown
    mediaFileName?: unknown
    mediaSize?: unknown
    mediaMimeType?: unknown
  }): Promise<{ messageId: string }> {
    await this.ensureConnected()
    if (!this.isOpen()) throw new Error("CMCC WebSocket 尚未连接")
    const messageId = randomId("msg")
    const payload: Record<string, unknown> = {
      type: "send",
      apiKey: this.cmccApiKey,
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
    this.ws.send(JSON.stringify(payload))
    return { messageId }
  }

  private async uploadMedia(file: File): Promise<{ mediaUrl: unknown }> {
    if (!this.cmccApiKey) {
      throw new Error("CMCC_API_KEY 未配置。请在 Worker Secret 中设置 CMCC_API_KEY")
    }
    const form = new FormData()
    form.append("file", file, file.name || "upload.bin")
    form.append("apiKey", this.cmccApiKey)
    const response = await fetch(`${this.uploadBaseUrl}/upload`, { method: "POST", body: form })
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
}
