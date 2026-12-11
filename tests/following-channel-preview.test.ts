import { describe, expect, it } from "vitest"
import {
  CHANNEL_PREVIEW_LIMIT,
  channelNamesPreview,
  splitChannelPreview,
} from "@/lib/following/channel-preview"

/** 列表只用到通道的名字与类型，其余字段与展示无关 */
function channel(id: string, name: string) {
  return { id, name, type: "feishu" }
}

const EDGE = channel("c-edge", "Edge Mail 飞书")
const CLOUDMAIL = channel("c-cloudmail", "Via CloudMail 邮件")
const TG = channel("c-tg", "本地 Telegram 群")
const MAIL = channel("c-mail", "备用邮箱")

describe("splitChannelPreview：最多显示前两个通道", () => {
  it("上限是 2", () => {
    expect(CHANNEL_PREVIEW_LIMIT).toBe(2)
  })

  it("0 / 1 / 2 个通道全部显示，没有省略", () => {
    expect(splitChannelPreview([])).toEqual({ shown: [], hidden: [] })
    expect(splitChannelPreview([EDGE])).toEqual({ shown: [EDGE], hidden: [] })
    expect(splitChannelPreview([EDGE, CLOUDMAIL])).toEqual({
      shown: [EDGE, CLOUDMAIL],
      hidden: [],
    })
  })

  it("3 个及以上只显示前两个，其余进省略段且保持顺序", () => {
    expect(splitChannelPreview([EDGE, CLOUDMAIL, TG])).toEqual({
      shown: [EDGE, CLOUDMAIL],
      hidden: [TG],
    })
    expect(splitChannelPreview([EDGE, CLOUDMAIL, TG, MAIL])).toEqual({
      shown: [EDGE, CLOUDMAIL],
      hidden: [TG, MAIL],
    })
  })

  it("只影响列表展示：入参数组不被改写（设置面板拿到的仍是完整列表）", () => {
    const channels = [EDGE, CLOUDMAIL, TG, MAIL]
    const preview = splitChannelPreview(channels)
    expect(channels).toHaveLength(4)
    expect(channels.map((c) => c.name)).toEqual([
      "Edge Mail 飞书",
      "Via CloudMail 邮件",
      "本地 Telegram 群",
      "备用邮箱",
    ])
    expect([...preview.shown, ...preview.hidden]).toEqual(channels)
  })
})

describe("channelNamesPreview：移动端次要行", () => {
  it("没有通道时返回空串（由调用方显示「未挂通道」）", () => {
    expect(channelNamesPreview([])).toBe("")
  })

  it("1 / 2 个通道名照常全显", () => {
    expect(channelNamesPreview(["Edge Mail 飞书"])).toBe("Edge Mail 飞书")
    expect(channelNamesPreview(["Edge Mail 飞书", "Via CloudMail 邮件"])).toBe(
      "Edge Mail 飞书、Via CloudMail 邮件",
    )
  })

  it("3 个及以上只留前两个，末尾接一个 …", () => {
    expect(channelNamesPreview(["本地 Telegram 群", "Edge Mail 飞书", "Via CloudMail 邮件"])).toBe(
      "本地 Telegram 群、Edge Mail 飞书…",
    )
    expect(channelNamesPreview(["A", "B", "C", "D"])).toBe("A、B…")
  })
})
