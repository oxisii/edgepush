import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { scheduledPushes } from "@/lib/db/schema/schedules"
import { endpoints } from "@/lib/db/schema/endpoints"
import { endpointGroups } from "@/lib/db/schema/endpoint-groups"
import { eq } from "drizzle-orm"
import { PageHeader } from "@/components/shell/page-header"
import { SchedulesManager } from "./schedules-manager"

export const dynamic = "force-dynamic"

export default async function SchedulesPage() {
  const session = await auth()
  const userId = session!.user!.id!
  const db = getDb()
  const [list, endpointList, groupList] = await Promise.all([
    db.query.scheduledPushes.findMany({
      where: eq(scheduledPushes.userId, userId),
      orderBy: (s, { desc }) => [desc(s.createdAt)],
    }),
    db.query.endpoints.findMany({ where: eq(endpoints.userId, userId) }),
    db.query.endpointGroups.findMany({ where: eq(endpointGroups.userId, userId) }),
  ])

  return (
    <div>
      <PageHeader
        title="定时推送"
        description="到点自动向指定推送接口/推送接口组发送消息，支持一次性与每日重复。"
      />
      <SchedulesManager
        initial={list}
        endpoints={endpointList.map((e) => ({ id: e.id, name: e.name }))}
        groups={groupList.map((g) => ({ id: g.id, name: g.name }))}
      />
    </div>
  )
}
