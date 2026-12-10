import { NextResponse } from "next/server"
import { desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { requireUserId } from "@/lib/api-auth"
import { mcpKeys, MCP_KEY_TIERS, type McpKeyTier } from "@/lib/db/schema/mcp-keys"
import { createMcpKey, maskKeyHash } from "@/lib/mcp/keys"
import { z } from "zod"

const createSchema = z.object({
  name: z.string().min(1, "名称不能为空").max(100),
  tier: z.enum(MCP_KEY_TIERS).default("push"),
})

export async function GET() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  const list = await db.query.mcpKeys.findMany({
    orderBy: [desc(mcpKeys.createdAt)],
  })
  return NextResponse.json(
    list.map((k) => ({
      id: k.id,
      name: k.name,
      keyHashMasked: maskKeyHash(k.keyHash),
      tier: k.tier,
      enabled: k.enabled,
      createdAt: k.createdAt,
    })),
  )
}

export async function POST(request: Request) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  try {
    const parsed = createSchema.parse(await request.json())
    const db = getDb()
    const { rawKey, record } = await createMcpKey(db, parsed.name, parsed.tier as McpKeyTier)
    return NextResponse.json(
      {
        id: record.id,
        name: record.name,
        keyHashMasked: maskKeyHash(record.keyHash),
        tier: record.tier,
        enabled: record.enabled,
        createdAt: record.createdAt,
        rawKey,
      },
      { status: 201 },
    )
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[MCP_KEYS_POST]", error)
    return NextResponse.json({ error: "创建失败" }, { status: 500 })
  }
}
