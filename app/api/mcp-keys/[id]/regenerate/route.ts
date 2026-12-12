import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { requireOwner } from "@/lib/api-auth"
import { mcpKeys } from "@/lib/db/schema/mcp-keys"
import { regenerateMcpKey } from "@/lib/mcp/keys"
import { NO_STORE_HEADERS } from "@/lib/no-store"

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireOwner()
  if (userId instanceof NextResponse) return userId
  const { id } = await params
  const db = getDb()
  const row = await db.query.mcpKeys.findFirst({ where: eq(mcpKeys.id, id) })
  if (!row) return NextResponse.json({ error: "密钥不存在" }, { status: 404 })
  const rawKey = await regenerateMcpKey(db, id)
  return NextResponse.json({ key: rawKey }, { headers: { ...NO_STORE_HEADERS } })
}
