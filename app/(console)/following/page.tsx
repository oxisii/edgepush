import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { followings } from "@/lib/db/schema/followings"
import { rsshubSettings } from "@/lib/db/schema/rsshub-settings"
import { endpoints } from "@/lib/db/schema/endpoints"
import { eq } from "drizzle-orm"
import { PageHeader } from "@/components/shell/page-header"
import { FollowingManager } from "./following-manager"

export const dynamic = "force-dynamic"

export default async function FollowingPage() {
  const session = await auth()
  const userId = session!.user!.id!
  const db = getDb()
  const [followingList, endpointList, rsshub] = await Promise.all([
    db.query.followings.findMany({
      where: eq(followings.userId, userId),
      orderBy: (f, { desc }) => [desc(f.createdAt)],
    }),
    db.query.endpoints.findMany({ where: eq(endpoints.userId, userId) }),
    db.query.rsshubSettings.findFirst({ where: eq(rsshubSettings.userId, userId) }),
  ])

  return (
    <div>
      <PageHeader
        title="追踪"
        description="关注 GitHub 新版本、RSS/Atom 订阅与 RSSHub 目标（Telegram / X / YouTube），每 30 分钟检查一次，有新内容就推"
      />
      <FollowingManager
        initialFollowings={followingList}
        endpoints={endpointList.map((e) => ({ id: e.id, name: e.name }))}
        initialRsshub={{
          configured: !!rsshub,
          baseUrl: rsshub?.baseUrl ?? null,
          hasAccessKey: !!rsshub?.accessKey,
        }}
      />
    </div>
  )
}
