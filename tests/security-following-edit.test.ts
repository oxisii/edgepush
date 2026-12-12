import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  following: null as any,
  deleted: [] as string[],
  updates: [] as any[],
  fetchCalls: 0,
}))

vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: () => ({ env: {} }),
}))

vi.mock("@/lib/db", () => ({
  getDb: () => fakeDb,
}))

vi.mock("@/lib/api-auth", () => ({
  requireUser: async () => "u1",
  zodErrorResponse: (error: any) =>
    new (require("next/server").NextResponse)(
      JSON.stringify({ error: error.errors[0]?.message ?? "参数错误" }),
      { status: 400 },
    ),
}))

const fakeDb = vi.hoisted(() => ({
  query: {
    followings: {
      findFirst: async () => state.following,
    },
    followingChannels: { findMany: async () => [] },
    followingItems: {
      findMany: async () => [],
    },
    channels: { findMany: async () => [] },
  },
  insert: () => ({
    values: () => ({ onConflictDoNothing: async () => {} }),
  }),
  update: () => ({
    set: (v: any) => ({
      where: async () => {
        state.updates.push(v)
      },
    }),
  }),
  delete: () => ({
    where: async () => {
      state.deleted.push("following_items")
    },
  }),
}))

import { PATCH as followingPatch } from "@/app/api/followings/[id]/route"

function baseFollowing() {
  return {
    id: "f1",
    userId: "u1",
    name: "示例",
    type: "rss",
    sourceUrl: "https://example.com/feed.xml?token=secret-abc",
    sourceLabel: "https://example.com/feed.xml?token=secret-abc",
    rsshubTarget: null,
    rsshubIdentifier: null,
    notify: true,
    includePrerelease: false,
    status: "active",
    consecutiveFailures: 0,
    lastError: null,
    etag: null,
    lastModified: null,
    lastCheckedAt: null,
    lastPushedAt: null,
    latestItemTitle: null,
    latestItemUrl: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    channels: [],
    targetId: "",
  }
}

const RSS_XML = `<?xml version="1.0"?><rss version="2.0"><channel><title>示例</title>
<item><guid>g1</guid><link>https://example.com/a</link><title>t</title></item>
</channel></rss>`

beforeEach(() => {
  state.following = baseFollowing()
  state.deleted = []
  state.updates = []
  state.fetchCalls = 0
})

async function patch(body: any) {
  const original = globalThis.fetch
  globalThis.fetch = (async () => {
    state.fetchCalls += 1
    return new Response(RSS_XML, { status: 200, headers: { "content-type": "text/xml" } })
  }) as typeof fetch
  try {
    return await followingPatch(
      new Request("http://localhost/api/followings/f1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }) as any,
      { params: Promise.resolve({ id: "f1" }) },
    )
  } finally {
    globalThis.fetch = original
  }
}

describe("F12 编辑回显不重置带凭据源", () => {
  it("提交脱敏后的回显地址时保留原抓取地址与已见记录", async () => {
    const res = await patch({
      name: "新名字",
      type: "rss",
      source: "https://example.com/feed.xml",
    })
    expect(res.status).toBe(200)
    expect(state.deleted).toHaveLength(0)
    const sourceUpdate = state.updates.find((u: any) => "sourceUrl" in u)
    expect(sourceUpdate).toBeUndefined()
  })

  it("真正换源时重新解析并重置已见记录", async () => {
    const res = await patch({
      type: "rss",
      source: "https://other.example.com/feed.xml?token=new-token",
    })
    expect(res.status).toBe(200)
    expect(state.fetchCalls).toBe(2)
    expect(state.deleted).toContain("following_items")
    const sourceUpdate = state.updates.find((u: any) => "sourceUrl" in u)
    expect(sourceUpdate.sourceUrl).toBe("https://other.example.com/feed.xml?token=new-token")
  })

  it("PATCH 响应中的源地址已脱敏", async () => {
    const res = await patch({ name: "又改名字" })
    expect(res.status).toBe(200)
    const json = JSON.stringify(await res.json())
    expect(json).not.toContain("secret-abc")
  })
})
