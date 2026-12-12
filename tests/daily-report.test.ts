import { describe, expect, it } from "vitest"
import {
  buildDailyReportMessage,
  collectDailyStats,
  dailyWindowUtc,
  getDailyReportConfig,
  DAILY_REPORT_FAILED_NAME_LIMIT,
  runDailyReportTask,
  type DailyStats,
} from "@/lib/daily-report"
import { composeHoldMessage } from "@/lib/hold-queue"
import { followingDeliveryMode } from "@/lib/following/run"

const SGT = "Asia/Singapore"
const NY = "America/New_York"

function stats(partial: Partial<DailyStats>): DailyStats {
  return {
    pushes: [],
    followingItems: 0,
    monitorDown: 0,
    monitorUp: 0,
    failedMonitorNames: [],
    heartbeatTimeouts: 0,
    heldMessages: 0,
    ...partial,
  }
}

function fakeDb(data: Record<string, any> = {}) {
  return {
    query: {
      appSettings: { findFirst: async () => undefined },
      pushHistory: { findMany: async () => data.history ?? [] },
      followings: { findMany: async () => data.followings ?? [] },
      followingItems: { findMany: async () => data.items ?? [] },
      monitors: { findMany: async () => data.monitors ?? [] },
      incidents: { findMany: async () => data.incidents ?? [] },
      channelHoldQueue: { findMany: async () => data.held ?? [] },
      channels: {
        findMany: async () => {
          throw new Error("disabled task should not read channels")
        },
      },
    },
  } as any
}

describe("前一个自然日窗口（用户时区）", () => {
  it("新加坡：本地昨日 00:00–24:00 换算为 UTC 窗口", () => {
    const now = new Date("2026-12-12T01:30:00.000Z")
    const window = dailyWindowUtc(SGT, now)!
    expect(window.start.toISOString()).toBe("2026-12-10T16:00:00.000Z")
    expect(window.end.toISOString()).toBe("2026-12-11T16:00:00.000Z")
  })

  it("纽约：本地自然日跨越 UTC 日界，窗口整体后移", () => {
    const now = new Date("2026-12-12T12:00:00.000Z")
    const window = dailyWindowUtc(NY, now)!
    expect(window.start.toISOString()).toBe("2026-12-11T05:00:00.000Z")
    expect(window.end.toISOString()).toBe("2026-12-12T05:00:00.000Z")
  })

  it("恰在本地零点时窗口仍是前一个自然日", () => {
    const now = new Date("2026-12-12T16:00:00.000Z")
    const window = dailyWindowUtc(SGT, now)!
    expect(window.start.toISOString()).toBe("2026-12-11T16:00:00.000Z")
    expect(window.end.toISOString()).toBe("2026-12-12T16:00:00.000Z")
  })
})

describe("自然日统计口径", () => {
  const start = new Date("2026-12-11T16:00:00.000Z")
  const end = new Date("2026-12-12T16:00:00.000Z")

  it("窗口左闭右开，按来源分成败、心跳按事件类型、故障记名单", async () => {
    const result = await collectDailyStats(
      fakeDb({
        history: [
          { sourceType: "endpoint", ok: true, createdAt: "2026-12-11T16:00:00.000Z", eventType: null },
          { sourceType: "endpoint", ok: false, createdAt: "2026-12-12T15:59:00.000Z", eventType: null },
          { sourceType: "following", ok: true, createdAt: "2026-12-12T16:00:00.000Z", eventType: null },
          { sourceType: "mcp", ok: true, createdAt: "2026-12-11T15:59:00.000Z", eventType: null },
          { sourceType: "monitor", ok: true, createdAt: "2026-12-11T20:00:00.000Z", eventType: "heartbeat_timeout" },
          { sourceType: "monitor", ok: true, createdAt: "2026-12-11T21:00:00.000Z", eventType: "monitor_down" },
        ],
        followings: [{ id: "f1" }],
        items: [
          { seenAt: "2026-12-12T02:00:00.000Z" },
          { seenAt: "2026-12-11T23:00:00.000Z" },
          { seenAt: "2026-12-12T16:00:00.000Z" },
        ],
        monitors: [
          { id: "m1", name: "站点 A" },
          { id: "m2", name: "站点 B" },
        ],
        incidents: [
          { monitorId: "m1", startedAt: "2026-12-12T01:00:00.000Z", endedAt: "2026-12-12T03:00:00.000Z" },
          { monitorId: "m2", startedAt: "2026-12-11T10:00:00.000Z", endedAt: null },
          { monitorId: "m2", startedAt: "2026-12-10T01:00:00.000Z", endedAt: "2026-12-12T05:00:00.000Z" },
        ],
        held: [{ id: "h1" }, { id: "h2" }],
      }),
      "u1",
      start,
      end,
    )
    expect(result.pushes).toEqual([
      { sourceType: "endpoint", total: 2, ok: 1, failed: 1 },
      { sourceType: "monitor", total: 2, ok: 2, failed: 0 },
    ])
    expect(result.followingItems).toBe(2)
    expect(result.monitorDown).toBe(1)
    expect(result.monitorUp).toBe(2)
    expect(result.failedMonitorNames).toEqual(["站点 A"])
    expect(result.heartbeatTimeouts).toBe(1)
    expect(result.heldMessages).toBe(2)
  })

  it("无追踪/无监控时不查关联表，全部零值", async () => {
    const result = await collectDailyStats(fakeDb(), "u1", start, end)
    expect(result).toEqual(
      stats({ pushes: [], followingItems: 0, monitorDown: 0, monitorUp: 0, failedMonitorNames: [], heartbeatTimeouts: 0, heldMessages: 0 }),
    )
  })
})

