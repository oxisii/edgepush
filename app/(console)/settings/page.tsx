import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { getRetentionDays } from "@/lib/push-history"
import { SettingsManager } from "./settings-manager"

export const dynamic = "force-dynamic"

export default async function SettingsPage() {
  await auth()
  const db = getDb()
  const retentionDays = await getRetentionDays(db)

  return <SettingsManager initialRetentionDays={retentionDays} />
}
