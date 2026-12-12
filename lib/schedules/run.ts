import { and, eq, lte } from "drizzle-orm"
import { scheduledPushes } from "@/lib/db/schema/schedules"
import { pushToTarget, type PushDb } from "@/lib/push"
import { addLocalDaysUtc, getTimezone } from "@/lib/timezone"

function iso(date: Date) {
  return date.toISOString()
}

/** 每分钟一轮：到点发送定时推送 */
export async function runScheduledPushes(db: PushDb, now = new Date()) {
  const timezone = await getTimezone(db)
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
        const nextFire = addLocalDaysUtc(timezone, new Date(job.fireAt), 1) ?? new Date(new Date(job.fireAt).getTime() + 24 * 60 * 60_000)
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
