import { afterEach, describe, expect, it } from "vitest"
import {
  addLocalDaysUtc,
  DEFAULT_TIMEZONE,
  formatWallInput,
  formatZoneDate,
  formatZoneDateTime,
  getZoneOffsetMs,
  getTimezone,
  gmtOffsetLabel,
  isInDailyWindow,
  isValidTimezone,
  minutesOfDayInZone,
  nextDailyOccurrenceUtc,
  nextWeeklyOccurrenceUtc,
  normalizeTimezone,
  parseWallTime,
  setActiveTimezone,
  setTimezone,
  TIMEZONE_SETTING_KEY,
  timezoneChoices,
  zonedDateTimeToUtc,
} from "@/lib/timezone"
import type { PushDb } from "@/lib/push"

function settingsDbStub(rows: Record<string, string>) {
  const inserts: { table: unknown; key: string; value: string }[] = []
  const db = {
    query: {
      appSettings: {
        findFirst: async ({ where }: any) => {
          const param = (where?.queryChunks ?? []).find(
            (c: any) => c?.constructor?.name === "Param",
          )
          const key = param?.value ?? ""
          return rows[key] !== undefined ? { key, value: rows[key] } : undefined
        },
      },
    },
    insert: (table: any) => ({
      values: (v: any) => ({
        onConflictDoUpdate: async ({ set }: any) => {
          inserts.push({ table, key: v.key, value: set.value })
          rows[v.key] = set.value
        },
      }),
    }),
  }
  return { db: db as unknown as PushDb, inserts }
}

afterEach(() => {
  setActiveTimezone(DEFAULT_TIMEZONE)
})

describe("时区设置存取", () => {
  it("未设置时返回默认 Asia/Singapore", async () => {
    const { db } = settingsDbStub({})
    expect(await getTimezone(db)).toBe("Asia/Singapore")
  })

  it("读取已保存的时区，非法值回落默认", async () => {
    const { db } = settingsDbStub({ [TIMEZONE_SETTING_KEY]: "Asia/Tokyo" })
    expect(await getTimezone(db)).toBe("Asia/Tokyo")

    const { db: bad } = settingsDbStub({ [TIMEZONE_SETTING_KEY]: "Not/AZone" })
    expect(await getTimezone(bad)).toBe("Asia/Singapore")
  })

  it("写时区只新增 app_settings 键，不动其它表", async () => {
    const { db, inserts } = settingsDbStub({})
    await setTimezone(db, "America/New_York")
    expect(inserts).toHaveLength(1)
    expect(inserts[0].key).toBe(TIMEZONE_SETTING_KEY)
    expect(inserts[0].value).toBe("America/New_York")
  })

  it("isValidTimezone / normalizeTimezone", () => {
    expect(isValidTimezone("Asia/Singapore")).toBe(true)
    expect(isValidTimezone("")).toBe(false)
    expect(isValidTimezone("Mars/Olympus")).toBe(false)
    expect(normalizeTimezone(" Asia/Tokyo ")).toBe("Asia/Tokyo")
    expect(normalizeTimezone(null)).toBe("Asia/Singapore")
  })

  it("可选时区列表含默认时区与 GMT 偏移展示", () => {
    const choices = timezoneChoices()
    const values = choices.map((c) => c.value)
    expect(values).toContain("Asia/Singapore")
    expect(values).toContain("America/New_York")
    for (const choice of choices) {
      expect(choice.label).toMatch(/\(GMT[+-]\d{2}:\d{2}\)$/)
    }
    const singapore = choices.find((c) => c.value === "Asia/Singapore")!
    expect(singapore.label).toBe("Asia/Singapore (GMT+08:00)")
  })
})

describe("显示格式化", () => {
  it("默认按 Asia/Singapore 显示", () => {
    expect(formatZoneDate("2026-12-12T12:00:00Z")).toBe("2026-12-12 20:00")
  })

  it("切换活动时区后按新时区显示", () => {
    setActiveTimezone("America/New_York")
    expect(formatZoneDate("2026-12-12T12:00:00Z")).toBe("2026-12-12 07:00")
  })

  it("显式时区参数优先", () => {
    expect(formatZoneDate("2026-12-12T12:00:00Z", "Asia/Tokyo")).toBe("2026-12-12 21:00")
  })

  it("带秒格式与 datetime-local 输入格式", () => {
    expect(formatZoneDateTime("2026-12-12T12:00:05Z", "Asia/Singapore")).toBe(
      "2026-12-12 20:00:05",
    )
    expect(formatWallInput("Asia/Singapore", new Date("2026-06-01T01:30:00Z"))).toBe(
      "2026-06-01T09:30",
    )
    expect(formatWallInput("America/New_York", new Date("2026-06-01T01:30:00Z"))).toBe(
      "2026-05-31T21:30",
    )
  })

  it("非法输入显示未知时间", () => {
    expect(formatZoneDate("")).toBe("未知时间")
    expect(formatZoneDate("not-a-date")).toBe("未知时间")
  })

  it("GMT 偏移展示按夏令时季节变化", () => {
    expect(gmtOffsetLabel("America/New_York", new Date("2026-07-01T12:00:00Z"))).toBe("GMT-04:00")
    expect(gmtOffsetLabel("America/New_York", new Date("2026-01-01T12:00:00Z"))).toBe("GMT-05:00")
    expect(getZoneOffsetMs("Asia/Singapore", new Date("2026-07-01T12:00:00Z"))).toBe(8 * 3600_000)
  })
})

