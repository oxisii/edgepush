import { beforeEach, describe, expect, it, vi } from "vitest"
import { incidents, monitorChecks, monitors, type Monitor } from "@/lib/db/schema/monitors"
import { pushToTarget } from "@/lib/push"
import { recordCheck } from "@/lib/monitors/run"

vi.mock("@/lib/push", () => ({
  pushToTarget: vi.fn(async () => ({ ok: true, status: 200, message: "ok" })),
}))

const NOW = new Date("2025-01-01T00:00:00.000Z")
const RECHECK_AT = new Date(NOW.getTime() + 60_000).toISOString()

type MonitorStatus = Monitor["status"]

function makeMonitor(overrides: Partial<Monitor> = {}): Monitor {
  return {
    id: "m1",
    userId: "u1",
    name: "站点",
    type: "http",
    config: "{}",
    intervalMinutes: 5,
    targetType: "endpoint",
    targetId: "e1",
    status: "up",
    pendingRecheckAt: null,
    lastCheckAt: null,
    lastStatusChangeAt: null,
    certExpiry: null,
    domainExpiry: null,
    expiryCheckedAt: null,
    certWarnedAt: null,
    domainWarnedAt: null,
    isActive: true,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  } as Monitor
}

const okResult = { ok: true, latencyMs: 12, statusCode: 200, detail: null }
const failResult = { ok: false, latencyMs: null, statusCode: null, detail: "连接超时" }

function makeDb(openIncident: any = undefined) {
  const calls = {
    insertedChecks: [] as any[],
    insertedIncidents: [] as any[],
    incidentUpdates: [] as any[],
    monitorUpdates: [] as any[],
  }
  const db = {
    insert: (table: any) => ({
      values: async (values: any) => {
        if (table === monitorChecks) calls.insertedChecks.push(values)
        if (table === incidents) calls.insertedIncidents.push(values)
      },
    }),
    update: (table: any) => ({
      set: (values: any) => ({
        where: async () => {
          if (table === incidents) calls.incidentUpdates.push(values)
          if (table === monitors) calls.monitorUpdates.push(values)
        },
      }),
    }),
    query: {
      incidents: {
        findFirst: async () => openIncident,
      },
    },
  } as any
  return { db, calls }
}

beforeEach(() => {
  vi.mocked(pushToTarget).mockClear()
})

