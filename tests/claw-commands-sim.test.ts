import { describe, expect, it, vi } from "vitest"
import { processInboundText } from "@/lib/commands/engine"
import { flushMutedStash, stashIfMuted } from "@/lib/commands/reply"
import { handleFetch } from "@/workers/do/cmcc/router"
import { handleFetch as qqHandleFetch } from "@/workers/do/qq/router"
import { INBOX_KEY } from "@/workers/do/shared"
import { SHORT_CONNECT_STATE_KEY } from "@/workers/do/short-connect"
import { extractWeixinText } from "@/lib/weixin/poll"

const cfEnv = vi.hoisted(() => ({ current: {} as any }))
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: () => ({ env: cfEnv.current }),
}))

function settingsDbStub(rows: Record<string, string>, channelRows: any[] = []) {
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
        findMany: async () =>
          Object.entries(rows)
            .filter(([k]) => k.startsWith("task_interval_min."))
            .map(([key, value]) => ({ key, value })),
      },
      channels: {
        findMany: async () => channelRows,
      },
      monitors: { findMany: async () => [] },
      followings: { findMany: async () => [] },
      channelKeyBindings: { findFirst: async () => undefined, findMany: async () => [] },
      mcpKeys: { findFirst: async () => undefined, findMany: async () => [] },
      incidents: { findMany: async () => [] },
    },
    insert: () => ({
      values: (v: any) => ({
        onConflictDoUpdate: async ({ set }: any) => {
          rows[v.key] = set.value
        },
      }),
    }),
    delete: () => ({
      where: (where: any) => ({
        returning: async () => {
          const key = extractKey(where)
          const value = rows[key] ?? null
          delete rows[key]
          return value === null ? [] : [{ key, value }]
        },
        then: async (resolve: any) => {
          delete rows[extractKey(where)]
          resolve(undefined)
        },
      }),
    }),
  } as any
}

function memoryStorage(seed: Record<string, unknown> = {}) {
  const map = new Map<string, unknown>(Object.entries(seed))
  return {
    get: async (k: string) => map.get(k),
    put: async (k: string, v: unknown) => void map.set(k, v),
    delete: async (k: string) => void map.delete(k),
    _map: map,
  }
}