describe("日报合成", () => {
  const NOW = new Date("2026-12-12T01:00:00.000Z")
  const REPORT_DAY = new Date("2026-12-10T16:00:00.000Z")

  it("全空也发平安概览，末尾无句号", () => {
    const message = buildDailyReportMessage(SGT, REPORT_DAY, stats({}), NOW)!
    expect(message.title).toBe("【系统日报】12/11")
    expect(message.body).toBe("昨日无推送、无故障、无追踪新条目，一切正常")
    expect(message.body.endsWith("。")).toBe(false)
  })

  it("推送按来源分成败，标题为被报告日", () => {
    const message = buildDailyReportMessage(
      SGT,
      REPORT_DAY,
      stats({
        pushes: [
          { sourceType: "endpoint", total: 10, ok: 8, failed: 2 },
          { sourceType: "following", total: 5, ok: 5, failed: 0 },
        ],
        followingItems: 7,
      }),
      NOW,
    )!
    expect(message.title).toBe("【系统日报】12/11")
    expect(message.body).toContain("昨日推送 15 条（成功 13、失败 2）")
    expect(message.body).toContain("· 接口推送：10 条（成功 8、失败 2）")
    expect(message.body).toContain("· 追踪推送：5 条（成功 5、失败 0）")
    expect(message.body).toContain("追踪新条目 7 条")
    expect(message.body).not.toContain("监控故障")
    expect(message.body).not.toContain("心跳超时")
  })

  it("故障次数、名单、心跳与暂存概况按需出现", () => {
    const message = buildDailyReportMessage(
      SGT,
      REPORT_DAY,
      stats({
        monitorDown: 3,
        monitorUp: 2,
        failedMonitorNames: ["甲", "乙"],
        heartbeatTimeouts: 4,
        heldMessages: 6,
      }),
      NOW,
    )!
    expect(message.body).toContain("监控故障 3 次、恢复 2 次")
    expect(message.body).toContain("故障名单：甲、乙")
    expect(message.body).toContain("心跳超时 4 次")
    expect(message.body).toContain("静默暂存待补发 6 条")
    expect(message.body).not.toContain("昨日推送")
  })

  it("故障名单超上限截断并注明总数", () => {
    const names = Array.from({ length: DAILY_REPORT_FAILED_NAME_LIMIT + 3 }, (_, i) => `监控 ${i + 1}`)
    const message = buildDailyReportMessage(
      SGT,
      REPORT_DAY,
      stats({ monitorDown: names.length, failedMonitorNames: names }),
      NOW,
    )!
    expect(message.body).toContain(`故障名单：${names.slice(0, DAILY_REPORT_FAILED_NAME_LIMIT).join("、")} 等 ${names.length} 个`)
  })

  it("只有恢复没有故障时不显示名单与故障零值", () => {
    const message = buildDailyReportMessage(
      SGT,
      REPORT_DAY,
      stats({ monitorUp: 1 }),
      NOW,
    )!
    expect(message.body).toContain("恢复 1 次")
    expect(message.body).not.toContain("故障名单")
  })
})

describe("日报配置与投递", () => {
  it("未配置时为默认关、09:00、无通道", async () => {
    const config = await getDailyReportConfig(fakeDb())
    expect(config).toEqual({ enabled: false, time: "09:00", channelIds: [] })
  })

  it("开关关时不投递、不读通道", async () => {
    const result = await runDailyReportTask(fakeDb(), new Date("2026-12-12T01:00:00.000Z"))
    expect(result).toEqual({ sent: false, reason: "disabled" })
  })
})

describe("追踪投递模式（摘要移除后）", () => {
  it("推送开关开即即时推，关为静音", () => {
    expect(followingDeliveryMode({ notify: true })).toBe("immediate")
    expect(followingDeliveryMode({ notify: false })).toBe("mute")
  })
})

describe("暂存合并补发", () => {
  it("逐条列出事件与标题，注明暂存条数", () => {
    const rows = [
      {
        eventType: "monitor_down",
        payload: JSON.stringify({ title: "【监控故障】站点", url: "https://example.com" }),
        source: JSON.stringify({ type: "monitor", label: "站点", userId: "u1" }),
      },
      {
        eventType: "following_update",
        payload: JSON.stringify({ text: "新版本 v1\n详情" }),
        source: null,
      },
    ]
    const message = composeHoldMessage(rows, new Date("2026-12-12T01:00:00.000Z"))!
    expect(message.title).toBe("【补发】静默期间 2 条暂存消息")
    expect(message.body).toContain("· 【监控故障】站点")
    expect(message.body).toContain("https://example.com")
    expect(message.body).toContain("· 【追踪更新】新版本 v1")
    expect(message.count).toBe(2)
  })

  it("空队列不补发", () => {
    expect(composeHoldMessage([], new Date("2026-12-12T01:00:00.000Z"))).toBeNull()
  })
})
