import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { integrations } from "@/lib/db/schema/integrations"
import { endpoints } from "@/lib/db/schema/endpoints"
import { endpointGroups } from "@/lib/db/schema/endpoint-groups"
import { eq } from "drizzle-orm"
import { PageHeader } from "@/components/shell/page-header"
import { IntegrationsManager } from "./integrations-manager"

export const dynamic = "force-dynamic"

export default async function IntegrationsPage() {
  const session = await auth()
  const userId = session!.user!.id!
  const db = getDb()
  const [list, endpointList, groupList] = await Promise.all([
    db.query.integrations.findMany({
      where: eq(integrations.userId, userId),
      orderBy: (i, { desc }) => [desc(i.createdAt)],
    }),
    db.query.endpoints.findMany({ where: eq(endpoints.userId, userId) }),
    db.query.endpointGroups.findMany({ where: eq(endpointGroups.userId, userId) }),
  ])

  return (
    <div>
      <PageHeader
        title="Webhook 集成"
        description="接收 GitHub / Vercel / Stripe / Sentry 事件并映射为推送。GitHub 与 Stripe 校验签名，Sentry 用 URL token，Vercel 用 Bearer token。"
      />
      <IntegrationsManager
        initial={list}
        endpoints={endpointList.map((e) => ({ id: e.id, name: e.name }))}
        groups={groupList.map((g) => ({ id: g.id, name: g.name }))}
      />
    </div>
  )
}
