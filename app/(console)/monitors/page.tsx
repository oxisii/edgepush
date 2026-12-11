import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { monitors } from "@/lib/db/schema/monitors"
import { endpoints } from "@/lib/db/schema/endpoints"
import { eq } from "drizzle-orm"
import { PageHeader } from "@/components/shell/page-header"
import { MonitorsManager } from "./monitors-manager"

export const dynamic = "force-dynamic"

export default async function MonitorsPage() {
  const session = await auth()
  const userId = session!.user!.id!
  const db = getDb()
  const [monitorList, endpointList] = await Promise.all([
    db.query.monitors.findMany({
      where: eq(monitors.userId, userId),
      orderBy: (m, { desc }) => [desc(m.createdAt)],
    }),
    db.query.endpoints.findMany({ where: eq(endpoints.userId, userId) }),
  ])

  return (
    <div>
      <PageHeader
        title="健康检查"
        description="网站 / TCP / DNS / 多步 API 主动巡检，故障确认后推送一次，恢复再推一次"
      />
      <MonitorsManager
        initialMonitors={monitorList}
        endpoints={endpointList.map((e) => ({ id: e.id, name: e.name }))}
      />
    </div>
  )
}
