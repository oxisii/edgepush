import { describe, expect, it } from "vitest"
import { RELATIVE_DAY_LIMIT, relativeTimeText } from "@/lib/relative-time"
import { getLastPushMap } from "@/lib/push-history"

const TZ = "Asia/Shanghai"
const NOW = new Date("2026-12-12T14:08:00.000Z")
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

function ago(ms: number): string {
  return new Date(NOW.getTime() - ms).toISOString()
}

describe("上次推送相对时间", () => {
  it("按分钟、小时、天递进，刚刚兜住一分钟内", () => {
    expect(relativeTimeText(ago(20_000), TZ, NOW)).toBe("刚刚")
    expect(relativeTimeText(ago(MINUTE), TZ, NOW)).toBe("1 分钟前")
    expect(relativeTimeText(ago(59 * MINUTE), TZ, NOW)).toBe("59 分钟前")
    expect(relativeTimeText(ago(HOUR), TZ, NOW)).toBe("1 小时前")
    expect(relativeTimeText(ago(23 * HOUR), TZ, NOW)).toBe("23 小时前")
    expect(relativeTimeText(ago(DAY), TZ, NOW)).toBe("1 天前")
    expect(relativeTimeText(ago(3 * DAY), TZ, NOW)).toBe("3 天前")
  })

  it("超过 15 天换成具体日期，按用户时区算", () => {
    expect(relativeTimeText(ago(RELATIVE_DAY_LIMIT * DAY), TZ, NOW)).toBe("15 天前")
    expect(relativeTimeText(ago(16 * DAY), TZ, NOW)).toBe("2026-11-26")
    const berlin = relativeTimeText(ago(16 * DAY), "Europe/Berlin", NOW)
    expect(berlin).toBe("2026-11-26")
  })

  it("没推过、坏时间与未来时间都不炸", () => {
    expect(relativeTimeText(null, TZ, NOW)).toBeNull()
    expect(relativeTimeText(undefined, TZ, NOW)).toBeNull()
    expect(relativeTimeText("", TZ, NOW)).toBeNull()
    expect(relativeTimeText("not-a-date", TZ, NOW)).toBeNull()
    expect(relativeTimeText(new Date(NOW.getTime() + HOUR), TZ, NOW)).toBe("刚刚")
  })
})

describe("渠道上次推送取数", () => {
  function pushDbStub(rows: unknown[]) {
    return { query: { pushHistory: { findMany: async () => rows } } } as any
  }

  it("每个渠道取最近一次成功下发，跳过的、失败的、坏 JSON 都不算", async () => {
    const db = pushDbStub([
      {
        ok: true,
        createdAt: "2026-12-12T10:00:00.000Z",
        channels: JSON.stringify([
          { channelId: "c1", ok: true },
          { channelId: "c2", ok: false, status: "skip" },
        ]),
      },
      {
        ok: true,
        createdAt: "2026-12-12T09:00:00.000Z",
        channels: JSON.stringify([{ channelId: "c1", ok: true }]),
      },
      {
        ok: false,
        createdAt: "2026-12-12T11:00:00.000Z",
        channels: JSON.stringify([{ channelId: "c3", ok: true }]),
      },
      { ok: true, createdAt: "2026-12-12T08:00:00.000Z", channels: "oops" },
    ])
    expect(await getLastPushMap(db, "u1")).toEqual({ c1: "2026-12-12T10:00:00.000Z" })
  })
})
