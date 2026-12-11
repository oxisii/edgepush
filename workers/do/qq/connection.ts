import {
  buildAddFriendLink,
  fetchAppAccessToken,
  generateShareUrl,
  getBotMe,
  getGatewayUrl,
  parseRobotUinFromShareUrl,
  qqAuthHeader,
  resolveQqEndpoints,
  sendC2cText as apiSendC2cText,
  QqApiError,
  type QqSendResult,
} from "@/lib/qq/api"
import {
  ACCESS_TOKEN_KEY,
  BINDING_WINDOW_KEY,
  BINDING_WINDOW_MS,
  CREDENTIALS_KEY,
  HELLO_TIMEOUT_MS,
  INTENT_GROUP_AND_C2C,
  OP_DISPATCH,
  OP_HEARTBEAT_ACK,
  OP_HELLO,
  OP_IDENTIFY,
  OP_INVALID_SESSION,
  OP_RECONNECT,
  READY_TIMEOUT_MS,
  TOKEN_REFRESH_LEEWAY_MS,
  isRecord,
  parseGatewayFrame,
  type QqBindingWindow,
  type QqBotInfo,
  type QqCredentials,
  type QqStoredToken,
} from "./protocol"
import { handleDispatch } from "./inbound"

export interface QqRuntime {
  readonly env: CloudflareEnv
  readonly storage: DurableObjectStorage
  waitUntil(promise: Promise<unknown>): void
}

export interface QqHost extends QqRuntime {
  readonly connection: QqConnection
  serviceName(): string
  json(data: unknown, status?: number): Response
  errorMessage(error: unknown): string
}

// 按需连接：平时完全不连网关（推送走官方 HTTP REST），只有换接收人时短暂打开绑定窗口
export class QqConnection {
  ws: WebSocket | null = null
  ready = false
  sessionId: string | null = null
  lastError: string | null = null
  lastConnectAt = 0
  lastDisconnectAt = 0
  lastHeartbeatAckAt = 0

  private credentials: QqCredentials = { appId: "", appSecret: "" }
  private accessToken: QqStoredToken | null = null
  private connectPromise: Promise<void> | null = null
  private lastSeq: number | null = null
  private helloResolve: (() => void) | null = null
  private helloReject: ((reason?: unknown) => void) | null = null
  private helloTimeout: ReturnType<typeof setTimeout> | null = null
  private readyResolve: (() => void) | null = null
  private readyReject: ((reason?: unknown) => void) | null = null
  private readyTimeout: ReturnType<typeof setTimeout> | null = null
  private bindingWindowTimer: ReturnType<typeof setTimeout> | null = null
  private bindingWindowUntil = 0

  constructor(private readonly runtime: QqRuntime) {}

  get appId(): string {
    return this.credentials.appId
  }

  get configured(): boolean {
    return Boolean(this.credentials.appId && this.credentials.appSecret)
  }

  storage(): DurableObjectStorage {
    return this.runtime.storage
  }

  endpoints() {
    return resolveQqEndpoints({
      tokenUrl: this.runtime.env.QQ_TOKEN_URL,
      apiBase: this.runtime.env.QQ_API_BASE,
    })
  }

  async setCredentials(appId: string, appSecret: string): Promise<void> {
    const next = { appId: appId.trim(), appSecret: appSecret.trim() }
    const changed = next.appId !== this.credentials.appId || next.appSecret !== this.credentials.appSecret
    this.credentials = next
    await this.runtime.storage.put(CREDENTIALS_KEY, next)
    if (changed) {
      this.accessToken = null
      await this.runtime.storage.delete(ACCESS_TOKEN_KEY)
    }
  }

  async loadCredentials(): Promise<void> {
    const stored = await this.runtime.storage.get<QqCredentials>(CREDENTIALS_KEY)
    if (stored && stored.appId && stored.appSecret) {
      this.credentials = { appId: stored.appId, appSecret: stored.appSecret }
    }
    const token = await this.runtime.storage.get<QqStoredToken>(ACCESS_TOKEN_KEY)
    if (token && token.accessToken) {
      this.accessToken = token
    }
    const window = await this.runtime.storage.get<QqBindingWindow>(BINDING_WINDOW_KEY)
    if (window && window.until > Date.now()) {
      this.bindingWindowUntil = window.until
      this.startBindingWindowTimer(window.until)
    }
  }

