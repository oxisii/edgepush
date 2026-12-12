import { and, eq } from "drizzle-orm"
import { endpoints } from "@/lib/db/schema/endpoints"
import type { PushDb } from "@/lib/push"

export async function targetOwnedByUser(
  db: PushDb,
  userId: string,
  targetId: string | null | undefined,
): Promise<boolean> {
  if (!targetId) return true
  const endpoint = await db.query.endpoints.findFirst({
    where: and(eq(endpoints.id, targetId), eq(endpoints.userId, userId)),
  })
  return Boolean(endpoint)
}
