import { and, eq, isNotNull, isNull, sql } from "drizzle-orm"
import { appSettings } from "@/lib/db/schema/push-history"
import { followings, followingItems } from "@/lib/db/schema/followings"
import { resolveFollowingChannels } from "@/lib/db/queries"
import { sendToChannels, type PushDb } from "@/lib/push"
import {
  isDailyTimeDue,
  parseHHMM,
  sgtDateKey,
} from "@/lib/channels/events"
import { flushChannelHolds } from "@/lib/hold-queue"

export const DIGEST_TIME_KEY = "digest_time"
export const DIGEST_LAST_DATE_KEY = "digest_last_date"
export const DEFAULT_DIGEST_TIME = "09:00"
/** 摘要正文逐条上限，超出截断并注明余数 */
export const DIGEST_MAX_ITEMS = 20

export interface DigestItem {
  title: string | null
  url: string | null
  publishedAt: string | null
  seenAt: string
}

export async function getDigestTime(db: PushDb): Promise<string> {
  try {
    const row = await db.query.appSettings.findFirst({
      where: eq(appSettings.key, DIGEST_TIME_KEY),
    })
    return parseHHMM(row?.value, DEFAULT_DIGEST_TIME)
  } catch (error) {
    console.warn("[digest] read time failed", error)
    return DEFAULT_DIGEST_TIME
  }
}

export async function setDigestTime(db: PushDb, time: string): Promise<void> {
  const now = new Date().toISOString()
  await db
    .insert(appSettings)
    .values({ key: DIGEST_TIME_KEY, value: time, updatedAt: now })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: time, updatedAt: now } })
}

export async function getDigestLastDate(db: PushDb): Promise<string | null> {
  const row = await db.query.appSettings.findFirst({
    where: eq(appSettings.key, DIGEST_LAST_DATE_KEY),
  })
  return row?.value ?? null
}

export async function markDigestDelivered(db: PushDb, now: Date): Promise<void> {
  const value = sgtDateKey(now)
  await db
    .insert(appSettings)
    .values({ key: DIGEST_LAST_DATE_KEY, value, updatedAt: now.toISOString() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: now.toISOString() } })
}

/** 无条目返回 null；标题含追踪名与条数，正文逐条列标题（有链接带链接），条数过多截断并注明余数 */
export function composeDigestMessage(
  followingName: string,
  items: DigestItem[],
  now: Date,
): Record<string, any> | null {
  if (items.length === 0) return null
  const shown = items.slice(0, DIGEST_MAX_ITEMS)
  const lines = shown.map((item) => {
    const title = item.title?.trim() || "（无标题）"
    return `· ${title}` + (item.url ? `\n  ${item.url}` : "")
  })
  if (items.length > shown.length) {
    lines.push(`另有 ${items.length - shown.length} 条未列出`)
  }
  const body = lines.join("\n")
  const title = `【每日摘要】${followingName} ${items.length} 条新内容`
  return {
    event: "digest",
    type: "digest",
    title,
    body,
    text: body,
    count: items.length,
    followingName,
    time: now.toISOString(),
  }
}

export interface DigestDeliveryResult {
  followingsDelivered: number
  itemsDelivered: number
}

/** 到点把每条追踪攒的条目合成一条推到该追踪的通道；无新条目不推；投递失败条目保留到下一摘要时点 */
export async function deliverPendingDigests(
  db: PushDb,
  now = new Date(),
): Promise<DigestDeliveryResult> {
  const queued = await db.query.followingItems.findMany({
    where: and(isNotNull(followingItems.digestQueuedAt), isNull(followingItems.pushedAt)),
  })
  if (queued.length === 0) return { followingsDelivered: 0, itemsDelivered: 0 }

  const byFollowing = new Map<string, typeof queued>()
  for (const row of queued) {
    const list = byFollowing.get(row.followingId) ?? []
    list.push(row)
    byFollowing.set(row.followingId, list)
  }

  let followingsDelivered = 0
  let itemsDelivered = 0
  for (const [followingId, rows] of byFollowing) {
    try {
      const following = await db.query.followings.findFirst({
        where: eq(followings.id, followingId),
      })
      if (!following) continue
      const channelRows = await resolveFollowingChannels(db, following)
      if (channelRows.length === 0) {
        console.warn(`[digest] no channels for ${following.id}`)
        continue
      }
      const items: DigestItem[] = rows
        .map((row) => ({
          title: row.title,
          url: row.url,
          publishedAt: row.publishedAt,
          seenAt: row.seenAt,
        }))
        .sort((a, b) =>
          (a.publishedAt ?? a.seenAt).localeCompare(b.publishedAt ?? b.seenAt),
        )
      const message = composeDigestMessage(following.name, items, now)
      if (!message) continue
      const result = await sendToChannels(
        db,
        channelRows,
        message,
        { type: "digest", label: following.name, userId: following.userId },
      )
      // 暂存与跳过都算已处理（暂存由补发任务送出）；仅真实发送失败保留到下一摘要时点
      const sendFailed = result.details.some((d) => d.status === "send" && !d.ok)
      if (!sendFailed) {
        await db
          .update(followingItems)
          .set({ pushedAt: now.toISOString(), digestQueuedAt: null })
          .where(
            and(
              eq(followingItems.followingId, followingId),
              isNotNull(followingItems.digestQueuedAt),
              isNull(followingItems.pushedAt),
            ),
          )
        followingsDelivered += 1
        itemsDelivered += rows.length
      } else {
        console.warn(`[digest] deliver failed for ${following.id}`, result.message)
      }
    } catch (error) {
      console.warn(`[digest] deliver error for ${followingId}`, error)
    }
  }
  return { followingsDelivered, itemsDelivered }
}

/** 摘要投递任务：先补发静默暂存，再到点投递每日摘要；没到期空轮询 */
export async function runDigestDelivery(
  db: PushDb,
  now = new Date(),
): Promise<{
  flushedChannels: number
  flushedMessages: number
  digestDue: boolean
  followingsDelivered: number
  itemsDelivered: number
}> {
  const flushed = await flushChannelHolds(db, now)
  const time = await getDigestTime(db)
  const lastDate = await getDigestLastDate(db)
  if (!isDailyTimeDue(now, time, lastDate)) {
    return { ...flushed, digestDue: false, followingsDelivered: 0, itemsDelivered: 0 }
  }
  const delivered = await deliverPendingDigests(db, now)
  await markDigestDelivered(db, now)
  return { ...flushed, digestDue: true, ...delivered }
}

export async function countPendingDigestItems(db: PushDb): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)` })
    .from(followingItems)
    .where(and(isNotNull(followingItems.digestQueuedAt), isNull(followingItems.pushedAt)))
  return Number(rows[0]?.count ?? 0)
}