  async ensureAccessToken(force = false): Promise<string> {
    if (!this.configured) {
      throw new Error("尚未填写本通道的 QQ 机器人 AppID/AppSecret，请在通道表单中填写并保存")
    }
    if (!force && this.accessToken && this.accessToken.expiresAt > Date.now() + TOKEN_REFRESH_LEEWAY_MS) {
      return this.accessToken.accessToken
    }
    if (!force) {
      const stored = await this.runtime.storage.get<QqStoredToken>(ACCESS_TOKEN_KEY)
      if (stored && stored.expiresAt > Date.now() + TOKEN_REFRESH_LEEWAY_MS) {
        this.accessToken = stored
        return stored.accessToken
      }
    }
    const token = await fetchAppAccessToken(this.credentials, this.endpoints())
    this.accessToken = { accessToken: token.accessToken, expiresAt: token.expiresAt }
    await this.runtime.storage.put(ACCESS_TOKEN_KEY, this.accessToken)
    return token.accessToken
  }

  isOpen(): this is this & { ws: WebSocket } {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN
  }

  async ensureConnected(): Promise<void> {
    if (!this.configured) {
      throw new Error("尚未填写本通道的 QQ 机器人 AppID/AppSecret，请在通道表单中填写并保存")
    }
    if (this.isOpen() && this.ready) return
    if (this.connectPromise) return this.connectPromise
    this.connectPromise = this.connectInternal()
    try {
      await this.connectPromise
    } finally {
      this.connectPromise = null
    }
  }

  // 打开绑定窗口：连上网关并开始计时，窗口内收一条入站消息即记接收人并断开，到时也断开
  async openBindingWindow(windowMs = BINDING_WINDOW_MS): Promise<{ until: number; remainingMs: number }> {
    await this.ensureConnected()
    const until = Date.now() + windowMs
    this.bindingWindowUntil = until
    await this.runtime.storage.put(BINDING_WINDOW_KEY, { until } satisfies QqBindingWindow)
    this.startBindingWindowTimer(until)
    return { until, remainingMs: windowMs }
  }

  getBindingWindow(now = Date.now()): { active: boolean; until: number | null; remainingMs: number } {
    if (this.bindingWindowUntil > now) {
      return { active: true, until: this.bindingWindowUntil, remainingMs: this.bindingWindowUntil - now }
    }
    return { active: false, until: this.bindingWindowUntil || null, remainingMs: 0 }
  }

  isBindingWindowActive(now = Date.now()): boolean {
    return this.bindingWindowUntil > now
  }

  // 窗口内收到一条入站消息后调用：清除窗口并主动断开
  async finishBindingWindow(): Promise<void> {
    this.bindingWindowUntil = 0
    if (this.bindingWindowTimer !== null) {
      clearTimeout(this.bindingWindowTimer)
      this.bindingWindowTimer = null
    }
    await this.runtime.storage.delete(BINDING_WINDOW_KEY)
    if (this.isOpen()) {
      this.close(1000, "binding window closed")
    }
  }

  private startBindingWindowTimer(until: number): void {
    if (this.bindingWindowTimer !== null) clearTimeout(this.bindingWindowTimer)
    this.bindingWindowTimer = setTimeout(() => {
      this.bindingWindowTimer = null
      this.bindingWindowUntil = 0
      this.runtime.waitUntil(this.runtime.storage.delete(BINDING_WINDOW_KEY))
      if (this.isOpen()) {
        this.close(1000, "binding window expired")
      }
    }, Math.max(0, until - Date.now()))
  }

  async fetchBotInfo(): Promise<QqBotInfo> {
    const token = await this.ensureAccessToken()
    try {
      return await this.fetchBotInfoWithToken(token)
    } catch (error) {
      if (error instanceof QqApiError && (error.status === 401 || error.code === 40100 || error.code === 40101)) {
        return await this.fetchBotInfoWithToken(await this.ensureAccessToken(true))
      }
      throw error
    }
  }

  private async fetchBotInfoWithToken(token: string): Promise<QqBotInfo> {
    const endpoints = this.endpoints()
    const me = await getBotMe(token, endpoints)
    const shareUrl = await generateShareUrl(token, endpoints)
    const uin = parseRobotUinFromShareUrl(shareUrl)
    return {
      id: me.id,
      name: me.username,
      avatar: me.avatar,
      uin,
      shareUrl,
      addFriendLink: uin ? buildAddFriendLink(uin) : null,
      fetchedAt: Date.now(),
    }
  }

  async sendC2cText(
    userOpenid: string,
    content: string,
    options: { msgId?: string; msgSeq?: number } = {},
  ): Promise<QqSendResult> {
    let token = await this.ensureAccessToken()
    try {
      return await apiSendC2cText(userOpenid, content, token, { ...options, endpoints: this.endpoints() })
    } catch (error) {
      if (error instanceof QqApiError && (error.status === 401 || error.code === 40100 || error.code === 40101)) {
        token = await this.ensureAccessToken(true)
        return await apiSendC2cText(userOpenid, content, token, { ...options, endpoints: this.endpoints() })
      }
      throw error
    }
  }

