import { z } from "zod"
import { and, desc, eq } from "drizzle-orm"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { endpoints, insertEndpointSchema } from "@/lib/db/schema/endpoints"
import type { Channel } from "@/lib/db/schema/channels"
import { listPushHistory, PUSH_SOURCE_TYPES } from "@/lib/push-history"
import { generateId } from "@/lib/utils"
import type { McpContext } from "../context"
import { ok, fail, zodFail } from "../tool-result"
import { sanitizeChannel } from "../sanitize"

export function registerEndpointTools(server: McpServer, ctx: McpContext) {
  const { db, ownerId } = ctx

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
    "list_push_history",
    {
      description: "查询推送历史记录（时间倒序），可按来源类型与成败筛选，不含任何密钥",
      inputSchema: {
        sourceType: z.enum(PUSH_SOURCE_TYPES).optional().describe("来源类型：endpoint/bark/mcp/following/monitor/schedule/integration/channel_test/digest/weekly_report"),
        ok: z.boolean().optional().describe("只看成功或失败"),
        limit: z.number().int().min(1).max(200).optional().describe("返回条数，默认 50"),
      },
    },
    async ({ sourceType, ok: okFilter, limit }) => {
      const rows = await listPushHistory(db, ownerId, {
        sourceType,
        ok: okFilter,
        limit: limit ?? 50,
      })
      return ok(rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        sourceType: r.sourceType,
        sourceLabel: r.sourceLabel,
        title: r.title,
        summary: r.summary,
        ok: r.ok,
        channels: JSON.parse(r.channels || "[]"),
        ip: r.ip,
        userAgent: r.userAgent,
      })))
    },
  )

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
}
