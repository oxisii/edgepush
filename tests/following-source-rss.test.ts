import { afterEach, describe, expect, it, vi } from "vitest"
import { computeFollowingSource } from "@/lib/following/source"
import { FeedError } from "@/lib/following/feeds"
import {
  joinSourceFields,
  rsshubSourceDef,
  splitSourceFields,
} from "@/lib/following/rsshub-sources"

const FEED_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>示例博客</title>
<item><guid>1</guid><title>第一篇</title><link>https://example.com/posts/1</link></item>
</channel></rss>`

const PAGE_WITH_FEED = `<html><head>
<link rel="alternate" type="application/rss+xml" href="/feed.xml" title="RSS">
</head><body>hello</body></html>`

const PAGE_NO_FEED = `<html><head><title>没有订阅</title></head><body>hello</body></html>`

function mockFetch(handler: (url: string) => Response) {
  vi.stubGlobal("fetch", vi.fn((url: any) => Promise.resolve(handler(String(url)))))
}

function okXml(xml: string) {
  return new Response(xml, { status: 200, headers: { "content-type": "application/rss+xml" } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("computeFollowingSource：rss 直接订阅地址", () => {
  it("地址本身是 feed 时直接存该地址，不做发现", async () => {
    const requested: string[] = []
    mockFetch((url) => {
      requested.push(url)
      return okXml(FEED_XML)
    })
    const address = await computeFollowingSource({
      type: "rss",
      source: "  https://example.com/feed.xml  ",
      rsshubTarget: null,
      rsshub: null,
    })
    expect(address.sourceUrl).toBe("https://example.com/feed.xml")
    expect(address.sourceLabel).toBe("https://example.com/feed.xml")
    expect(address.rsshubTarget).toBeNull()
    expect(address.rsshubIdentifier).toBeNull()
    expect(address.fetchUrl).toBeNull()
    expect(requested).toEqual(["https://example.com/feed.xml"])
  })

  it("贴站点首页时自动发现 <link rel=alternate> 里的相对订阅地址", async () => {
    const requested: string[] = []
    mockFetch((url) => {
      requested.push(url)
      if (url === "https://example.com/blog") return okXml(PAGE_WITH_FEED)
      if (url === "https://example.com/feed.xml") return okXml(FEED_XML)
      return new Response("not found", { status: 404 })
    })
    const address = await computeFollowingSource({
      type: "rss",
      source: "https://example.com/blog",
      rsshubTarget: null,
      rsshub: null,
    })
    expect(address.sourceUrl).toBe("https://example.com/feed.xml")
    expect(address.sourceLabel).toBe("https://example.com/blog")
    expect(requested).toEqual(["https://example.com/blog", "https://example.com/feed.xml"])
  })

  it("页面上找不到订阅地址时报 no-feed-found", async () => {
    mockFetch(() => okXml(PAGE_NO_FEED))
    await expect(
      computeFollowingSource({ type: "rss", source: "https://example.com/blog", rsshubTarget: null, rsshub: null }),
    ).rejects.toMatchObject({ code: "no-feed-found" })
  })

  it("发现的地址拉取 404 时按 not-found 透传", async () => {
    mockFetch((url) =>
      url === "https://example.com/blog"
        ? okXml(PAGE_WITH_FEED)
        : new Response("gone", { status: 404 }),
    )
    await expect(
      computeFollowingSource({ type: "rss", source: "https://example.com/blog", rsshubTarget: null, rsshub: null }),
    ).rejects.toMatchObject({ code: "not-found", httpStatus: 404 })
  })

  it("非 http/https 地址在校验阶段报错，不发起请求", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    await expect(
      computeFollowingSource({ type: "rss", source: "ftp://example.com/feed.xml", rsshubTarget: null, rsshub: null }),
    ).rejects.toBeInstanceOf(FeedError)
    await expect(
      computeFollowingSource({ type: "rss", source: "ftp://example.com/feed.xml", rsshubTarget: null, rsshub: null }),
    ).rejects.toMatchObject({ code: "invalid-feed" })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("RSSHub 三类来源字段拼接与拆分", () => {
  it("joinSourceFields 空格拼接并跳过空值，splitSourceFields 按字段位拆回", () => {
    const def = rsshubSourceDef("miui")
    expect(def).toBeDefined()
    expect(joinSourceFields(def!, ["aries", "dev", "global"])).toBe("aries dev global")
    expect(splitSourceFields(def!, "aries dev global")).toEqual(["aries", "dev", "global"])
  })

  it("中间字段为空时拼接跳过，拆分按位置对齐（空位补空串）", () => {
    const def = rsshubSourceDef("miui")!
    expect(joinSourceFields(def, ["aries", "", "global"])).toBe("aries global")
    expect(splitSourceFields(def, "aries dev global")).toHaveLength(3)
    expect(splitSourceFields(def, "aries")).toEqual(["aries", "", ""])
  })

  it("无字段来源拼拆都是空串", () => {
    const def = rsshubSourceDef("hko")!
    expect(def.fields).toHaveLength(0)
    expect(joinSourceFields(def, [])).toBe("")
    expect(splitSourceFields(def, "")).toEqual([])
  })
})
