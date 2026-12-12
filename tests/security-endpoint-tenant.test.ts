import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  channels: [] as Array<{ id: string; userId: string; status: string; name: string; type: string }>,
  endpoints: [] as Array<{ id: string; userId: string; status: string; channelId: string | null }>,
  insertedEndpoints: [] as any[],
  insertedRelations: [] as any[],
}))

vi.mock("@/lib/auth-guard", () => ({
  getValidSession: async () => ({ user: { id: "u1" } }),
}))

vi.mock("@/lib/db", () => ({
  getDb: async () => ({
    query: {
      endpoints: {
        findFirst: async ({ where }: any) => {
          const params = collectParams(where)
          const row = state.endpoints.find((e) => e.id === params[0])
          if (!row) return undefined
          if (params.slice(1).includes(row.userId)) return row
          return undefined
        },
        findMany: async () => state.endpoints.filter((e) => e.userId === "u1"),
      },
      channels: {
        findFirst: async ({ where }: any) => {
          const params = collectParams(where)
          return state.channels.find((c) => params.includes(c.id) && params.includes(c.userId))
        },
        findMany: async ({ where }: any) => {
          const params = collectParams(where)
          const listed = state.channels.filter((c) => params.includes(c.id))
          if (listed.length > 0) {
            return listed.filter((c) => params.includes(c.userId))
          }
          return state.channels.filter((c) => params.includes(c.userId))
        },
      },
      followingChannels: {
        findMany: async () => [],
      },
      endpointChannels: {
        findMany: async ({ where }: any) => {
          const relations = (globalThis as any).__endpointRelations as any[]
          if (!relations) return []
          const params = collectParams(where)
          return relations.filter((r) => params.includes(r.endpointId)).map((r) => ({
            ...r,
            channel: state.channels.find((c) => c.id === r.channelId),
          }))
        },
      },
      followings: {
        findFirst: async () => undefined,
      },
      appSettings: { findFirst: async () => undefined },
    },
    insert: (table: any) => ({
      values: (v: any) => ({
        returning: async () => {
          const name = (table as any)[Symbol.for("drizzle:Name")]
          if (name === "endpoints") {
            state.insertedEndpoints.push(v)
            return [v]
          }
          state.insertedRelations.push(v)
          return [v]
        },
        then: async (resolve: any) => {
          state.insertedRelations.push(v)
          return resolve?.()
        },
      }),
    }),
    update: () => ({
      set: (v: any) => ({
        where: () => ({
          returning: async () => {
            state.insertedEndpoints.push(v)
            return [v]
          },
        }),
      }),
    }),
    delete: () => ({ where: async () => {} }),
  }),
}))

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
  const chunks = node.queryChunks
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) collectParams(chunk, out)
  }
  return out
}

function channelRow(id: string, userId: string, overrides: Record<string, any> = {}) {
  return {
    id,
    name: `渠道 ${id}`,
    type: "webhook",
    webhook: "https://example.com/hook",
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
  }
}

beforeEach(() => {
  state.channels = [
    channelRow("c-own", "u1"),
    channelRow("c-own-2", "u1"),
    channelRow("c-other", "u2"),
    channelRow("c-inactive", "u1", { status: "inactive" }),
  ]
  state.endpoints = [
    { id: "ep-own", userId: "u1", status: "active", channelId: "c-own" },
    { id: "ep-other", userId: "u2", status: "active", channelId: "c-other" },
  ]
  state.insertedEndpoints = []
  state.insertedRelations = []
})

