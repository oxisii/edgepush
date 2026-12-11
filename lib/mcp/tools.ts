import { z } from "zod"
import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm"
import { getCloudflareContext } from "@opennextjs/cloudflare"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { PushDb } from "@/lib/push"
import { pushToTarget, sendToEndpoint } from "@/lib/push"
import type { McpKeyTier } from "@/lib/db/schema/mcp-keys"
import { endpoints, insertEndpointSchema } from "@/lib/db/schema/endpoints"
import { channels, insertChannelSchema, type Channel } from "@/lib/db/schema/channels"
import { endpointGroups, endpointToGroup } from "@/lib/db/schema/endpoint-groups"
import {
  followings,
  followingChannels,
  followingItems,
  FOLLOWING_TYPES,
  RSSHUB_TARGETS,
  type Following,
  type FollowingType,
  type RssHubTarget,
} from "@/lib/db/schema/followings"
import { attachFollowingChannels, listFollowingsForUser } from "@/lib/db/queries"
import {
  heartbeats,
  incidents,
  monitors,
  monitorChecks,
  MONITOR_TYPES,
  type Monitor,
} from "@/lib/db/schema/monitors"
import { scheduledPushes, SCHEDULE_REPEATS } from "@/lib/db/schema/schedules"
import { integrations, INTEGRATION_PROVIDERS } from "@/lib/db/schema/integrations"
import { users } from "@/lib/db/schema/auth"
import { CHANNEL_TYPES, sendChannelMessage, type ChannelType } from "@/lib/channels"
import { buildChannelTestMessage } from "@/lib/channels/test-payload"
import { runCheck } from "@/lib/monitors/checks"
import { isValidCron, cronNextAfter } from "@/lib/monitors/cron"
import { getStatusPageData } from "@/lib/monitors/status"
import { FeedError } from "@/lib/following/feeds"
import { stripPlatformSuffix } from "@/lib/following/name"
import { readRsshubConfig } from "@/lib/following/rsshub-config"
import { testRsshubInstance } from "@/lib/following/rsshub"
import { checkFollowing, recordInitialItems } from "@/lib/following/run"
import { computeFollowingSource, fetchInitialItems, type FollowingSourceAddress } from "@/lib/following/source"
import { generateId } from "@/lib/utils"

export interface McpContext {
  db: PushDb
  ownerId: string
  tier: McpKeyTier
}

type ToolResult = {
  content: Array<{ type: "text"; text: string }>
  isError?: boolean
}

function ok(data: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] }
}

function fail(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true }
}

function zodFail(error: z.ZodError): ToolResult {
  return fail(error.errors[0]?.message ?? "参数错误")
}

function maskUrl(url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return `${u.origin}/…`
  } catch {
    return "…"
  }
}

function sanitizeChannel(ch: Channel) {
  return {
    id: ch.id,
    name: ch.name,
    type: ch.type,
    status: ch.status,
    createdAt: ch.createdAt,
    webhook: maskUrl(ch.webhook),
    corpId: ch.corpId,
    agentId: ch.agentId,
    chatId: ch.chatId,
  }
}

function sanitizeIntegration(i: typeof integrations.$inferSelect) {
  return {
    ...i,
    secret: i.secret ? `${i.secret.slice(0, 6)}…` : i.secret,
  }
}

function sanitizeFollowingSourceUrl(url: string): string {
  try {
    const u = new URL(url)
    if (u.searchParams.has("key")) {
      u.searchParams.delete("key")
      return u.toString()
    }
  } catch {}
  return url
}

function sanitizeFollowingRow(f: Following) {
  return {
    id: f.id,
    name: f.name,
    type: f.type,
    sourceUrl: sanitizeFollowingSourceUrl(f.sourceUrl),
    sourceLabel: sanitizeFollowingSourceUrl(f.sourceLabel),
    rsshubTarget: f.rsshubTarget,
    rsshubIdentifier: f.rsshubIdentifier,
    notify: f.notify,
    includePrerelease: f.includePrerelease,
    status: f.status,
    consecutiveFailures: f.consecutiveFailures,
    lastError: f.lastError,
    lastCheckedAt: f.lastCheckedAt,
    lastPushedAt: f.lastPushedAt,
    latestItemTitle: f.latestItemTitle,
    latestItemUrl: f.latestItemUrl,
    createdAt: f.createdAt,
    updatedAt: f.updatedAt,
  }
}

function safeHostname(url: string) {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
}

function followingSourceChanged(
  address: FollowingSourceAddress,
  following: { sourceUrl: string; rsshubTarget: string | null; rsshubIdentifier: string | null },
): boolean {
  return (
    address.sourceUrl !== following.sourceUrl ||
    (address.rsshubTarget ?? null) !== (following.rsshubTarget ?? null) ||
    (address.rsshubIdentifier ?? null) !== (following.rsshubIdentifier ?? null)
  )
}

async function resolveOwnerId(db: PushDb): Promise<string | null> {
  const row = await db.select({ id: users.id }).from(users).limit(1)
  return row[0]?.id ?? null
}

async function uptime(db: PushDb, monitorId: string, sinceIso: string) {
  const rows = await db
    .select({
      total: sql<number>`count(*)`,
      ok: sql<number>`sum(case when ${monitorChecks.ok} then 1 else 0 end)`,
    })
    .from(monitorChecks)
    .where(and(eq(monitorChecks.monitorId, monitorId), gte(monitorChecks.checkedAt, sinceIso)))
  const total = Number(rows[0]?.total ?? 0)
  const okCount = Number(rows[0]?.ok ?? 0)
  return { total, ok: okCount, percent: total === 0 ? null : Math.round((okCount / total) * 10000) / 100 }
}

async function monitorSummary(db: PushDb, m: Monitor, now = new Date()) {
  const latest = await db.query.monitorChecks.findFirst({
    where: eq(monitorChecks.monitorId, m.id),
    orderBy: [desc(monitorChecks.checkedAt)],
  })
  const openIncident = await db.query.incidents.findFirst({
    where: and(eq(incidents.monitorId, m.id), eq(incidents.status, "open")),
  })
  const u24 = await uptime(db, m.id, new Date(now.getTime() - 24 * 3600_000).toISOString())
  return {
    id: m.id,
    name: m.name,
    type: m.type,
    status: m.status,
    isActive: m.isActive,
    intervalMinutes: m.intervalMinutes,
    targetType: m.targetType,
    targetId: m.targetId,
    lastCheckAt: m.lastCheckAt,
    lastLatencyMs: latest?.latencyMs ?? null,
    lastDetail: latest?.detail ?? null,
    uptime24h: u24.percent,
    openIncident: openIncident
      ? { id: openIncident.id, startedAt: openIncident.startedAt, summary: openIncident.summary }
      : null,
  }
}

