import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { createServer, type Server } from "node:http"
import { stripPlatformSuffix } from "@/lib/following/name"
import { checkFollowing } from "@/lib/following/run"

process.env.OUTBOUND_ALLOW_PRIVATE = "true"

describe("stripPlatformSuffix：去掉名字末尾的平台标记", () => {
  it("Telegram：标题形态 `{频道名} - Telegram Channel`", () => {
    expect(stripPlatformSuffix("蓝点网订阅频道 - Telegram Channel")).toBe("蓝点网订阅频道")
    expect(stripPlatformSuffix("Durov - Telegram Channel")).toBe("Durov")
    // 搜索标题会前置 `"{关键词}" - `，只去平台标记
    expect(stripPlatformSuffix('"iPhone" - 蓝点网订阅频道 - Telegram Channel')).toBe(
      '"iPhone" - 蓝点网订阅频道',
    )
  })

  it("YouTube：标题形态 `{频道名} - YouTube`（直播会多一段）", () => {
    expect(stripPlatformSuffix("Linus Tech Tips - YouTube")).toBe("Linus Tech Tips")
    expect(stripPlatformSuffix("某某频道 - Live - YouTube")).toBe("某某频道 - Live")
  })

  it("X：标题形态 `Twitter @{名字}`，平台名在前", () => {
    expect(stripPlatformSuffix("Twitter @Elon Musk")).toBe("Elon Musk")
    expect(stripPlatformSuffix("X @蓝点网")).toBe("蓝点网")
  })

  it("大小写与长短中划线都认", () => {
    expect(stripPlatformSuffix("Foo - telegram channel")).toBe("Foo")
    expect(stripPlatformSuffix("Foo – YouTube")).toBe("Foo")
    expect(stripPlatformSuffix("Foo — X")).toBe("Foo")
  })

  it("没有平台标记的名字原样不动", () => {
    for (const name of [
      "示例博客",
      "vercel/next.js",
      "iOS 26 发布",
      "X 实验室周报",
      "YouTube 精选合集",
      "我的博客 - 副标题",
      "蓝点网",
    ]) {
      expect(stripPlatformSuffix(name)).toBe(name)
    }
  })

  it("去完为空或空输入时不返回空名", () => {
    expect(stripPlatformSuffix("")).toBe("")
    expect(stripPlatformSuffix("   ")).toBe("   ")
    expect(stripPlatformSuffix("- YouTube")).toBe("- YouTube")
    expect(stripPlatformSuffix(" - Telegram Channel")).toBe("- Telegram Channel")
  })
})

describe("checkFollowing：推送文案里的名字已去平台后缀", () => {
  let server: Server
  let echoUrl: string
  const received: string[] = []
  let feedUrl = ""

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = createServer((req, res) => {
        let raw = ""
        req.on("data", (chunk) => {
          raw += chunk
        })
        req.on("end", () => {
          received.push(raw)
          res.writeHead(200, { "Content-Type": "application/json" })
          res.end('{"ok":true}')
        })
      })
      server.listen(0, "127.0.0.1", resolve)
    })
    const address = server.address()
    if (address && typeof address === "object") {
      echoUrl = `http://127.0.0.1:${address.port}/echo`
      feedUrl = `http://127.0.0.1:${address.port}/telegram/channel/landiannews`
    }

    const originalFetch = globalThis.fetch
    vi.stubGlobal("fetch", async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : input?.url ?? String(input)
      if (url.startsWith(feedUrl)) {
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>蓝点网订阅频道 - Telegram Channel</title>
    <item>
      <guid>tg-1</guid>
      <title>一条新消息</title>
      <link>https://t.me/landiannews/1</link>
      <pubDate>Wed, 11 Dec 2026 10:00:00 GMT</pubDate>
      <description>消息正文</description>
    </item>
  </channel>
</rss>`,
          { status: 200, headers: { "content-type": "application/rss+xml" } },
        )
      }
      return originalFetch(input, init)
    })
  })

  afterAll(async () => {
    vi.unstubAllGlobals()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it("带后缀的存量名字：正文与名字字段都用去后缀的写法，存值不被改写", async () => {
    received.length = 0
    const channel = {
      id: "c-tg",
      name: "测试通道",
      type: "webhook",
      webhook: echoUrl,
      secret: null,
      corpId: null,
      agentId: null,
      botToken: null,
      chatId: null,
      config: null,
    }
    const updates: any[] = []
    const db: any = {
      query: {
        followingItems: { findMany: async () => [] },
        followingChannels: { findMany: async () => [{ channel }] },
        endpoints: { findFirst: async () => null },
        channels: { findFirst: async () => channel },
      },
      update: () => ({
        set: (values: any) => ({
          where: async () => {
            updates.push(values)
          },
        }),
      }),
      insert: () => ({ values: () => ({ onConflictDoNothing: async () => {} }) }),
    }
    const following: any = {
      id: "f-tg",
      userId: "u1",
      name: "蓝点网订阅频道 - Telegram Channel",
      type: "rsshub",
      sourceUrl: "/telegram/channel/landiannews",
      sourceLabel: "@landiannews",
      rsshubTarget: "telegram",
      rsshubIdentifier: "@landiannews",
      targetId: "",
      notify: true,
      includePrerelease: false,
      status: "active",
      etag: null,
      lastModified: null,
      consecutiveFailures: 0,
      lastError: null,
      lastCheckedAt: null,
      lastPushedAt: null,
      latestItemTitle: null,
      latestItemUrl: null,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    }

    const result = await checkFollowing(db, following, new Date("2026-12-11T12:00:00Z"), {
      baseUrl: echoUrl.replace(/\/echo$/, ""),
      accessKey: null,
    })

    expect(result.ok).toBe(true)
    expect(result.pushed).toBe(1)
    expect(received).toHaveLength(1)
    expect(received[0]).toContain("蓝点网订阅频道 有新内容：一条新消息")
    expect(received[0]).not.toContain("Telegram Channel")
    // 库里的存值不动：更新语句里没有 name
    for (const values of updates) {
      expect(values).not.toHaveProperty("name")
    }
    expect(following.name).toBe("蓝点网订阅频道 - Telegram Channel")
  })
})

describe("stripPlatformSuffix：路透等来源的平台标记", () => {
  it("路透：`{分类} | Reuters`", () => {
    expect(stripPlatformSuffix("world | Reuters")).toBe("world")
    expect(stripPlatformSuffix("business | Reuters")).toBe("business")
    expect(stripPlatformSuffix("world - Reuters")).toBe("world")
  })
  it("不含平台标记的标题不动", () => {
    expect(stripPlatformSuffix("广东省内城市预警信号")).toBe("广东省内城市预警信号")
    expect(stripPlatformSuffix("我的频道 | 副标题")).toBe("我的频道 | 副标题")
  })
})

describe("stripPlatformSuffix：App Store 标题后缀", () => {
  it("`{应用名} - Apple App Store` 去掉平台后缀", () => {
    expect(stripPlatformSuffix("WhatsApp - Apple App Store")).toBe("WhatsApp")
  })
})