  private async connectInternal(): Promise<void> {
    this.cleanupSocket(false)
    this.lastError = null

    const token = await this.ensureAccessToken()
    const gatewayUrl = await getGatewayUrl(token, this.endpoints())
    const upgradeUrl = gatewayUrl.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:")
    const response = await fetch(upgradeUrl, {
      headers: { Upgrade: "websocket" },
    })
    const ws = response.webSocket
    if (!ws) {
      throw new Error(`QQ 网关 WebSocket 握手失败，HTTP ${response.status}`)
    }

    ws.accept()
    this.ws = ws
    this.ready = false
    this.sessionId = null
    this.lastConnectAt = Date.now()
    this.lastHeartbeatAckAt = Date.now()
    this.lastSeq = null

    ws.addEventListener("message", (event) => {
      this.runtime.waitUntil(this.handleMessage(event.data))
    })
    ws.addEventListener("close", (event) => {
      this.handleSocketClose(event)
    })
    ws.addEventListener("error", () => {
      this.lastError = "QQ 网关 WebSocket error"
    })

    const helloPromise = new Promise<void>((resolve, reject) => {
      this.helloResolve = resolve
      this.helloReject = reject
      this.helloTimeout = setTimeout(() => {
        this.helloTimeout = null
        reject(new Error("等待 QQ 网关 Hello 超时"))
      }, HELLO_TIMEOUT_MS)
    })
    const readyPromise = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve
      this.readyReject = reject
      this.readyTimeout = setTimeout(() => {
        this.readyTimeout = null
        reject(new Error("等待 QQ 网关 READY 超时"))
      }, READY_TIMEOUT_MS)
    })

    await helloPromise
    await this.sendIdentify(token)
    await readyPromise
    this.ready = true
    this.lastError = null
  }

  private async handleMessage(data: unknown): Promise<void> {
    const frame = parseGatewayFrame(data)
    if (!frame) return
    if (frame.s != null) this.lastSeq = frame.s

    switch (frame.op) {
      case OP_HELLO: {
        if (this.helloTimeout !== null) {
          clearTimeout(this.helloTimeout)
          this.helloTimeout = null
        }
        this.helloResolve?.()
        this.helloResolve = null
        this.helloReject = null
        break
      }
      case OP_DISPATCH: {
        if (frame.t === "READY") {
          this.sessionId = isRecord(frame.d) && typeof frame.d.session_id === "string" ? frame.d.session_id : null
          if (this.readyTimeout !== null) {
            clearTimeout(this.readyTimeout)
            this.readyTimeout = null
          }
          this.readyResolve?.()
          this.readyResolve = null
          this.readyReject = null
        } else {
          await handleDispatch(this, frame.t, frame.d)
        }
        break
      }
      case OP_HEARTBEAT_ACK: {
        this.lastHeartbeatAckAt = Date.now()
        break
      }
      case OP_RECONNECT: {
        this.close(4000, "server requested reconnect")
        break
      }
      case OP_INVALID_SESSION: {
        this.ready = false
        this.close(4000, "invalid session")
        break
      }
      default:
        break
    }
  }

  private async sendIdentify(token: string): Promise<void> {
    if (!this.isOpen()) throw new Error("QQ 网关连接尚未建立")
    this.ws.send(JSON.stringify({
      op: OP_IDENTIFY,
      d: {
        token: qqAuthHeader(token),
        intents: INTENT_GROUP_AND_C2C,
        shard: [0, 1],
        properties: {
          $os: "cloudflare-worker",
          $browser: "onpush",
          $device: "cloudflare-worker",
        },
      },
    }))
  }

  private cleanupSocket(close: boolean): void {
    for (const timeout of [this.helloTimeout, this.readyTimeout]) {
      if (timeout !== null) clearTimeout(timeout)
    }
    this.helloTimeout = null
    this.readyTimeout = null
    this.helloResolve = null
    this.helloReject = null
    this.readyResolve = null
    this.readyReject = null
    if (close && this.ws) {
      try {
        this.ws.close(1000, "reconnect")
      } catch {}
    }
    this.ws = null
    this.ready = false
  }

  close(code: number, reason: string): void {
    try {
      this.ws?.close(code, reason)
    } catch {}
  }

  private handleSocketClose(event: CloseEvent): void {
    this.ws = null
    this.ready = false
    this.lastDisconnectAt = Date.now()
    if (this.bindingWindowTimer !== null) {
      clearTimeout(this.bindingWindowTimer)
      this.bindingWindowTimer = null
    }
    if (this.bindingWindowUntil > 0) {
      this.bindingWindowUntil = 0
      this.runtime.waitUntil(this.runtime.storage.delete(BINDING_WINDOW_KEY))
    }
    if (event.code && event.code !== 1000) {
      this.lastError = `QQ 网关连接关闭: ${event.code} ${event.reason || ""}`.trim()
    }
    // 按需连接：断开后不重连，下次需要时（绑定窗口）再连
  }
}
