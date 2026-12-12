import { describe, expect, it } from "vitest"
import {
  maskUrl,
  sanitizeFollowingRow,
  sanitizeFollowingSourceUrl,
} from "@/lib/mcp/sanitize"
import { redactUrlCredentials } from "@/lib/url-redact"
import type { Following } from "@/lib/db/schema/followings"

describe("sanitizeFollowingSourceUrl：订阅源 URL 查询凭据脱敏", () => {
  it("整个查询串默认去除，密钥不进入返回", () => {
    const out = sanitizeFollowingSourceUrl(
      "https://rsshub.example.com/telegram/channel/x?key=secret&foo=1&bar=2",
    )
    expect(out).toBe("https://rsshub.example.com/telegram/channel/x")
    expect(out).not.toContain("secret")
  })

  it("key 是唯一查询参数时同样移除", () => {
    const out = sanitizeFollowingSourceUrl("https://rsshub.example.com/a/b?key=topsecret")
    expect(out).toBe("https://rsshub.example.com/a/b")
    expect(out).not.toContain("topsecret")
    expect(new URL(out).search).toBe("")
  })

  it("任意名字的查询参数一并脱敏", () => {
    const out = sanitizeFollowingSourceUrl("https://h.example.com/p?token=a%20b&x=1")
    expect(out).toBe("https://h.example.com/p")
    expect(out).not.toContain("a%20b")
  })

  it("URL 用户信息也被去除", () => {
    const out = sanitizeFollowingSourceUrl("https://user:pass@example.com/feed.xml")
    expect(out).toBe("https://example.com/feed.xml")
    expect(out).not.toContain("user")
    expect(out).not.toContain("pass")
  })

  it("没有查询串与用户信息的地址原样返回", () => {
    expect(sanitizeFollowingSourceUrl("https://example.com/feed.xml")).toBe(
      "https://example.com/feed.xml",
    )
  })

  it("非 URL 的 RSSHub 路由路径原样返回（路径里本来就没有密钥）", () => {
    expect(sanitizeFollowingSourceUrl("/telegram/channel/durov")).toBe("/telegram/channel/durov")
  })
})

describe("redactUrlCredentials：统一 URL 脱敏规则", () => {
  it("查询串与用户信息一并去除，其余部分保留", () => {
    expect(redactUrlCredentials("https://a.example.com/x/y?token=1")).toBe("https://a.example.com/x/y")
    expect(redactUrlCredentials("https://u:p@a.example.com/x")).toBe("https://a.example.com/x")
  })

  it("github owner/repo 这类非 URL 输入原样返回", () => {
    expect(redactUrlCredentials("ocavue/bullet")).toBe("ocavue/bullet")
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

  it("sourceUrl 与 sourceLabel 的查询凭据被脱敏，其余字段原样透传", () => {
    const out = sanitizeFollowingRow(
      row({
        sourceUrl: "https://rsshub.example.com/tg/channel/x?key=k123",
        sourceLabel: "https://label.example.com/feed?key=abc&x=1",
      }),
    )
    expect(out.sourceUrl).toBe("https://rsshub.example.com/tg/channel/x")
    expect(out.sourceLabel).toBe("https://label.example.com/feed")
    expect(out.id).toBe("f1")
    expect(out.name).toBe("示例")
    expect(out.type).toBe("rss")
    expect(out.status).toBe("active")
  })

  it("最新条目链接的查询串同样脱敏", () => {
    const out = sanitizeFollowingRow(
      row({ latestItemUrl: "https://example.com/post?id=99&token=t1" }),
    )
    expect(out.latestItemUrl).toBe("https://example.com/post")
  })

  it("rsshub 关注存的是路由路径，脱敏后原样返回", () => {
    const out = sanitizeFollowingRow(
      row({ type: "rsshub", sourceUrl: "/telegram/channel/durov", rsshubTarget: "telegram" }),
    )
    expect(out.sourceUrl).toBe("/telegram/channel/durov")
    expect(out.rsshubTarget).toBe("telegram")
  })

  it("普通订阅地址没有凭据时不被改动", () => {
    const out = sanitizeFollowingRow(row({ sourceUrl: "https://example.com/feed.xml" }))
    expect(out.sourceUrl).toBe("https://example.com/feed.xml")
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
