import { eq, inArray } from "drizzle-orm"
import type { DrizzleD1Database } from "drizzle-orm/d1"
import type * as schema from "@/lib/db/schema"
import { endpoints, endpointChannels, Endpoint } from "@/lib/db/schema/endpoints"
import { channels } from "@/lib/db/schema/channels"
import { endpointGroups, endpointToGroup } from "@/lib/db/schema/endpoint-groups"
import { safeInterpolate } from "@/lib/template"
import { CHANNEL_TYPES, getChannel, sendChannelMessage } from "@/lib/channels"
import { clearWeixinChannelContext, syncWeixinChannelRecord } from "@/lib/weixin/poll"
import { normalizeMessageForTemplates } from "@/lib/message-normalize"

export type PushDb = DrizzleD1Database<typeof schema>

export interface PushResult {
  ok: boolean
  status: number
  message: string
}

export interface ChannelPushDetail {
  channelId: string
  channelName: string
  ok: boolean
  message: string
}

export interface DetailedPushResult extends PushResult {
  total: number
  successCount: number
  failedCount: number
  details: ChannelPushDetail[]
}

type ChannelRow = typeof channels.$inferSelect

export async function resolveEndpointChannels(
  db: PushDb,
  endpoint: Endpoint,
): Promise<ChannelRow[]> {
  const rows = await db.query.endpointChannels.findMany({
    where: eq(endpointChannels.endpointId, endpoint.id),
    with: { channel: true },
  })
  const list = rows.map((r) => r.channel).filter((c): c is ChannelRow => Boolean(c))
  if (list.length > 0) return list
  if (endpoint.channelId) {
    const fallback = await db.query.channels.findFirst({
      where: eq(channels.id, endpoint.channelId),
    })
    if (fallback) return [fallback]
  }
  return []
}

async function sendToChannel(
  db: PushDb,
  channel: ChannelRow,
  messageObj: any,
): Promise<void> {
  let channelConfig = channel.config
  let outboundMessage = messageObj

  try {
    outboundMessage = normalizeMessageForTemplates(
      getChannel(channel.type as any).config.templates,
      messageObj,
    )
  } catch {
    outboundMessage = messageObj
  }

  if (channel.type === CHANNEL_TYPES.WEIXIN) {
    try {
      const synced = await syncWeixinChannelRecord(db, channel)
      channelConfig = synced.config
    } catch (error) {
      console.warn("weixin pre-send poll failed", error)
    }
  }

  try {
    await sendChannelMessage(
      channel.type as any,
      outboundMessage,
      {
        channelId: channel.id,
        webhook: channel.webhook,
        secret: channel.secret,
        corpId: channel.corpId,
        agentId: channel.agentId,
        botToken: channel.botToken,
        chatId: channel.chatId,
        config: channelConfig,
      }
    )
  } catch (error) {
    if (
      channel.type === CHANNEL_TYPES.WEIXIN &&
      error instanceof Error &&
      (error.message.includes("会话已失效") || error.message.includes("会话尚未就绪"))
    ) {
      await clearWeixinChannelContext(db, {
        ...channel,
        config: channelConfig,
      })
    }
    throw error
  }
}

/** 同一条消息逐个发给多个通道：Promise.allSettled，单个失败不拖垮其他 */
export async function sendToChannels(
  db: PushDb,
  channelList: ChannelRow[],
  messageObj: Record<string, any>,
): Promise<DetailedPushResult> {
  const results = await Promise.allSettled(
    channelList.map((channel) => sendToChannel(db, channel, messageObj)),
  )

  const details = results.map((r, i) => ({
    channelId: channelList[i].id,
    channelName: channelList[i].name,
    ok: r.status === "fulfilled",
    message: r.status === "fulfilled" ? "推送成功" : (r.reason instanceof Error ? r.reason.message : "推送失败"),
  }))
  const successCount = details.filter((d) => d.ok).length
  const failedCount = details.length - successCount
  const total = details.length
  const firstError = details.find((d) => !d.ok)?.message ?? "推送失败"

  if (failedCount === 0) {
    return { ok: true, status: 200, message: "推送成功", total, successCount, failedCount, details }
  }
  return {
    ok: false,
    status: 500,
    message: successCount === 0 ? firstError : `${successCount}/${total} 个渠道推送成功，失败：${firstError}`,
    total,
    successCount,
    failedCount,
    details,
  }
}

