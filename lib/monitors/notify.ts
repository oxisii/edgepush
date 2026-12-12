import type { Monitor } from "@/lib/db/schema/monitors"
import { pushToTarget, type PushDb } from "@/lib/push"

export function iso(date: Date) {
  return date.toISOString()
}

export async function notify(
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
    }, monitor.userId)
  } catch (error) {
    console.warn(`[monitors] notify failed for ${monitor.id}`, error)
  }
}
