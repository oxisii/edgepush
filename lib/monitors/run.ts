import { and, desc, eq, isNotNull, lte } from "drizzle-orm"
import { monitors, monitorChecks, incidents, heartbeats, type Monitor } from "@/lib/db/schema/monitors"
import { scheduledPushes } from "@/lib/db/schema/schedules"
import { runCheck, fetchCertExpiryDays, fetchDomainExpiryDays } from "./checks"
import { cronNextAfter } from "./cron"
import { pushToTarget, type PushDb } from "@/lib/push"
import { generateId } from "@/lib/utils"

const RECHECK_DELAY_MS = 60_000
const EXPIRY_CHECK_INTERVAL_MS = 24 * 60 * 60_000
const EXPIRY_WARN_DAYS = 30

function iso(date: Date) {
  return date.toISOString()
}

function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds} 秒`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分钟`
  return `${Math.floor(seconds / 86400)} 天 ${Math.floor((seconds % 86400) / 3600)} 小时`
}

async function notify(
  db: PushDb,
  monitor: Monitor,
  payload: Record<string, any>,
) {
  if (!monitor.targetType || !monitor.targetId) return
  try {
    await pushToTarget(db, monitor.targetType, monitor.targetId, payload, null, {
      type: "monitor",
      label: monitor.name,
      userId: monitor.userId,
    })
  } catch (error) {
    console.warn(`[monitors] notify failed for ${monitor.id}`, error)
  }
}

/** 记录一次检查并处理 pending/down/up 状态迁移与通知 */
async function recordCheck(
  db: PushDb,
  monitor: Monitor,
  result: { ok: boolean; latencyMs: number | null; statusCode: number | null; detail: string | null },
  kind: "check" | "recheck",
  now: Date,
) {
  await db.insert(monitorChecks).values({
    id: generateId(),
    monitorId: monitor.id,
    checkedAt: iso(now),
    kind,
    ok: result.ok,
    latencyMs: result.latencyMs,
    statusCode: result.statusCode,
    detail: result.detail,
  })

  const updates: Partial<typeof monitors.$inferInsert> = {
    lastCheckAt: iso(now),
    updatedAt: iso(now),
  }

  if (result.ok) {
    if (monitor.status === "pending") {
      // 复查确认恢复：不发通知，直接回到 up
      updates.status = "up"
      updates.pendingRecheckAt = null
      updates.lastStatusChangeAt = iso(now)
    } else if (monitor.status === "down") {
      updates.status = "up"
      updates.pendingRecheckAt = null
      updates.lastStatusChangeAt = iso(now)
      const incident = await db.query.incidents.findFirst({
        where: and(eq(incidents.monitorId, monitor.id), eq(incidents.status, "open")),
        orderBy: [desc(incidents.startedAt)],
      })
      const durationSeconds = incident
        ? Math.max(0, Math.floor((now.getTime() - new Date(incident.startedAt).getTime()) / 1000))
        : null
      if (incident) {
        await db
          .update(incidents)
          .set({
            status: "resolved",
            endedAt: iso(now),
            upNotifiedAt: iso(now),
            durationSeconds,
          })
          .where(eq(incidents.id, incident.id))
      }
      await notify(db, monitor, {
        event: "monitor.up",
        status: "up",
        monitorId: monitor.id,
        monitorName: monitor.name,
        title: `【恢复】${monitor.name}`,
        body: `${monitor.name} 已恢复正常${durationSeconds !== null ? `，故障持续 ${formatDuration(durationSeconds)}` : ""}。\n时间：${iso(now)}`,
        durationSeconds,
        time: iso(now),
      })
    } else {
      updates.status = "up"
      if (monitor.status !== "up") updates.lastStatusChangeAt = iso(now)
    }
  } else {
    if (monitor.status === "pending" || monitor.status === "down") {
      // 复查仍失败（或持续故障）：确认挂了，只推一次 down
      if (monitor.status === "pending") {
        updates.status = "down"
        updates.pendingRecheckAt = null
        updates.lastStatusChangeAt = iso(now)
        const incidentId = generateId()
        await db.insert(incidents).values({
          id: incidentId,
          monitorId: monitor.id,
          startedAt: iso(now),
          status: "open",
          summary: result.detail || "检查失败",
          downNotifiedAt: iso(now),
        })
        await notify(db, monitor, {
          event: "monitor.down",
          status: "down",
          monitorId: monitor.id,
          monitorName: monitor.name,
          title: `【故障】${monitor.name}`,
          body: `${monitor.name} 检查失败（已复查确认）。\n原因：${result.detail || "未知"}\n时间：${iso(now)}`,
          detail: result.detail,
          time: iso(now),
        })
      }
      // 已经是 down：持续故障不重复推送
    } else {
      // 首次失败：进入 pending，1 分钟后复查，不立即通知
      updates.status = "pending"
      updates.pendingRecheckAt = iso(new Date(now.getTime() + RECHECK_DELAY_MS))
      updates.lastStatusChangeAt = iso(now)
    }
  }

  await db.update(monitors).set(updates).where(eq(monitors.id, monitor.id))
}

