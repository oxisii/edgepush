import { describe, expect, it } from "vitest"
import { detectRsshubRouteTarget, followingTypeLabel } from "@/lib/following/type-label"
import { rsshubRoute } from "@/lib/following/rsshub"
import type { FollowingType, RssHubTarget } from "@/lib/db/schema/followings"

/** 类型列取值只依赖这三个字段，其余字段与展示无关 */
function item(
  type: FollowingType,
  sourceUrl: string,
  rsshubTarget: RssHubTarget | null = null,
) {
  return { type, sourceUrl, rsshubTarget }
}

describe("followingTypeLabel：老关注按源地址路由显示平台", () => {
  it("生产里的两条老关注（type=rss、rsshub_target 为空）显示 Telegram", () => {
    // 库里存的是完整的 RSSHub 订阅地址（RSSHub UI 上线前贴进纯 RSS 建的）
    expect(
      followingTypeLabel(item("rss", "https://rsshub.example.com/telegram/channel/landiansub")),
    ).toBe("Telegram")
    expect(
      followingTypeLabel(item("rss", "https://rsshub.example.com/telegram/channel/resetnowai")),
    ).toBe("Telegram")
  })

  it("源地址只存路由路径时也认", () => {
    expect(followingTypeLabel(item("rss", "/telegram/channel/landiansub"))).toBe("Telegram")
    expect(followingTypeLabel(item("rss", "telegram/channel/landiansub"))).toBe("Telegram")
  })

  it("YouTube 的 RSSHub 路由同样认", () => {
    expect(
      followingTypeLabel(item("rss", "https://rsshub.example.com/youtube/user/@LinusTechTips")),
    ).toBe("YouTube")
    expect(
      followingTypeLabel(
        item("rss", "https://rsshub.example.com/youtube/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw"),
      ),
    ).toBe("YouTube")
    expect(followingTypeLabel(item("rss", "https://rsshub.example.com/youtube/c/someSlug"))).toBe(
      "YouTube",
    )
  })

  it("实例挂在子路径、地址带查询串或大小写不同也认", () => {
    expect(followingTypeLabel(item("rss", "https://example.com/rsshub/telegram/channel/Foo"))).toBe(
      "Telegram",
    )
    expect(followingTypeLabel(item("rss", "https://rsshub.example.com/Telegram/Channel/Foo"))).toBe(
      "Telegram",
    )
  })
})

describe("followingTypeLabel：新建的 RSSHub 目标不受影响", () => {
  it("type=rsshub 按 rsshubTarget 显示", () => {
    // 新建时 sourceUrl 存的是 rsshubRoute 算出来的路由路径
    expect(
      followingTypeLabel(item("rsshub", rsshubRoute("telegram", "@landiansub"), "telegram")),
    ).toBe("Telegram")
    expect(
      followingTypeLabel(
        item("rsshub", rsshubRoute("youtube", "UC_x5XG1OV2P6uZZ5FSM9Ttw"), "youtube"),
      ),
    ).toBe("YouTube")
  })

  it("type=rsshub 但目标缺失时退回 RSSHub，不按源地址猜", () => {
    expect(followingTypeLabel(item("rsshub", "/unknown/route", null))).toBe("RSSHub")
  })
})

describe("followingTypeLabel：认不出来仍按原 type 显示", () => {
  it("纯 RSS 显示 RSS", () => {
    expect(followingTypeLabel(item("rss", "https://sspai.com/feed"))).toBe("RSS")
    expect(followingTypeLabel(item("rss", "https://example.com/index.xml"))).toBe("RSS")
    // 主机名里有 youtube 不算路由（只看路径）
    expect(
      followingTypeLabel(item("rss", "https://www.youtube.com/feeds/videos.xml?channel_id=UC_x")),
    ).toBe("RSS")
    // 路径里只是普通单词也不误判
    expect(followingTypeLabel(item("rss", "https://example.com/blog/youtube-recap"))).toBe("RSS")
    expect(followingTypeLabel(item("rss", "https://example.com/telegram"))).toBe("RSS")
    expect(followingTypeLabel(item("rss", ""))).toBe("RSS")
  })

  it("GitHub 显示 GitHub", () => {
    expect(
      followingTypeLabel(item("github", "https://github.com/vercel/next.js/releases.atom")),
    ).toBe("GitHub")
    expect(followingTypeLabel(item("github", "https://rsshub.example.com/telegram/channel/x"))).toBe(
      "GitHub",
    )
  })

  it("桌面端与移动端共用同一取值（同一函数同一入参）", () => {
    const legacy = item("rss", "https://rsshub.example.com/telegram/channel/landiansub")
    expect(followingTypeLabel(legacy)).toBe(followingTypeLabel(legacy))
    expect(followingTypeLabel(legacy)).toBe("Telegram")
  })
})

describe("detectRsshubRouteTarget：路由识别", () => {
  it("只认这两类路由", () => {
    expect(detectRsshubRouteTarget("/telegram/channel/landiansub")).toBe("telegram")
    expect(detectRsshubRouteTarget("/youtube/user/handle")).toBe("youtube")
  })

  it("不是这三类路由返回 null", () => {
    expect(detectRsshubRouteTarget("/github/repos/vercel/next.js")).toBeNull()
    expect(detectRsshubRouteTarget("/rsshub/telegram")).toBeNull()
    expect(detectRsshubRouteTarget("")).toBeNull()
    expect(detectRsshubRouteTarget("not a url")).toBeNull()
  })
})

describe("followingTypeLabel：三类 RSSHub 来源显示来源名", () => {
  it("type=rsshub 按 rsshubTarget 显示各来源名", () => {
    const cases: Array<[RssHubTarget, string, string]> = [
      ["appstore", rsshubRoute("appstore", "id310633997 us"), "App Store"],
      ["apkpure", rsshubRoute("apkpure", "com.tencent.mm"), "APKPure"],
      ["firefox", rsshubRoute("firefox", "desktop"), "Firefox"],
      ["ipsw", rsshubRoute("ipsw", "ipsws iPhone11,8"), "IPSW.me"],
      ["miui", rsshubRoute("miui", "aries"), "MIUI"],
      ["androidsdk", rsshubRoute("androidsdk", ""), "Android SDK Platform Tools"],
      ["hko", rsshubRoute("hko", ""), "香港天文台"],
      ["jma", rsshubRoute("jma", "daily"), "日本气象厅"],
      ["tqyb", rsshubRoute("tqyb", ""), "广东天气"],
      ["typhoon121", rsshubRoute("typhoon121", ""), "深圳台风网"],
      ["outagereport", rsshubRoute("outagereport", "verizon-wireless"), "Outage.Report"],
      ["bbc", rsshubRoute("bbc", "world-asia"), "BBC"],
      ["reuters", rsshubRoute("reuters", "world"), "路透"],
      ["engadget", rsshubRoute("engadget", ""), "Engadget"],
      ["9to5", rsshubRoute("9to5", "mac"), "9To5"],
      ["nhk", rsshubRoute("nhk", "en"), "NHK"],
    ]
    for (const [target, route, label] of cases) {
      expect(followingTypeLabel(item("rsshub", route, target))).toBe(label)
    }
  })
})
