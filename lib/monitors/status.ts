import { and, desc, eq, gte, inArray, sql } from "drizzle-orm"
import { monitors, monitorChecks, incidents } from "@/lib/db/schema/monitors"
import type { PushDb } from "@/lib/push"

function iso(date: Date) {
  return date.toISOString()
}

function publicIncidentSummary(detail: string | null): string | null {
  if (!detail) return null
  if (detail.startsWith("状态码")) return "状态码异常"
  if (detail.includes("关键字")) return "内容校验未通过"
  if (detail.startsWith("DNS")) return "DNS 记录异常"
  if (detail.includes("超时")) return "连接超时"
  if (detail.includes("第 ") && detail.includes("步")) return "探测步骤失败"
  if (detail.startsWith("config")) return "配置错误"
  return "检查失败"
}

async function uptime(db: PushDb, monitorId: string, since: Date) {
  const rows = await db
    .select({
      total: sql<number>`count(*)`,
      ok: sql<number>`sum(case when ${monitorChecks.ok} then 1 else 0 end)`,
    })
    .from(monitorChecks)
    .where(and(eq(monitorChecks.monitorId, monitorId), gte(monitorChecks.checkedAt, iso(since))))
  const total = Number(rows[0]?.total ?? 0)
  const ok = Number(rows[0]?.ok ?? 0)
  return { total, ok, percent: total === 0 ? null : Math.round((ok / total) * 10000) / 100 }
}

export async function getStatusPageData(db: PushDb, now = new Date()) {
  const active = await db.query.monitors.findMany({
    where: and(eq(monitors.isActive, true), eq(monitors.isPublic, true)),
    orderBy: [desc(monitors.createdAt)],
  })

  const list = await Promise.all(
    active.map(async (m) => {
      const latest = await db.query.monitorChecks.findFirst({
        where: eq(monitorChecks.monitorId, m.id),
        orderBy: [desc(monitorChecks.checkedAt)],
      })
      const openIncident = await db.query.incidents.findFirst({
        where: and(eq(incidents.monitorId, m.id), eq(incidents.status, "open")),
      })
      const [u24, u30] = await Promise.all([
        uptime(db, m.id, new Date(now.getTime() - 24 * 3600_000)),
        uptime(db, m.id, new Date(now.getTime() - 30 * 24 * 3600_000)),
      ])
      return {
        id: m.id,
        name: m.name,
        type: m.type,
        status: m.status,
        lastCheckAt: m.lastCheckAt,
        lastLatencyMs: latest?.latencyMs ?? null,
        certExpiry: m.certExpiry,
        domainExpiry: m.domainExpiry,
        uptime24h: u24.percent,
        uptime30d: u30.percent,
        checks24h: u24.total,
        openIncident: openIncident
          ? {
              id: openIncident.id,
              startedAt: openIncident.startedAt,
              summary: publicIncidentSummary(openIncident.summary),
            }
          : null,
      }
    }),
  )

  const since30d = new Date(now.getTime() - 30 * 24 * 3600_000)
  const publicIds = active.map((m) => m.id)
  const recentIncidents = publicIds.length
    ? await db.query.incidents.findMany({
        where: and(gte(incidents.startedAt, iso(since30d)), inArray(incidents.monitorId, publicIds)),
        orderBy: [desc(incidents.startedAt)],
        limit: 50,
        with: undefined,
      })
    : []
  const monitorNameById = new Map(active.map((m) => [m.id, m.name]))
  const incidentList = recentIncidents.map((inc) => ({
    id: inc.id,
    monitorId: inc.monitorId,
    monitorName: monitorNameById.get(inc.monitorId) ?? inc.monitorId,
    startedAt: inc.startedAt,
    endedAt: inc.endedAt,
    status: inc.status,
    summary: publicIncidentSummary(inc.summary),
    durationSeconds: inc.durationSeconds,
  }))

  const allUp = list.length > 0 && list.every((m) => m.status === "up")
  const anyDown = list.some((m) => m.status === "down" || m.status === "pending")

  return {
    generatedAt: iso(now),
    overall: anyDown ? "degraded" : allUp ? "operational" : "unknown",
    monitors: list,
    incidents: incidentList,
  }
}