describe("recordCheck 状态转移表", () => {
  it.each(["pending", "down", "up", "unknown"] as MonitorStatus[])(
    "任何状态都先落一条检查记录（kind 原样）",
    async (status) => {
      const { db, calls } = makeDb()
      await recordCheck(db, makeMonitor({ status }), failResult, "recheck", NOW)
      expect(calls.insertedChecks).toHaveLength(1)
      expect(calls.insertedChecks[0]).toMatchObject({
        monitorId: "m1",
        kind: "recheck",
        ok: false,
        detail: "连接超时",
        checkedAt: NOW.toISOString(),
      })
    },
  )

  it("pending + ok → up，清空复查，不发通知不开关 incident", async () => {
    const { db, calls } = makeDb()
    await recordCheck(db, makeMonitor({ status: "pending", pendingRecheckAt: RECHECK_AT }), okResult, "recheck", NOW)
    expect(calls.monitorUpdates).toEqual([
      {
        lastCheckAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
        status: "up",
        pendingRecheckAt: null,
        lastStatusChangeAt: NOW.toISOString(),
      },
    ])
    expect(pushToTarget).not.toHaveBeenCalled()
    expect(calls.insertedIncidents).toHaveLength(0)
    expect(calls.incidentUpdates).toHaveLength(0)
  })

  it("down + ok → up，关闭 open incident 并推送恢复通知（含持续时长）", async () => {
    const openIncident = {
      id: "i1",
      monitorId: "m1",
      startedAt: new Date(NOW.getTime() - 120_000).toISOString(),
      status: "open",
    }
    const { db, calls } = makeDb(openIncident)
    await recordCheck(db, makeMonitor({ status: "down" }), okResult, "check", NOW)
    expect(calls.incidentUpdates).toEqual([
      {
        status: "resolved",
        endedAt: NOW.toISOString(),
        upNotifiedAt: NOW.toISOString(),
        durationSeconds: 120,
      },
    ])
    expect(calls.monitorUpdates[0]).toMatchObject({
      status: "up",
      pendingRecheckAt: null,
      lastStatusChangeAt: NOW.toISOString(),
    })
    expect(pushToTarget).toHaveBeenCalledTimes(1)
    const [dbArg, targetType, targetId, payload, historyArg, meta] = vi.mocked(pushToTarget).mock.calls[0]
    expect(dbArg).toBe(db)
    expect(targetType).toBe("endpoint")
    expect(targetId).toBe("e1")
    expect(historyArg).toBeNull()
    expect(meta).toEqual({ type: "monitor", label: "站点", userId: "u1" })
    expect(payload).toMatchObject({
      event: "monitor.up",
      status: "up",
      monitorId: "m1",
      monitorName: "站点",
      title: "【恢复】站点",
      durationSeconds: 120,
      time: NOW.toISOString(),
    })
    expect(payload.body).toBe(
      `站点 已恢复正常，故障持续 2 分钟。\n时间：${NOW.toISOString()}`,
    )
  })

  it("down + ok 但找不到 open incident → 仍推恢复通知，durationSeconds 为 null", async () => {
    const { db, calls } = makeDb(undefined)
    await recordCheck(db, makeMonitor({ status: "down" }), okResult, "check", NOW)
    expect(calls.incidentUpdates).toHaveLength(0)
    expect(pushToTarget).toHaveBeenCalledTimes(1)
    const payload = vi.mocked(pushToTarget).mock.calls[0][3]
    expect(payload.durationSeconds).toBeNull()
    expect(payload.body).toBe(`站点 已恢复正常。\n时间：${NOW.toISOString()}`)
  })

  it("up + ok → 不变：只更新 lastCheckAt/updatedAt，不发通知", async () => {
    const { db, calls } = makeDb()
    await recordCheck(db, makeMonitor({ status: "up" }), okResult, "check", NOW)
    expect(calls.monitorUpdates).toEqual([
      {
        lastCheckAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
        status: "up",
      },
    ])
    expect(pushToTarget).not.toHaveBeenCalled()
  })

  it("unknown + ok → up 并记录 lastStatusChangeAt", async () => {
    const { db, calls } = makeDb()
    await recordCheck(db, makeMonitor({ status: "unknown" }), okResult, "check", NOW)
    expect(calls.monitorUpdates[0]).toEqual({
      lastCheckAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      status: "up",
      lastStatusChangeAt: NOW.toISOString(),
    })
  })

  it("pending + fail → down，开 incident 并推一次故障通知", async () => {
    const { db, calls } = makeDb()
    await recordCheck(db, makeMonitor({ status: "pending", pendingRecheckAt: RECHECK_AT }), failResult, "recheck", NOW)
    expect(calls.insertedIncidents).toEqual([
      {
        id: expect.any(String),
        monitorId: "m1",
        startedAt: NOW.toISOString(),
        status: "open",
        summary: "连接超时",
        downNotifiedAt: NOW.toISOString(),
      },
    ])
    expect(calls.incidentUpdates).toHaveLength(0)
    expect(calls.monitorUpdates[0]).toMatchObject({
      status: "down",
      pendingRecheckAt: null,
      lastStatusChangeAt: NOW.toISOString(),
    })
    expect(pushToTarget).toHaveBeenCalledTimes(1)
    const payload = vi.mocked(pushToTarget).mock.calls[0][3]
    expect(payload).toMatchObject({
      event: "monitor.down",
      status: "down",
      monitorId: "m1",
      monitorName: "站点",
      title: "【故障】站点",
      detail: "连接超时",
      time: NOW.toISOString(),
    })
    expect(payload.body).toBe(
      `站点 检查失败（已复查确认）。\n原因：连接超时\n时间：${NOW.toISOString()}`,
    )
  })

  it("pending + fail 且 detail 为空 → incident summary 用「检查失败」，通知原因用「未知」", async () => {
    const { db, calls } = makeDb()
    await recordCheck(
      db,
      makeMonitor({ status: "pending", pendingRecheckAt: RECHECK_AT }),
      { ok: false, latencyMs: null, statusCode: null, detail: null },
      "recheck",
      NOW,
    )
    expect(calls.insertedIncidents[0].summary).toBe("检查失败")
    const payload = vi.mocked(pushToTarget).mock.calls[0][3]
    expect(payload.body).toBe(
      `站点 检查失败（已复查确认）。\n原因：未知\n时间：${NOW.toISOString()}`,
    )
  })

  it("down + fail → 不变：不重复开 incident、不重复推送", async () => {
    const { db, calls } = makeDb()
    await recordCheck(db, makeMonitor({ status: "down" }), failResult, "recheck", NOW)
    expect(calls.monitorUpdates[0]).toMatchObject({
      lastCheckAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    })
    expect(calls.monitorUpdates[0].lastStatusChangeAt).toBeUndefined()
    expect(calls.monitorUpdates[0].pendingRecheckAt).toBeUndefined()
    expect(calls.insertedIncidents).toHaveLength(0)
    expect(pushToTarget).not.toHaveBeenCalled()
  })

  it.each(["up", "unknown"] as MonitorStatus[])(
    "%s + fail → pending，延迟 60 秒复查，不通知不开 incident",
    async (status) => {
      const { db, calls } = makeDb()
      await recordCheck(db, makeMonitor({ status }), failResult, "check", NOW)
      expect(calls.monitorUpdates).toEqual([
        {
          lastCheckAt: NOW.toISOString(),
          updatedAt: NOW.toISOString(),
          status: "pending",
          pendingRecheckAt: RECHECK_AT,
          lastStatusChangeAt: NOW.toISOString(),
        },
      ])
      expect(pushToTarget).not.toHaveBeenCalled()
      expect(calls.insertedIncidents).toHaveLength(0)
    },
  )

  it("target 缺失时通知直接跳过，状态转移照常", async () => {
    const { db, calls } = makeDb()
    await recordCheck(
      db,
      makeMonitor({ status: "pending", targetType: null, targetId: null }),
      failResult,
      "recheck",
      NOW,
    )
    expect(calls.insertedIncidents).toHaveLength(1)
    expect(calls.monitorUpdates[0].status).toBe("down")
    expect(pushToTarget).not.toHaveBeenCalled()
  })
})
