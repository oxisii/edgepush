import { describe, expect, it } from "vitest"
import {
  CHANNEL_EVENT_GROUPS,
  CHANNEL_EVENT_TYPES,
  channelEventFromPayload,
  channelEventGroup,
  isChannelSubscribed,
  isInSilentPeriod,
  isDailyTimeDue,
  isWeeklyTimeDue,
  isValidHHMM,
  normalizeSubscribedEventsJson,
  parseHHMM,
  parseSubscribedEvents,
  resolveChannelSendDecision,
  zoneDateKey,
  zoneDayOfWeek,
  zoneMinutesOfDay,
} from "@/lib/channels/events"

const SG = "Asia/Singapore"
const NY = "America/New_York"

const ALL_EVENTS = [...CHANNEL_EVENT_TYPES]

describe("渠道事件推导", () => {
  it("消息体 event 优先映射", () => {
    expect(channelEventFromPayload(undefined, { event: "following.new" })).toBe("following_update")
    expect(channelEventFromPayload(undefined, { event: "monitor.down" })).toBe("monitor_down")
    expect(channelEventFromPayload(undefined, { event: "monitor.up" })).toBe("monitor_up")
    expect(channelEventFromPayload(undefined, { event: "heartbeat.missed" })).toBe("heartbeat_timeout")
    expect(channelEventFromPayload(undefined, { event: "cert.expiry" })).toBe("cert_expiry")
    expect(channelEventFromPayload(undefined, { event: "domain.expiry" })).toBe("cert_expiry")
    expect(channelEventFromPayload(undefined, { event: "scheduled" })).toBe("scheduled_push")
    expect(channelEventFromPayload(undefined, { event: "digest" })).toBe("daily_digest")
    expect(channelEventFromPayload(undefined, { event: "weekly_report" })).toBe("weekly_report")
  })

  it("无事件字段时按来源推导", () => {
    expect(channelEventFromPayload({ type: "mcp" }, {})).toBe("mcp_push")
    expect(channelEventFromPayload({ type: "integration" }, {})).toBe("integration")
    expect(channelEventFromPayload({ type: "following" }, {})).toBe("following_update")
    expect(channelEventFromPayload({ type: "schedule" }, {})).toBe("scheduled_push")
    expect(channelEventFromPayload({ type: "digest" }, {})).toBe("daily_digest")
    expect(channelEventFromPayload({ type: "weekly_report" }, {})).toBe("weekly_report")
    expect(channelEventFromPayload({ type: "endpoint" }, {})).toBe("endpoint_push")
    expect(channelEventFromPayload({ type: "bark" }, {})).toBe("endpoint_push")
  })
})

describe("事件订阅过滤", () => {
  it("空值与非法值视为全订阅", () => {
    expect(isChannelSubscribed(null, "monitor_down")).toBe(true)
    expect(isChannelSubscribed("", "monitor_down")).toBe(true)
    expect(isChannelSubscribed("not-json", "monitor_down")).toBe(true)
    expect(parseSubscribedEvents(null)).toBeNull()
    expect(parseSubscribedEvents("[]")).toBeNull()
  })

  it("按订阅组过滤，未知名被剔除", () => {
    expect(isChannelSubscribed('["monitor"]', "monitor_down")).toBe(true)
    expect(isChannelSubscribed('["monitor"]', "monitor_up")).toBe(true)
    expect(isChannelSubscribed('["monitor"]', "heartbeat_timeout")).toBe(false)
    expect(parseSubscribedEvents('["monitor","bogus"]')).toEqual(["monitor"])
  })

  it("老事件订阅迁移：组内任一已订阅则组订阅", () => {
    expect(parseSubscribedEvents('["monitor_down"]')).toEqual(["monitor"])
    expect(parseSubscribedEvents('["monitor_down","monitor_up"]')).toEqual(["monitor"])
    expect(parseSubscribedEvents('["daily_digest"]')).toEqual(["report"])
    expect(parseSubscribedEvents('["endpoint_push","mcp_push","integration","scheduled_push"]')).toEqual(["push"])
    expect(parseSubscribedEvents('["heartbeat_timeout","cert_expiry"]')).toEqual(["heartbeat_timeout", "cert_expiry"])
    expect(isChannelSubscribed('["monitor_down"]', "monitor_up")).toBe(true)
    expect(isChannelSubscribed('["daily_digest"]', "weekly_report")).toBe(true)
    expect(isChannelSubscribed('["mcp_push"]', "endpoint_push")).toBe(true)
    expect(isChannelSubscribed('["mcp_push"]', "monitor_down")).toBe(false)
    expect(isChannelSubscribed('["monitor_up","weekly_report"]', "daily_digest")).toBe(true)
  })

  it("写入归一化：老键收敛为组键，全订阅归空", () => {
    expect(normalizeSubscribedEventsJson('["monitor_down","monitor"]')).toBe('["monitor"]')
    expect(normalizeSubscribedEventsJson('[]')).toBeNull()
    expect(normalizeSubscribedEventsJson(null)).toBeNull()
    expect(normalizeSubscribedEventsJson('bad')).toBeNull()
  })

  it("组覆盖完备：每个事件归入组，组数为 6", () => {
    expect(CHANNEL_EVENT_GROUPS.length).toBe(6)
    for (const event of CHANNEL_EVENT_TYPES) {
      expect(CHANNEL_EVENT_GROUPS).toContain(channelEventGroup(event))
    }
    expect(new Set(CHANNEL_EVENT_TYPES.map(channelEventGroup)).size).toBe(6)
  })
})

