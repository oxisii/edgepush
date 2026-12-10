import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { heartbeats } from "@/lib/db/schema/monitors"
import { endpoints } from "@/lib/db/schema/endpoints"
import { endpointGroups } from "@/lib/db/schema/endpoint-groups"
import { eq } from "drizzle-orm"
import { PageHeader } from "@/components/shell/page-header"
import { HeartbeatsManager } from "./heartbeats-manager"

export const dynamic = "force-dynamic"

export default async function HeartbeatsPage() {
  const session = await auth()
  const userId = session!.user!.id!
  const db = getDb()
  const [list, endpointList, groupList] = await Promise.all([
    db.query.heartbeats.findMany({
      where: eq(heartbeats.userId, userId),
      orderBy: (h, { desc }) => [desc(h.createdAt)],
    }),
    db.query.endpoints.findMany({ where: eq(endpoints.userId, userId) }),
    db.query.endpointGroups.findMany({ where: eq(endpointGroups.userId, userId) }),
  ])

  return (
    <div>
      <PageHeader
        title="心跳监控"
        description="cron/备份等任务按 cron 表达式到点请求打卡地址，到点未打卡则推送一次。打卡地址：GET /hb/:id 或 /api/heartbeat/:id。"
      />
      <HeartbeatsManager
        initial={list}
        endpoints={endpointList.map((e) => ({ id: e.id, name: e.name }))}
        groups={groupList.map((g) => ({ id: g.id, name: g.name }))}
      />
    </div>
  )
}
