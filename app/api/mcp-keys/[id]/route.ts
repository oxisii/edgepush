import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { requireUserId } from "@/lib/api-auth"
import { mcpKeys, MCP_KEY_TIERS } from "@/lib/db/schema/mcp-keys"
import { maskKeyHash } from "@/lib/mcp/keys"
import { z } from "zod"

const patchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  tier: z.enum(MCP_KEY_TIERS).optional(),
  enabled: z.boolean().optional(),
})

async function ownedKey(id: string) {
  const db = getDb()
  return db.query.mcpKeys.findFirst({ where: eq(mcpKeys.id, id) })
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const existing = await ownedKey(id)
  if (!existing) return NextResponse.json({ error: "密钥不存在" }, { status: 404 })
  try {
    const parsed = patchSchema.parse(await request.json())
    const db = getDb()
    await db.update(mcpKeys).set(parsed).where(eq(mcpKeys.id, id))
    const row = await ownedKey(id)
    return NextResponse.json({
      id: row!.id,
      name: row!.name,
      keyHashMasked: maskKeyHash(row!.keyHash),
      tier: row!.tier,
      enabled: row!.enabled,
      createdAt: row!.createdAt,
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[MCP_KEYS_PATCH]", error)
    return NextResponse.json({ error: "更新失败" }, { status: 500 })
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const existing = await ownedKey(id)
  if (!existing) return NextResponse.json({ error: "密钥不存在" }, { status: 404 })
  const db = getDb()
  await db.delete(mcpKeys).where(eq(mcpKeys.id, id))
  return NextResponse.json({ ok: true })
}
