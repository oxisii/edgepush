import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { channels } from "@/lib/db/schema/channels"
import { listFollowingsForUser } from "@/lib/db/queries"
import { rsshubSettings } from "@/lib/db/schema/rsshub-settings"
import { eq } from "drizzle-orm"
import { PageHeader } from "@/components/shell/page-header"
import { FollowingManager } from "./following-manager"

export const dynamic = "force-dynamic"

export default async function FollowingPage() {
  const session = await auth()
  const userId = session!.user!.id!
  const db = getDb()
  const [followingList, channelList, rsshub] = await Promise.all([
    listFollowingsForUser(db, userId),
    db.query.channels.findMany({ where: eq(channels.userId, userId) }),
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
        channels={channelList.map((c) => ({ id: c.id, name: c.name, type: c.type }))}
        initialRsshub={{
          configured: !!rsshub,
          baseUrl: rsshub?.baseUrl ?? null,
          hasAccessKey: !!rsshub?.accessKey,
        }}
      />
    </div>
  )
}
