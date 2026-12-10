import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { requireUserId } from "@/lib/api-auth"
import { mcpKeys } from "@/lib/db/schema/mcp-keys"
import { regenerateMcpKey } from "@/lib/mcp/keys"

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const db = getDb()
  const row = await db.query.mcpKeys.findFirst({ where: eq(mcpKeys.id, id) })
  if (!row) return NextResponse.json({ error: "密钥不存在" }, { status: 404 })
  const rawKey = await regenerateMcpKey(db, id)
  return NextResponse.json({ key: rawKey })
}
