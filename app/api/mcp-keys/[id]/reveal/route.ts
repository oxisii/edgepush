import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { requireOwner } from "@/lib/api-auth"
import { NO_STORE_HEADERS } from "@/lib/no-store"
import { mcpKeys } from "@/lib/db/schema/mcp-keys"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireOwner()
  if (userId instanceof NextResponse) return userId
  const { id } = await params
  const db = getDb()
  const row = await db.query.mcpKeys.findFirst({ where: eq(mcpKeys.id, id) })
  if (!row) return NextResponse.json({ error: "密钥不存在" }, { status: 404 })
  if (!row.keyValue) {
    return NextResponse.json({ error: "旧密钥无法查看原文" }, { status: 409 })
  }
  return NextResponse.json({ key: row.keyValue }, { headers: { ...NO_STORE_HEADERS } })
}
