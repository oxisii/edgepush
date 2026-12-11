import { describe, expect, it } from "vitest"
import { readRsshubConfig, RSSHUB_NOT_CONFIGURED_MESSAGE } from "@/lib/following/rsshub-config"
import { buildRsshubUrl } from "@/lib/following/rsshub"
import { computeFollowingSource } from "@/lib/following/source"
import { FeedError } from "@/lib/following/feeds"

describe("readRsshubConfig：注入配置的读取与归一化", () => {
  it("未注入时返回 null", () => {
    expect(readRsshubConfig({})).toBeNull()
    expect(readRsshubConfig({ RSSHUB_BASE_URL: "  " })).toBeNull()
  })

  it("归一化：去首尾空格、去尾部斜杠、补协议头；密钥去空格", () => {
    expect(readRsshubConfig({ RSSHUB_BASE_URL: "  rsshub.example.com/// " })).toEqual({
      baseUrl: "https://rsshub.example.com",
      accessKey: null,
    })
    expect(
      readRsshubConfig({ RSSHUB_BASE_URL: "http://localhost:1200/", RSSHUB_ACCESS_KEY: " k3y " }),
    ).toEqual({ baseUrl: "http://localhost:1200", accessKey: "k3y" })
  })

  it("地址非法时按未配置处理，不抛错", () => {
    expect(readRsshubConfig({ RSSHUB_BASE_URL: "ftp://x" })).toBeNull()
  })
})

describe("buildRsshubUrl：拉取与健康检查共用归一化", () => {
  it("base 归一化后与路由之间只有一个斜杠", () => {
    expect(buildRsshubUrl("https://rsshub.example.com///", "/healthz")).toBe(
      "https://rsshub.example.com/healthz",
    )
    expect(buildRsshubUrl(" rsshub.example.com/ ", "/telegram/channel/durov", "k")).toBe(
      "https://rsshub.example.com/telegram/channel/durov?key=k",
    )
  })
})

describe("computeFollowingSource：创建与改源共用校验", () => {
  it("GitHub：owner/repo 与仓库链接都归一为 releases.atom", async () => {
    const a = await computeFollowingSource({
      type: "github",
      source: "vercel/next.js",
      rsshub: null,
    })
    expect(a).toEqual({
      sourceUrl: "https://github.com/vercel/next.js/releases.atom",
      sourceLabel: "vercel/next.js",
      rsshubTarget: null,
      rsshubIdentifier: null,
      fetchUrl: null,
    })
    const b = await computeFollowingSource({
      type: "github",
      source: "https://github.com/vercel/next.js",
      rsshub: null,
    })
    expect(b.sourceUrl).toBe(a.sourceUrl)
    expect(b.sourceLabel).toBe(a.sourceLabel)
  })

  it("GitHub 非法输入报错明示", async () => {
    await expect(
      computeFollowingSource({ type: "github", source: "not a repo", rsshub: null }),
    ).rejects.toThrow(/GitHub 仓库/)
  })

  it("RSSHub：库存路由与标识，完整地址（含密钥）只在 fetchUrl", async () => {
    const a = await computeFollowingSource({
      type: "rsshub",
      source: "@durov",
      rsshubTarget: "telegram",
      rsshub: { baseUrl: "https://rsshub.example.com", accessKey: "s3cret" },
    })
    expect(a).toEqual({
      sourceUrl: "/telegram/channel/durov",
      sourceLabel: "@durov",
      rsshubTarget: "telegram",
      rsshubIdentifier: "@durov",
      fetchUrl: "https://rsshub.example.com/telegram/channel/durov?key=s3cret",
    })
  })

  it("RSSHub 未配置实例时目标不可选", async () => {
    await expect(
      computeFollowingSource({
        type: "rsshub",
        source: "durov",
        rsshubTarget: "telegram",
        rsshub: null,
      }),
    ).rejects.toThrow(RSSHUB_NOT_CONFIGURED_MESSAGE)
  })

  it("RSSHub 缺目标时报错", async () => {
    await expect(
      computeFollowingSource({
        type: "rsshub",
        source: "durov",
        rsshub: { baseUrl: "https://r.example.com", accessKey: null },
      }),
    ).rejects.toThrow(/选择 RSSHub 追踪目标/)
  })

  it("RSSHub 标识非法报错明示（与新建一致）", async () => {
    await expect(
      computeFollowingSource({
        type: "rsshub",
        source: "ab",
        rsshubTarget: "telegram",
        rsshub: { baseUrl: "https://r.example.com", accessKey: null },
      }),
    ).rejects.toThrow(/Telegram 频道名/)
  })

  it("RSS 非地址输入在校验阶段就报错，不发起请求", async () => {
    await expect(
      computeFollowingSource({ type: "rss", source: "不是地址", rsshub: null }),
    ).rejects.toBeInstanceOf(FeedError)
  })
})
