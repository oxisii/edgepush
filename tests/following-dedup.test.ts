import { beforeEach, describe, expect, it, vi } from "vitest"

const fetchAndParseFeedMock = vi.fn<(url: string, options?: unknown) => Promise<unknown>>()
vi.mock("@/lib/following/feeds", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/following/feeds")>()
  return {
    ...actual,
    fetchAndParseFeed: (url: string, options?: unknown) => fetchAndParseFeedMock(url, options) as never,
  }
})

const sendToChannelsMock = vi.fn<
  (db: unknown, channels: unknown[], message: Record<string, any>, meta?: unknown) => Promise<{
    ok: boolean
    total: number
    successCount: number
    failureCount: number
    message: string
    details: unknown[]
  }>
>(async () => ({
  ok: true,
  total: 1,
  successCount: 1,
  failureCount: 0,
  message: "ok",
  details: [],
}))
vi.mock("@/lib/push", () => ({
  sendToChannels: (db: unknown, channels: unknown[], message: Record<string, any>, meta?: unknown) =>
    sendToChannelsMock(db, channels, message, meta),
}))

vi.mock("@/lib/db/queries", () => ({
  resolveFollowingChannels: vi.fn(async () => []),
}))

import { checkFollowing, recordInitialItems } from "@/lib/following/run"
import { followingItems, type Following } from "@/lib/db/schema/followings"
import { FeedError, type FeedItem } from "@/lib/following/feeds"

function makeDb() {
  const seen: Array<Record<string, any>> = []
  const updates: Array<{ table: unknown; set: Record<string, any> }> = []
  const db: any = {
    query: {
      followingItems: {
        findMany: async () => seen.map((s) => ({ itemId: s.itemId })),
      },
    },
    insert: (table: unknown) => ({
      values: (v: Record<string, any>) => ({
        onConflictDoNothing: async () => {
          if (
            table === followingItems &&
            !seen.some((s) => s.followingId === v.followingId && s.itemId === v.itemId)
          ) {
            seen.push({ ...v })
          }
        },
      }),
    }),
    update: (table: unknown) => ({
      set: (u: Record<string, any>) => ({
        where: async () => {
          updates.push({ table, set: u })
        },
      }),
    }),
  }
  return { db, seen, updates }
}

