import { getValidSession } from "@/lib/auth-guard"
import { redirect } from "next/navigation"
import { getDb } from "@/lib/db"
import { channels } from "@/lib/db/schema/channels"
import { eq } from "drizzle-orm"
import { PushHistoryManager } from "./push-history-manager"

export const dynamic = "force-dynamic"

export default async function PushHistoryPage() {
  const session = await getValidSession()
  if (!session?.user?.id) redirect("/login")
  const userId = session.user.id
  const db = getDb()
  const channelList = await db.query.channels.findMany({
    where: eq(channels.userId, userId),
  })

  return (
    <PushHistoryManager
      channels={channelList.map((c) => ({ id: c.id, name: c.name }))}
    />
  )
}
