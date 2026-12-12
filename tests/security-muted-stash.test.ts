import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { flushMutedStash, stashIfMuted } from "@/lib/commands/reply"
import { claimMutedStash, stashMutedPush, takeMutedStash, MAX_STASHED_PUSHES } from "@/lib/commands/store"
import { MUTE_STASH_KEY } from "@/lib/commands/store"

function extractKey(where: any): string {
  const param = (where?.queryChunks ?? []).find((c: any) => c?.constructor?.name === "Param")
  return param?.value ?? ""
}

function collectParams(node: any, out: unknown[] = []): unknown[] {
  if (node == null) return out
  if (Array.isArray(node)) {
    for (const item of node) collectParams(item, out)
    return out
  }
  if (typeof node !== "object") return out
  if (node.constructor?.name === "Param") {
    out.push(node.value)
    return out
  }
  if (Array.isArray(node.queryChunks)) {
    for (const chunk of node.queryChunks) collectParams(chunk, out)
  }
  return out
}

function webhookChannel(id: string, userId: string, overrides: Record<string, any> = {}) {
  return {
    id,
    name: `渠道 ${id}`,
    type: "webhook",
    webhook: `https://${id}.example.com/hook`,
    secret: null,
    corpId: null,
    agentId: null,
    botToken: null,
    chatId: null,
    config: null,
    status: "active",
    userId,
    createdAt: "2026-12-01T00:00:00.000Z",
    subscribedEvents: null,
    silentEnabled: false,
    silentStart: null,
    silentEnd: null,
    ...overrides,
  } as any
}

