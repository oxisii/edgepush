import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { getRetentionDays } from "@/lib/push-history"
import { getTaskIntervals, getTickIntervalMinutes } from "@/lib/task-schedule"
import { SettingsManager } from "./settings-manager"

export const dynamic = "force-dynamic"

export default async function SettingsPage() {
  await auth()
  const db = getDb()
  const retentionDays = await getRetentionDays(db)
  const tickIntervalMinutes = getTickIntervalMinutes()
  const taskIntervals = await getTaskIntervals(db, tickIntervalMinutes)

  return (
    <SettingsManager
      initialRetentionDays={retentionDays}
      initialTaskIntervals={taskIntervals}
      tickIntervalMinutes={tickIntervalMinutes}
    />
  )
}
