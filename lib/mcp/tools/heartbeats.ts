import { z } from "zod"
import { and, desc, eq } from "drizzle-orm"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { heartbeats } from "@/lib/db/schema/monitors"
import { isValidCron, cronNextAfter } from "@/lib/monitors/cron"
import { generateId } from "@/lib/utils"
import type { McpContext } from "../context"
import { targetOwnedByUser } from "@/lib/target-ownership"
import { ok, fail, zodFail } from "../tool-result"

const heartbeatCreateSchema = z.object({
  name: z.string().min(1, "名称不能为空").max(100),
  cron: z.string().min(1, "cron 表达式不能为空"),
  targetType: z.enum(["endpoint"]).optional().nullable(),
  targetId: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
})

const heartbeatPatchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  cron: z.string().min(1).optional(),
  targetType: z.enum(["endpoint"]).nullable().optional(),
  targetId: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
})

export function registerHeartbeatTools(server: McpServer, ctx: McpContext) {
  const { db, ownerId } = ctx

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
        targetType: z.enum(["endpoint"]).optional().nullable(),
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
        if (!(await targetOwnedByUser(db, ownerId, parsed.targetId ?? null))) return fail("推送目标不存在")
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
        targetType: z.enum(["endpoint"]).nullable().optional(),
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
        if (parsed.targetId !== undefined && !(await targetOwnedByUser(db, ownerId, parsed.targetId))) {
          return fail("推送目标不存在")
        }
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
}