function stashDb(rows: Record<string, string>, channelRows: any[]) {
  return {
    query: {
      appSettings: {
        findFirst: async ({ where }: any) => {
          const key = extractKey(where)
          return rows[key] !== undefined ? { key, value: rows[key] } : undefined
        },
      },
      channels: {
        findMany: async ({ where }: any) => {
          const params = collectParams(where)
          return channelRows.filter((c) => params.includes(c.id))
        },
      },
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

const ORIGINAL_FETCH = globalThis.fetch
const fetched: string[] = []

beforeEach(() => {
  fetched.length = 0
  globalThis.fetch = (async (input: any) => {
    fetched.push(String(input))
    return new Response("{}", { status: 200 })
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH
})

describe("R02 静默补发租户隔离", () => {
  it("stashIfMuted 持久化租户与原定收件范围", async () => {
    const rows: Record<string, string> = {
      command_mute_until: new Date(Date.now() + 3600_000).toISOString(),
    }
    const db = stashDb(rows, [])
    const muted = await stashIfMuted(db, { title: "告警", text: "服务挂了" }, "监控A", {
      userId: "u1",
      eventType: "endpoint_push",
      channelIds: ["wb-1", "wb-2"],
    })
    expect(muted).toBe(true)
    const stash = await takeMutedStash(db)
    expect(stash.length).toBe(1)
    expect(stash[0].userId).toBe("u1")
    expect(stash[0].eventType).toBe("endpoint_push")
    expect(stash[0].channelIds).toEqual(["wb-1", "wb-2"])
    expect(rows[MUTE_STASH_KEY]).toContain("u1")
  })

  it("补发按原范围分组，不广播到其他账号渠道", async () => {
    const rows: Record<string, string> = {
      command_mute_until: new Date(Date.now() + 3600_000).toISOString(),
    }
    const channels = [
      webhookChannel("wb-u1a", "u1"),
      webhookChannel("wb-u2a", "u2"),
      webhookChannel("wb-stranger", "u3"),
    ]
    const db = stashDb(rows, channels)
    await stashIfMuted(db, { title: "甲的告警" }, "监控A", {
      userId: "u1",
      eventType: "endpoint_push",
      channelIds: ["wb-u1a"],
    })
    await stashIfMuted(db, { title: "乙的告警" }, "监控B", {
      userId: "u2",
      eventType: "endpoint_push",
      channelIds: ["wb-u2a"],
    })
    rows.command_mute_until = new Date(Date.now() - 1000).toISOString()

    const count = await flushMutedStash(db)
    expect(count).toBe(2)
    expect(fetched.filter((u) => u.includes("wb-u1a")).length).toBe(1)
    expect(fetched.filter((u) => u.includes("wb-u2a")).length).toBe(1)
    expect(fetched.filter((u) => u.includes("wb-stranger")).length).toBe(0)
  })

  it("补发重验渠道归属、启用与订阅", async () => {
    const rows: Record<string, string> = {
      command_mute_until: new Date(Date.now() + 3600_000).toISOString(),
    }
    const channels = [
      webhookChannel("wb-foreign", "u2"),
      webhookChannel("wb-inactive", "u1", { status: "inactive" }),
      webhookChannel("wb-unsub", "u1", { subscribedEvents: JSON.stringify(["monitor"]) }),
      webhookChannel("wb-ok", "u1"),
    ]
    const db = stashDb(rows, channels)
    await stashIfMuted(db, { title: "告警" }, "监控A", {
      userId: "u1",
      eventType: "endpoint_push",
      channelIds: ["wb-foreign", "wb-inactive", "wb-unsub", "wb-ok"],
    })
    rows.command_mute_until = new Date(Date.now() - 1000).toISOString()

    await flushMutedStash(db)
    expect(fetched.filter((u) => u.includes("wb-ok")).length).toBe(1)
    expect(fetched.filter((u) => u.includes("wb-foreign")).length).toBe(0)
    expect(fetched.filter((u) => u.includes("wb-inactive")).length).toBe(0)
    expect(fetched.filter((u) => u.includes("wb-unsub")).length).toBe(0)
  })

  it("无租户范围的旧摘要不补发", async () => {
    const rows: Record<string, string> = {
      command_mute_until: new Date(Date.now() + 3600_000).toISOString(),
    }
    const channels = [webhookChannel("wb-any", "u1")]
    const db = stashDb(rows, channels)
    await stashMutedPush(db, { title: "旧数据", summary: "", sourceLabel: "旧", at: new Date().toISOString() })
    rows.command_mute_until = new Date(Date.now() - 1000).toISOString()

    const count = await flushMutedStash(db)
    expect(count).toBe(1)
    expect(fetched.length).toBe(0)
  })

  it("原子认领：重复补发只处理一次", async () => {
    const rows: Record<string, string> = {
      command_mute_until: new Date(Date.now() + 3600_000).toISOString(),
    }
    const channels = [webhookChannel("wb-once", "u1")]
    const db = stashDb(rows, channels)
    await stashIfMuted(db, { title: "告警" }, "监控A", {
      userId: "u1",
      eventType: "endpoint_push",
      channelIds: ["wb-once"],
    })
    rows.command_mute_until = new Date(Date.now() - 1000).toISOString()

    const first = await flushMutedStash(db)
    const second = await flushMutedStash(db)
    expect(first).toBe(1)
    expect(second).toBe(0)
    expect(fetched.filter((u) => u.includes("wb-once")).length).toBe(1)
  })

  it("claimMutedStash 空队列返回空", async () => {
    const db = stashDb({}, [])
    expect(await claimMutedStash(db)).toEqual([])
  })

  it("补发内容包含原摘要标题", async () => {
    const rows: Record<string, string> = {
      command_mute_until: new Date(Date.now() + 3600_000).toISOString(),
    }
    const channels = [webhookChannel("wb-body", "u1")]
    const db = stashDb(rows, channels)
    await stashIfMuted(db, { title: "磁盘告警", text: "磁盘不足" }, "监控A", {
      userId: "u1",
      eventType: "endpoint_push",
      channelIds: ["wb-body"],
    })
    rows.command_mute_until = new Date(Date.now() - 1000).toISOString()

    const bodies: string[] = []
    globalThis.fetch = (async (_input: any, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ""))
      return new Response("{}", { status: 200 })
    }) as typeof fetch

    await flushMutedStash(db)
    expect(bodies.length).toBe(1)
    expect(bodies[0]).toContain("磁盘告警")
  })

  it("暂存数量仍受上限约束", async () => {
    const rows: Record<string, string> = {
      command_mute_until: new Date(Date.now() + 3600_000).toISOString(),
    }
    const db = stashDb(rows, [])
    for (let i = 0; i < MAX_STASHED_PUSHES + 5; i++) {
      await stashIfMuted(db, { title: `t${i}` }, "测试", {
        userId: "u1",
        eventType: "endpoint_push",
        channelIds: ["wb-x"],
      })
    }
    const stash = await takeMutedStash(db)
    expect(stash.length).toBe(MAX_STASHED_PUSHES)
    expect(stash[0].title).toBe("t5")
  })
})
