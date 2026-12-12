import { beforeEach, describe, expect, it, vi } from "vitest"
import { processInboundText, type InboundRequest } from "@/lib/commands/engine"
import { collectAiCommandContext } from "@/lib/commands/context"
import type { PushDb } from "@/lib/push"

const NOW = new Date("2026-12-12T13:08:00.000Z")

interface StubOptions {
  tier?: "push" | "full" | null
  ownerId?: string
  userId?: string
  monitors?: any[]
  bound?: boolean
}

function settingsDbStub(opts: StubOptions = {}) {
  const rows: Record<string, string> = { owner_user_id: opts.ownerId ?? "u1" }
  const writes: any[] = []
  const extractKey = (where: any): string => {
    const param = (where?.queryChunks ?? []).find((c: any) => c?.constructor?.name === "Param")
    return param?.value ?? ""
  }
  const monitors = opts.monitors ?? []
  const db = {
    query: {
      appSettings: {
        findFirst: async ({ where }: any) => {
          const key = extractKey(where)
          return rows[key] !== undefined ? { key, value: rows[key] } : undefined
        },
      },
      users: { findFirst: async () => ({ id: opts.ownerId ?? "u1" }) },
      monitors: {
        findMany: async ({ where }: any) => {
          const params = extractParams(where)
          return monitors.filter((m) => params.includes(m.userId) && m.isActive !== false)
        },
      },
      followings: { findMany: async () => [] },
      channels: { findMany: async () => [], findFirst: async () => undefined },
      channelKeyBindings: {
        findFirst: async () =>
          opts.tier ? { id: "b1", channelId: "ch1", senderId: "sender", mcpKeyId: "k1" } : undefined,
      },
      mcpKeys: {
        findFirst: async () =>
          opts.tier ? { id: "k1", name: "钥匙", tier: opts.tier, enabled: true } : undefined,
      },
      incidents: { findMany: async () => [] },
    },
    insert: () => ({
      values: (v: any) => {
        writes.push(v)
        return {
          onConflictDoUpdate: async ({ set }: any) => {
            rows[v.key] = set.value
          },
          onConflictDoNothing: async () => {},
        }
      },
    }),
    delete: () => ({
      where: async (where: any) => {
        delete rows[extractKey(where)]
      },
    }),
  } as unknown as PushDb
  return { db, rows, writes }
}

function extractParams(node: any, out: unknown[] = []): unknown[] {
  if (node == null) return out
  if (Array.isArray(node)) {
    for (const item of node) extractParams(item, out)
    return out
  }
  if (typeof node !== "object") return out
  if (node.constructor?.name === "Param") {
    out.push(node.value)
    return out
  }
  if (Array.isArray(node.value)) return out
  const chunks = node.queryChunks
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) extractParams(chunk, out)
  }
  return out
}

function req(db: PushDb, text: string, opts: StubOptions = {}) {
  const replies: string[] = []
  const userId = opts.userId ?? "u1"
  const inbound: InboundRequest = {
    db,
    env: {} as CloudflareEnv,
    channel: { id: "ch1", name: "测试渠道", type: "telegram" },
    userId,
    senderId: "sender",
    boundRecipientId: opts.bound ? "sender" : "owner-inbox",
    text,
    reply: async (t) => void replies.push(t),
    now: NOW,
  }
  return { inbound, replies }
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe("F10 推送档绑定不读全局监控与告警", () => {
  it("推送档不能执行监控、最近、状态、追踪、静默、恢复", async () => {
    const { db } = settingsDbStub({ tier: "push" })
    for (const text of ["监控", "最近", "状态", "追踪", "静默 10 分钟", "恢复"]) {
      const { inbound, replies } = req(db, text, { tier: "push" })
      const outcome = await processInboundText(inbound)
      expect(outcome.handled).toBe(true)
      expect(replies[0]).toContain("无权限")
    }
  })

  it("推送档可以执行帮助与测试", async () => {
    const { db } = settingsDbStub({ tier: "push" })
    const help = req(db, "帮助", { tier: "push" })
    const outcome = await processInboundText(help.inbound)
    expect(outcome.handled).toBe(true)
    expect(help.replies[0]).toContain("OnPush commands")
  })

  it("全部档可以读取监控概览", async () => {
    const { db } = settingsDbStub({ tier: "full", monitors: [{ id: "m1", name: "官网", status: "up", isActive: true, userId: "u1" }] })
    const monitor = req(db, "监控", { tier: "full" })
    await processInboundText(monitor.inbound)
    expect(monitor.replies[0]).toContain("官网")
  })

  it("监控读取按所有者范围过滤，不含他人监控", async () => {
    const { db } = settingsDbStub({
      tier: "full",
      monitors: [
        { id: "m1", name: "自己的监控", status: "up", isActive: true, userId: "u1" },
        { id: "m2", name: "别人的监控", status: "down", isActive: true, userId: "u2" },
      ],
    })
    const monitor = req(db, "监控", { tier: "full" })
    await processInboundText(monitor.inbound)
    expect(monitor.replies[0]).toContain("自己的监控")
    expect(monitor.replies[0]).not.toContain("别人的监控")
  })
})

describe("F10 全局静默需全部档或实例所有者", () => {
  it("非所有者的通道主人不能全局静默", async () => {
    const { db, rows } = settingsDbStub({ ownerId: "u-owner" })
    const mute = req(db, "静默 10 分钟", { userId: "u-other", bound: true })
    await processInboundText(mute.inbound)
    expect(mute.replies[0]).toContain("全局静默需要实例所有者或全部档密钥")
    expect(rows.command_mute_until).toBeUndefined()
  })

  it("实例所有者可以全局静默", async () => {
    const { db, rows } = settingsDbStub({ ownerId: "u1" })
    const mute = req(db, "静默 10 分钟", { userId: "u1", bound: true })
    await processInboundText(mute.inbound)
    expect(mute.replies[0]).toContain("已全局静默")
    expect(rows.command_mute_until).toBeDefined()
  })

  it("全部档绑定可以全局静默", async () => {
    const { db, rows } = settingsDbStub({ tier: "full" })
    const mute = req(db, "静默 10 分钟", { tier: "full" })
    await processInboundText(mute.inbound)
    expect(mute.replies[0]).toContain("已全局静默")
    expect(rows.command_mute_until).toBeDefined()
  })
})

describe("F10 AI 上下文按主体可见范围", () => {
  it("includeMonitors 为假时不带监控状态", async () => {
    const { db } = settingsDbStub({
      monitors: [{ id: "m1", name: "机密监控", status: "up", isActive: true, userId: "u1" }],
    })
    const context = await collectAiCommandContext(db, {
      channel: { name: "测试渠道" },
      userId: "u1",
      now: NOW,
      includeMonitors: false,
    })
    expect(context.monitors).toEqual([])
  })

  it("includeMonitors 为真时也只含本用户监控", async () => {
    const { db } = settingsDbStub({
      monitors: [
        { id: "m1", name: "自己的监控", status: "up", isActive: true, userId: "u1" },
        { id: "m2", name: "别人的监控", status: "up", isActive: true, userId: "u2" },
      ],
    })
    const context = await collectAiCommandContext(db, {
      channel: { name: "测试渠道" },
      userId: "u1",
      now: NOW,
      includeMonitors: true,
    })
    expect(context.monitors.map((m) => m.name)).toEqual(["自己的监控"])
  })
})
