import { describe, expect, it } from "vitest"
import { filterFollowingsByName, matchesNameQuery } from "@/lib/following/search"

const items = [
  { id: "1", name: "vercel/next.js" },
  { id: "2", name: "某个 Telegram 频道 - Telegram Channel" },
  { id: "3", name: "MKBHD - YouTube" },
]

describe("matchesNameQuery", () => {
  it("空查询命中全部", () => {
    expect(matchesNameQuery("vercel/next.js", "")).toBe(true)
    expect(matchesNameQuery("vercel/next.js", "   ")).toBe(true)
  })

  it("大小写不敏感的部分匹配", () => {
    expect(matchesNameQuery("MKBHD - YouTube", "mkbhd")).toBe(true)
    expect(matchesNameQuery("vercel/next.js", "next")).toBe(true)
  })

  it("多个关键词全部命中才算匹配", () => {
    expect(matchesNameQuery("某个 Telegram 频道 - Telegram Channel", "telegram 频道")).toBe(true)
    expect(matchesNameQuery("某个 Telegram 频道 - Telegram Channel", "telegram 新闻")).toBe(false)
  })

  it("按去掉平台标记后的名字也能搜到", () => {
    expect(matchesNameQuery("MKBHD - YouTube", "mkbhd")).toBe(true)
    expect(matchesNameQuery("Twitter @durov", "durov")).toBe(true)
  })
})

describe("filterFollowingsByName", () => {
  it("没有查询时原样返回", () => {
    expect(filterFollowingsByName(items, "")).toBe(items)
  })

  it("按名称过滤并保持顺序", () => {
    expect(filterFollowingsByName(items, "telegram").map((i) => i.id)).toEqual(["2"])
    expect(filterFollowingsByName(items, "mkbhd").map((i) => i.id)).toEqual(["3"])
  })

  it("没有命中时返回空数组", () => {
    expect(filterFollowingsByName(items, "不存在的名字")).toEqual([])
  })
})