const monitorCreateSchema = z.object({
  name: z.string().min(1, "名称不能为空").max(100),
  type: z.enum(MONITOR_TYPES),
  config: z.record(z.any()).default({}),
  intervalMinutes: z
    .number()
    .int()
    .refine((n) => [1, 5, 15, 30, 60].includes(n), "间隔仅支持 1/5/15/30/60 分钟")
    .default(5),
  targetType: z.enum(["endpoint", "group"]).optional().nullable(),
  targetId: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
})

const monitorPatchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  config: z.record(z.any()).optional(),
  intervalMinutes: z.union([z.literal(1), z.literal(5), z.literal(15), z.literal(30), z.literal(60)]).optional(),
  targetType: z.enum(["endpoint", "group"]).nullable().optional(),
  targetId: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
})

const heartbeatCreateSchema = z.object({
  name: z.string().min(1, "名称不能为空").max(100),
  cron: z.string().min(1, "cron 表达式不能为空"),
  targetType: z.enum(["endpoint", "group"]).optional().nullable(),
  targetId: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
})

const scheduleCreateSchema = z.object({
  targetType: z.enum(["endpoint", "group"]),
  targetId: z.string().min(1, "请选择推送目标"),
  title: z.string().max(200).default(""),
  content: z.string().default(""),
  fireAt: z.string().min(1, "请填写触发时间"),
  repeat: z.enum(SCHEDULE_REPEATS).default("none"),
})

const integrationCreateSchema = z.object({
  name: z.string().min(1, "名称不能为空").max(100),
  provider: z.enum(INTEGRATION_PROVIDERS),
  secret: z.string().min(8).optional(),
  targetType: z.enum(["endpoint", "group"]),
  targetId: z.string().min(1, "请选择推送目标"),
  rule: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
})

const integrationPatchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  secret: z.string().min(8).optional(),
  rotateSecret: z.boolean().optional(),
  targetType: z.enum(["endpoint", "group"]).optional(),
  targetId: z.string().min(1).optional(),
  rule: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
})

const heartbeatPatchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  cron: z.string().min(1).optional(),
  targetType: z.enum(["endpoint", "group"]).nullable().optional(),
  targetId: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
})

const followingCreateSchema = z.object({
  type: z.enum(FOLLOWING_TYPES),
  source: z.string(),
  rsshubTarget: z.enum(RSSHUB_TARGETS).optional(),
  name: z.string().max(100).optional(),
  channelIds: z.array(z.string().min(1)).min(1, "至少选择一个推送通道"),
  notify: z.boolean().optional(),
  includePrerelease: z.boolean().optional(),
})

const followingPatchSchema = z.object({
  name: z.string().min(1, "名称不能为空").max(100).optional(),
  channelIds: z.array(z.string().min(1)).min(1, "至少选择一个推送通道").optional(),
  notify: z.boolean().optional(),
  includePrerelease: z.boolean().optional(),
  resume: z.boolean().optional(),
  type: z.enum(FOLLOWING_TYPES).optional(),
  source: z.string().optional(),
  rsshubTarget: z.enum(RSSHUB_TARGETS).optional(),
})

export async function buildMcpContext(db: PushDb, tier: McpKeyTier): Promise<McpContext | null> {
  const ownerId = await resolveOwnerId(db)
  if (!ownerId) return null
  return { db, ownerId, tier }
}

