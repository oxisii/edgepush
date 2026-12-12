import { describe, expect, it } from "vitest"

import { processInboundText } from "@/lib/commands/engine"
import { replyViaChannel } from "@/lib/commands/reply"
import { handleFetch } from "@/workers/do/qq/router"
import { INBOX_KEY } from "@/workers/do/shared"
import {
  SHORT_CONNECT_BASE_BACKOFF_MS,
  SHORT_CONNECT_STATE_KEY,
  isShortConnectPaused,
} from "@/workers/do/short-connect"

function memoryStorage(seed: Record<string, unknown> = {}) {
  const map = new Map<string, unknown>(Object.entries(seed))
  return {
    get: async (k: string) => map.get(k),
    put: async (k: string, v: unknown) => void map.set(k, v),
    delete: async (k: string) => void map.delete(k),
    _map: map,
  }
}

function createQqHost(options: {
  storage?: ReturnType<typeof memoryStorage>
  ensureConnected?: () => Promise<void>
  isOpen?: () => boolean
  binding?: boolean
} = {}) {
  const storage = options.storage ?? memoryStorage()
  const calls = { connect: 0, close: 0 }
  const connection = {
    lastError: null as string | null,
    configured: true,
    ready: true,
    isOpen: () => (options.isOpen ? options.isOpen() : true),
    isBindingWindowActive: () => Boolean(options.binding),
    getBindingWindow: () => ({ active: Boolean(options.binding), until: null, remainingMs: 0 }),
    ensureConnected: async () => {
      calls.connect += 1
      if (options.ensureConnected) await options.ensureConnected()
    },
    close: () => {
      calls.close += 1
    },
  }
  const host: any = {
    env: {} as CloudflareEnv,
    storage: storage as unknown as DurableObjectStorage,
    waitUntil: (p: Promise<unknown>) => void p,
    connection,
    serviceName: () => "qq-bot-gateway",
    json: (data: unknown, status = 200) => new Response(JSON.stringify(data), { status }),
    errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  }
  return { host, storage, calls }
}

const shortConnectRequest = () =>
  new Request("https://qq-gateway.internal/short-connect", { method: "POST" })

describe("QQ 短连", () => {
  it("短连取走积压入站后断开，成功状态清零", async () => {
    const storage = memoryStorage({
      [INBOX_KEY]: [
        { id: "m1", from: "qq_bound", content: "状态", timestamp: Date.now(), receivedAt: Date.now() },
      ],
    })
    const { host, calls } = createQqHost({ storage })

    const response = await handleFetch(host, shortConnectRequest())
    const data = (await response.json()) as any
    expect(response.status).toBe(200)
    expect(data.ok).toBe(true)
    expect(data.count).toBe(1)
    expect(data.messages[0].content).toBe("状态")
    expect(await storage.get(INBOX_KEY)).toBeUndefined()
    expect(calls.connect).toBe(1)
    expect(calls.close).toBe(1)

    const state = (await storage.get(SHORT_CONNECT_STATE_KEY)) as any
    expect(state.failures).toBe(0)
    expect(state.pausedUntil).toBe(0)
    expect(state.lastSuccessAt).toBeGreaterThan(0)
    expect(state.lastError).toBeNull()
  })

  it("连接失败进退避，退避期内不再连线", async () => {
    const { host, storage, calls } = createQqHost({
      ensureConnected: async () => {
        throw new Error("QQ 网关 WebSocket 握手失败，HTTP 500")
      },
    })

    const failed = await handleFetch(host, shortConnectRequest())
    const failedData = (await failed.json()) as any
    expect(failed.status).toBe(502)
    expect(failedData.ok).toBe(false)
    expect(failedData.failures).toBe(1)
    expect(failedData.pausedUntil).toBeGreaterThan(Date.now())
    expect(failedData.lastError).toContain("握手失败")

    const paused = await handleFetch(host, shortConnectRequest())
    const pausedData = (await paused.json()) as any
    expect(pausedData.ok).toBe(false)
    expect(pausedData.paused).toBe(true)
    expect(calls.connect).toBe(1)

    const state = (await storage.get(SHORT_CONNECT_STATE_KEY)) as any
    expect(isShortConnectPaused(state, Date.now())).toBe(true)
    expect(state.pausedUntil).toBeLessThanOrEqual(Date.now() + SHORT_CONNECT_BASE_BACKOFF_MS)
  })

  it("绑定窗口内短连不主动断开连接", async () => {
    const storage = memoryStorage({
      [INBOX_KEY]: [{ id: "m1", from: "qq_bound", content: "在吗", timestamp: Date.now(), receivedAt: Date.now() }],
    })
    const { host, calls } = createQqHost({ storage, binding: true })

    const response = await handleFetch(host, shortConnectRequest())
    const data = (await response.json()) as any
    expect(data.ok).toBe(true)
    expect(data.count).toBe(1)
    expect(calls.close).toBe(0)
  })

  it("/health 暴露短连状态", async () => {
    const storage = memoryStorage({
      [SHORT_CONNECT_STATE_KEY]: { failures: 2, pausedUntil: Date.now() + 60_000, lastSuccessAt: null, lastError: "boom" },
    })
    const { host } = createQqHost({ storage })
    const response = await handleFetch(host, new Request("https://qq-gateway.internal/health"))
    const data = (await response.json()) as any
    expect(data.shortConnect.failures).toBe(2)
    expect(data.shortConnect.lastError).toBe("boom")
  })
})

