import { and, desc, eq, gte, sql } from "drizzle-orm"
import { monitors, monitorChecks, incidents } from "@/lib/db/schema/monitors"
import type { PushDb } from "@/lib/push"

function iso(date: Date) {
  return date.toISOString()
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
    where: eq(monitors.isActive, true),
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
        lastDetail: latest?.detail ?? null,
        certExpiry: m.certExpiry,
        domainExpiry: m.domainExpiry,
        uptime24h: u24.percent,
        uptime30d: u30.percent,
        checks24h: u24.total,
        openIncident: openIncident
          ? { id: openIncident.id, startedAt: openIncident.startedAt, summary: openIncident.summary }
          : null,
      }
    }),
  )

  const since30d = new Date(now.getTime() - 30 * 24 * 3600_000)
  const recentIncidents = await db.query.incidents.findMany({
    where: gte(incidents.startedAt, iso(since30d)),
    orderBy: [desc(incidents.startedAt)],
    limit: 50,
    with: undefined,
  })
  const monitorNameById = new Map(active.map((m) => [m.id, m.name]))
  const incidentList = recentIncidents.map((inc) => ({
    id: inc.id,
    monitorId: inc.monitorId,
    monitorName: monitorNameById.get(inc.monitorId) ?? inc.monitorId,
    startedAt: inc.startedAt,
    endedAt: inc.endedAt,
    status: inc.status,
    summary: inc.summary,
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