describe("静默时段（按设置时区，可跨午夜）", () => {
  const sgtHalfPastMidnight = new Date("2026-12-11T16:30:00.000Z")
  const sgtNoon = new Date("2026-12-12T04:00:00.000Z")
  const sgtTenPm = new Date("2026-12-12T14:00:00.000Z")

  it("时区换算：默认新加坡与原行为逐位一致", () => {
    expect(zoneMinutesOfDay(SG, sgtHalfPastMidnight)).toBe(30)
    expect(zoneMinutesOfDay(SG, sgtNoon)).toBe(12 * 60)
    expect(zoneDateKey(SG, sgtHalfPastMidnight)).toBe("2026-12-12")
    expect(zoneDayOfWeek(SG, new Date("2026-12-13T16:00:00.000Z"))).toBe(1)
  })

  it("切换时区后同一时刻的本地日期与星期随之变化", () => {
    expect(zoneMinutesOfDay(NY, sgtHalfPastMidnight)).toBe(11 * 60 + 30)
    expect(zoneDateKey(NY, sgtHalfPastMidnight)).toBe("2026-12-11")
    expect(zoneDayOfWeek(NY, new Date("2026-12-13T16:00:00.000Z"))).toBe(0)
  })

  it("未开启静默恒为 false", () => {
    expect(isInSilentPeriod(SG, sgtNoon, { silentEnabled: false, silentStart: "00:00", silentEnd: "23:59" })).toBe(false)
  })

  it("不跨午夜的时段", () => {
    const cfg = { silentEnabled: true, silentStart: "09:00", silentEnd: "18:00" }
    expect(isInSilentPeriod(SG, new Date("2026-12-12T01:00:00.000Z"), cfg)).toBe(true)
    expect(isInSilentPeriod(SG, new Date("2026-12-12T10:30:00.000Z"), cfg)).toBe(false)
  })

  it("跨午夜时段（22:00–08:00）", () => {
    const cfg = { silentEnabled: true, silentStart: "22:00", silentEnd: "08:00" }
    expect(isInSilentPeriod(SG, sgtTenPm, cfg)).toBe(true)
    expect(isInSilentPeriod(SG, sgtHalfPastMidnight, cfg)).toBe(true)
    expect(isInSilentPeriod(SG, sgtNoon, cfg)).toBe(false)
    expect(isInSilentPeriod(SG, new Date("2026-12-12T00:00:00.000Z"), cfg)).toBe(false)
  })

  it("切换到纽约后同一时刻跨午夜判定按纽约墙钟解释", () => {
    const cfg = { silentEnabled: true, silentStart: "22:00", silentEnd: "08:00" }
    expect(isInSilentPeriod(NY, new Date("2026-12-12T03:00:00.000Z"), cfg)).toBe(true)
    expect(isInSilentPeriod(NY, new Date("2026-12-12T12:00:00.000Z"), cfg)).toBe(true)
    expect(isInSilentPeriod(NY, new Date("2026-12-12T13:00:00.000Z"), cfg)).toBe(false)
    expect(isInSilentPeriod(SG, new Date("2026-12-12T12:00:00.000Z"), cfg)).toBe(false)
  })

  it("起止相同视为全天不静默", () => {
    expect(isInSilentPeriod(SG, sgtNoon, { silentEnabled: true, silentStart: "08:00", silentEnd: "08:00" })).toBe(false)
  })

  it("非法时间回落默认段", () => {
    expect(isValidHHMM("09:00")).toBe(true)
    expect(isValidHHMM("24:00")).toBe(false)
    expect(isValidHHMM("9:00")).toBe(false)
    expect(parseHHMM("bad", "09:00")).toBe("09:00")
  })
})

