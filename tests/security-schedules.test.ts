import { beforeEach, describe, expect, it, vi } from "vitest"
import { scheduledPushes } from "@/lib/db/schema/schedules"
import {
  MAX_SCHEDULE_ATTEMPTS,
  runScheduledPushes,
  claimDueScheduledPushes,
} from "@/lib/schedules/run"
import type { PushDb } from "@/lib/push"

vi.mock("@/lib/push", () => ({
  pushToTarget: vi.fn(async () => ({ ok: true, status: 200, message: "推送成功" })),
}))

const { pushToTarget } = await import("@/lib/push") as any

const T0 = new Date("2026-12-12T12:00:00.000Z")

interface JobRow {
  id: string
  userId: string
  targetType: "endpoint"
  targetId: string
  title: string
  content: string
  fireAt: string
  repeat: "none" | "daily"
  status: string
  sentAt: string | null
  attempts: number
  createdAt: string
  updatedAt: string | null
}

function job(overrides: Partial<JobRow> = {}): JobRow {
  return {
    id: "j1",
    userId: "u1",
    targetType: "endpoint",
    targetId: "ep1",
    title: "提醒",
    content: "喝水",
    fireAt: new Date(T0.getTime() - 60_000).toISOString(),
    repeat: "none",
    status: "pending",
    sentAt: null,
    attempts: 0,
    createdAt: T0.toISOString(),
    updatedAt: null,
    ...overrides,
  }
}

function collectParams(node: any, out: unknown[] = []): unknown[] {
  if (node == null) return out
  if (typeof node !== "object") return out
  if (node.constructor?.name === "Param") {
    out.push(node.value)
    return out
  }
  const chunks = node.queryChunks
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) collectParams(chunk, out)
  }
  return out
}

function scheduleDb(rows: JobRow[]) {
  const db = {
    query: {
      appSettings: { findFirst: async () => undefined },
    },
    update: (table: any) => ({
      set: (values: any) => ({
        where: (condition: any) => {
          const params = collectParams(condition)
          if (table === scheduledPushes && params.length >= 4 && params[1] === "pending") {
            const nowIso = String(params[0])
            const leaseCutoff = String(params[3])
            const claimed = rows
              .filter(
                (row) =>
                  row.fireAt <= nowIso &&
                  (row.status === "pending" ||
                    (row.status === "sending" && (row.updatedAt ?? "") <= leaseCutoff)),
              )
              .map((row) => {
                row.status = "sending"
                row.attempts += 1
                row.updatedAt = nowIso
                return { ...row }
              })
            return {
              returning: async () => claimed,
              then: async (resolve: any) => resolve(claimed),
            }
          }
          const apply = () => {
            const id = params[params.length - 1]
            const row = rows.find((r) => r.id === id)
            if (row) Object.assign(row, values)
            return row
          }
          return {
            returning: async () => [apply()].filter(Boolean),
            then: async (resolve: any) => resolve(apply()),
            catch: async () => undefined,
          }
        },
      }),
    }),
  } as unknown as PushDb
  return { db, rows }
}

beforeEach(() => {
  pushToTarget.mockClear()
  pushToTarget.mockImplementation(async () => ({ ok: true, status: 200, message: "推送成功" }))
})

describe("F15 定时推送原子认领", () => {
  it("到期 pending 任务被认领并推送一次后置 sent", async () => {
    const { db, rows } = scheduleDb([job()])
    await runScheduledPushes(db, T0)
    expect(pushToTarget).toHaveBeenCalledTimes(1)
    expect(rows[0].status).toBe("sent")
    expect(rows[0].sentAt).toBe(T0.toISOString())
    expect(rows[0].attempts).toBe(1)
  })

  it("同一时刻的第二轮运行不会重复发送", async () => {
    const { db, rows } = scheduleDb([job()])
    await runScheduledPushes(db, T0)
    await runScheduledPushes(db, T0)
    expect(pushToTarget).toHaveBeenCalledTimes(1)
    expect(rows[0].status).toBe("sent")
  })

  it("sending 中的任务在租约内不被重复认领", async () => {
    const { db, rows } = scheduleDb([job({ status: "sending", attempts: 1, updatedAt: T0.toISOString() })])
    const claimed = await claimDueScheduledPushes(db, new Date(T0.getTime() + 60_000))
    expect(claimed).toHaveLength(0)
    expect(pushToTarget).not.toHaveBeenCalled()
    expect(rows[0].attempts).toBe(1)
  })

  it("推送失败返回对象时退避重试，不再标 sent", async () => {
    pushToTarget.mockImplementation(async () => ({ ok: false, status: 500, message: "下游失败" }))
    const { db, rows } = scheduleDb([job()])
    await runScheduledPushes(db, T0)
    expect(rows[0].status).toBe("pending")
    expect(rows[0].attempts).toBe(1)
    expect(new Date(rows[0].fireAt).getTime()).toBeGreaterThan(T0.getTime())
  })

  it("达到尝试上限后标 failed 停损", async () => {
    pushToTarget.mockImplementation(async () => ({ ok: false, status: 500, message: "下游失败" }))
    const { db, rows } = scheduleDb([job({ attempts: MAX_SCHEDULE_ATTEMPTS - 1 })])
    await runScheduledPushes(db, T0)
    expect(rows[0].status).toBe("failed")
    expect(pushToTarget).toHaveBeenCalledTimes(1)
  })

  it("抛异常时同样退避重试", async () => {
    pushToTarget.mockImplementation(async () => {
      throw new Error("boom")
    })
    const { db, rows } = scheduleDb([job()])
    await runScheduledPushes(db, T0)
    expect(rows[0].status).toBe("pending")
    expect(rows[0].attempts).toBe(1)
    expect(new Date(rows[0].fireAt).getTime()).toBeGreaterThan(T0.getTime())
  })

  it("每日重复任务成功后回到 pending 并推进 fireAt、清零 attempts", async () => {
    const { db, rows } = scheduleDb([job({ repeat: "daily" })])
    await runScheduledPushes(db, T0)
    expect(rows[0].status).toBe("pending")
    expect(rows[0].attempts).toBe(0)
    expect(new Date(rows[0].fireAt).getTime()).toBeGreaterThan(T0.getTime())
  })

  it("多任务一次认领全部转为 sending", async () => {
    const { db, rows } = scheduleDb([job({ id: "j1" }), job({ id: "j2" })])
    const claimed = await claimDueScheduledPushes(db, T0)
    expect(claimed).toHaveLength(2)
    expect(rows.map((r) => r.status)).toEqual(["sending", "sending"])
    expect(rows.map((r) => r.attempts)).toEqual([1, 1])
  })
})
