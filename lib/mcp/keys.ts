import { eq } from "drizzle-orm"
import { customAlphabet } from "nanoid"
import { mcpKeys, type McpKey, type McpKeyTier } from "@/lib/db/schema/mcp-keys"
import type { PushDb } from "@/lib/push"
import { generateId } from "@/lib/utils"

const keyAlphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
const genKeyBody = customAlphabet(keyAlphabet, 40)

export function generateMcpKey(): string {
  return `opm_${genKeyBody()}`
}

export async function hashMcpKey(key: string): Promise<string> {
  const data = new TextEncoder().encode(key)
  const digest = await crypto.subtle.digest("SHA-256", data)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

export async function verifyMcpKey(db: PushDb, key: string): Promise<McpKey | null> {
  if (!key) return null
  const keyHash = await hashMcpKey(key)
  const row = await db.query.mcpKeys.findFirst({
    where: eq(mcpKeys.keyHash, keyHash),
  })
  if (!row || !row.enabled) return null
  return row
}

export async function createMcpKey(
  db: PushDb,
  name: string,
  tier: McpKeyTier,
): Promise<{ rawKey: string; record: McpKey }> {
  const rawKey = generateMcpKey()
  const keyHash = await hashMcpKey(rawKey)
  const row = {
    id: generateId(),
    name,
    keyHash,
    tier,
    enabled: true,
    createdAt: new Date().toISOString(),
  }
  await db.insert(mcpKeys).values(row)
  return { rawKey, record: row as McpKey }
}

export function maskKeyHash(keyHash: string): string {
  return `${keyHash.slice(0, 8)}…`
}