describe("本地模拟：三渠道入站指令与回复", () => {
  it("微信：轮询消息提取文本 -> 指令执行 -> 原渠道回复", async () => {
    const db = settingsDbStub({})
    const replies: string[] = []
    const msg = { from_user_id: "wx_user", item_list: [{ type: 1, text_item: { text: "状态" } }] }
    const text = extractWeixinText(msg as any)
    const outcome = await processInboundText({
      db,
      env: {} as CloudflareEnv,
      channel: { id: "wx1", name: "个人微信", type: "weixin" },
      userId: "u1",
      senderId: "wx_user",
      boundRecipientId: "wx_user",
      text,
      reply: async (t) => void replies.push(t),
    })
    expect(outcome.handled).toBe(true)
    expect(replies[0]).toContain("监控")
  })

  it("QQ：短连取积压入站 -> 指令执行 -> 只回复绑定接收人", async () => {
    const storage = memoryStorage({
      [INBOX_KEY]: [
        { id: "m1", from: "qq_bound", content: "帮助", timestamp: Date.now(), receivedAt: Date.now() },
        { id: "m2", from: "qq_stranger", content: "帮助", timestamp: Date.now(), receivedAt: Date.now() },
      ],
    })
    let closed = false
    const connection = {
      lastError: null as string | null,
      configured: true,
      ready: true,
      isOpen: () => true,
      isBindingWindowActive: () => false,
      ensureConnected: async () => {},
      close: () => {
        closed = true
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

    const res = await qqHandleFetch(host, new Request("https://qq-gateway.internal/short-connect", { method: "POST" }))
    const data = (await res.json()) as any
    expect(data.ok).toBe(true)
    expect(data.messages.length).toBe(2)
    expect(closed).toBe(true)
    expect(await storage.get(INBOX_KEY)).toBeUndefined()

    const db = settingsDbStub({})
    const replies: string[] = []
    for (const m of data.messages) {
      await processInboundText({
        db,
        env: {} as CloudflareEnv,
        channel: { id: "qq1", name: "QQ 机器人", type: "qq" },
        userId: "u1",
        senderId: m.from,
        boundRecipientId: "qq_bound",
        text: m.content,
        reply: async (t) => void replies.push(t),
      })
    }
    expect(replies.length).toBe(1)
    expect(replies[0]).toContain("OnPush commands")
  })

  it("CMCC：短连取积压指令处理后断开，失败退避停损", async () => {
    const storage = memoryStorage({
      [INBOX_KEY]: [
        { id: "m1", from: "cmcc_phone", content: "监控", timestamp: Date.now(), receivedAt: Date.now() },
        { id: "m2", from: "other", content: "帮助", timestamp: Date.now(), receivedAt: Date.now() },
      ],
    })
    let closed = false
    let connectAttempts = 0
    const connection = {
      lastError: null as string | null,
      setApiKey: async () => {},
      ensureConnected: async () => {
        connectAttempts += 1
        if (connectAttempts === 1) throw new Error("handshake failed")
      },
      isOpen: () => false,
      close: () => {
        closed = true
      },
    }
    const host: any = {
      env: {} as CloudflareEnv,
      storage: storage as unknown as DurableObjectStorage,
      waitUntil: (p: Promise<unknown>) => void p,
      connection,
      serviceName: () => "cmcc-message-gateway",
      json: (data: unknown, status = 200) => new Response(JSON.stringify(data), { status }),
      errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
    }
    const req = () => new Request("https://cmcc-gateway.internal/short-connect", { method: "POST", headers: { "x-cmcc-api-key": "k" } })

    const failRes = await handleFetch(host, req())
    expect(failRes.status).toBe(502)
    const failData = (await failRes.json()) as any
    expect(failData.ok).toBe(false)
    expect(failData.failures).toBe(1)
    expect(failData.pausedUntil).toBeGreaterThan(Date.now())

    const pausedRes = await handleFetch(host, req())
    const pausedData = (await pausedRes.json()) as any
    expect(pausedData.ok).toBe(false)
    expect(pausedData.paused).toBe(true)
    expect(connectAttempts).toBe(1)

    await storage.delete(SHORT_CONNECT_STATE_KEY)
    connection.ensureConnected = async () => {}
    connection.isOpen = () => true
    const okRes = await handleFetch(host, req())
    const okData = (await okRes.json()) as any
    expect(okData.ok).toBe(true)
    expect(okData.messages.length).toBe(2)
    expect(await storage.get(INBOX_KEY)).toBeUndefined()
    expect(closed).toBe(true)
    const state = (await storage.get(SHORT_CONNECT_STATE_KEY)) as any
    expect(state.failures).toBe(0)

    const db = settingsDbStub({})
    const replies: string[] = []
    for (const m of okData.messages) {
      await processInboundText({
        db,
        env: {} as CloudflareEnv,
        channel: { id: "cmcc1", name: "CMCC", type: "cmcc" },
        userId: "u1",
        senderId: m.from,
        boundRecipientId: "cmcc_phone",
        text: m.content,
        reply: async (t) => void replies.push(t),
      })
    }
    expect(replies.length).toBe(1)
    expect(replies[0]).toContain("监控")
  })

  it("静默暂存与恢复合并补发", async () => {
    const sentTo: string[] = []
    const qqChannel = { id: "qq1", name: "QQ 机器人", type: "qq", status: "active", botToken: "appid", secret: "secret", chatId: "", userId: "u1" }
    const db = settingsDbStub({ command_mute_until: new Date(Date.now() + 3600_000).toISOString() }, [qqChannel] as any)
    const muted = await stashIfMuted(db, { title: "告警", text: "服务挂了" }, "监控A", {
      userId: "u1",
      eventType: "endpoint_push",
      channelIds: ["qq1"],
    })
    expect(muted).toBe(true)

    const env: any = {
      QQ_GATEWAY: {
        idFromName: () => "id",
        get: () => ({
          fetch: async (_url: string, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body ?? "{}"))
            if (_url.endsWith("/push")) sentTo.push(body.body)
            return new Response(JSON.stringify({ ok: true, data: { messageId: "m" } }), { status: 200 })
          },
        }),
      },
    }
    cfEnv.current = env
    await flushMutedStash(db)
    expect(sentTo.length).toBe(1)
    expect(sentTo[0]).toContain("暂存了 1 条推送")
    expect(sentTo[0]).toContain("告警")
    expect(await stashIfMuted(db, { title: "x" }, "t")).toBe(false)
  })
})
