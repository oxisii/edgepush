import { describe, expect, it } from "vitest"
import {
  buildRsshubUrl,
  normalizeRsshubBaseUrl,
  parseTelegramChannel,
  parseXUser,
  parseYouTubeInput,
  rsshubRoute,
} from "@/lib/following/rsshub"

const UC_ID = "UCXuqSBlHAE6Xw-yeJA0Tunw" // 24 位，UC 开头

describe("Telegram 路由", () => {
  it("频道名去 @ 后走 /telegram/channel", () => {
    expect(parseTelegramChannel("@durov")).toBe("/telegram/channel/durov")
    expect(parseTelegramChannel("durov")).toBe("/telegram/channel/durov")
  })
  it("非法频道名报错明示", () => {
    expect(() => parseTelegramChannel("ab")).toThrow(/Telegram 频道名/)
    expect(() => parseTelegramChannel("has space")).toThrow(/Telegram 频道名/)
    expect(() => parseTelegramChannel("")).toThrow(/Telegram 频道名/)
  })
})

describe("X 路由", () => {
  it("用户名去 @ 后走 /twitter/user", () => {
    expect(parseXUser("@elonmusk")).toBe("/twitter/user/elonmusk")
    expect(parseXUser("elonmusk")).toBe("/twitter/user/elonmusk")
  })
  it("超长/非法用户名报错明示", () => {
    expect(() => parseXUser("a".repeat(16))).toThrow(/X 用户名/)
    expect(() => parseXUser("@bad-name!")).toThrow(/X 用户名/)
  })
})

describe("YouTube 路由按输入形态分流", () => {
  it("@handle 与用户名走 /youtube/user", () => {
    expect(parseYouTubeInput("@Google")).toBe("/youtube/user/Google")
    expect(parseYouTubeInput("LinusTechTips")).toBe("/youtube/user/LinusTechTips")
  })
  it("UC 开头 24 位频道 ID 走 /youtube/channel，不走 /youtube/user", () => {
    expect(parseYouTubeInput(UC_ID)).toBe(`/youtube/channel/${UC_ID}`)
  })
  it("UC 开头但不是 24 位：报错明示而不是误走 user 路由", () => {
    expect(() => parseYouTubeInput("UCabc")).toThrow(/24 位/)
  })
  it("频道链接识别", () => {
    expect(parseYouTubeInput("https://www.youtube.com/@Google")).toBe("/youtube/user/Google")
    expect(parseYouTubeInput(`https://www.youtube.com/channel/${UC_ID}`)).toBe(`/youtube/channel/${UC_ID}`)
    expect(parseYouTubeInput("https://www.youtube.com/c/SomeCustom")).toBe("/youtube/c/SomeCustom")
    expect(parseYouTubeInput("https://www.youtube.com/user/SomeUser")).toBe("/youtube/user/SomeUser")
    expect(parseYouTubeInput(`https://www.youtube.com/feeds/videos.xml?channel_id=${UC_ID}`)).toBe(
      `/youtube/channel/${UC_ID}`,
    )
  })
  it("无效输入报错明示", () => {
    expect(() => parseYouTubeInput("not a handle!!")).toThrow()
    expect(() => parseYouTubeInput("https://example.com/foo")).toThrow(/youtube\.com/)
    expect(() => parseYouTubeInput("")).toThrow()
  })
})

describe("rsshubRoute 分发", () => {
  it("按目标分发", () => {
    expect(rsshubRoute("telegram", "durov")).toBe("/telegram/channel/durov")
    expect(rsshubRoute("x", "@elonmusk")).toBe("/twitter/user/elonmusk")
    expect(rsshubRoute("youtube", UC_ID)).toBe(`/youtube/channel/${UC_ID}`)
  })
})

describe("buildRsshubUrl 拼接", () => {
  it("无密钥时只有 base + 路由", () => {
    expect(buildRsshubUrl("https://rsshub.example.com", "/telegram/channel/durov")).toBe(
      "https://rsshub.example.com/telegram/channel/durov",
    )
  })
  it("有密钥时追加 ?key=，base 末尾斜杠被去掉", () => {
    expect(buildRsshubUrl("https://rsshub.example.com/", "/twitter/user/elonmusk", "s3cret")).toBe(
      "https://rsshub.example.com/twitter/user/elonmusk?key=s3cret",
    )
  })
  it("已有查询参数时用 &key=", () => {
    expect(buildRsshubUrl("https://r.example.com", "/youtube/user/x?filter=a", "k")).toBe(
      "https://r.example.com/youtube/user/x?filter=a&key=k",
    )
  })
  it("密钥做 URL 编码", () => {
    expect(buildRsshubUrl("https://r.example.com", "/x", "a b&c")).toBe(
      "https://r.example.com/x?key=a%20b%26c",
    )
  })
})

describe("normalizeRsshubBaseUrl", () => {
  it("补 https 协议并去掉末尾斜杠", () => {
    expect(normalizeRsshubBaseUrl("rsshub.example.com/")).toBe("https://rsshub.example.com")
    expect(normalizeRsshubBaseUrl("http://localhost:1888/")).toBe("http://localhost:1888")
  })
  it("非法地址报错", () => {
    expect(() => normalizeRsshubBaseUrl("")).toThrow(/实例地址/)
    expect(() => normalizeRsshubBaseUrl("ftp://x.com")).toThrow(/http\/https/)
  })
})
