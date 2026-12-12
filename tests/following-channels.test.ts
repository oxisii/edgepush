import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createServer, type Server } from "node:http"
import { sendToChannels } from "@/lib/push"
import { normalizeMessageForTemplates } from "@/lib/message-normalize"
import { getChannel } from "@/lib/channels"

process.env.OUTBOUND_ALLOW_PRIVATE = "true"

const templatesOf = (type: string) => getChannel(type as any).config.templates

/** 与 lib/following/run.ts buildPushPayload 同形态的追踪推送内容 */
const followingPayload = {
  event: "following.new",
  type: "rss",
  followingId: "f1",
  followingName: "示例博客",
  source: "示例博客",
  sourceUrl: "https://example.com/",
  title: "【更新】第一篇",
  body: "示例博客 有新内容：第一篇\n摘要正文\n链接：https://example.com/posts/1",
  text: "示例博客 有新内容：第一篇\n摘要正文\n链接：https://example.com/posts/1",
  itemTitle: "第一篇",
  url: "https://example.com/posts/1",
  summary: "摘要正文",
  time: "2026-12-11T00:00:00.000Z",
}

describe("追踪推送内容直发通道的降级", () => {
  it("企业微信文本模板拿到标题与完整正文", () => {
    const normalized = normalizeMessageForTemplates(templatesOf("wecom"), followingPayload)
    expect(normalized).toEqual({
      msgtype: "text",
      text: { content: "【更新】第一篇\n\n示例博客 有新内容：第一篇\n摘要正文\n链接：https://example.com/posts/1" },
    })
  })

  it("通用 Webhook 回落到 body 字段，标题并进正文", () => {
    const normalized = normalizeMessageForTemplates(templatesOf("webhook"), followingPayload)
    expect(normalized).toEqual({
      body: "【更新】第一篇\n\n示例博客 有新内容：第一篇\n摘要正文\n链接：https://example.com/posts/1",
    })
  })
})

describe("sendToChannels 多通道直发", () => {
  let server: Server
  let echoUrl: string
  const received: string[] = []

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
    }
  })

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  function webhookChannel(id: string, webhook: string): any {
    return { id, name: id, type: "webhook", webhook, config: null }
  }

  it("两个通道都收到推送内容", async () => {
    received.length = 0
    const result = await sendToChannels({} as any, [
      webhookChannel("c-a", echoUrl),
      webhookChannel("c-b", echoUrl),
    ], followingPayload)

    expect(result.ok).toBe(true)
    expect(result.total).toBe(2)
    expect(result.successCount).toBe(2)
    expect(received).toHaveLength(2)
    for (const body of received) {
      expect(body).toContain("【更新】第一篇")
      expect(body).toContain("链接：https://example.com/posts/1")
    }
  })

  it("一个通道失败不影响另一个", async () => {
    received.length = 0
    const result = await sendToChannels({} as any, [
      webhookChannel("c-good", echoUrl),
      webhookChannel("c-bad", "http://127.0.0.1:1/bad"),
    ], followingPayload)

    expect(result.ok).toBe(false)
    expect(result.total).toBe(2)
    expect(result.successCount).toBe(1)
    expect(result.failedCount).toBe(1)
    expect(result.details.find((d) => d.channelId === "c-good")?.ok).toBe(true)
    expect(result.details.find((d) => d.channelId === "c-bad")?.ok).toBe(false)
    expect(received).toHaveLength(1)
  })
})
