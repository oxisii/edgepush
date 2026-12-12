import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createServer, type Server } from "node:http"
import { normalizeMessageForTemplates, stripMarkdown } from "@/lib/message-normalize"
import { sendToEndpoint } from "@/lib/push"
import { BarkChannel } from "@/lib/channels/bark"
import { DiscordChannel } from "@/lib/channels/discord"
import { WeixinChannel } from "@/lib/channels/weixin"
import { WecomChannel } from "@/lib/channels/wecom"

process.env.OUTBOUND_ALLOW_PRIVATE = "true"

const templatesOf = (channel: { config: { templates: any[] } }) => channel.config.templates

const wecomMarkdownMessage = {
  msgtype: "markdown",
  markdown: {
    title: "服务告警",
    text: "**磁盘不足**，剩余 `5%`，[查看面板](https://example.com/panel)",
  },
}

describe("stripMarkdown", () => {
  it("剥掉常见 markdown 语法得到纯文本", () => {
    expect(
      stripMarkdown("# 标题\n\n**加粗** 和 *斜体*，`代码`。\n\n- 列表一\n- 列表二\n> 引用行"),
    ).toBe("标题\n\n加粗 和 斜体，代码。\n\n- 列表一\n- 列表二\n引用行")
  })
})

describe("normalizeMessageForTemplates", () => {
  it("markdown 发给纯文本渠道得到干净纯文本", () => {
    const normalized = normalizeMessageForTemplates(
      templatesOf(new DiscordChannel()),
      wecomMarkdownMessage,
    )
    expect(normalized).toEqual({
      content: "服务告警\n\n磁盘不足，剩余 5%，查看面板 (https://example.com/panel)",
    })
  })

  it("不支持的 title 并进正文而不是丢弃", () => {
    const normalized = normalizeMessageForTemplates(
      templatesOf(new WeixinChannel()),
      wecomMarkdownMessage,
    )
    expect(normalized).toEqual({
      msgtype: "text",
      text: "服务告警\n\n磁盘不足，剩余 5%，查看面板 (https://example.com/panel)",
    })
  })

  it("不支持的 msgtype 回落到 text 模板", () => {
    const normalized = normalizeMessageForTemplates(
      templatesOf(new WeixinChannel()),
      { msgtype: "markdown", markdown: { content: "**纯内容**" } },
    )
    expect(normalized).toEqual({ msgtype: "text", text: "纯内容" })
  })

  it("消息与渠道模板完全匹配时原样透传", () => {
    const message = { msgtype: "markdown", markdown: { content: "**保持原样**" } }
    expect(normalizeMessageForTemplates(templatesOf(new WecomChannel()), message)).toBe(message)

    const barkMessage = { title: "标题", body: "正文" }
    expect(normalizeMessageForTemplates(templatesOf(new BarkChannel()), barkMessage)).toBe(barkMessage)
  })

  it("msgtype 匹配但字段不齐时把 title 并进正文", () => {
    const normalized = normalizeMessageForTemplates(
      templatesOf(new WecomChannel()),
      {
        msgtype: "markdown",
        markdown: { title: "服务告警", text: "磁盘不足" },
      },
    )
    expect(normalized).toEqual({
      msgtype: "markdown",
      markdown: { content: "服务告警\n\n磁盘不足" },
    })
  })

  it("钉钉 markdown 降级到 Bark 文本模板，title 保留为独立字段", () => {
    const normalized = normalizeMessageForTemplates(
      templatesOf(new BarkChannel()),
      {
        msgtype: "markdown",
        markdown: { title: "告警", text: "**CPU 100%**" },
      },
    )
    expect(normalized).toEqual({
      title: "告警",
      body: "CPU 100%",
    })
  })

  it("无 msgtype 的文本消息跨渠道补上 text 标记", () => {
    const normalized = normalizeMessageForTemplates(
      templatesOf(new WecomChannel()),
      { title: "标题", body: "正文" },
    )
    expect(normalized).toEqual({
      msgtype: "text",
      text: { content: "标题\n\n正文" },
    })
  })
})

describe("sendToEndpoint 多渠道降级与失败隔离", () => {
  let server: Server
  let echoUrl: string
  const received: Array<{ url: string; body: string }> = []

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = createServer((req, res) => {
        let raw = ""
        req.on("data", (chunk) => {
          raw += chunk
        })
        req.on("end", () => {
          received.push({ url: req.url ?? "/", body: raw })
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

  it("一个渠道失败不影响其他渠道，逐渠道汇总成功与失败", async () => {
    const goodChannel = {
      id: "c-good",
      name: "好渠道",
      type: "webhook",
      webhook: echoUrl,
      config: null,
      status: "active",
      userId: "u1",
    }
    const badChannel = {
      id: "c-bad",
      name: "坏渠道",
      type: "webhook",
      webhook: "http://127.0.0.1:1/bad",
      config: null,
      status: "active",
      userId: "u1",
    }
    const db = {
      query: {
        endpointChannels: {
          findMany: async () => [
            { endpointId: "e1", channelId: "c-good", channel: goodChannel },
            { endpointId: "e1", channelId: "c-bad", channel: badChannel },
          ],
        },
        channels: { findFirst: async () => null },
      },
    }
    const endpoint = {
      id: "e1",
      name: "双渠道接口",
      status: "active",
      userId: "u1",
      channelId: "c-good",
      createdAt: "2026-12-10",
      rule: JSON.stringify({ method: "POST", body: "hello-multi-channel" }),
    }

    const result = await sendToEndpoint(db as any, endpoint as any, {})

    expect(result.ok).toBe(false)
    expect(result.total).toBe(2)
    expect(result.successCount).toBe(1)
    expect(result.failedCount).toBe(1)
    expect(result.details.find((d) => d.channelId === "c-good")?.ok).toBe(true)
    expect(result.details.find((d) => d.channelId === "c-bad")?.ok).toBe(false)
    expect(received.some((r) => r.body === "hello-multi-channel")).toBe(true)
  })
})