describe("发送过滤决策", () => {
  const silentConfig = {
    subscribedEvents: null,
    silentEnabled: true,
    silentStart: "22:00",
    silentEnd: "08:00",
  }
  const night = new Date("2026-12-12T14:00:00.000Z")

  it("未订阅跳过、静默暂存、正常发送", () => {
    expect(
      resolveChannelSendDecision(SG, { ...silentConfig, silentEnabled: false, subscribedEvents: '["push"]' }, "monitor_down", night),
    ).toBe("skip")
    expect(
      resolveChannelSendDecision(SG, { ...silentConfig, silentEnabled: false, subscribedEvents: '["mcp_push"]' }, "endpoint_push", night),
    ).toBe("send")
    expect(resolveChannelSendDecision(SG, silentConfig, "monitor_down", night)).toBe("hold")
    expect(resolveChannelSendDecision(SG, { ...silentConfig, silentEnabled: false }, "monitor_down", night)).toBe("send")
  })

  it("通道测试永远放行，不受订阅与静默限制", () => {
    expect(
      resolveChannelSendDecision(SG, { ...silentConfig, subscribedEvents: "[]" }, "monitor_down", night, { test: true }),
    ).toBe("send")
  })
})

describe("到点判定（按设置时区）", () => {
  const beforeNine = new Date("2026-12-12T00:59:00.000Z")
  const atNine = new Date("2026-12-12T01:00:00.000Z")
  const nextDay = new Date("2026-12-13T01:00:00.000Z")

  it("每日到点：默认新加坡与原行为一致，到点即到期，当天跑过不再到期", () => {
    expect(isDailyTimeDue(SG, beforeNine, "09:00", null)).toBe(false)
    expect(isDailyTimeDue(SG, atNine, "09:00", null)).toBe(true)
    expect(isDailyTimeDue(SG, atNine, "09:00", "2026-12-12")).toBe(false)
    expect(isDailyTimeDue(SG, nextDay, "09:00", "2026-12-12")).toBe(true)
  })

  it("切换到纽约后 09:00 按 UTC-5 换算触发", () => {
    expect(isDailyTimeDue(NY, new Date("2026-12-12T13:59:00.000Z"), "09:00", null)).toBe(false)
    expect(isDailyTimeDue(NY, new Date("2026-12-12T14:00:00.000Z"), "09:00", null)).toBe(true)
    expect(isDailyTimeDue(NY, new Date("2026-12-12T14:00:00.000Z"), "09:00", "2026-12-12")).toBe(false)
    expect(isDailyTimeDue(NY, new Date("2026-12-13T14:00:00.000Z"), "09:00", "2026-12-12")).toBe(true)
  })

  it("同一时刻两时区判定可不同，跨日界时刻按各自墙钟解释", () => {
    const at = new Date("2026-12-12T13:30:00.000Z")
    expect(isDailyTimeDue(SG, at, "09:00", null)).toBe(true)
    expect(isDailyTimeDue(NY, at, "09:00", null)).toBe(false)
  })

  it("每周到点：星期不匹配不到期，星期按设置时区判定", () => {
    expect(isWeeklyTimeDue(SG, atNine, 6, "09:00", null)).toBe(true)
    expect(isWeeklyTimeDue(SG, atNine, 1, "09:00", null)).toBe(false)
    expect(isWeeklyTimeDue(SG, atNine, 6, "09:00", "2026-12-12")).toBe(false)
    const fridayNightNy = new Date("2026-12-12T02:00:00.000Z")
    expect(isWeeklyTimeDue(NY, fridayNightNy, 6, "09:00", null)).toBe(false)
    expect(isWeeklyTimeDue(NY, fridayNightNy, 5, "09:00", null)).toBe(true)
    expect(isWeeklyTimeDue(SG, fridayNightNy, 6, "09:00", null)).toBe(true)
  })

  it("覆盖全部事件类型", () => {
    expect(ALL_EVENTS.length).toBe(11)
  })
})
