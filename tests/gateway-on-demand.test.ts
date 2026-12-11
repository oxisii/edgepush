import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { runAlarmSafely } from "@/workers/do/alarm-guard"
import {
  MAX_QUEUE_RETRIES,
  PENDING_SEND_KEY,
  RETRY_DELAYS_MS,
  createSendSerializer,
  enqueuePendingSend,
  loadPendingSends,
  processDueSends,
  queueSnapshot,
  sendWithRetryQueue,
  type PendingSend,
} from "@/workers/do/send-queue"
import { CmccConnection } from "@/workers/do/cmcc/connection"
import { handleFetch as cmccHandleFetch } from "@/workers/do/cmcc/router"
import { RECIPIENT_KEY, IDLE_DISCONNECT_MS } from "@/workers/do/cmcc/message-format"
import { QqConnection } from "@/workers/do/qq/connection"
import { handleFetch as qqHandleFetch } from "@/workers/do/qq/router"
import { handleDispatch } from "@/workers/do/qq/inbound"
import {
  BINDING_WINDOW_KEY,
  BINDING_WINDOW_MS,
  RECIPIENT_KEY as QQ_RECIPIENT_KEY,
  type QqRecipient,
} from "@/workers/do/qq/protocol"

// ---- 内存版 DurableObjectStorage ----
function createMemoryStorage() {
  const map = new Map<string, unknown>()
  let alarm: number | null = null
  return {
    get: async <T>(key: string): Promise<T | undefined> => map.get(key) as T | undefined,
    put: async (key: string, value: unknown) => { map.set(key, value) },
    delete: async (key: string) => { map.delete(key) },
    getAlarm: async () => alarm,
    setAlarm: async (time: number) => { alarm = time },
    _map: map,
    _getAlarm: () => alarm,
  }
}

function createRuntime(storage = createMemoryStorage()) {
  return {
    env: {} as CloudflareEnv,
    storage: storage as unknown as DurableObjectStorage,
    waitUntil: (promise: Promise<unknown>) => { void promise },
    _storage: storage,
  }
}

// ---- 可控 WebSocket 替身 ----
interface FakeWs {
  readyState: number
  sent: string[]
  closed: { code: number; reason: string } | null
  accept(): void
  send(data: string): void
  close(code: number, reason: string): void
  addEventListener(type: string, cb: (event: unknown) => void): void
  fire(type: string, event: unknown): void
  failSend: boolean
}

function createFakeWs(): FakeWs {
  const listeners: Record<string, Array<(event: unknown) => void>> = {}
  const ws: FakeWs = {
    readyState: WebSocket.OPEN,
    sent: [],
    closed: null,
    failSend: false,
    accept() {},
    send(data: string) {
      if (ws.failSend) throw new Error("模拟写入失败")
      ws.sent.push(data)
      // 自动回 auth_ok，完成握手
      try {
        const payload = JSON.parse(data) as { type?: string }
        if (payload.type === "auth") {
          queueMicrotask(() => ws.fire("message", { data: JSON.stringify({ type: "auth_ok" }) }))
        }
      } catch {}
    },
    close(code: number, reason: string) {
      ws.closed = { code, reason }
      ws.readyState = WebSocket.CLOSED
      ws.fire("close", { code, reason })
    },
    addEventListener(type: string, cb: (event: unknown) => void) {
      ;(listeners[type] ??= []).push(cb)
    },
    fire(type: string, event: unknown) {
      for (const cb of listeners[type] ?? []) cb(event)
    },
  }
  return ws
}

function createCmccHost(storage = createMemoryStorage()) {
  const runtime = createRuntime(storage)
  const connection = new CmccConnection(runtime)
  const host = {
    ...runtime,
    connection,
    serviceName: () => "cmcc-message-gateway",
    json: (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }),
    errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  }
  return { host, connection, runtime }
}

