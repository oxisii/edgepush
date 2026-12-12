import { describe, expect, it } from "vitest"
import {
  buildWeeklyReportMessage,
  collectWeeklyStats,
  type WeeklyStats,
} from "@/lib/weekly-report"

const NOW = new Date("2026-12-12T01:00:00.000Z")

function stats(partial: Partial<WeeklyStats>): WeeklyStats {
  return {
    pushes: [],
    followingItems: 0,
    monitorDown: 0,
    monitorUp: 0,
    heartbeatTimeouts: 0,
    ...partial,
  }
}

describe("每周报告合成", () => {
  it("数据全空不推", () => {
    expect(buildWeeklyReportMessage("Asia/Singapore", stats({}), NOW)).toBeNull()
  })

  it("按来源分成败统计", () => {
    const message = buildWeeklyReportMessage(
      "Asia/Singapore",
      stats({
        pushes: [
          { sourceType: "endpoint", total: 10, ok: 8, failed: 2 },
          { sourceType: "following", total: 5, ok: 5, failed: 0 },
        ],
      }),
      NOW,
    )!
    expect(message.title).toContain("【每周报告】")
    expect(message.body).toContain("本周推送 15 条（成功 13、失败 2）")
    expect(message.body).toContain("· 接口推送：10 条（成功 8、失败 2）")
    expect(message.body).toContain("· 追踪推送：5 条（成功 5、失败 0）")
    expect(message.body).not.toContain("追踪新条目")
    expect(message.body).not.toContain("监控故障")
    expect(message.body).not.toContain("心跳超时")
  })

  it("监控故障与恢复合并一行，零值不显示空行", () => {
    const message = buildWeeklyReportMessage(
      "Asia/Singapore",
      stats({ monitorDown: 3, monitorUp: 2, heartbeatTimeouts: 4, followingItems: 9 }),
      NOW,
    )!
    expect(message.body).toContain("监控故障 3 次、恢复 2 次")
    expect(message.body).toContain("心跳超时 4 次")
    expect(message.body).toContain("追踪新条目 9 条")
    expect(message.body).not.toContain("本周推送")
  })

  it("只有恢复没有故障时不显示故障零值", () => {
    const message = buildWeeklyReportMessage("Asia/Singapore", stats({ monitorUp: 1 }), NOW)!
    expect(message.body).toContain("恢复 1 次")
    expect(message.body).not.toContain("监控故障 0")
  })

  it("标题区间按设置时区换算，默认新加坡与原行为一致", () => {
    const at = new Date("2026-12-12T03:30:00.000Z")
    const sg = buildWeeklyReportMessage("Asia/Singapore", stats({ monitorUp: 1 }), at)!
    expect(sg.title).toBe("【每周报告】12/05 ~ 12/12")
    const us = buildWeeklyReportMessage("America/New_York", stats({ monitorUp: 1 }), at)!
    expect(us.title).toBe("【每周报告】12/04 ~ 12/11")
  })
})

function statsDbStub(data: {
  pushHistory?: any[]
  followings?: any[]
  followingItems?: any[]
  monitors?: any[]
  incidents?: any[]
}) {
  return {
    query: {
      pushHistory: { findMany: async () => data.pushHistory ?? [] },
      followings: { findMany: async () => data.followings ?? [] },
      followingItems: { findMany: async () => data.followingItems ?? [] },
      monitors: { findMany: async () => data.monitors ?? [] },
      incidents: { findMany: async () => data.incidents ?? [] },
    },
  } as any
}

describe("每周报告统计口径", () => {
  it("只统计近 7 天，心跳超时按事件类型计数", async () => {
    const cutoff = new Date(NOW.getTime() - 7 * 86_400_000).toISOString()
    const db = statsDbStub({
      pushHistory: [
        { userId: "u1", sourceType: "monitor", eventType: "heartbeat_timeout", ok: true, createdAt: new Date(NOW.getTime() - 86_400_000).toISOString() },
        { userId: "u1", sourceType: "monitor", eventType: "monitor_down", ok: true, createdAt: new Date(NOW.getTime() - 86_400_000).toISOString() },
        { userId: "u1", sourceType: "endpoint", eventType: "endpoint_push", ok: false, createdAt: cutoff },
        { userId: "u1", sourceType: "endpoint", eventType: "endpoint_push", ok: true, createdAt: "2020-01-01T00:00:00.000Z" },
      ],
      followings: [{ id: "f1" }, { id: "f2" }],
      followingItems: [
        { seenAt: new Date(NOW.getTime() - 86_400_000).toISOString() },
        { seenAt: cutoff },
        { seenAt: "2020-01-01T00:00:00.000Z" },
      ],
      monitors: [{ id: "m1" }],
      incidents: [
        { startedAt: cutoff, endedAt: new Date(NOW.getTime() - 86_400_000).toISOString() },
        { startedAt: "2020-01-01T00:00:00.000Z", endedAt: null },
      ],
    })
    const result = await collectWeeklyStats(db, "u1", NOW)
    expect(result.heartbeatTimeouts).toBe(1)
    expect(result.followingItems).toBe(2)
    expect(result.monitorDown).toBe(1)
    expect(result.monitorUp).toBe(1)
    const endpoint = result.pushes.find((p) => p.sourceType === "endpoint")!
    expect(endpoint.total).toBe(1)
    expect(endpoint.failed).toBe(1)
  })

  it("无监控无追踪时不报错，全为 0", async () => {
    const db = statsDbStub({ pushHistory: [] })
    const result = await collectWeeklyStats(db, "u1", NOW)
    expect(result).toEqual({
      pushes: [],
      followingItems: 0,
      monitorDown: 0,
      monitorUp: 0,
      heartbeatTimeouts: 0,
    })
  })
})
