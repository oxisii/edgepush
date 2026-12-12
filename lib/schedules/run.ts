import { and, eq, lte, or, sql } from "drizzle-orm"
import { scheduledPushes } from "@/lib/db/schema/schedules"
import { pushToTarget, type PushDb, type PushResult } from "@/lib/push"
import { addLocalDaysUtc, getTimezone } from "@/lib/timezone"

export const MAX_SCHEDULE_ATTEMPTS = 3
const CLAIM_LEASE_MS = 10 * 60_000
const MAX_CLAIM_PER_RUN = 50
const RETRY_BASE_MS = 5 * 60_000
const RETRY_MAX_MS = 60 * 60_000
const RETRY_JITTER_MS = 30_000

function iso(date: Date) {
  return date.toISOString()
}

function backoffDelayMs(attempts: number, now: number): number {
  const base = Math.min(RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1), RETRY_MAX_MS)
  return base + Math.floor(Math.random() * RETRY_JITTER_MS)
}

/** 单条 UPDATE ... RETURNING 原子认领：pending 到期或 sending 超过租约的任务归本轮执行 */
export async function claimDueScheduledPushes(db: PushDb, now = new Date()) {
  const claimed = await db
    .update(scheduledPushes)
    .set({
      status: "sending",
      attempts: sql`${scheduledPushes.attempts} + 1`,
      updatedAt: iso(now),
    })
    .where(
      and(
        lte(scheduledPushes.fireAt, iso(now)),
        or(
          eq(scheduledPushes.status, "pending"),
          and(
            eq(scheduledPushes.status, "sending"),
            lte(scheduledPushes.updatedAt, iso(new Date(now.getTime() - CLAIM_LEASE_MS))),
          ),
        ),
      ),
    )
    .returning()
  return claimed.slice(0, MAX_CLAIM_PER_RUN)
}

async function processClaimedJob(
  db: PushDb,
  job: typeof scheduledPushes.$inferSelect,
  timezone: string,
  now: Date,
) {
  if (job.attempts > MAX_SCHEDULE_ATTEMPTS) {
    await db
      .update(scheduledPushes)
      .set({ status: "failed", updatedAt: iso(now) })
      .where(eq(scheduledPushes.id, job.id))
    return
  }

  let result: PushResult
  try {
    result = await pushToTarget(
      db,
      job.targetType,
      job.targetId,
      {
        event: "scheduled",
        scheduleId: job.id,
        title: job.title,
        body: job.content,
        time: iso(now),
      },
      null,
      {
        type: "schedule",
        label: job.title || job.id,
        userId: job.userId,
      },
      job.userId,
    )
  } catch (error) {
    console.warn(`[schedules] push failed for ${job.id}`, error)
    result = { ok: false, status: 500, message: "推送失败" }
  }

  if (result.ok) {
    if (job.repeat === "daily") {
      const nextFire = addLocalDaysUtc(timezone, new Date(job.fireAt), 1) ?? new Date(new Date(job.fireAt).getTime() + 24 * 60 * 60_000)
      await db
        .update(scheduledPushes)
        .set({
          status: "pending",
          fireAt: iso(nextFire),
          sentAt: iso(now),
          attempts: 0,
          updatedAt: iso(now),
        })
        .where(eq(scheduledPushes.id, job.id))
    } else {
      await db
        .update(scheduledPushes)
        .set({ status: "sent", sentAt: iso(now), updatedAt: iso(now) })
        .where(eq(scheduledPushes.id, job.id))
    }
    return
  }

  if (job.attempts >= MAX_SCHEDULE_ATTEMPTS) {
    console.warn(`[schedules] give up after ${job.attempts} attempts for ${job.id}: ${result.message}`)
    await db
      .update(scheduledPushes)
      .set({ status: "failed", updatedAt: iso(now) })
      .where(eq(scheduledPushes.id, job.id))
    return
  }

  await db
    .update(scheduledPushes)
    .set({
      status: "pending",
      fireAt: iso(new Date(now.getTime() + backoffDelayMs(job.attempts, now.getTime()))),
      updatedAt: iso(now),
    })
    .where(eq(scheduledPushes.id, job.id))
}

/** 每分钟一轮：原子认领到期任务后发送，失败按尝试上限退避，超限标失败 */
export async function runScheduledPushes(db: PushDb, now = new Date()) {
  const timezone = await getTimezone(db)
  const claimed = await claimDueScheduledPushes(db, now)
  const batch = claimed.slice(0, MAX_CLAIM_PER_RUN)
  const overflow = claimed.slice(MAX_CLAIM_PER_RUN)
  for (const job of overflow) {
    await db
      .update(scheduledPushes)
      .set({ attempts: sql`max(${scheduledPushes.attempts} - 1, 0)`, updatedAt: iso(now) })
      .where(and(eq(scheduledPushes.id, job.id), eq(scheduledPushes.status, "sending")))
      .catch(() => undefined)
  }
  for (const job of batch) {
    try {
      await processClaimedJob(db, job, timezone, now)
    } catch (error) {
      console.warn(`[schedules] process failed for ${job.id}`, error)
    }
  }
}
