import { describe, expect, it } from "vitest"
import { CHANNEL_TEMPLATES, CHANNEL_TYPES, type ChannelType } from "@/lib/channels"
import { buildChannelTestMessage, formatChannelTestText } from "@/lib/channels/test-payload"

const CHANNEL_NAME = "测试通道<alpha>&"

function flattenPaths(value: any, prefix = "", out: string[] = []): string[] {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      flattenPaths(child, prefix ? `${prefix}.${key}` : key, out)
    }
  } else {
    out.push(prefix)
  }
  return out
}

const templateFieldPaths = (type: ChannelType): string[][] =>
  CHANNEL_TEMPLATES[type].map((template: any) =>
    template.fields.map((field: any) => String(field.key)),
  )

const channelTypes = Object.values(CHANNEL_TYPES) as ChannelType[]

describe("buildChannelTestMessage", () => {
  it.each(channelTypes)("%s 的测试消息字段全部落在该通道声明的模板字段里", (type) => {
    const message = buildChannelTestMessage(type, CHANNEL_NAME)
    const paths = flattenPaths(message)
    const templates = templateFieldPaths(type)
    const covered = templates.some((fields) => paths.every((path) => fields.includes(path)))
    expect(covered, `未覆盖的字段: ${paths.join(", ")}`).toBe(true)
  })

  it.each(channelTypes)("%s 的测试消息带通道名与时间", (type) => {
    const message = buildChannelTestMessage(type, CHANNEL_NAME)
    const serialized = JSON.stringify(message)
    expect(serialized).toContain("时间")
    expect(serialized.includes(CHANNEL_NAME) || serialized.includes("测试通道")).toBe(true)
  })

  it("钉钉发 markdown：标题 + 加粗 + 链接", () => {
    const message = buildChannelTestMessage(CHANNEL_TYPES.DINGTALK, CHANNEL_NAME) as any
    expect(message.msgtype).toBe("markdown")
    expect(message.markdown.title).toBe("OnPush 测试：通知渠道连通性")
    expect(message.markdown.text).toContain("**通道**")
    expect(message.markdown.text).toContain("**时间**")
    expect(message.markdown.text).toContain("[打开 OnPush 控制台](https://push.outtw.com)")
  })

  it("企业微信群里发 markdown，应用消息带 touser", () => {
    const group = buildChannelTestMessage(CHANNEL_TYPES.WECOM, CHANNEL_NAME) as any
    expect(group.msgtype).toBe("markdown")
    expect(group.markdown.content).toContain("[打开 OnPush 控制台](https://push.outtw.com)")

    const app = buildChannelTestMessage(CHANNEL_TYPES.WECOM_APP, CHANNEL_NAME) as any
    expect(app).toMatchObject({ msgtype: "markdown", touser: "@all" })
    expect(app.markdown.content).toContain("**通道**")
  })

  it("Telegram 发 HTML：parse_mode + <b> + <a>，通道名已转义", () => {
    const message = buildChannelTestMessage(CHANNEL_TYPES.TELEGRAM, CHANNEL_NAME) as any
    expect(message.parse_mode).toBe("HTML")
    expect(message.text).toContain("<b>OnPush 测试：通知渠道连通性</b>")
    expect(message.text).toContain('<a href="https://push.outtw.com">')
    expect(message.text).toContain("测试通道&lt;alpha&gt;&amp;")
    expect(message.text).not.toContain("<alpha>")
  })

  it("飞书发 post 富文本：zh_cn 标题 + 段落数组（加粗文本与链接节点）", () => {
    const message = buildChannelTestMessage(CHANNEL_TYPES.FEISHU, CHANNEL_NAME) as any
    expect(message.msg_type).toBe("post")
    const post = message.content.post.zh_cn
    expect(post.title).toBe("OnPush 测试：通知渠道连通性")
    expect(Array.isArray(post.content)).toBe(true)
    expect(post.content.every((paragraph: any) => Array.isArray(paragraph))).toBe(true)

    const nodes = post.content.flat()
    expect(nodes).toContainEqual({ tag: "text", text: `通道：${CHANNEL_NAME}`, style: ["bold"] })
    expect(nodes).toContainEqual({ tag: "a", text: "打开 OnPush 控制台", href: "https://push.outtw.com" })
  })

  it("只有文本能力的通道保持纯文本", () => {
    const bark = buildChannelTestMessage(CHANNEL_TYPES.BARK, CHANNEL_NAME) as any
    expect(bark.title).toBe("OnPush 测试")
    expect(bark.body).toContain("OnPush 测试：通知渠道连通性")

    const weixin = buildChannelTestMessage(CHANNEL_TYPES.WEIXIN, CHANNEL_NAME) as any
    expect(weixin).toEqual({ msgtype: "text", text: formatChannelTestText(CHANNEL_NAME) })

    const discord = buildChannelTestMessage(CHANNEL_TYPES.DISCORD, CHANNEL_NAME) as any
    expect(Object.keys(discord)).toEqual(["content"])
    expect(discord.content).toContain("OnPush 测试")
  })

  it("CMCC 发媒体消息：IMAGE + 自有图片地址 + 测试文案", () => {
    const message = buildChannelTestMessage(CHANNEL_TYPES.CMCC, CHANNEL_NAME) as any
    expect(message).toMatchObject({
      msgtype: "media",
      mediaType: "IMAGE",
      mediaUrl: "https://push.outtw.com/onpush-logo.png",
      mediaFileName: "onpush-logo.png",
      mediaMimeType: "image/png",
    })
    expect(message.content).toBe(formatChannelTestText(CHANNEL_NAME))
    expect(message.content).toContain(CHANNEL_NAME)
    expect(message.content).toContain("时间")
    expect(message.text).toBeUndefined()
    expect(message.title).toBeUndefined()
  })

  it("Webhook 仍发 JSON 事件体", () => {
    const message = buildChannelTestMessage(CHANNEL_TYPES.WEBHOOK, CHANNEL_NAME) as any
    expect(message.method).toBe("POST")
    const body = JSON.parse(message.body)
    expect(body).toMatchObject({ source: "edgepush", event: "channel_test" })
    expect(body.text).toContain(CHANNEL_NAME)
  })

  it("每个通道只构造一条消息，不支持的通道类型报错", () => {
    for (const type of channelTypes) {
      expect(() => buildChannelTestMessage(type, "通道")).not.toThrow()
    }
    expect(() => buildChannelTestMessage("qq" as ChannelType, "通道")).not.toThrow()
    expect(buildChannelTestMessage("qq" as ChannelType, "通道")).toMatchObject({
      msgtype: "text",
      title: "OnPush 测试",
    })
    expect(() => buildChannelTestMessage("__unknown__" as ChannelType, "通道")).toThrow(
      "unsupported_channel_type:__unknown__",
    )
  })
})
