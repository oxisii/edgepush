import { describe, expect, it } from "vitest"
import {
  maskUrl,
  sanitizeFollowingRow,
  sanitizeFollowingSourceUrl,
} from "@/lib/mcp/sanitize"
import type { Following } from "@/lib/db/schema/followings"

describe("sanitizeFollowingSourceUrl：订阅源 URL 中 ?key= 脱敏", () => {
  it("删除 key 参数，保留其余参数与顺序", () => {
    const out = sanitizeFollowingSourceUrl(
      "https://rsshub.example.com/telegram/channel/x?key=secret&foo=1&bar=2",
    )
    expect(out).toBe("https://rsshub.example.com/telegram/channel/x?foo=1&bar=2")
    expect(out).not.toContain("secret")
  })

  it("key 是唯一查询参数时整个查询串被移除", () => {
    const out = sanitizeFollowingSourceUrl("https://rsshub.example.com/a/b?key=topsecret")
    expect(out).not.toContain("topsecret")
    expect(new URL(out).search).toBe("")
  })

  it("key 值经过 URL 编码也能删掉", () => {
    const out = sanitizeFollowingSourceUrl("https://h.example.com/p?key=a%20b&x=1")
    expect(out).not.toContain("a%20b")
    const u = new URL(out)
    expect(u.searchParams.get("key")).toBeNull()
    expect(u.searchParams.get("x")).toBe("1")
  })

  it("没有 key 参数时原样返回", () => {
    expect(sanitizeFollowingSourceUrl("https://example.com/feed.xml?a=1")).toBe(
      "https://example.com/feed.xml?a=1",
    )
  })

  it("非 URL 的 RSSHub 路由路径原样返回（路径里本来就没有密钥）", () => {
    expect(sanitizeFollowingSourceUrl("/telegram/channel/durov")).toBe("/telegram/channel/durov")
  })
})

describe("sanitizeFollowingRow：关注行脱敏后返回 MCP", () => {
  function row(overrides: Record<string, any>): Following {
    return {
      id: "f1",
      name: "示例",
      type: "rss",
      sourceUrl: "https://example.com/feed.xml",
      sourceLabel: "示例",
      rsshubTarget: null,
      rsshubIdentifier: null,
      notify: true,
      includePrerelease: false,
      status: "active",
      consecutiveFailures: 0,
      lastError: null,
      lastCheckedAt: null,
      lastPushedAt: null,
      latestItemTitle: null,
      latestItemUrl: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      ...overrides,
    } as unknown as Following
  }

  it("sourceUrl 与 sourceLabel 里的 key 被脱敏，其余字段原样透传", () => {
    const out = sanitizeFollowingRow(
      row({
        sourceUrl: "https://rsshub.example.com/tg/channel/x?key=k123",
        sourceLabel: "https://label.example.com/feed?key=abc&x=1",
      }),
    )
    expect(out.sourceUrl).toBe("https://rsshub.example.com/tg/channel/x")
    expect(out.sourceLabel).toBe("https://label.example.com/feed?x=1")
    expect(out.id).toBe("f1")
    expect(out.name).toBe("示例")
    expect(out.type).toBe("rss")
    expect(out.status).toBe("active")
  })

  it("rsshub 关注存的是路由路径，脱敏后原样返回", () => {
    const out = sanitizeFollowingRow(
      row({ type: "rsshub", sourceUrl: "/telegram/channel/durov", rsshubTarget: "telegram" }),
    )
    expect(out.sourceUrl).toBe("/telegram/channel/durov")
    expect(out.rsshubTarget).toBe("telegram")
  })

  it("普通订阅地址没有 key 时不被改动", () => {
    const out = sanitizeFollowingRow(row({ sourceUrl: "https://example.com/feed.xml?utm=1" }))
    expect(out.sourceUrl).toBe("https://example.com/feed.xml?utm=1")
  })
})

describe("maskUrl：webhook 只保留 origin", () => {
  it("完整 webhook 脱敏为 origin/…", () => {
    expect(maskUrl("https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc")).toBe(
      "https://qyapi.weixin.qq.com/…",
    )
  })
  it("null 原样返回，非法地址返回省略号", () => {
    expect(maskUrl(null)).toBeNull()
    expect(maskUrl("not a url")).toBe("…")
  })
})
