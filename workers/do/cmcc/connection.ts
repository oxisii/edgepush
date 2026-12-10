import {
  AUTH_TIMEOUT_MS,
  DEFAULT_CMCC_SERVER,
  DEFAULT_CMCC_UPLOAD,
  DEFAULT_CMCC_VERSION,
  HEARTBEAT_INTERVAL_MS,
  PONG_TIMEOUT_MS,
  RECONNECT_DELAY_MS,
} from "./message-format"
import { API_KEY_STORAGE_KEY } from "./message-format"
import { handleInbound } from "./inbound"

export interface CmccRuntime {
  readonly env: CloudflareEnv
  readonly storage: DurableObjectStorage
  waitUntil(promise: Promise<unknown>): void
}

export interface CmccHost extends CmccRuntime {
  readonly connection: CmccConnection
  serviceName(): string
  json(data: unknown, status?: number): Response
  errorMessage(error: unknown): string
}

export class CmccConnection {
  ws: WebSocket | null = null
  authenticated = false
  lastError: string | null = null
  lastPongAt = 0
  lastConnectAt = 0
  lastDisconnectAt = 0

  private connectPromise: Promise<void> | null = null
  private authResolve: (() => void) | null = null
  private authReject: ((reason?: unknown) => void) | null = null
  private authTimeout: ReturnType<typeof setTimeout> | null = null
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null

  constructor(private readonly runtime: CmccRuntime) {}

  private apiKey = ""

  get cmccApiKey(): string {
    return this.apiKey
  }

  async setApiKey(key: string): Promise<void> {
    this.apiKey = key.trim()
    await this.runtime.storage.put(API_KEY_STORAGE_KEY, this.apiKey)
  }

  async loadApiKey(): Promise<void> {
    const stored = await this.runtime.storage.get<string>(API_KEY_STORAGE_KEY)
    if (stored) {
      this.apiKey = stored
    }
  }

  get serverUrl(): string {
    return String(this.runtime.env.CMCC_SERVER_URL || "").trim() || DEFAULT_CMCC_SERVER
  }

  get uploadBaseUrl(): string {
    return (String(this.runtime.env.CMCC_UPLOAD_URL || "").trim() || DEFAULT_CMCC_UPLOAD).replace(/\/+$/, "")
  }

  get cmccVersion(): string {
    return String(this.runtime.env.CMCC_VERSION || "").trim() || DEFAULT_CMCC_VERSION
  }

  storage(): DurableObjectStorage {
    return this.runtime.storage
  }

  isOpen(): this is this & { ws: WebSocket } {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN
  }

  async ensureConnected(): Promise<void> {
    if (!this.cmccApiKey) {
      throw new Error("尚未填写本通道的 CMCC_API_KEY，请在通道表单中填写并保存")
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

  markAuthenticated(): void {
    this.authenticated = true
    this.lastError = null
    if (this.authTimeout !== null) {
      clearTimeout(this.authTimeout)
      this.authTimeout = null
    }
    this.authResolve?.()
    this.authResolve = null
    this.authReject = null
  }

  failAuthentication(message: unknown): void {
    const error = new Error(message ? String(message) : "CMCC authentication failed")
    if (this.authTimeout !== null) {
      clearTimeout(this.authTimeout)
      this.authTimeout = null
    }
    this.authenticated = false
    this.lastError = error.message
    this.authReject?.(error)
    this.authResolve = null
    this.authReject = null
    this.close(4003, "auth failed")
  }

  markPong(): void {
    this.lastPongAt = Date.now()
  }

  close(code: number, reason: string): void {
    try {
      this.ws?.close(code, reason)
    } catch {}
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
      this.runtime.waitUntil(handleInbound(this, event.data))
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
          this.close(4001, "auth timeout")
        }
      }, AUTH_TIMEOUT_MS)
    })

    ws.send(JSON.stringify({ type: "auth", apiKey: this.cmccApiKey, version: this.cmccVersion }))

    await authPromise
    this.startHeartbeat()
    await this.runtime.storage.setAlarm(Date.now() + 5 * 60_000)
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
        this.lastError = error instanceof Error ? error.message : String(error)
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
    this.runtime.waitUntil(this.runtime.storage.setAlarm(Date.now() + RECONNECT_DELAY_MS))
  }
}
