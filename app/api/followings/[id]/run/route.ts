import { NextRequest, NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"
import { getCloudflareContext } from "@opennextjs/cloudflare"
import { getDb } from "@/lib/db"
import { followings } from "@/lib/db/schema/followings"
import { requireUserId } from "@/lib/api-auth"
import { checkFollowing } from "@/lib/following/run"
import { readRsshubConfig } from "@/lib/following/rsshub-config"

/** 手动触发一次检查（忽略 30 分钟节流；成功后自动从暂停/失效恢复） */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const db = getDb()
  const following = await db.query.followings.findFirst({
    where: and(eq(followings.id, id), eq(followings.userId, userId)),
  })
  if (!following) return NextResponse.json({ error: "关注不存在" }, { status: 404 })

  const result = await checkFollowing(
    db,
    following,
    new Date(),
    readRsshubConfig(getCloudflareContext().env),
  )
  if (result.ok && following.status !== "active") {
    await db
      .update(followings)
      .set({ status: "active", consecutiveFailures: 0, lastError: null, updatedAt: new Date().toISOString() })
      .where(eq(followings.id, id))
  }
  const updated = await db.query.followings.findFirst({
    where: eq(followings.id, id),
  })
  return NextResponse.json({ result, following: updated })
}
