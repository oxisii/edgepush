import type { McpKeyTier } from "@/lib/db/schema/mcp-keys"
import { users } from "@/lib/db/schema/auth"
import type { PushDb } from "@/lib/push"

export interface McpContext {
  db: PushDb
  ownerId: string
  tier: McpKeyTier
  keyName?: string
  ip?: string | null
  userAgent?: string | null
}

async function resolveOwnerId(db: PushDb): Promise<string | null> {
  const row = await db.select({ id: users.id }).from(users).limit(1)
  return row[0]?.id ?? null
}

export async function buildMcpContext(
  db: PushDb,
  tier: McpKeyTier,
  meta?: { keyName?: string; ip?: string | null; userAgent?: string | null },
): Promise<McpContext | null> {
  const ownerId = await resolveOwnerId(db)
  if (!ownerId) return null
  return { db, ownerId, tier, keyName: meta?.keyName, ip: meta?.ip ?? null, userAgent: meta?.userAgent ?? null }
}