function settingsDbStub(rows: Record<string, string>) {
  const extractKey = (where: any): string => {
    const param = (where?.queryChunks ?? []).find((c: any) => c?.constructor?.name === "Param")
    return param?.value ?? ""
  }
  return {
    query: {
      appSettings: {
        findFirst: async ({ where }: any) => {
          const key = extractKey(where)
          if (key === "owner_user_id" && rows[key] === undefined) {
            return { key, value: "u1" }
          }
          return rows[key] !== undefined ? { key, value: rows[key] } : undefined
        },
      },
      channelKeyBindings: { findFirst: async () => undefined, findMany: async () => [] },
      mcpKeys: { findFirst: async () => undefined, findMany: async () => [] },
    },
    insert: () => ({
      values: (v: any) => ({
        onConflictDoUpdate: async ({ set }: any) => {
          rows[v.key] = set.value
        },
        then: async (resolve: any) => resolve(undefined),
      }),
    }),
    delete: () => ({
      where: async (where: any) => {
        delete rows[extractKey(where)]
      },
    }),
  } as any
}

describe("QQ 短连指令与回复", () => {
  it("绑定接收人的指令被执行并走现有发送路径回复，陌生人消息不处理", async () => {
    const sent: string[] = []
    const env = {
      QQ_GATEWAY: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async (_url: string, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body ?? "{}"))
            sent.push(String(body.body ?? ""))
            return new Response(JSON.stringify({ ok: true, data: { messageId: "m1", mode: "active" } }), {
              status: 200,
            })
          },
        }),
      },
    } as unknown as CloudflareEnv
    const channel = {
      id: "qq1",
      name: "QQ 机器人",
      type: "qq",
      status: "active",
      botToken: "appid",
      secret: "secret",
      chatId: "",
      userId: "u1",
    }
    const db = settingsDbStub({})

    const bound = await processInboundText({
      db,
      env,
      channel: { id: "qq1", name: "QQ 机器人", type: "qq" },
      userId: "u1",
      senderId: "qq_bound",
      boundRecipientId: "qq_bound",
      text: "帮助",
      reply: (text) => replyViaChannel(env, channel as never, text),
    })
    expect(bound.handled).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain("OnPush commands")

    const stranger = await processInboundText({
      db,
      env,
      channel: { id: "qq1", name: "QQ 机器人", type: "qq" },
      userId: "u1",
      senderId: "qq_stranger",
      boundRecipientId: "qq_bound",
      text: "帮助",
      reply: (text) => replyViaChannel(env, channel as never, text),
    })
    expect(stranger.handled).toBe(false)
    expect(sent).toHaveLength(1)
  })
})