describe("R01 端点至渠道租户隔离", () => {
  it("allChannelsOwnedByUser 对包含他人渠道的列表返回 false", async () => {
    const { allChannelsOwnedByUser } = await import("@/lib/target-ownership")
    const { getDb } = await import("@/lib/db")
    const db = await getDb()
    expect(await allChannelsOwnedByUser(db as any, "u1", ["c-own", "c-own-2"])).toBe(true)
    expect(await allChannelsOwnedByUser(db as any, "u1", ["c-own", "c-other"])).toBe(false)
    expect(await allChannelsOwnedByUser(db as any, "u2", ["c-other"])).toBe(true)
    expect(await allChannelsOwnedByUser(db as any, "u1", [])).toBe(true)
  })

  it("resolveEndpointChannels 过滤他人渠道与禁用渠道", async () => {
    const { resolveEndpointChannels } = await import("@/lib/push")
    const { getDb } = await import("@/lib/db")
    const db = await getDb()
    ;(globalThis as any).__endpointRelations = [
      { endpointId: "ep-own", channelId: "c-own" },
      { endpointId: "ep-own", channelId: "c-other" },
      { endpointId: "ep-own", channelId: "c-inactive" },
    ]
    const list = await resolveEndpointChannels(db as any, {
      id: "ep-own",
      name: "接口",
      status: "active",
      userId: "u1",
      channelId: "c-own",
      rule: "{}",
      createdAt: "",
    } as any)
    expect(list.map((c) => c.id)).toEqual(["c-own"])
  })

  it("resolveEndpointChannels 旧 channelId 回退仅限本人渠道", async () => {
    const { resolveEndpointChannels } = await import("@/lib/push")
    const { getDb } = await import("@/lib/db")
    const db = await getDb()
    ;(globalThis as any).__endpointRelations = []
    const list = await resolveEndpointChannels(db as any, {
      id: "ep-own",
      name: "接口",
      status: "active",
      userId: "u1",
      channelId: "c-other",
      rule: "{}",
      createdAt: "",
    } as any)
    expect(list).toEqual([])
    const ownList = await resolveEndpointChannels(db as any, {
      id: "ep-own",
      name: "接口",
      status: "active",
      userId: "u1",
      channelId: "c-own",
      rule: "{}",
      createdAt: "",
    } as any)
    expect(ownList.map((c) => c.id)).toEqual(["c-own"])
  })

  it("listEndpointsForUser 不返回他人渠道摘要", async () => {
    const { listEndpointsForUser } = await import("@/lib/db/queries")
    const { getDb } = await import("@/lib/db")
    const db = await getDb()
    ;(globalThis as any).__endpointRelations = [
      { endpointId: "ep-own", channelId: "c-own" },
      { endpointId: "ep-own", channelId: "c-other" },
    ]
    const list = await listEndpointsForUser(db as any, "u1")
    expect(list.length).toBe(1)
    expect(list[0].channels.map((c: any) => c.id)).toEqual(["c-own"])
  })

  it("创建端点关联他人渠道被拒绝", async () => {
    const { POST } = await import("@/app/api/endpoints/route")
    const req = new Request("https://x/api/endpoints", {
      method: "POST",
      body: JSON.stringify({
        name: "越权接口",
        rule: JSON.stringify({ text: "${body.text}" }),
        channelIds: ["c-own", "c-other"],
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(400)
    expect(state.insertedEndpoints.length).toBe(0)
    expect(state.insertedRelations.length).toBe(0)
  })

  it("创建端点仅关联本人渠道时放行", async () => {
    const { POST } = await import("@/app/api/endpoints/route")
    const req = new Request("https://x/api/endpoints", {
      method: "POST",
      body: JSON.stringify({
        name: "正常接口",
        rule: JSON.stringify({ text: "${body.text}" }),
        channelIds: ["c-own", "c-own-2"],
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(state.insertedRelations.length).toBeGreaterThan(0)
  })

  it("换绑端点到他人渠道被拒绝", async () => {
    const { PATCH } = await import("@/app/api/endpoints/[endpointId]/route")
    const req = new Request("https://x/api/endpoints/ep-own", {
      method: "PATCH",
      body: JSON.stringify({ channelIds: ["c-other"] }),
    })
    const res = await PATCH(req, { params: Promise.resolve({ endpointId: "ep-own" }) })
    expect(res.status).toBe(400)
    expect(state.insertedEndpoints.length).toBe(0)
  })

  it("换绑端点到本人渠道放行", async () => {
    const { PATCH } = await import("@/app/api/endpoints/[endpointId]/route")
    const req = new Request("https://x/api/endpoints/ep-own", {
      method: "PATCH",
      body: JSON.stringify({ channelIds: ["c-own-2"] }),
    })
    const res = await PATCH(req, { params: Promise.resolve({ endpointId: "ep-own" }) })
    expect(res.status).toBe(200)
  })

  it("旧关注回退只走本人接口的渠道", async () => {
    const { resolveFollowingChannels } = await import("@/lib/db/queries")
    const { getDb } = await import("@/lib/db")
    const db = await getDb()
    ;(globalThis as any).__endpointRelations = [
      { endpointId: "ep-other", channelId: "c-other" },
    ]
    const list = await resolveFollowingChannels(db as any, {
      id: "f1",
      userId: "u1",
      targetId: "ep-other",
    } as any)
    expect(list).toEqual([])
    const ownList = await resolveFollowingChannels(db as any, {
      id: "f1",
      userId: "u2",
      targetId: "ep-other",
    } as any)
    expect(ownList.map((c) => c.id)).toEqual(["c-other"])
  })
})