export async function sendToEndpoint(
  db: PushDb,
  endpoint: Endpoint,
  payload: Record<string, any>,
  ruleOverride?: string | null,
): Promise<DetailedPushResult> {
  const channelList = await resolveEndpointChannels(db, endpoint)
  if (channelList.length === 0) {
    return { ok: false, status: 404, message: "推送接口不存在", total: 0, successCount: 0, failedCount: 0, details: [] }
  }
  if (endpoint.status !== "active") {
    return { ok: false, status: 403, message: "推送接口已禁用", total: 0, successCount: 0, failedCount: 0, details: [] }
  }

  const rule = ruleOverride ?? endpoint.rule
  const processedTemplate = safeInterpolate(rule, { body: payload })
  const messageObj = JSON.parse(processedTemplate)

  return sendToChannels(db, channelList, messageObj)
}

export async function pushToEndpointId(
  db: PushDb,
  endpointId: string,
  payload: Record<string, any>,
  ruleOverride?: string | null,
): Promise<PushResult> {
  const endpoint = await db.query.endpoints.findFirst({
    where: eq(endpoints.id, endpointId),
  })
  if (!endpoint) {
    return { ok: false, status: 404, message: "推送接口不存在" }
  }
  try {
    return await sendToEndpoint(db, endpoint, payload, ruleOverride)
  } catch (error) {
    return {
      ok: false,
      status: 500,
      message: error instanceof Error ? error.message : "推送失败",
    }
  }
}

export interface GroupPushResult {
  ok: boolean
  total: number
  successCount: number
  failedCount: number
  details: Array<{ endpoint: string; ok: boolean; message: string }>
}

export async function pushToGroupId(
  db: PushDb,
  groupId: string,
  payload: Record<string, any>,
  ruleOverride?: string | null,
): Promise<GroupPushResult> {
  const merged = await db.query.endpoints.findFirst({
    where: eq(endpoints.id, groupId),
  })

  if (merged) {
    try {
      const result = await sendToEndpoint(db, merged, payload, ruleOverride)
      return {
        ok: result.ok,
        total: result.total,
        successCount: result.successCount,
        failedCount: result.failedCount,
        details: result.details.map((d) => ({
          endpoint: d.channelName,
          ok: d.ok,
          message: d.message,
        })),
      }
    } catch (error) {
      return { ok: false, total: 0, successCount: 0, failedCount: 0, details: [] }
    }
  }

  const group = await db.query.endpointGroups.findFirst({
    where: eq(endpointGroups.id, groupId),
  })
  if (!group) {
    return { ok: false, total: 0, successCount: 0, failedCount: 0, details: [] }
  }
  const relations = await db.query.endpointToGroup.findMany({
    where: eq(endpointToGroup.groupId, groupId),
  })
  const targets = relations
    .map((r) => r.endpointId)
    .filter(Boolean)
  if (targets.length === 0) {
    return { ok: false, total: 0, successCount: 0, failedCount: 0, details: [] }
  }
  const memberEndpoints = await db.query.endpoints.findMany({
    where: inArray(endpoints.id, targets),
  })
  const results = await Promise.allSettled(
    memberEndpoints.map((endpoint) => sendToEndpoint(db, endpoint, payload, ruleOverride)),
  )
  const details = results.flatMap((r, i) =>
    r.status === "fulfilled"
      ? r.value.details.map((d) => ({ endpoint: d.channelName, ok: d.ok, message: d.message }))
      : [{ endpoint: memberEndpoints[i].name, ok: false, message: r.reason instanceof Error ? r.reason.message : "推送失败" }],
  )
  const successCount = details.filter((d) => d.ok).length
  return {
    ok: successCount === details.length && details.length > 0,
    total: details.length,
    successCount,
    failedCount: details.length - successCount,
    details,
  }
}

export async function pushToTarget(
  db: PushDb,
  targetType: "endpoint" | "group" | null | undefined,
  targetId: string | null | undefined,
  payload: Record<string, any>,
  ruleOverride?: string | null,
): Promise<PushResult | GroupPushResult> {
  if (targetType === "group" && targetId) {
    return pushToGroupId(db, targetId, payload, ruleOverride)
  }
  if (targetId) {
    return pushToEndpointId(db, targetId, payload, ruleOverride)
  }
  return { ok: false, status: 400, message: "未配置推送目标" }
}