export function registerTools(server: McpServer, ctx: McpContext) {
  const { db, ownerId } = ctx

  server.registerTool(
    "send_push",
    {
      description: "向指定推送接口发送推送消息（与 POST /api/push/:id 相同的发送路径），返回各渠道成功/失败结果",
      inputSchema: {
        endpoint: z.string().describe("推送接口 id 或推送接口名称"),
        title: z.string().describe("消息标题"),
        text: z.string().describe("消息正文"),
      },
    },
    async ({ endpoint: endpointRef, title, text }) => {
      try {
        const ep = await db.query.endpoints.findFirst({
          where: and(
            eq(endpoints.userId, ownerId),
            or(eq(endpoints.id, endpointRef), eq(endpoints.name, endpointRef)),
          ),
          with: { channel: true },
        })
        if (!ep) return fail("推送接口不存在")
        const result = await sendToEndpoint(db, ep as any, { title, text })
        return ok({
          endpoint: { id: ep.id, name: ep.name },
          channels: [
            {
              channelType: ep.channel?.type ?? null,
              ok: result.ok,
              status: result.status,
              message: result.message,
            },
          ],
        })
      } catch (error) {
        return fail(error instanceof Error ? error.message : "推送失败")
      }
    },
  )

  server.registerTool(
    "list_endpoints",
    {
      description: "列出当前账号下的全部推送接口（id、名称、渠道类型、启用状态）",
      inputSchema: {},
    },
    async () => {
      const list = await db.query.endpoints.findMany({
        where: eq(endpoints.userId, ownerId),
        orderBy: [desc(endpoints.createdAt)],
        with: { channel: true },
      })
      return ok(
        list.map((e) => ({
          id: e.id,
          name: e.name,
          status: e.status,
          channelId: e.channelId,
          channelType: e.channel?.type ?? null,
        })),
      )
    },
  )

  server.registerTool(
    "list_monitors",
    {
      description: "列出监控及其状态（可用率、最近一次检查）",
      inputSchema: {},
    },
    async () => {
      const list = await db.query.monitors.findMany({
        where: eq(monitors.userId, ownerId),
        orderBy: [desc(monitors.createdAt)],
      })
      return ok(await Promise.all(list.map((m) => monitorSummary(db, m))))
    },
  )

  server.registerTool(
    "get_monitor_status",
    {
      description: "查询单个监控的详细状态：最近检查、24h/30d 可用率、最近检查记录、进行中的故障",
      inputSchema: {
        monitorId: z.string().describe("监控 id"),
      },
    },
    async ({ monitorId }) => {
      const m = await db.query.monitors.findFirst({
        where: and(eq(monitors.id, monitorId), eq(monitors.userId, ownerId)),
      })
      if (!m) return fail("监控不存在")
      const now = new Date()
      const u30 = await uptime(db, m.id, new Date(now.getTime() - 30 * 24 * 3600_000).toISOString())
      const recentChecks = await db.query.monitorChecks.findMany({
        where: eq(monitorChecks.monitorId, m.id),
        orderBy: [desc(monitorChecks.checkedAt)],
        limit: 10,
      })
      return ok({
        ...(await monitorSummary(db, m, now)),
        uptime30d: u30.percent,
        recentChecks: recentChecks.map((c) => ({
          checkedAt: c.checkedAt,
          kind: c.kind,
          ok: c.ok,
          latencyMs: c.latencyMs,
          statusCode: c.statusCode,
          detail: c.detail,
        })),
      })
    },
  )

  if (ctx.tier !== "full") return

  server.registerTool(
    "get_endpoint",
    {
      description: "查询单个推送接口的详情（含渠道类型，渠道凭据不返回）",
      inputSchema: { id: z.string().describe("推送接口 id") },
    },
    async ({ id }) => {
      const ep = await db.query.endpoints.findFirst({
        where: and(eq(endpoints.id, id), eq(endpoints.userId, ownerId)),
        with: { channel: true },
      })
      if (!ep) return fail("推送接口不存在")
      const { channel, ...rest } = ep
      return ok({ ...rest, channel: channel ? sanitizeChannel(channel as Channel) : null })
    },
  )

  server.registerTool(
    "create_endpoint",
    {
      description: "创建推送接口",
      inputSchema: {
        name: z.string().min(1).max(50),
        channelId: z.string().min(1).describe("通知渠道 id"),
        rule: z.string().min(1).describe("消息模板（JSON，占位符 ${body.xxx}）"),
      },
    },
    async (args) => {
      try {
        const body = insertEndpointSchema.parse({ ...args, id: generateId(), userId: ownerId })
        const [row] = await db.insert(endpoints).values(body as any).returning()
        return ok(row)
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        return fail(error instanceof Error ? error.message : "创建失败")
      }
    },
  )

  server.registerTool(
    "update_endpoint",
    {
      description: "更新推送接口（name / channelId / rule / status 可选）",
      inputSchema: {
        id: z.string().describe("推送接口 id"),
        name: z.string().min(1).max(50).optional(),
        channelId: z.string().min(1).optional(),
        rule: z.string().min(1).optional(),
        status: z.enum(["active", "inactive"]).optional(),
      },
    },
    async ({ id, ...rest }) => {
      const ep = await db.query.endpoints.findFirst({
        where: and(eq(endpoints.id, id), eq(endpoints.userId, ownerId)),
      })
      if (!ep) return fail("推送接口不存在")
      const [row] = await db.update(endpoints).set(rest as any).where(eq(endpoints.id, id)).returning()
      return ok(row)
    },
  )

  server.registerTool(
    "delete_endpoint",
    {
      description: "删除推送接口",
      inputSchema: { id: z.string().describe("推送接口 id") },
    },
    async ({ id }) => {
      const ep = await db.query.endpoints.findFirst({
        where: and(eq(endpoints.id, id), eq(endpoints.userId, ownerId)),
      })
      if (!ep) return fail("推送接口不存在")
      await db.delete(endpoints).where(eq(endpoints.id, id))
      return ok({ ok: true })
    },
  )

  server.registerTool(
    "toggle_endpoint",
    {
      description: "启用/停用推送接口",
      inputSchema: { id: z.string().describe("推送接口 id") },
    },
    async ({ id }) => {
      const ep = await db.query.endpoints.findFirst({
        where: and(eq(endpoints.id, id), eq(endpoints.userId, ownerId)),
      })
      if (!ep) return fail("推送接口不存在")
      const [row] = await db
        .update(endpoints)
        .set({ status: ep.status === "active" ? "inactive" : "active" })
        .where(eq(endpoints.id, id))
        .returning()
      return ok(row)
    },
  )

  server.registerTool(
    "list_endpoint_groups",
    {
      description: "列出推送接口分组及组内推送接口",
      inputSchema: {},
    },
    async () => {
      const groups = await db.query.endpointGroups.findMany({
        where: eq(endpointGroups.userId, ownerId),
        orderBy: [desc(endpointGroups.createdAt)],
      })
      const result = []
      for (const g of groups) {
        const rels = await db.query.endpointToGroup.findMany({
          where: eq(endpointToGroup.groupId, g.id),
          with: { endpoint: true },
        })
        result.push({
          id: g.id,
          name: g.name,
          status: g.status,
          createdAt: g.createdAt,
          endpointIds: rels.map((r) => r.endpointId),
          endpoints: rels.map((r) => r.endpoint).filter(Boolean).map((e) => ({ id: e!.id, name: e!.name })),
        })
      }
      return ok(result)
    },
  )

  server.registerTool(
    "create_endpoint_group",
    {
      description: "创建推送接口分组",
      inputSchema: {
        name: z.string().min(1, "名称不能为空"),
        endpointIds: z.array(z.string()).min(1, "至少选择一个推送接口"),
      },
    },
    async ({ name, endpointIds }) => {
      const valid = await db.query.endpoints.findMany({
        where: and(eq(endpoints.userId, ownerId), inArray(endpoints.id, endpointIds)),
      })
      if (valid.length !== endpointIds.length) return fail("部分推送接口不存在或无权访问")
      const groupId = generateId()
      const now = new Date()
      await db.insert(endpointGroups).values({
        id: groupId,
        name,
        userId: ownerId,
        status: "active",
        createdAt: now,
        updatedAt: now,
      })
      await db.insert(endpointToGroup).values(endpointIds.map((endpointId: string) => ({ endpointId, groupId })))
      return ok({ id: groupId, name, status: "active", endpointIds })
    },
  )

  server.registerTool(
    "update_endpoint_group",
    {
      description: "更新推送接口分组（name 和/或 endpointIds，endpointIds 会整体替换组内推送接口）",
      inputSchema: {
        id: z.string().describe("分组 id"),
        name: z.string().min(1).optional(),
        endpointIds: z.array(z.string()).min(1).optional(),
      },
    },
    async ({ id, name, endpointIds }) => {
      const group = await db.query.endpointGroups.findFirst({
        where: and(eq(endpointGroups.id, id), eq(endpointGroups.userId, ownerId)),
      })
      if (!group) return fail("推送接口组不存在或无权访问")
      if (name !== undefined) {
        await db.update(endpointGroups).set({ name, updatedAt: new Date() }).where(eq(endpointGroups.id, id))
      }
      if (endpointIds !== undefined) {
        const valid = await db.query.endpoints.findMany({
          where: and(eq(endpoints.userId, ownerId), inArray(endpoints.id, endpointIds)),
        })
        if (valid.length !== endpointIds.length) return fail("部分推送接口不存在或无权访问")
        await db.delete(endpointToGroup).where(eq(endpointToGroup.groupId, id))
        await db.insert(endpointToGroup).values(endpointIds.map((endpointId: string) => ({ endpointId, groupId: id })))
      }
      return ok({ ok: true })
    },
  )

  server.registerTool(
    "delete_endpoint_group",
    {
      description: "删除推送接口分组",
      inputSchema: { id: z.string().describe("分组 id") },
    },
    async ({ id }) => {
      const group = await db.query.endpointGroups.findFirst({
        where: and(eq(endpointGroups.id, id), eq(endpointGroups.userId, ownerId)),
      })
      if (!group) return fail("推送接口组不存在或无权访问")
      await db.delete(endpointToGroup).where(eq(endpointToGroup.groupId, id))
      await db.delete(endpointGroups).where(eq(endpointGroups.id, id))
      return ok({ ok: true })
    },
  )

  server.registerTool(
    "toggle_endpoint_group",
    {
      description: "启用/停用推送接口分组",
      inputSchema: { id: z.string().describe("分组 id") },
    },
    async ({ id }) => {
      const group = await db.query.endpointGroups.findFirst({
        where: and(eq(endpointGroups.id, id), eq(endpointGroups.userId, ownerId)),
      })
      if (!group) return fail("推送接口组不存在或无权访问")
      const [row] = await db
        .update(endpointGroups)
        .set({ status: group.status === "active" ? "inactive" : "active", updatedAt: new Date() })
        .where(eq(endpointGroups.id, id))
        .returning()
      return ok(row)
    },
  )

  server.registerTool(
    "list_channels",
    {
      description: "列出通知渠道（不返回任何 secret/token/凭据，webhook 只保留 origin）",
      inputSchema: {},
    },
    async () => {
      const list = await db.query.channels.findMany({
        where: eq(channels.userId, ownerId),
        orderBy: [desc(channels.createdAt)],
      })
      return ok(list.map((c) => sanitizeChannel(c as Channel)))
    },
  )

  server.registerTool(
    "create_channel",
    {
      description: "创建通知渠道（字段规则与管理面板一致）",
      inputSchema: {
        name: z.string().min(1).max(50),
        type: z.enum(Object.values(CHANNEL_TYPES) as [string, ...string[]]),
        webhook: z.string().optional(),
        secret: z.string().optional(),
        corpId: z.string().optional(),
        agentId: z.string().optional(),
        botToken: z.string().optional(),
        chatId: z.string().optional(),
        config: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const body = insertChannelSchema.parse({
          ...args,
          id: generateId(),
          userId: ownerId,
          status: "active" as const,
        })
        const [row] = await db.insert(channels).values(body as any).returning()
        return ok(sanitizeChannel(row as Channel))
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        return fail(error instanceof Error ? error.message : "创建失败")
      }
    },
  )

  server.registerTool(
    "update_channel",
    {
      description: "更新通知渠道（type 不可变，其余字段可选）",
      inputSchema: {
        id: z.string().describe("渠道 id"),
        name: z.string().min(1).max(50).optional(),
        webhook: z.string().optional().nullable(),
        secret: z.string().optional().nullable(),
        corpId: z.string().optional().nullable(),
        agentId: z.string().optional().nullable(),
        botToken: z.string().optional().nullable(),
        chatId: z.string().optional().nullable(),
        config: z.string().optional().nullable(),
        status: z.enum(["active", "inactive"]).optional(),
      },
    },
    async ({ id, ...rest }) => {
      try {
        const ch = await db.query.channels.findFirst({
          where: and(eq(channels.id, id), eq(channels.userId, ownerId)),
        })
        if (!ch) return fail("渠道不存在")
        const { id: _id, type: _type, ...body } = insertChannelSchema.parse(rest)
        const [row] = await db.update(channels).set(body as any).where(eq(channels.id, id)).returning()
        return ok(sanitizeChannel(row as Channel))
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        return fail(error instanceof Error ? error.message : "更新失败")
      }
    },
  )

  server.registerTool(
    "delete_channel",
    {
      description: "删除通知渠道",
      inputSchema: { id: z.string().describe("渠道 id") },
    },
    async ({ id }) => {
      const ch = await db.query.channels.findFirst({
        where: and(eq(channels.id, id), eq(channels.userId, ownerId)),
      })
      if (!ch) return fail("渠道不存在")
      await db.delete(channels).where(eq(channels.id, id))
      return ok({ ok: true })
    },
  )

  server.registerTool(
    "test_channel",
    {
      description: "向通知渠道发送一条测试消息",
      inputSchema: { id: z.string().describe("渠道 id") },
    },
    async ({ id }) => {
      const ch = await db.query.channels.findFirst({
        where: and(eq(channels.id, id), eq(channels.userId, ownerId)),
      })
      if (!ch) return fail("渠道不存在")
      if (ch.status !== "active") return fail("渠道已停用")
      try {
        const message = buildChannelTestMessage(ch.type as ChannelType, ch.name)
        const res = await sendChannelMessage(ch.type as ChannelType, message, {
          webhook: ch.webhook,
          secret: ch.secret,
          corpId: ch.corpId,
          agentId: ch.agentId,
          botToken: ch.botToken,
          chatId: ch.chatId,
          config: ch.config,
        })
        return ok({ ok: res.ok, status: res.status })
      } catch (error) {
        return fail(error instanceof Error ? error.message : "测试失败")
      }
    },
  )

  server.registerTool(
    "create_monitor",
    {
      description: "创建监控（http/tcp/dns/api）",
      inputSchema: {
        name: z.string().min(1).max(100),
        type: z.enum(MONITOR_TYPES),
        config: z.record(z.any()).default({}),
        intervalMinutes: z.union([z.literal(1), z.literal(5), z.literal(15), z.literal(30), z.literal(60)]).default(5),
        targetType: z.enum(["endpoint", "group"]).optional().nullable(),
        targetId: z.string().optional().nullable(),
        isActive: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const parsed = monitorCreateSchema.parse(args)
        const now = new Date().toISOString()
        const row = {
          id: generateId(),
          userId: ownerId,
          name: parsed.name,
          type: parsed.type,
          config: JSON.stringify(parsed.config ?? {}),
          intervalMinutes: parsed.intervalMinutes,
          targetType: parsed.targetType ?? null,
          targetId: parsed.targetId ?? null,
          isActive: parsed.isActive ?? true,
          createdAt: now,
          updatedAt: now,
        }
        await db.insert(monitors).values(row as any)
        return ok(row)
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        return fail(error instanceof Error ? error.message : "创建失败")
      }
    },
  )

  server.registerTool(
    "update_monitor",
    {
      description: "更新监控",
      inputSchema: {
        id: z.string().describe("监控 id"),
        name: z.string().min(1).max(100).optional(),
        config: z.record(z.any()).optional(),
        intervalMinutes: z.union([z.literal(1), z.literal(5), z.literal(15), z.literal(30), z.literal(60)]).optional(),
        targetType: z.enum(["endpoint", "group"]).nullable().optional(),
        targetId: z.string().nullable().optional(),
        isActive: z.boolean().optional(),
      },
    },
    async ({ id, ...rest }) => {
      try {
        const m = await db.query.monitors.findFirst({
          where: and(eq(monitors.id, id), eq(monitors.userId, ownerId)),
        })
        if (!m) return fail("监控不存在")
        const parsed = monitorPatchSchema.parse(rest)
        const updates: Record<string, any> = { updatedAt: new Date().toISOString() }
        if (parsed.name !== undefined) updates.name = parsed.name
        if (parsed.config !== undefined) updates.config = JSON.stringify(parsed.config)
        if (parsed.intervalMinutes !== undefined) updates.intervalMinutes = parsed.intervalMinutes
        if (parsed.targetType !== undefined) updates.targetType = parsed.targetType
        if (parsed.targetId !== undefined) updates.targetId = parsed.targetId
        if (parsed.isActive !== undefined) updates.isActive = parsed.isActive
        await db.update(monitors).set(updates).where(eq(monitors.id, id))
        return ok(await db.query.monitors.findFirst({ where: eq(monitors.id, id) }))
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        return fail(error instanceof Error ? error.message : "更新失败")
      }
    },
  )

  server.registerTool(
    "delete_monitor",
    {
      description: "删除监控",
      inputSchema: { id: z.string().describe("监控 id") },
    },
    async ({ id }) => {
      const m = await db.query.monitors.findFirst({
        where: and(eq(monitors.id, id), eq(monitors.userId, ownerId)),
      })
      if (!m) return fail("监控不存在")
      await db.delete(monitors).where(eq(monitors.id, id))
      return ok({ ok: true })
    },
  )

  server.registerTool(
    "run_monitor",
    {
      description: "手动执行一次监控检查并返回结果",
      inputSchema: { id: z.string().describe("监控 id") },
    },
    async ({ id }) => {
      const m = await db.query.monitors.findFirst({
        where: and(eq(monitors.id, id), eq(monitors.userId, ownerId)),
      })
      if (!m) return fail("监控不存在")
      const result = await runCheck(m)
      return ok({ monitorId: id, ...result })
    },
  )

  server.registerTool(
    "list_heartbeats",
    {
      description: "列出心跳监控",
      inputSchema: {},
    },
    async () => {
      const list = await db.query.heartbeats.findMany({
        where: eq(heartbeats.userId, ownerId),
        orderBy: [desc(heartbeats.createdAt)],
      })
      return ok(list)
    },
  )

  server.registerTool(
    "create_heartbeat",
    {
      description: "创建心跳监控（5 段 cron 表达式）",
      inputSchema: {
        name: z.string().min(1).max(100),
        cron: z.string().min(1).describe("5 段 cron 表达式：分 时 日 月 周"),
        targetType: z.enum(["endpoint", "group"]).optional().nullable(),
        targetId: z.string().optional().nullable(),
        isActive: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const parsed = heartbeatCreateSchema.parse(args)
        if (!isValidCron(parsed.cron)) return fail("cron 表达式非法（需 5 段：分 时 日 月 周）")
        const next = cronNextAfter(parsed.cron, new Date())
        if (!next) return fail("cron 表达式无法计算下次触发时间")
        const now = new Date().toISOString()
        const row = {
          id: generateId(),
          userId: ownerId,
          name: parsed.name,
          cron: parsed.cron.trim(),
          nextDueAt: next.toISOString(),
          targetType: parsed.targetType ?? null,
          targetId: parsed.targetId ?? null,
          isActive: parsed.isActive ?? true,
          createdAt: now,
          updatedAt: now,
        }
        await db.insert(heartbeats).values(row as any)
        return ok(row)
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        return fail(error instanceof Error ? error.message : "创建失败")
      }
    },
  )

  server.registerTool(
    "get_heartbeat",
    {
      description: "查询单个心跳监控详情",
      inputSchema: { id: z.string().describe("心跳 id") },
    },
    async ({ id }) => {
      const hb = await db.query.heartbeats.findFirst({
        where: and(eq(heartbeats.id, id), eq(heartbeats.userId, ownerId)),
      })
      if (!hb) return fail("心跳不存在")
      return ok(hb)
    },
  )

  server.registerTool(
    "update_heartbeat",
    {
      description: "更新心跳监控（name / cron / 推送目标 / 启停状态可选，改 cron 时重算下次触发时间）",
      inputSchema: {
        id: z.string().describe("心跳 id"),
        name: z.string().min(1).max(100).optional(),
        cron: z.string().min(1).describe("5 段 cron 表达式：分 时 日 月 周").optional(),
        targetType: z.enum(["endpoint", "group"]).nullable().optional(),
        targetId: z.string().nullable().optional(),
        isActive: z.boolean().optional(),
      },
    },
    async ({ id, ...rest }) => {
      try {
        const hb = await db.query.heartbeats.findFirst({
          where: and(eq(heartbeats.id, id), eq(heartbeats.userId, ownerId)),
        })
        if (!hb) return fail("心跳不存在")
        const parsed = heartbeatPatchSchema.parse(rest)
        const updates: Record<string, any> = { updatedAt: new Date().toISOString() }
        if (parsed.name !== undefined) updates.name = parsed.name
        if (parsed.targetType !== undefined) updates.targetType = parsed.targetType
        if (parsed.targetId !== undefined) updates.targetId = parsed.targetId
        if (parsed.isActive !== undefined) updates.isActive = parsed.isActive
        if (parsed.cron !== undefined) {
          if (!isValidCron(parsed.cron)) return fail("cron 表达式非法（需 5 段：分 时 日 月 周）")
          const next = cronNextAfter(parsed.cron, new Date())
          updates.cron = parsed.cron.trim()
          if (next) updates.nextDueAt = next.toISOString()
        }
        await db.update(heartbeats).set(updates).where(eq(heartbeats.id, id))
        return ok(await db.query.heartbeats.findFirst({ where: eq(heartbeats.id, id) }))
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        return fail(error instanceof Error ? error.message : "更新失败")
      }
    },
  )

  server.registerTool(
    "delete_heartbeat",
    {
      description: "删除心跳监控",
      inputSchema: { id: z.string().describe("心跳 id") },
    },
    async ({ id }) => {
      const hb = await db.query.heartbeats.findFirst({
        where: and(eq(heartbeats.id, id), eq(heartbeats.userId, ownerId)),
      })
      if (!hb) return fail("心跳不存在")
      await db.delete(heartbeats).where(eq(heartbeats.id, id))
      return ok({ ok: true })
    },
  )

  server.registerTool(
    "list_schedules",
    {
      description: "列出定时推送",
      inputSchema: {},
    },
    async () => {
      const list = await db.query.scheduledPushes.findMany({
        where: eq(scheduledPushes.userId, ownerId),
        orderBy: [desc(scheduledPushes.createdAt)],
      })
      return ok(list)
    },
  )

  server.registerTool(
    "create_schedule",
    {
      description: "创建定时推送",
      inputSchema: {
        targetType: z.enum(["endpoint", "group"]),
        targetId: z.string().min(1, "请选择推送目标"),
        title: z.string().max(200).default(""),
        content: z.string().default(""),
        fireAt: z.string().min(1).describe("触发时间（可被 Date 解析）"),
        repeat: z.enum(SCHEDULE_REPEATS).default("none"),
      },
    },
    async (args) => {
      try {
        const parsed = scheduleCreateSchema.parse(args)
        const fireAt = new Date(parsed.fireAt)
        if (Number.isNaN(fireAt.getTime())) return fail("触发时间格式非法")
        const row = {
          id: generateId(),
          userId: ownerId,
          targetType: parsed.targetType,
          targetId: parsed.targetId,
          title: parsed.title,
          content: parsed.content,
          fireAt: fireAt.toISOString(),
          repeat: parsed.repeat,
          status: "pending" as const,
          createdAt: new Date().toISOString(),
        }
        await db.insert(scheduledPushes).values(row as any)
        return ok(row)
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        return fail(error instanceof Error ? error.message : "创建失败")
      }
    },
  )

  server.registerTool(
    "update_schedule",
    {
      description: "更新定时推送（目前支持 action=cancel 取消待执行的定时推送）",
      inputSchema: {
        id: z.string().describe("定时推送 id"),
        action: z.enum(["cancel"]).optional(),
      },
    },
    async ({ id, action }) => {
      const row = await db.query.scheduledPushes.findFirst({
        where: and(eq(scheduledPushes.id, id), eq(scheduledPushes.userId, ownerId)),
      })
      if (!row) return fail("定时推送不存在")
      if (action === "cancel" && row.status === "pending") {
        await db.update(scheduledPushes).set({ status: "cancelled" }).where(eq(scheduledPushes.id, id))
      }
      return ok(await db.query.scheduledPushes.findFirst({ where: eq(scheduledPushes.id, id) }))
    },
  )

  server.registerTool(
    "delete_schedule",
    {
      description: "删除定时推送",
      inputSchema: { id: z.string().describe("定时推送 id") },
    },
    async ({ id }) => {
      const row = await db.query.scheduledPushes.findFirst({
        where: and(eq(scheduledPushes.id, id), eq(scheduledPushes.userId, ownerId)),
      })
      if (!row) return fail("定时推送不存在")
      await db.delete(scheduledPushes).where(eq(scheduledPushes.id, id))
      return ok({ ok: true })
    },
  )

  server.registerTool(
    "run_schedule",
    {
      description: "手动执行一次定时推送（立即向其目标发送消息，不改变原定时状态）",
      inputSchema: { id: z.string().describe("定时推送 id") },
    },
    async ({ id }) => {
      const row = await db.query.scheduledPushes.findFirst({
        where: and(eq(scheduledPushes.id, id), eq(scheduledPushes.userId, ownerId)),
      })
      if (!row) return fail("定时推送不存在")
      const result = await pushToTarget(db, row.targetType, row.targetId, {
        title: row.title,
        content: row.content,
      })
      return ok({ scheduleId: id, ...result })
    },
  )

  server.registerTool(
    "list_integrations",
    {
      description: "列出 Webhook 集成（secret 只显示前 6 位掩码）",
      inputSchema: {},
    },
    async () => {
      const list = await db.query.integrations.findMany({
        where: eq(integrations.userId, ownerId),
        orderBy: [desc(integrations.createdAt)],
      })
      return ok(list.map(sanitizeIntegration))
    },
  )

  server.registerTool(
    "create_integration",
    {
      description: "创建 Webhook 集成（不提供 secret 时自动生成）",
      inputSchema: {
        name: z.string().min(1).max(100),
        provider: z.enum(INTEGRATION_PROVIDERS),
        secret: z.string().min(8).optional(),
        targetType: z.enum(["endpoint", "group"]),
        targetId: z.string().min(1, "请选择推送目标"),
        rule: z.string().optional().nullable(),
        isActive: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const parsed = integrationCreateSchema.parse(args)
        const now = new Date().toISOString()
        const row = {
          id: generateId(),
          userId: ownerId,
          name: parsed.name,
          provider: parsed.provider,
          secret: parsed.secret ?? generateId() + generateId(),
          targetType: parsed.targetType,
          targetId: parsed.targetId,
          rule: parsed.rule ?? null,
          isActive: parsed.isActive ?? true,
          createdAt: now,
          updatedAt: now,
        }
        await db.insert(integrations).values(row as any)
        return ok(sanitizeIntegration(row))
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        return fail(error instanceof Error ? error.message : "创建失败")
      }
    },
  )

  server.registerTool(
    "update_integration",
    {
      description: "更新 Webhook 集成（rotateSecret=true 时重新生成 secret）",
      inputSchema: {
        id: z.string().describe("集成 id"),
        name: z.string().min(1).max(100).optional(),
        secret: z.string().min(8).optional(),
        rotateSecret: z.boolean().optional(),
        targetType: z.enum(["endpoint", "group"]).optional(),
        targetId: z.string().min(1).optional(),
        rule: z.string().nullable().optional(),
        isActive: z.boolean().optional(),
      },
    },
    async ({ id, ...rest }) => {
      try {
        const existing = await db.query.integrations.findFirst({
          where: and(eq(integrations.id, id), eq(integrations.userId, ownerId)),
        })
        if (!existing) return fail("集成不存在")
        const parsed = integrationPatchSchema.parse(rest)
        const updates: Record<string, any> = { updatedAt: new Date().toISOString() }
        if (parsed.name !== undefined) updates.name = parsed.name
        if (parsed.secret !== undefined) updates.secret = parsed.secret
        if (parsed.rotateSecret) updates.secret = generateId() + generateId()
        if (parsed.targetType !== undefined) updates.targetType = parsed.targetType
        if (parsed.targetId !== undefined) updates.targetId = parsed.targetId
        if (parsed.rule !== undefined) updates.rule = parsed.rule
        if (parsed.isActive !== undefined) updates.isActive = parsed.isActive
        await db.update(integrations).set(updates).where(eq(integrations.id, id))
        const row = await db.query.integrations.findFirst({ where: eq(integrations.id, id) })
        return ok(row ? sanitizeIntegration(row) : { ok: true })
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        return fail(error instanceof Error ? error.message : "更新失败")
      }
    },
  )

  server.registerTool(
    "delete_integration",
    {
      description: "删除 Webhook 集成",
      inputSchema: { id: z.string().describe("集成 id") },
    },
    async ({ id }) => {
      const existing = await db.query.integrations.findFirst({
        where: and(eq(integrations.id, id), eq(integrations.userId, ownerId)),
      })
      if (!existing) return fail("集成不存在")
      await db.delete(integrations).where(eq(integrations.id, id))
      return ok({ ok: true })
    },
  )

  server.registerTool(
    "list_followings",
    {
      description: "列出追踪的关注（id、名称、类型/来源、状态、推送开关、上次检查、所挂通道）",
      inputSchema: {},
    },
    async () => {
      const list = await listFollowingsForUser(db, ownerId)
      return ok(
        list.map((f) => ({
          id: f.id,
          name: f.name,
          type: f.type,
          sourceLabel: sanitizeFollowingSourceUrl(f.sourceLabel),
          status: f.status,
          notify: f.notify,
          lastCheckedAt: f.lastCheckedAt,
          channels: f.channels,
        })),
      )
    },
  )

  server.registerTool(
    "get_following",
    {
      description: "查询单个关注的详情（含最新条目、所挂通道、是否含预发布；源地址不含密钥）",
      inputSchema: { id: z.string().describe("关注 id") },
    },
    async ({ id }) => {
      const following = await db.query.followings.findFirst({
        where: and(eq(followings.id, id), eq(followings.userId, ownerId)),
      })
      if (!following) return fail("关注不存在")
      const [detail] = await attachFollowingChannels(db, [following])
      return ok({ ...sanitizeFollowingRow(detail), channels: detail.channels, latestItem: detail.latestItem ?? null })
    },
  )

  server.registerTool(
    "create_following",
    {
      description:
        "创建追踪关注（github 仓库 / rss 订阅源 / rsshub 目标），创建时先拉取一次源记现状，拉取失败不创建",
      inputSchema: {
        type: z.enum(FOLLOWING_TYPES).describe("来源类型：github / rss / rsshub"),
        source: z
          .string()
          .describe("github 为 owner/repo 或仓库链接；rss 为订阅地址或页面链接；rsshub 为目标标识"),
        rsshubTarget: z.enum(RSSHUB_TARGETS).optional().describe("type=rsshub 时必填：目标平台"),
        name: z.string().max(100).optional().describe("展示名，不填时按订阅标题派生"),
        channelIds: z.array(z.string().min(1)).min(1, "至少选择一个推送通道").describe("推送通道 id，多选"),
        notify: z.boolean().optional().describe("推送开关，默认开"),
        includePrerelease: z.boolean().optional().describe("是否含预发布（仅 GitHub）"),
      },
    },
    async (args) => {
      try {
        const parsed = followingCreateSchema.parse(args)
        const uniqueChannelIds = [...new Set(parsed.channelIds)]
        const channelRows = await db.query.channels.findMany({
          where: and(inArray(channels.id, uniqueChannelIds), eq(channels.userId, ownerId)),
        })
        if (channelRows.length !== uniqueChannelIds.length) return fail("推送通道不存在")

        const address = await computeFollowingSource({
          type: parsed.type,
          source: parsed.source,
          rsshubTarget: parsed.rsshubTarget ?? null,
          rsshub: readRsshubConfig(getCloudflareContext().env),
        })
        const initial = await fetchInitialItems(address, parsed.type)

        const now = new Date().toISOString()
        const name =
          parsed.name?.trim() ||
          (parsed.type === "github"
            ? address.sourceLabel
            : stripPlatformSuffix(initial.feedTitle) ||
              safeHostname(address.fetchUrl ?? address.sourceUrl) ||
              address.sourceLabel)
        const row = {
          id: generateId(),
          userId: ownerId,
          name,
          type: parsed.type,
          sourceUrl: address.sourceUrl,
          sourceLabel: address.sourceLabel,
          rsshubTarget: address.rsshubTarget,
          rsshubIdentifier: address.rsshubIdentifier,
          targetId: "",
          notify: parsed.notify ?? true,
          includePrerelease: parsed.includePrerelease ?? false,
          status: "active" as const,
          createdAt: now,
          updatedAt: now,
        }
        await db.insert(followings).values(row)
        await db.insert(followingChannels).values(
          channelRows.map((channel) => ({
            followingId: row.id,
            channelId: channel.id,
          })),
        )
        await recordInitialItems(db, row.id, initial.items, new Date())
        return ok({
          ...sanitizeFollowingRow(row as Following),
          channels: channelRows.map((c) => ({ id: c.id, name: c.name, type: c.type })),
          initialItemCount: initial.items.length,
        })      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        if (error instanceof FeedError) return fail(error.message)
        return fail(error instanceof Error ? error.message : "创建失败")
      }
    },
  )

  server.registerTool(
    "update_following",
    {
      description:
        "更新关注（name / channelIds / notify / includePrerelease / resume / 源字段可选；改源时先拉取新源成功才重置已见记录并恢复追踪，源没变不碰已见记录）",
      inputSchema: {
        id: z.string().describe("关注 id"),
        name: z.string().min(1, "名称不能为空").max(100).optional(),
        channelIds: z
          .array(z.string().min(1))
          .min(1, "至少选择一个推送通道")
          .optional()
          .describe("整体替换所挂通道"),
        notify: z.boolean().optional().describe("推送开关"),
        includePrerelease: z.boolean().optional().describe("是否含预发布（仅 GitHub）"),
        resume: z.boolean().optional().describe("恢复已暂停/失效的关注"),
        type: z.enum(FOLLOWING_TYPES).optional().describe("改源时的来源类型"),
        source: z.string().optional().describe("改源时的来源输入"),
        rsshubTarget: z.enum(RSSHUB_TARGETS).optional().describe("改源时的 RSSHub 目标平台"),
      },
    },
    async ({ id, ...rest }) => {
      const following = await db.query.followings.findFirst({
        where: and(eq(followings.id, id), eq(followings.userId, ownerId)),
      })
      if (!following) return fail("关注不存在")
      try {
        const parsed = followingPatchSchema.parse(rest)
        const updates: Record<string, any> = { updatedAt: new Date().toISOString() }

        if (parsed.name !== undefined) updates.name = parsed.name
        if (parsed.channelIds !== undefined) {
          const uniqueChannelIds = [...new Set(parsed.channelIds)]
          const channelRows = await db.query.channels.findMany({
            where: and(inArray(channels.id, uniqueChannelIds), eq(channels.userId, ownerId)),
          })
          if (channelRows.length !== uniqueChannelIds.length) return fail("推送通道不存在")
          await db.delete(followingChannels).where(eq(followingChannels.followingId, id))
          await db.insert(followingChannels).values(
            channelRows.map((channel) => ({ followingId: id, channelId: channel.id })),
          )
        }
        if (parsed.notify !== undefined) updates.notify = parsed.notify
        if (parsed.includePrerelease !== undefined) updates.includePrerelease = parsed.includePrerelease

        const sourceTouched =
          parsed.type !== undefined || parsed.source !== undefined || parsed.rsshubTarget !== undefined
        if (sourceTouched) {
          const effectiveType = (parsed.type ?? following.type) as FollowingType
          const effectiveTarget: RssHubTarget | null | undefined =
            parsed.rsshubTarget ?? (effectiveType === "rsshub" ? (following.rsshubTarget as RssHubTarget | null) : null)
          let effectiveSource = parsed.source
          if (effectiveSource === undefined) {
            if (effectiveType === "github") effectiveSource = following.sourceLabel
            else if (effectiveType === "rss") effectiveSource = following.sourceUrl
            else effectiveSource = following.rsshubIdentifier ?? ""
          }
          const address = await computeFollowingSource({
            type: effectiveType,
            source: effectiveSource,
            rsshubTarget: effectiveTarget,
            rsshub: readRsshubConfig(getCloudflareContext().env),
          })

          if (followingSourceChanged(address, following)) {
            const initial = await fetchInitialItems(address, effectiveType)
            const now = new Date()
            await db.delete(followingItems).where(eq(followingItems.followingId, id))
            await recordInitialItems(db, id, initial.items, now)
            Object.assign(updates, {
              type: effectiveType,
              sourceUrl: address.sourceUrl,
              sourceLabel: address.sourceLabel,
              rsshubTarget: address.rsshubTarget,
              rsshubIdentifier: address.rsshubIdentifier,
              status: "active",
              consecutiveFailures: 0,
              lastError: null,
              etag: null,
              lastModified: null,
              lastCheckedAt: now.toISOString(),
              latestItemTitle: initial.items[0]?.title ?? null,
              latestItemUrl: initial.items[0]?.url ?? null,
            })
          }
        }

        if (parsed.resume) {
          updates.status = "active"
          updates.consecutiveFailures = 0
          updates.lastError = null
        }
        await db.update(followings).set(updates).where(eq(followings.id, id))
        const updated = await db.query.followings.findFirst({ where: eq(followings.id, id) })
        const [detail] = await attachFollowingChannels(db, [updated!])
        return ok({ ...sanitizeFollowingRow(detail), channels: detail.channels, latestItem: detail.latestItem ?? null })
      } catch (error) {
        if (error instanceof z.ZodError) return zodFail(error)
        if (error instanceof FeedError) return fail(error.message)
        return fail(error instanceof Error ? error.message : "更新失败")
      }
    },
  )

  server.registerTool(
    "delete_following",
    {
      description: "删除追踪关注（连同已见记录与通道关联）",
      inputSchema: { id: z.string().describe("关注 id") },
    },
    async ({ id }) => {
      const following = await db.query.followings.findFirst({
        where: and(eq(followings.id, id), eq(followings.userId, ownerId)),
      })
      if (!following) return fail("关注不存在")
      await db.delete(followings).where(eq(followings.id, id))
      return ok({ ok: true })
    },
  )

  server.registerTool(
    "toggle_following",
    {
      description: "切换关注的推送开关（静音/恢复推送，不影响检查与去重）",
      inputSchema: { id: z.string().describe("关注 id") },
    },
    async ({ id }) => {
      const following = await db.query.followings.findFirst({
        where: and(eq(followings.id, id), eq(followings.userId, ownerId)),
      })
      if (!following) return fail("关注不存在")
      const [row] = await db
        .update(followings)
        .set({ notify: !following.notify, updatedAt: new Date().toISOString() })
        .where(eq(followings.id, id))
        .returning()
      return ok(sanitizeFollowingRow(row))
    },
  )

  server.registerTool(
    "run_following",
    {
      description: "手动执行一次关注检查（忽略 30 分钟节流，成功后自动从暂停/失效恢复）",
      inputSchema: { id: z.string().describe("关注 id") },
    },
    async ({ id }) => {
      const following = await db.query.followings.findFirst({
        where: and(eq(followings.id, id), eq(followings.userId, ownerId)),
      })
      if (!following) return fail("关注不存在")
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
      const updated = await db.query.followings.findFirst({ where: eq(followings.id, id) })
      return ok({ result, following: updated ? sanitizeFollowingRow(updated) : null })
    },
  )

  server.registerTool(
    "test_rsshub",
    {
      description: "测试 RSSHub 实例连接（GET <实例地址>/healthz，使用部署注入的配置，不返回密钥）",
      inputSchema: {},
    },
    async () => {
      const config = readRsshubConfig(getCloudflareContext().env)
      if (!config) {
        return ok({
          ok: false,
          status: null,
          message: "未配置 RSSHub 实例：请在 GitHub 仓库机密里添加 RSSHUB_BASE_URL 并重新部署",
        })
      }
      const result = await testRsshubInstance(config.baseUrl, config.accessKey)
      return ok(result)
    },
  )

  server.registerTool(
    "get_status_page",
    {
      description: "获取状态页数据（与 /status 同口径）：活跃监控、总体状态、24h/30d 可用率、进行中故障、30 天故障记录",
      inputSchema: {},
    },
    async () => {
      return ok(await getStatusPageData(db))
    },
  )
}