function followingRow(overrides: Record<string, any> = {}): Following {
  return {
    id: "f1",
    userId: "u1",
    name: "示例关注",
    type: "rss",
    sourceUrl: "https://example.com/feed.xml",
    sourceLabel: "https://example.com/feed.xml",
    rsshubTarget: null,
    rsshubIdentifier: null,
    targetId: "",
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
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as unknown as Following
}

function item(id: string, title = `条目${id}`): FeedItem {
  return {
    id,
    title,
    url: `https://example.com/posts/${id}`,
    publishedAt: "2026-12-01T00:00:00.000Z",
    summary: "",
  }
}

function feedOf(items: FeedItem[], notModified = false) {
  return { feed: { title: "示例博客", items }, notModified, etag: "etag-1", lastModified: null }
}

const NOW = new Date("2026-12-12T00:00:00.000Z")

beforeEach(() => {
  fetchAndParseFeedMock.mockReset()
  sendToChannelsMock.mockClear()
})

describe("条目去重：已见集合挡住重复推送", () => {
  it("创建时记录的现有条目，首轮检查不算新、不推送", async () => {
    const { db, seen } = makeDb()
    await recordInitialItems(db, "f1", [item("a"), item("b")], NOW)
    expect(seen.map((s) => s.itemId).sort()).toEqual(["a", "b"])

    fetchAndParseFeedMock.mockResolvedValue(feedOf([item("a"), item("b")]))
    const result = await checkFollowing(db, followingRow(), NOW)
    expect(result.ok).toBe(true)
    expect(result.newItems).toBe(0)
    expect(result.pushed).toBe(0)
    expect(sendToChannelsMock).not.toHaveBeenCalled()
  })

  it("新条目只推一次：第二轮同样的 feed 不再推送", async () => {
    const { db, seen } = makeDb()
    fetchAndParseFeedMock.mockResolvedValue(feedOf([item("a")]))

    const first = await checkFollowing(db, followingRow(), NOW)
    expect(first.newItems).toBe(1)
    expect(first.pushed).toBe(1)
    expect(sendToChannelsMock).toHaveBeenCalledTimes(1)
    const payload = sendToChannelsMock.mock.calls[0][2]
    expect(payload.event).toBe("following.new")
    expect(payload.itemTitle).toBe("条目a")

    const second = await checkFollowing(db, followingRow(), NOW)
    expect(second.newItems).toBe(0)
    expect(second.pushed).toBe(0)
    expect(sendToChannelsMock).toHaveBeenCalledTimes(1)
    expect(seen.some((s) => s.itemId === "a")).toBe(true)
  })

  it("notify=false 时新条目记已见但不推送，之后也不会再推", async () => {
    const { db, seen } = makeDb()
    fetchAndParseFeedMock.mockResolvedValue(feedOf([item("a")]))

    const first = await checkFollowing(db, followingRow({ notify: false }), NOW)
    expect(first.newItems).toBe(1)
    expect(first.pushed).toBe(0)
    expect(sendToChannelsMock).not.toHaveBeenCalled()

    const second = await checkFollowing(db, followingRow({ notify: false }), NOW)
    expect(second.newItems).toBe(0)
    expect(seen.some((s) => s.itemId === "a")).toBe(true)
  })

  it("条件请求命中（304）时不产生新条目", async () => {
    const { db } = makeDb()
    fetchAndParseFeedMock.mockResolvedValue(feedOf([], true))
    const result = await checkFollowing(db, followingRow(), NOW)
    expect(result.notModified).toBe(true)
    expect(result.newItems).toBe(0)
    expect(result.pushed).toBe(0)
    expect(sendToChannelsMock).not.toHaveBeenCalled()
  })
})

describe("预发布与失效源", () => {
  it("GitHub 预发布默认跳过：记已见、不推送，之后不再出现", async () => {
    const { db, seen } = makeDb()
    const row = followingRow({ type: "github", includePrerelease: false })
    fetchAndParseFeedMock.mockResolvedValue(feedOf([item("r1", "v1.2.3-rc.1"), item("r2", "v1.2.2")]))

    const first = await checkFollowing(db, row, NOW)
    expect(first.skippedPrerelease).toBe(1)
    expect(first.pushed).toBe(1)
    expect(seen.some((s) => s.itemId === "r1")).toBe(true)

    const second = await checkFollowing(db, row, NOW)
    expect(second.newItems).toBe(0)
    expect(second.skippedPrerelease).toBe(0)
  })

  it("includePrerelease=true 时预发布也推送", async () => {
    const { db } = makeDb()
    const row = followingRow({ type: "github", includePrerelease: true })
    fetchAndParseFeedMock.mockResolvedValue(feedOf([item("r1", "v1.2.3-rc.1")]))
    const result = await checkFollowing(db, row, NOW)
    expect(result.skippedPrerelease).toBe(0)
    expect(result.pushed).toBe(1)
  })

  it("404/410 标记关注失效（invalid）", async () => {
    const { db, updates } = makeDb()
    fetchAndParseFeedMock.mockRejectedValue(new FeedError("not-found", "订阅源不存在（404）", 404))
    const result = await checkFollowing(db, followingRow(), NOW)
    expect(result.ok).toBe(false)
    expect(result.status).toBe("invalid")
    expect(updates.some((u) => u.set.status === "invalid")).toBe(true)
  })

  it("其余失败计数，连续 5 次自动暂停", async () => {
    const { db, updates } = makeDb()
    fetchAndParseFeedMock.mockRejectedValue(new FeedError("fetch-failed", "拉取订阅失败（HTTP 500）", 500))

    const first = await checkFollowing(db, followingRow({ consecutiveFailures: 0 }), NOW)
    expect(first.ok).toBe(false)
    expect(first.status).toBe("active")

    const fifth = await checkFollowing(db, followingRow({ consecutiveFailures: 4 }), NOW)
    expect(fifth.status).toBe("paused")
    expect(updates.some((u) => u.set.consecutiveFailures === 5 && u.set.status === "paused")).toBe(true)
  })
})
