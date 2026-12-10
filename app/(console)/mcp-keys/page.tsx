import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { mcpKeys } from "@/lib/db/schema/mcp-keys"
import { maskKeyHash } from "@/lib/mcp/keys"
import { PageHeader } from "@/components/shell/page-header"
import { McpKeysManager } from "./mcp-keys-manager"

export const dynamic = "force-dynamic"

export default async function McpKeysPage() {
  const session = await auth()
  const db = getDb()
  const list = await db.query.mcpKeys.findMany({
    orderBy: (k, { desc }) => [desc(k.createdAt)],
  })

  return (
    <div>
      <PageHeader
        title="MCP 密钥"
        description="用于 AI 客户端以 MCP 模式（POST /mcp，Authorization: Bearer <key>）接入推送与管理。push 类只能发推送和只读查询，full 类可操作全部管理功能。原始密钥只在创建时展示一次。"
      />
      <McpKeysManager
        initial={list.map((k) => ({
          id: k.id,
          name: k.name,
          keyHashMasked: maskKeyHash(k.keyHash),
          tier: k.tier,
          enabled: k.enabled,
          createdAt: k.createdAt,
        }))}
        userName={session?.user?.name ?? session?.user?.username ?? ""}
      />
    </div>
  )
}
