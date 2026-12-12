import { eq } from "drizzle-orm"
import { customAlphabet } from "nanoid"
import { channelKeyBindings } from "@/lib/db/schema/channel-key-bindings"
import { mcpKeys, type McpKey, type McpKeyTier } from "@/lib/db/schema/mcp-keys"
import type { PushDb } from "@/lib/push"
import { generateId } from "@/lib/utils"

const keyAlphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
const genKeyBody = customAlphabet(keyAlphabet, 40)

export function generateMcpKey(): string {
  return `opm_${genKeyBody()}`
}

async function hashMcpKey(key: string): Promise<string> {
  const data = new TextEncoder().encode(key)
  const digest = await crypto.subtle.digest("SHA-256", data)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

export async function verifyMcpKey(db: PushDb, key: string): Promise<McpKey | null> {
  if (!key) return null
  let row = await db.query.mcpKeys.findFirst({ where: eq(mcpKeys.keyValue, key) })
  if (!row) {
    row = await db.query.mcpKeys.findFirst({
      where: eq(mcpKeys.keyHash, await hashMcpKey(key)),
    })
  }
  if (!row || !row.enabled) return null
  return row
}

export async function createMcpKey(
  db: PushDb,
  name: string,
  tier: McpKeyTier,
): Promise<{ rawKey: string; record: McpKey }> {
  const rawKey = generateMcpKey()
  const row = {
    id: generateId(),
    name,
    keyValue: rawKey,
    keyHash: null,
    tier,
    enabled: true,
    createdAt: new Date().toISOString(),
  }
  await db.insert(mcpKeys).values(row)
  return { rawKey, record: row as McpKey }
}

export async function regenerateMcpKey(db: PushDb, id: string): Promise<string> {
  const rawKey = generateMcpKey()
  await db.update(mcpKeys).set({ keyValue: rawKey, keyHash: null }).where(eq(mcpKeys.id, id))
  await db.delete(channelKeyBindings).where(eq(channelKeyBindings.mcpKeyId, id))
  return rawKey
}
