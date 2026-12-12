import { eq } from "drizzle-orm"
import { users } from "@/lib/db/schema"
import { appSettings } from "@/lib/db/schema/push-history"
import type { PushDb } from "@/lib/push"

export const OWNER_USER_ID_KEY = "owner_user_id"

export async function getOwnerUserId(db: PushDb): Promise<string | null> {
  const row = await db.query.appSettings.findFirst({
    where: eq(appSettings.key, OWNER_USER_ID_KEY),
  })
  if (row?.value) return row.value
  const firstUser = await db.query.users.findFirst()
  if (!firstUser) return null
  const now = new Date().toISOString()
  await db
    .insert(appSettings)
    .values({ key: OWNER_USER_ID_KEY, value: firstUser.id, updatedAt: now })
    .onConflictDoNothing()
  return firstUser.id
}

export async function isOwnerUser(db: PushDb, userId: string): Promise<boolean> {
  return (await getOwnerUserId(db)) === userId
}