describe("用户时刻按用户时区换算 UTC", () => {
  it("新加坡 +08:00 墙钟时间换算", () => {
    expect(zonedDateTimeToUtc("Asia/Singapore", "2026-06-01T09:30")!.toISOString()).toBe(
      "2026-06-01T01:30:00.000Z",
    )
  })

  it("夏令时切换前的合法时刻按切换前偏移换算", () => {
    expect(zonedDateTimeToUtc("America/New_York", "2026-03-08T01:30")!.toISOString()).toBe(
      "2026-03-08T06:30:00.000Z",
    )
  })

  it("夏令时当天不存在的时刻折叠到切换后", () => {
    const utc = zonedDateTimeToUtc("America/New_York", "2026-03-08T02:30")!
    expect(utc.toISOString()).toBe("2026-03-08T07:30:00.000Z")
    expect(formatZoneDate(utc, "America/New_York")).toBe("2026-03-08 03:30")
  })

  it("秋令时歧义时刻取较早的一次", () => {
    expect(zonedDateTimeToUtc("America/New_York", "2026-11-01T01:30")!.toISOString()).toBe(
      "2026-11-01T05:30:00.000Z",
    )
  })

  it("非法墙钟输入返回 null", () => {
    expect(parseWallTime("2026-6-1T09:30")).toBeNull()
    expect(zonedDateTimeToUtc("Asia/Singapore", "banana")).toBeNull()
    expect(zonedDateTimeToUtc("Asia/Singapore", "2026-06-01T25:30")).toBeNull()
  })

  it("本地日推进：新加坡保持同一墙钟时间", () => {
    expect(
      addLocalDaysUtc("Asia/Singapore", new Date("2026-06-01T01:30:00Z"), 1)!.toISOString(),
    ).toBe("2026-06-02T01:30:00.000Z")
  })

  it("本地日推进跨夏令时：墙钟时间不变、UTC 随偏移换算", () => {
    const next = addLocalDaysUtc("America/New_York", new Date("2026-03-07T07:30:00Z"), 1)!
    expect(formatZoneDate(next, "America/New_York")).toBe("2026-03-08 03:30")
    expect(next.toISOString()).toBe("2026-03-08T07:30:00.000Z")
  })

  it("每日下次触发：当天已过取明天", () => {
    expect(
      nextDailyOccurrenceUtc("Asia/Singapore", 9, 0, new Date("2026-06-01T05:00:00Z"))!
        .toISOString(),
    ).toBe("2026-06-02T01:00:00.000Z")
    expect(
      nextDailyOccurrenceUtc("Asia/Singapore", 9, 0, new Date("2026-06-01T00:30:00Z"))!
        .toISOString(),
    ).toBe("2026-06-01T01:00:00.000Z")
  })

  it("每周下次触发按用户时区星期与时刻", () => {
    const mondayNineTokyo = nextWeeklyOccurrenceUtc(
      "Asia/Tokyo",
      1,
      9,
      0,
      new Date("2026-06-07T02:00:00Z"),
    )
    expect(mondayNineTokyo!.toISOString()).toBe("2026-06-08T00:00:00.000Z")

    const nextWeek = nextWeeklyOccurrenceUtc(
      "Asia/Tokyo",
      1,
      9,
      0,
      new Date("2026-06-08T00:00:00Z"),
    )
    expect(nextWeek!.toISOString()).toBe("2026-06-15T00:00:00.000Z")
  })
})

describe("跨午夜窗口", () => {
  it("跨午夜静默窗口按本地分钟数判断", () => {
    expect(isInDailyWindow(300, 1380, 420)).toBe(true)
    expect(isInDailyWindow(720, 1380, 420)).toBe(false)
    expect(isInDailyWindow(0, 1380, 420)).toBe(true)
    expect(isInDailyWindow(1380, 1380, 420)).toBe(true)
    expect(isInDailyWindow(419, 1380, 420)).toBe(true)
    expect(isInDailyWindow(420, 1380, 420)).toBe(false)
  })

  it("普通窗口起点含、终点不含", () => {
    expect(isInDailyWindow(540, 540, 1020)).toBe(true)
    expect(isInDailyWindow(1019, 540, 1020)).toBe(true)
    expect(isInDailyWindow(1020, 540, 1020)).toBe(false)
    expect(isInDailyWindow(539, 540, 1020)).toBe(false)
  })

  it("起止相同视为零长度窗口", () => {
    expect(isInDailyWindow(600, 600, 600)).toBe(false)
  })

  it("minutesOfDayInZone 按时区取当日分钟", () => {
    expect(minutesOfDayInZone("Asia/Singapore", new Date("2026-07-01T04:00:00Z"))).toBe(720)
    expect(minutesOfDayInZone("America/New_York", new Date("2026-07-01T04:00:00Z"))).toBe(0)
    expect(
      minutesOfDayInZone("Asia/Singapore", new Date("2026-07-01T16:00:00Z")),
    ).toBe(0)
  })
})
