import type { McpKeyTier } from "@/lib/db/schema/mcp-keys"
import type { PushDb } from "@/lib/push"
import { getOwnerUserId } from "@/lib/owner"

export interface McpContext {
  db: PushDb
  ownerId: string
  tier: McpKeyTier
  keyName?: string
  ip?: string | null
  userAgent?: string | null
}

export async function buildMcpContext(
  db: PushDb,
  tier: McpKeyTier,
  meta?: { keyName?: string; ip?: string | null; userAgent?: string | null },
): Promise<McpContext | null> {
  const ownerId = await getOwnerUserId(db)
  if (!ownerId) return null
  return { db, ownerId, tier, keyName: meta?.keyName, ip: meta?.ip ?? null, userAgent: meta?.userAgent ?? null }
}
