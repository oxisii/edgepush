import { describe, expect, it } from "vitest"
import { getStatusPageData } from "@/lib/monitors/status"
import type { PushDb } from "@/lib/push"

const NOW = new Date("2026-12-12T12:00:00.000Z")

function collectColumnValues(node: any, out: Record<string, any> = {}): Record<string, any> {
  if (!node || typeof node !== "object") return out
  const chunks = node.queryChunks
  if (Array.isArray(chunks)) {
    const column = chunks.find((c: any) => typeof c?.name === "string" && c?.data)
    const param =
      chunks.find((c: any) => c?.constructor?.name === "Param") ??
      chunks.filter((c: any) => typeof c !== "object" && c !== undefined).slice(-1)[0]
    if (column) {
      const key = `${column.name}`
      if (!(key in out)) out[key] = param?.value ?? (typeof param === "object" ? param : param)
      return out
    }
    for (const chunk of chunks) {
      if (typeof chunk === "object") collectColumnValues(chunk, out)
    }
  }
  return out
}

function collectParams(node: any, out: unknown[] = []): unknown[] {
  if (node == null) return out
  if (Array.isArray(node)) {
    for (const item of node) collectParams(item, out)
    return out
  }
  if (typeof node === "string" || typeof node === "number" || typeof node === "boolean") {
    out.push(node)
    return out
  }
  if (typeof node !== "object") return out
  if (node.constructor?.name === "Param") {
    out.push(node.value)
    return out
  }
  if (Array.isArray(node.value)) return out
  const chunks = node.queryChunks
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) collectParams(chunk, out)
  }
  return out
}

interface MonitorRow {
  id: string
  userId: string
  name: string
  type: string
  status: string
  isActive: boolean
  isPublic: boolean
  lastCheckAt: string | null
  certExpiry: string | null
  domainExpiry: string | null
  intervalMinutes: number
  createdAt: string
}

interface IncidentRow {
  id: string
  monitorId: string
  startedAt: string
  endedAt: string | null
  status: string
  summary: string | null
  durationSeconds: number | null
}

function statusDb(monitors: MonitorRow[], incidents: IncidentRow[], checks: any[] = []) {
  return {
    query: {
      monitors: {
        findMany: async ({ where }: any) => {
          const cond = collectColumnValues(where)
          const isActive = cond.is_active !== false
          const isPublic = cond.is_public !== false
          return monitors.filter((m) => m.isActive === isActive && m.isPublic === isPublic)
        },
      },
      monitorChecks: {
        findFirst: async ({ where }: any) => {
          const params = collectParams(where)
          return checks.find((c) => c.monitorId === params[0]) ?? undefined
        },
      },
      incidents: {
        findFirst: async ({ where }: any) => {
          const params = collectParams(where)
          return (
            incidents.find(
              (i) =>
                i.monitorId === params[0] &&
                (params[1] === undefined || i.status === params[1]),
            ) ?? undefined
          )
        },
        findMany: async ({ where }: any) => {
          const params = collectParams(where)
          return incidents.filter((i) => params.includes(i.monitorId))
        },
      },
    },
    select: () => ({
      from: () => ({
        where: async () => [{ total: 5, ok: 5 }],
      }),
    }),
  } as unknown as PushDb
}

function monitor(overrides: Partial<MonitorRow> = {}): MonitorRow {
  return {
    id: "m1",
    userId: "u1",
    name: "官网",
    type: "http",
    status: "up",
    isActive: true,
    isPublic: true,
    lastCheckAt: NOW.toISOString(),
    certExpiry: null,
    domainExpiry: null,
    intervalMinutes: 5,
    createdAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("F09 状态页只公开显式选中的监控", () => {
  it("私有监控不出现在公开状态页", async () => {
    const db = statusDb(
      [
        monitor({ id: "m1", name: "公开站", isPublic: true }),
        monitor({ id: "m2", name: "内网管理后台", isPublic: false }),
      ],
      [],
    )
    const data = await getStatusPageData(db, NOW)
    expect(data.monitors.map((m) => m.id)).toEqual(["m1"])
    expect(data.monitors.map((m) => m.name)).toEqual(["公开站"])
  })

  it("私有监控的事故不出现在公开事故列表", async () => {
    const db = statusDb(
      [
        monitor({ id: "m1", name: "公开站", isPublic: true }),
        monitor({ id: "m2", name: "私有监控", isPublic: false }),
      ],
      [
        {
          id: "i1",
          monitorId: "m1",
          startedAt: NOW.toISOString(),
          endedAt: null,
          status: "resolved",
          summary: "状态码 500 不符合预期",
          durationSeconds: 120,
        },
        {
          id: "i2",
          monitorId: "m2",
          startedAt: NOW.toISOString(),
          endedAt: null,
          status: "open",
          summary: "内容缺少关键字: secret-token-abc",
          durationSeconds: null,
        },
      ],
    )
    const data = await getStatusPageData(db, NOW)
    expect(data.incidents.map((i) => i.id)).toEqual(["i1"])
  })

  it("事故摘要被脱敏为粗粒度描述，不带配置关键字与原始诊断", async () => {
    const db = statusDb(
      [monitor({ id: "m1", name: "公开站", isPublic: true })],
      [
        {
          id: "i1",
          monitorId: "m1",
          startedAt: NOW.toISOString(),
          endedAt: null,
          status: "resolved",
          summary: "内容缺少关键字: api-key-12345",
          durationSeconds: 60,
        },
        {
          id: "i2",
          monitorId: "m1",
          startedAt: new Date(NOW.getTime() - 3600_000).toISOString(),
          endedAt: null,
          status: "resolved",
          summary: "DNS A 记录不含 10.0.0.1，实际: 10.0.0.1 | 10.0.0.2",
          durationSeconds: 30,
        },
      ],
    )
    const data = await getStatusPageData(db, NOW)
    const summaries = data.incidents.map((i) => i.summary)
    expect(summaries).toContain("内容校验未通过")
    expect(summaries).toContain("DNS 记录异常")
    const json = JSON.stringify(data)
    expect(json).not.toContain("api-key-12345")
    expect(json).not.toContain("10.0.0.1")
  })

  it("公开 DTO 不包含原始诊断 detail", async () => {
    const db = statusDb(
      [monitor({ id: "m1", name: "公开站", isPublic: true })],
      [],
      [{ monitorId: "m1", latencyMs: 42, detail: "状态码 503 不符合预期", checkedAt: NOW.toISOString() }],
    )
    const data = await getStatusPageData(db, NOW)
    expect(data.monitors[0].lastLatencyMs).toBe(42)
    expect(JSON.stringify(data.monitors)).not.toContain("lastDetail")
    expect(JSON.stringify(data.monitors)).not.toContain("503")
  })

  it("进行中事故的摘要同样脱敏", async () => {
    const db = statusDb(
      [monitor({ id: "m1", name: "公开站", status: "down", isPublic: true })],
      [
        {
          id: "i1",
          monitorId: "m1",
          startedAt: NOW.toISOString(),
          endedAt: null,
          status: "open",
          summary: "连接超时（https://internal.example.com 超时 10 秒）",
          durationSeconds: null,
        },
      ],
    )
    const data = await getStatusPageData(db, NOW)
    expect(data.monitors[0].openIncident?.summary).toBe("连接超时")
    expect(data.overall).toBe("degraded")
  })
})
