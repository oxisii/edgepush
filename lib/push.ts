import { eq } from "drizzle-orm"
import type { DrizzleD1Database } from "drizzle-orm/d1"
import type * as schema from "@/lib/db/schema"
import { endpoints } from "@/lib/db/schema/endpoints"
import { endpointGroups, endpointToGroup } from "@/lib/db/schema/endpoint-groups"
import { safeInterpolate } from "@/lib/template"
import { CHANNEL_TYPES, sendChannelMessage } from "@/lib/channels"
import { clearWeixinChannelContext, syncWeixinChannelRecord } from "@/lib/weixin/poll"

export type PushDb = DrizzleD1Database<typeof schema>

export interface PushResult {
  ok: boolean
  status: number
  message: string
}

type EndpointWithChannel = typeof endpoints.$inferSelect & {
  channel: typeof import("@/lib/db/schema/channels").channels.$inferSelect | null
}

/**
 * 与 app/api/push/[id]/route.ts 相同的发送逻辑，供 Opush 兼容地址、
 * 监控、集成、定时推送复用（现有路由保持不变）。
 */
export async function sendToEndpoint(
  db: PushDb,
  endpoint: EndpointWithChannel,
  payload: Record<string, any>,
  ruleOverride?: string | null,
): Promise<PushResult> {
  if (!endpoint.channel) {
    return { ok: false, status: 404, message: "接口不存在" }
  }
  if (endpoint.status !== "active") {
    return { ok: false, status: 403, message: "接口已禁用" }
  }

  const rule = ruleOverride ?? endpoint.rule
  const processedTemplate = safeInterpolate(rule, { body: payload })
  const messageObj = JSON.parse(processedTemplate)
  let channelConfig = endpoint.channel.config

  if (endpoint.channel.type === CHANNEL_TYPES.WEIXIN) {
    try {
      const synced = await syncWeixinChannelRecord(db, endpoint.channel)
      channelConfig = synced.config
    } catch (error) {
      console.warn("weixin pre-send poll failed", error)
    }
  }

  try {
    await sendChannelMessage(
      endpoint.channel.type as any,
      messageObj,
      {
        channelId: endpoint.channel.id,
        webhook: endpoint.channel.webhook,
        secret: endpoint.channel.secret,
        corpId: endpoint.channel.corpId,
        agentId: endpoint.channel.agentId,
        botToken: endpoint.channel.botToken,
        chatId: endpoint.channel.chatId,
        config: channelConfig,
      }
    )
  } catch (error) {
    if (
      endpoint.channel.type === CHANNEL_TYPES.WEIXIN &&
      error instanceof Error &&
      (error.message.includes("会话已失效") || error.message.includes("会话尚未就绪"))
    ) {
      await clearWeixinChannelContext(db, {
        ...endpoint.channel,
        config: channelConfig,
      })
    }
    throw error
  }

  return { ok: true, status: 200, message: "推送成功" }
}

export async function pushToEndpointId(
  db: PushDb,
  endpointId: string,
  payload: Record<string, any>,
  ruleOverride?: string | null,
): Promise<PushResult> {
  const endpoint = await db.query.endpoints.findFirst({
    where: eq(endpoints.id, endpointId),
    with: { channel: true },
  })
  if (!endpoint) {
    return { ok: false, status: 404, message: "接口不存在" }
  }
  try {
    return await sendToEndpoint(db, endpoint as EndpointWithChannel, payload, ruleOverride)
  } catch (error) {
    return {
      ok: false,
      status: 500,
      message: error instanceof Error ? error.message : "推送失败",
    }
  }
}

export async function pushToGroupId(
  db: PushDb,
  groupId: string,
  payload: Record<string, any>,
  ruleOverride?: string | null,
): Promise<{ ok: boolean; total: number; successCount: number; failedCount: number; details: Array<{ endpoint: string; ok: boolean; message: string }> }> {
  const group = await db.query.endpointGroups.findFirst({
    where: eq(endpointGroups.id, groupId),
  })
  if (!group) {
    return { ok: false, total: 0, successCount: 0, failedCount: 0, details: [] }
  }
  const relations = await db.query.endpointToGroup.findMany({
    where: eq(endpointToGroup.groupId, groupId),
    with: { endpoint: { with: { channel: true } } },
  })
  const targets = relations.map((r) => r.endpoint).filter(Boolean) as EndpointWithChannel[]
  if (targets.length === 0) {
    return { ok: false, total: 0, successCount: 0, failedCount: 0, details: [] }
  }
  const results = await Promise.allSettled(
    targets.map((endpoint) => sendToEndpoint(db, endpoint, payload, ruleOverride)),
  )
  const details = results.map((r, i) => ({
    endpoint: targets[i].name,
    ok: r.status === "fulfilled" && r.value.ok,
    message: r.status === "fulfilled" ? r.value.message : (r.reason?.message ?? "推送失败"),
  }))
  const successCount = details.filter((d) => d.ok).length
  return {
    ok: successCount === targets.length,
    total: targets.length,
    successCount,
    failedCount: targets.length - successCount,
    details,
  }
}

export async function pushToTarget(
  db: PushDb,
  targetType: "endpoint" | "group" | null | undefined,
  targetId: string | null | undefined,
  payload: Record<string, any>,
  ruleOverride?: string | null,
): Promise<PushResult | { ok: boolean; total: number; successCount: number; failedCount: number; details: any[] }> {
  if (targetType === "group" && targetId) {
    return pushToGroupId(db, targetId, payload, ruleOverride)
  }
  if (targetId) {
    return pushToEndpointId(db, targetId, payload, ruleOverride)
  }
  return { ok: false, status: 400, message: "未配置推送目标" }
}
