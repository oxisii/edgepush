import { NextRequest, NextResponse } from "next/server"
import { and, eq, inArray } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { followings, followingChannels } from "@/lib/db/schema/followings"
import { channels } from "@/lib/db/schema/channels"
import { attachFollowingChannels } from "@/lib/db/queries"
import { requireUserId } from "@/lib/api-auth"
import { z } from "zod"

const patchSchema = z.object({
  name: z.string().min(1, "名称不能为空").max(100).optional(),
  channelIds: z.array(z.string().min(1)).min(1, "至少选择一个推送通道").optional(),
  notify: z.boolean().optional(),
  includePrerelease: z.boolean().optional(),
  /** 恢复已暂停/失效的关注 */
  resume: z.boolean().optional(),
})

async function ownedFollowing(userId: string, id: string) {
  const db = getDb()
  return db.query.followings.findFirst({
    where: and(eq(followings.id, id), eq(followings.userId, userId)),
  })
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const following = await ownedFollowing(userId, id)
  if (!following) return NextResponse.json({ error: "关注不存在" }, { status: 404 })
  return NextResponse.json((await attachFollowingChannels(getDb(), [following]))[0])
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const following = await ownedFollowing(userId, id)
  if (!following) return NextResponse.json({ error: "关注不存在" }, { status: 404 })
  try {
    const parsed = patchSchema.parse(await request.json())
    const db = getDb()
    const updates: Record<string, any> = { updatedAt: new Date().toISOString() }
    if (parsed.name !== undefined) updates.name = parsed.name
    if (parsed.channelIds !== undefined) {
      const uniqueChannelIds = [...new Set(parsed.channelIds)]
      const channelRows = await db.query.channels.findMany({
        where: and(inArray(channels.id, uniqueChannelIds), eq(channels.userId, userId)),
      })
      if (channelRows.length !== uniqueChannelIds.length) {
        return NextResponse.json({ error: "推送通道不存在" }, { status: 400 })
      }
      await db.delete(followingChannels).where(eq(followingChannels.followingId, id))
      await db.insert(followingChannels).values(
        channelRows.map((channel) => ({ followingId: id, channelId: channel.id })),
      )
    }
    if (parsed.notify !== undefined) updates.notify = parsed.notify
    if (parsed.includePrerelease !== undefined) updates.includePrerelease = parsed.includePrerelease
    if (parsed.resume) {
      updates.status = "active"
      updates.consecutiveFailures = 0
      updates.lastError = null
    }
    await db.update(followings).set(updates).where(eq(followings.id, id))
    const updated = await ownedFollowing(userId, id)
    return NextResponse.json((await attachFollowingChannels(db, [updated!]))[0])
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[FOLLOWINGS_PATCH]", error)
    return NextResponse.json({ error: "更新失败" }, { status: 500 })
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const { id } = await params
  const following = await ownedFollowing(userId, id)
  if (!following) return NextResponse.json({ error: "关注不存在" }, { status: 404 })
  const db = getDb()
  await db.delete(followings).where(eq(followings.id, id))
  return NextResponse.json({ ok: true })
}