async function cmccPush(host: ReturnType<typeof createCmccHost>["host"], body: Record<string, unknown>) {
  const response = await cmccHandleFetch(host as never, new Request("https://cmcc-gateway.internal/push", {
    method: "POST",
    headers: { "content-type": "application/json", "x-cmcc-api-key": "test-key" },
    body: JSON.stringify(body),
  }))
  return { status: response.status, data: await response.json() as Record<string, never> & { ok: boolean; data?: { status?: string; queued?: boolean; messageId?: string | null } } }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("alarm 自检出错不抛异常", () => {
  it("job 抛错时 alarm 正常返回并回调 onError", async () => {
    const errors: unknown[] = []
    await expect(runAlarmSafely(async () => { throw new Error("额度耗尽") }, (e) => errors.push(e))).resolves.toBeUndefined()
    expect(errors).toHaveLength(1)
    expect((errors[0] as Error).message).toBe("额度耗尽")
  })

  it("onError 自己抛错也被吞掉", async () => {
    await expect(
      runAlarmSafely(
        async () => { throw new Error("x") },
        () => { throw new Error("callback 也炸了") },
      ),
    ).resolves.toBeUndefined()
  })
})

describe("持久化待发队列（30 秒 / 2 分钟 / 10 分钟）", () => {
  it("当场重试一次成功则不入队", async () => {
    const runtime = createRuntime()
    let calls = 0
    const outcome = await sendWithRetryQueue(
      runtime,
      { id: "p1", kind: "text", to: "u1", content: "hi" },
      async () => {
        calls += 1
        if (calls === 1) throw new Error("第一次失败")
      },
    )
    expect(outcome.queued).toBe(false)
    expect(calls).toBe(2)
    expect(await loadPendingSends(runtime.storage)).toHaveLength(0)
  })

  it("两次都失败进入 DO 存储队列，并按时间表重试，三次后标记保留", async () => {
    const runtime = createRuntime()
    const now = Date.now()
    let calls = 0
    const outcome = await sendWithRetryQueue(
      runtime,
      { id: "p2", kind: "text", to: "u1", content: "hi" },
      async () => {
        calls += 1
        throw new Error(`失败 ${calls}`)
      },
    )
    expect(outcome.queued).toBe(true)
    expect(calls).toBe(2)

    let queue = await loadPendingSends(runtime.storage)
    expect(queue).toHaveLength(1)
    expect(queue[0].status).toBe("pending")
    expect(queue[0].attempts).toBe(0)
    expect(queue[0].nextRetryAt).toBe(now + RETRY_DELAYS_MS[0])
    // 入队后 alarm 被安排在第一次重试时刻
    expect(runtime._storage._getAlarm()).toBe(now + RETRY_DELAYS_MS[0])

    // 30 秒后第一次重试，仍失败 → attempts=1，下一档 2 分钟
    vi.setSystemTime(now + RETRY_DELAYS_MS[0])
    let result = await processDueSends(runtime, async () => { calls += 1; throw new Error("retry fail") })
    expect(result.sent).toBe(0)
    queue = await loadPendingSends(runtime.storage)
    expect(queue[0].attempts).toBe(1)
    expect(queue[0].status).toBe("pending")
    expect(queue[0].nextRetryAt).toBe(now + RETRY_DELAYS_MS[0] + RETRY_DELAYS_MS[1])

    // 2 分钟后第二次重试，仍失败 → attempts=2，下一档 10 分钟
    vi.setSystemTime(now + RETRY_DELAYS_MS[0] + RETRY_DELAYS_MS[1])
    result = await processDueSends(runtime, async () => { calls += 1; throw new Error("retry fail") })
    queue = await loadPendingSends(runtime.storage)
    expect(queue[0].attempts).toBe(2)
    expect(queue[0].nextRetryAt).toBe(now + RETRY_DELAYS_MS[0] + RETRY_DELAYS_MS[1] + RETRY_DELAYS_MS[2])

    // 10 分钟后第三次重试，仍失败 → retained，不再安排重试
    vi.setSystemTime(now + RETRY_DELAYS_MS[0] + RETRY_DELAYS_MS[1] + RETRY_DELAYS_MS[2])
    result = await processDueSends(runtime, async () => { calls += 1; throw new Error("retry fail") })
    expect(result.remaining).toBe(0)
    queue = await loadPendingSends(runtime.storage)
    expect(queue[0].attempts).toBe(MAX_QUEUE_RETRIES)
    expect(queue[0].status).toBe("retained")
    const snapshot = await queueSnapshot(runtime.storage)
    expect(snapshot.pending).toBe(0)
    expect(snapshot.retained).toHaveLength(1)
  })

  it("重试成功则从队列移除", async () => {
    const runtime = createRuntime()
    const item = await enqueuePendingSend(runtime, { id: "p3", kind: "text", to: "u1", content: "hi" }, new Error("x"))
    vi.setSystemTime(item.nextRetryAt)
    const result = await processDueSends(runtime, async () => {})
    expect(result.sent).toBe(1)
    expect(await loadPendingSends(runtime.storage)).toHaveLength(0)
  })

  it("队伍落在 DO 存储里，换一个 runtime（模拟重启）还在", async () => {
    const storage = createMemoryStorage()
    const runtime1 = createRuntime(storage)
    await sendWithRetryQueue(runtime1, { id: "p4", kind: "text", to: "u1", content: "hi" }, async () => { throw new Error("fail") })
    const runtime2 = createRuntime(storage)
    const queue = await loadPendingSends(runtime2.storage)
    expect(queue).toHaveLength(1)
    expect(queue[0].id).toBe("p4")
  })

  it("永久性错误（如无权限）直接抛出不入队", async () => {
    const runtime = createRuntime()
    const permanent = new Error("40034105 无权限")
    await expect(
      sendWithRetryQueue(
        runtime,
        { id: "p5", kind: "text", to: "u1", content: "hi" },
        async () => { throw permanent },
        (e) => e === permanent,
      ),
    ).rejects.toBe(permanent)
    expect(await loadPendingSends(runtime.storage)).toHaveLength(0)
  })
})

describe("DO 内发送串行化", () => {
  it("并发发送按顺序执行，不交叉", async () => {
    vi.useRealTimers()
    const serialize = createSendSerializer()
    const order: string[] = []
    const make = (name: string, delay: number) => async () => {
      await new Promise((resolve) => setTimeout(resolve, delay))
      order.push(name)
    }
    await Promise.all([serialize(make("a", 30)), serialize(make("b", 10)), serialize(make("c", 0))])
    expect(order).toEqual(["a", "b", "c"])
  })

  it("前面的失败不影响后面的发送", async () => {
    vi.useRealTimers()
    const serialize = createSendSerializer()
    const order: string[] = []
    await Promise.all([
      serialize(async () => { order.push("first"); throw new Error("炸") }).catch(() => order.push("first-failed")),
      serialize(async () => { order.push("second") }),
    ])
    expect(order).toEqual(["first", "first-failed", "second"])
  })
})

describe("CMCC 网关按需连接", () => {
  function stubCmccFetch(ws: FakeWs, counter: { fetches: number }) {
    vi.stubGlobal("fetch", async () => {
      counter.fetches += 1
      return { status: 200, webSocket: ws } as unknown as Response
    })
  }

  it("推送触发连接并写入 send 消息；25 秒空闲后自动断开", async () => {
    const ws = createFakeWs()
    const counter = { fetches: 0 }
    stubCmccFetch(ws, counter)
    const { host, runtime } = createCmccHost()
    runtime._storage._map.set(RECIPIENT_KEY, { id: "13800000000", source: "inbound", updatedAt: Date.now() })

    const { status, data } = await cmccPush(host, { body: "磁盘告警" })
    expect(status).toBe(200)
    expect(data.ok).toBe(true)
    expect(data.data?.status).toBe("ws_written")
    expect(counter.fetches).toBe(1)
    expect(ws.sent.some((m) => JSON.parse(m).type === "send" && JSON.parse(m).content === "磁盘告警")).toBe(true)
    expect(host.connection.isOpen()).toBe(true)

    // 空闲 25 秒后自动断开
    vi.advanceTimersByTime(IDLE_DISCONNECT_MS - 1)
    expect(host.connection.isOpen()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(ws.closed).toEqual({ code: 1000, reason: "idle timeout" })
    expect(host.connection.isOpen()).toBe(false)
    expect(host.connection.lastDisconnectAt).toBeGreaterThan(0)
  })

  it("并发推送共用一次连接，按顺序发出", async () => {
    const ws = createFakeWs()
    const counter = { fetches: 0 }
    stubCmccFetch(ws, counter)
    const { host, runtime } = createCmccHost()
    runtime._storage._map.set(RECIPIENT_KEY, { id: "13800000000", source: "inbound", updatedAt: Date.now() })

    const [r1, r2, r3] = await Promise.all([
      cmccPush(host, { body: "第一条" }),
      cmccPush(host, { body: "第二条" }),
      cmccPush(host, { body: "第三条" }),
    ])
    expect([r1, r2, r3].every((r) => r.data.ok && r.data.data?.status === "ws_written")).toBe(true)
    expect(counter.fetches).toBe(1)
    const sends = ws.sent.map((m) => JSON.parse(m)).filter((m) => m.type === "send")
    expect(sends.map((m) => m.content)).toEqual(["第一条", "第二条", "第三条"])
  })

  it("新推送会刷新空闲计时（25 秒内连续推送不断开）", async () => {
    const ws = createFakeWs()
    stubCmccFetch(ws, { fetches: 0 })
    const { host, runtime } = createCmccHost()
    runtime._storage._map.set(RECIPIENT_KEY, { id: "13800000000", source: "inbound", updatedAt: Date.now() })

    await cmccPush(host, { body: "a" })
    vi.advanceTimersByTime(IDLE_DISCONNECT_MS - 5_000)
    await cmccPush(host, { body: "b" })
    vi.advanceTimersByTime(IDLE_DISCONNECT_MS - 5_000)
    expect(host.connection.isOpen()).toBe(true)
    vi.advanceTimersByTime(5_000)
    expect(host.connection.isOpen()).toBe(false)
  })

  it("发送失败当场重试一次仍失败则进持久化队列，响应里可见", async () => {
    const ws = createFakeWs()
    stubCmccFetch(ws, { fetches: 0 })
    const { host, runtime } = createCmccHost()
    runtime._storage._map.set(RECIPIENT_KEY, { id: "13800000000", source: "inbound", updatedAt: Date.now() })
    await cmccPush(host, { body: "先成功" })
    ws.failSend = true

    const { data } = await cmccPush(host, { body: "会失败" })
    expect(data.ok).toBe(true)
    expect(data.data?.status).toBe("queued")
    expect(data.data?.queued).toBe(true)
    const queue = (await runtime._storage.get(PENDING_SEND_KEY)) as PendingSend[]
    expect(queue).toHaveLength(1)
    expect(queue[0].content).toBe("会失败")
    expect(queue[0].status).toBe("pending")

    // 队列到期后由自检重发成功（连接仍活着则复用，断开则按需重连）
    ws.failSend = false
    vi.setSystemTime(queue[0].nextRetryAt)
    const result = await processDueSends(runtime, async (item) => {
      const { sendText } = await import("@/workers/do/cmcc/outbound")
      await sendText(host.connection, item.to, String(item.content ?? ""))
    })
    expect(result.sent).toBe(1)
    expect(await runtime._storage.get(PENDING_SEND_KEY)).toHaveLength(0)
    expect(ws.sent.some((m) => JSON.parse(m).content === "会失败")).toBe(true)
  })

  it("断开后不再自动重连（alarm 不驱动重连）", async () => {
    const ws = createFakeWs()
    const counter = { fetches: 0 }
    stubCmccFetch(ws, counter)
    const { host, runtime } = createCmccHost()
    runtime._storage._map.set(RECIPIENT_KEY, { id: "13800000000", source: "inbound", updatedAt: Date.now() })
    await cmccPush(host, { body: "hi" })
    vi.advanceTimersByTime(IDLE_DISCONNECT_MS)
    expect(host.connection.isOpen()).toBe(false)
    // 模拟 alarm 自检（只处理队列，不重连）：推进很久也不应重新 fetch
    vi.advanceTimersByTime(60 * 60_000)
    await processDueSends(runtime, async () => {})
    expect(counter.fetches).toBe(1)
  })
})

describe("QQ 网关按需连接与绑定窗口", () => {
  function createQqHost(storage = createMemoryStorage()) {
    const runtime = createRuntime(storage)
    const connection = new QqConnection(runtime)
    const host = {
      ...runtime,
      connection,
      serviceName: () => "qq-bot-gateway",
      json: (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }),
      errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
    }
    return { host, connection, runtime }
  }

  function stubReadyConnection(connection: QqConnection, ws: FakeWs) {
    connection.ensureConnected = async () => {
      connection.ws = ws as unknown as WebSocket
      connection.ready = true
    }
  }

  it("平时不连：/push 走 REST 不建 WebSocket", async () => {
    const { host, connection, runtime } = createQqHost()
    runtime._storage._map.set(QQ_RECIPIENT_KEY, { id: "USER_A", source: "inbound", updatedAt: Date.now() } satisfies QqRecipient)
    let wsConnected = false
    connection.ensureConnected = async () => { wsConnected = true }
    connection.sendC2cText = async () => ({ id: "m1", raw: {} })
    const response = await qqHandleFetch(host as never, new Request("https://qq-gateway.internal/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "你好" }),
    }))
    const data = await response.json() as { ok: boolean }
    expect(data.ok).toBe(true)
    expect(wsConnected).toBe(false)
    expect(connection.ws).toBeNull()
  })

  it("建立连接 = 打开 10 分钟绑定窗口；窗口内收一条入站即记接收人并断开", async () => {
    const { connection, runtime } = createQqHost()
    const ws = createFakeWs()
    stubReadyConnection(connection, ws)

    const before = Date.now()
    const window = await connection.openBindingWindow()
    expect(window.until).toBeGreaterThanOrEqual(before + BINDING_WINDOW_MS)
    expect(connection.getBindingWindow().active).toBe(true)
    expect(await runtime._storage.get(BINDING_WINDOW_KEY)).toMatchObject({ until: window.until })

    await handleDispatch(connection, "C2C_MESSAGE_CREATE", {
      id: "msg_1",
      author: { user_openid: "USER_B" },
      content: "在吗",
      timestamp: "2026-12-12T10:00:00+08:00",
    })
    const recipient = await runtime._storage.get<QqRecipient>(QQ_RECIPIENT_KEY)
    expect(recipient?.id).toBe("USER_B")
    expect(connection.isBindingWindowActive()).toBe(false)
    expect(await runtime._storage.get(BINDING_WINDOW_KEY)).toBeUndefined()
    expect(ws.closed).toEqual({ code: 1000, reason: "binding window closed" })
  })

  it("绑定窗口到时自动断开", async () => {
    const { connection, runtime } = createQqHost()
    const ws = createFakeWs()
    stubReadyConnection(connection, ws)
    await connection.openBindingWindow()
    expect(connection.isBindingWindowActive()).toBe(true)
    vi.advanceTimersByTime(BINDING_WINDOW_MS + 1)
    expect(ws.closed).toEqual({ code: 1000, reason: "binding window expired" })
    expect(connection.isBindingWindowActive()).toBe(false)
    expect(await runtime._storage.get(BINDING_WINDOW_KEY)).toBeUndefined()
  })

  it("/connect 路由返回绑定窗口信息，/health 可见窗口状态与待发队列", async () => {
    const { host, connection } = createQqHost()
    const ws = createFakeWs()
    stubReadyConnection(connection, ws)
    const response = await qqHandleFetch(host as never, new Request("https://qq-gateway.internal/connect", { method: "POST" }))
    const data = await response.json() as { ok: boolean; bindingWindow: { active: boolean; remainingMs: number } }
    expect(data.ok).toBe(true)
    expect(data.bindingWindow.active).toBe(true)
    expect(data.bindingWindow.remainingMs).toBeGreaterThan(0)

    const health = await qqHandleFetch(host as never, new Request("https://qq-gateway.internal/health"))
    const healthData = await health.json() as { mode: string; bindingWindow: { active: boolean }; pendingSends: number }
    expect(healthData.mode).toBe("on-demand")
    expect(healthData.bindingWindow.active).toBe(true)
    expect(healthData.pendingSends).toBe(0)
  })

  it("QQ 推送失败进持久化队列，状态页可见", async () => {
    const { host, connection, runtime } = createQqHost()
    runtime._storage._map.set(QQ_RECIPIENT_KEY, { id: "USER_A", source: "inbound", updatedAt: Date.now() } satisfies QqRecipient)
    connection.sendC2cText = async () => { throw new Error("网络抖动") }
    const response = await qqHandleFetch(host as never, new Request("https://qq-gateway.internal/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "重要通知" }),
    }))
    const data = await response.json() as { ok: boolean; data: { status: string; queued: boolean } }
    expect(data.ok).toBe(true)
    expect(data.data.status).toBe("queued")
    expect(data.data.queued).toBe(true)
    const queue = (await runtime._storage.get(PENDING_SEND_KEY)) as PendingSend[]
    expect(queue).toHaveLength(1)
    expect(queue[0].to).toBe("USER_A")
    expect(queue[0].content).toBe("重要通知")
  })
})