/** 每 5 分钟一轮：跑到期的监控检查 + 证书/域名到期检查 */
export async function runMonitorSweep(db: PushDb, now = new Date()) {
  const active = await db.query.monitors.findMany({
    where: eq(monitors.isActive, true),
  })
  for (const monitor of active) {
    try {
      const due =
        !monitor.lastCheckAt ||
        now.getTime() - new Date(monitor.lastCheckAt).getTime() >=
          monitor.intervalMinutes * 60_000
      if (!due || (monitor.status === "pending" && monitor.pendingRecheckAt)) continue
      const result = await runCheck(monitor)
      await recordCheck(db, monitor, result, "check", now)
    } catch (error) {
      console.warn(`[monitors] check failed for ${monitor.id}`, error)
    }

    // 证书/域名到期：每天最多查一次
    try {
      const lastExpiryCheck = monitor.expiryCheckedAt ? new Date(monitor.expiryCheckedAt).getTime() : 0
      if (
        monitor.type === "http" &&
        now.getTime() - lastExpiryCheck >= EXPIRY_CHECK_INTERVAL_MS
      ) {
        let hostname = ""
        try {
          hostname = new URL(JSON.parse(monitor.config || "{}").url || "").hostname
        } catch {
          hostname = ""
        }
        if (hostname) {
          const certDays = await fetchCertExpiryDays(hostname)
          const domainDays = await fetchDomainExpiryDays(hostname)
          const updates: Partial<typeof monitors.$inferInsert> = {
            expiryCheckedAt: iso(now),
            updatedAt: iso(now),
          }
          if (certDays !== null) {
            updates.certExpiry = iso(new Date(now.getTime() + certDays * 86400000))
            if (certDays < EXPIRY_WARN_DAYS && !monitor.certWarnedAt) {
              updates.certWarnedAt = iso(now)
              await notify(db, monitor, {
                event: "cert.expiry",
                monitorId: monitor.id,
                monitorName: monitor.name,
                title: `【证书到期】${hostname}`,
                body: `${hostname} 的 TLS 证书将于 ${certDays} 天后到期，请及时续期。\n时间：${iso(now)}`,
                daysLeft: certDays,
                time: iso(now),
              })
            }
          }
          if (domainDays !== null) {
            updates.domainExpiry = iso(new Date(now.getTime() + domainDays * 86400000))
            if (domainDays < EXPIRY_WARN_DAYS && !monitor.domainWarnedAt) {
              updates.domainWarnedAt = iso(now)
              await notify(db, monitor, {
                event: "domain.expiry",
                monitorId: monitor.id,
                monitorName: monitor.name,
                title: `【域名到期】${hostname}`,
                body: `域名 ${hostname} 将于 ${domainDays} 天后到期，请及时续费。\n时间：${iso(now)}`,
                daysLeft: domainDays,
                time: iso(now),
              })
            }
          }
          await db.update(monitors).set(updates).where(eq(monitors.id, monitor.id))
        }
      }
    } catch (error) {
      console.warn(`[monitors] expiry check failed for ${monitor.id}`, error)
    }
  }
}

/** 每分钟一轮：复查 pending 监控 */
export async function runPendingRechecks(db: PushDb, now = new Date()) {
  const pending = await db.query.monitors.findMany({
    where: and(
      eq(monitors.isActive, true),
      eq(monitors.status, "pending"),
      isNotNull(monitors.pendingRecheckAt),
      lte(monitors.pendingRecheckAt, iso(now)),
    ),
  })
  for (const monitor of pending) {
    try {
      const result = await runCheck(monitor)
      await recordCheck(db, monitor, result, "recheck", now)
    } catch (error) {
      console.warn(`[monitors] recheck failed for ${monitor.id}`, error)
    }
  }
}

