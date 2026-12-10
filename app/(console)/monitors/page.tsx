import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { monitors } from "@/lib/db/schema/monitors"
import { endpoints } from "@/lib/db/schema/endpoints"
import { endpointGroups } from "@/lib/db/schema/endpoint-groups"
import { eq } from "drizzle-orm"
import { PageHeader } from "@/components/shell/page-header"
import { MonitorsManager } from "./monitors-manager"

export const dynamic = "force-dynamic"

export default async function MonitorsPage() {
  const session = await auth()
  const userId = session!.user!.id!
  const db = getDb()
  const [monitorList, endpointList, groupList] = await Promise.all([
    db.query.monitors.findMany({
      where: eq(monitors.userId, userId),
      orderBy: (m, { desc }) => [desc(m.createdAt)],
    }),
    db.query.endpoints.findMany({ where: eq(endpoints.userId, userId) }),
    db.query.endpointGroups.findMany({ where: eq(endpointGroups.userId, userId) }),
  ])

  return (
    <div>
      <PageHeader
        title="监控"
        description="网站 / TCP / DNS / 多步 API 巡检与心跳监控，故障确认后推送一次，恢复再推一次。心跳管理见下方入口。"
      />
      <MonitorsManager
        initialMonitors={monitorList}
        endpoints={endpointList.map((e) => ({ id: e.id, name: e.name }))}
        groups={groupList.map((g) => ({ id: g.id, name: g.name }))}
      />
    </div>
  )
}