/** 每分钟一轮：心跳到点未打卡则推送一次 */
export async function runHeartbeatSweep(db: PushDb, now = new Date()) {
  const active = await db.query.heartbeats.findMany({
    where: eq(heartbeats.isActive, true),
  })
  for (const hb of active) {
    try {
      const nextDue = new Date(hb.nextDueAt)
      // 打卡成功：重算下一次到期
      if (hb.lastPingAt && new Date(hb.lastPingAt) >= nextDue) {
        const next = cronNextAfter(hb.cron, new Date(hb.lastPingAt))
        if (next) {
          await db
            .update(heartbeats)
            .set({ nextDueAt: iso(next), missedNotifiedAt: null, updatedAt: iso(now) })
            .where(eq(heartbeats.id, hb.id))
          continue
        }
      }
      if (now >= nextDue && hb.missedNotifiedAt !== iso(nextDue)) {
        if (hb.targetType && hb.targetId) {
          await pushToTarget(db, hb.targetType, hb.targetId, {
            event: "heartbeat.missed",
            heartbeatId: hb.id,
            heartbeatName: hb.name,
            title: `【心跳超时】${hb.name}`,
            body: `${hb.name} 未按计划打卡（cron: ${hb.cron}），应于 ${iso(nextDue)} 前收到心跳。\n时间：${iso(now)}`,
            dueAt: iso(nextDue),
            time: iso(now),
          }, null, {
            type: "monitor",
            label: hb.name,
            userId: hb.userId,
          })
        }
        // 下次到期推进到 now 之后，避免 next_due_at 远落后时逐分钟重复推送
        const next = cronNextAfter(hb.cron, nextDue > now ? nextDue : now)
        await db
          .update(heartbeats)
          .set({
            missedNotifiedAt: iso(nextDue),
            nextDueAt: iso(next ?? new Date(now.getTime() + 60_000)),
            updatedAt: iso(now),
          })
          .where(eq(heartbeats.id, hb.id))
      }
    } catch (error) {
      console.warn(`[heartbeats] sweep failed for ${hb.id}`, error)
    }
  }
}

/** 心跳打卡：GET /hb/:id 或 /api/heartbeat/:id */
export async function pingHeartbeat(db: PushDb, id: string, now = new Date()) {
  const hb = await db.query.heartbeats.findFirst({
    where: eq(heartbeats.id, id),
  })
  if (!hb) return false
  const next = cronNextAfter(hb.cron, now)
  await db
    .update(heartbeats)
    .set({
      lastPingAt: iso(now),
      missedNotifiedAt: null,
      nextDueAt: iso(next ?? new Date(now.getTime() + 60_000)),
      updatedAt: iso(now),
    })
    .where(eq(heartbeats.id, id))
  return true
}

/** 每分钟一轮：到点发送定时推送 */
export async function runScheduledPushes(db: PushDb, now = new Date()) {
  const due = await db.query.scheduledPushes.findMany({
    where: and(
      eq(scheduledPushes.status, "pending"),
      lte(scheduledPushes.fireAt, iso(now)),
    ),
  })
  for (const job of due) {
    try {
      await pushToTarget(db, job.targetType, job.targetId, {
        event: "scheduled",
        scheduleId: job.id,
        title: job.title,
        body: job.content,
        time: iso(now),
      }, null, {
        type: "schedule",
        label: job.title || job.id,
        userId: job.userId,
      })
      if (job.repeat === "daily") {
        const nextFire = new Date(new Date(job.fireAt).getTime() + 24 * 60 * 60_000)
        await db
          .update(scheduledPushes)
          .set({ fireAt: iso(nextFire), sentAt: iso(now) })
          .where(eq(scheduledPushes.id, job.id))
      } else {
        await db
          .update(scheduledPushes)
          .set({ status: "sent", sentAt: iso(now) })
          .where(eq(scheduledPushes.id, job.id))
      }
    } catch (error) {
      console.warn(`[schedules] push failed for ${job.id}`, error)
    }
  }
}

/** 每分钟 cron 总入口 */
export async function runMinuteSweep(db: PushDb, now = new Date()) {
  await runPendingRechecks(db, now)
  await runHeartbeatSweep(db, now)
  await runScheduledPushes(db, now)
}