import { NextRequest, NextResponse } from "next/server"
import { and, eq, inArray } from "drizzle-orm"
import { z } from "zod"
import { requireOwner, zodErrorResponse } from "@/lib/api-auth"
import { getDb } from "@/lib/db"
import { getRetentionDays, setRetentionDays } from "@/lib/push-history"
import { channels } from "@/lib/db/schema/channels"
import { isValidHHMM } from "@/lib/channels/events"
import {
  getDailyReportConfig,
  setDailyReportConfig,
} from "@/lib/daily-report"
import {
  getWeeklyReportConfig,
  setWeeklyReportConfig,
} from "@/lib/weekly-report"
import {
  isAiCommandEnabled,
  MAX_AI_CUSTOM_PROMPT,
  setAiCommandEnabled,
  getAiCommandPrompt,
  setAiCommandPrompt,
  validateAiCustomPrompt,
} from "@/lib/commands/store"
import {
  getAiCommandModel,
  isValidAiModelName,
  MAX_AI_MODEL_NAME,
  setAiCommandModel,
} from "@/lib/commands/model"
import { isValidTimezone, getTimezone, setTimezone } from "@/lib/timezone"
import {
  getTaskIntervals,
  getTickIntervalMinutes,
  MAX_TASK_INTERVAL_MINUTES,
  SCHEDULED_TASK_KEYS,
  setTaskInterval,
  type ScheduledTaskKey,
} from "@/lib/task-schedule"

const retentionSchema = z.number().int().min(1, "保留天数至少 1 天").max(3650, "保留天数不能超过 3650 天")
const intervalSchema = z
  .number()
  .int()
  .min(1, "任务间隔至少 1 分钟")
  .max(MAX_TASK_INTERVAL_MINUTES, "任务间隔不能超过 43200 分钟")
const timeSchema = z.string().refine(isValidHHMM, "时间格式应为 HH:MM")

const taskIntervalsSchema = z.object(
  Object.fromEntries(SCHEDULED_TASK_KEYS.map((k) => [k, intervalSchema.optional()])) as Record<
    ScheduledTaskKey,
    z.ZodOptional<typeof intervalSchema>
  >,
)

const dailyReportSchema = z.object({
  enabled: z.boolean().optional(),
  time: timeSchema.optional(),
  channelIds: z.array(z.string().min(1)).optional(),
})

const weeklyReportSchema = z.object({
  enabled: z.boolean().optional(),
  weekday: z.number().int().min(0).max(6).optional(),
  time: timeSchema.optional(),
  channelIds: z.array(z.string().min(1)).optional(),
})

const updateSchema = z.object({
  pushHistoryRetentionDays: retentionSchema.optional(),
  taskIntervals: taskIntervalsSchema.optional(),
  dailyReport: dailyReportSchema.optional(),
  weeklyReport: weeklyReportSchema.optional(),
  aiCommandEnabled: z.boolean().optional(),
  aiCommandModel: z.string().optional(),
  aiCommandPrompt: z
    .string()
    .max(MAX_AI_CUSTOM_PROMPT, `自定义提示词不能超过 ${MAX_AI_CUSTOM_PROMPT} 字`)
    .optional(),
  timezone: z.string().optional(),
})

export async function GET() {
  const userId = await requireOwner()
  if (userId instanceof NextResponse) return userId
  const db = getDb()
  const tickIntervalMinutes = getTickIntervalMinutes()
  return NextResponse.json({
    pushHistoryRetentionDays: await getRetentionDays(db),
    tickIntervalMinutes,
    taskIntervals: await getTaskIntervals(db, tickIntervalMinutes),
    dailyReport: await getDailyReportConfig(db),
    weeklyReport: await getWeeklyReportConfig(db),
    aiCommandEnabled: await isAiCommandEnabled(db),
    aiCommandModel: await getAiCommandModel(db),
    aiCommandPrompt: await getAiCommandPrompt(db),
    timezone: await getTimezone(db),
  })
}

export async function POST(request: NextRequest) {
  const userId = await requireOwner()
  if (userId instanceof NextResponse) return userId
  try {
    const parsed = updateSchema.parse(await request.json())
    const hasRetention = parsed.pushHistoryRetentionDays !== undefined
    const hasAiToggle = parsed.aiCommandEnabled !== undefined
    const hasAiModel = parsed.aiCommandModel !== undefined
    const hasAiPrompt = parsed.aiCommandPrompt !== undefined
    const hasTimezone = parsed.timezone !== undefined && parsed.timezone.trim() !== ""
    const taskEntries = Object.entries(parsed.taskIntervals ?? {}).filter(
      (e): e is [ScheduledTaskKey, number] => typeof e[1] === "number",
    )
    const daily = parsed.dailyReport
    const dailyChannelIds = daily?.channelIds
    const weekly = parsed.weeklyReport
    const weeklyChannelIds = weekly?.channelIds
    if (
      !hasRetention &&
      !hasAiToggle &&
      !hasAiModel &&
      !hasAiPrompt &&
      !hasTimezone &&
      taskEntries.length === 0 &&
      !daily &&
      !weekly
    ) {
      return NextResponse.json({ error: "没有可保存的设置" }, { status: 400 })
    }
    if (hasTimezone && !isValidTimezone(parsed.timezone!)) {
      return NextResponse.json({ error: "时区格式非法" }, { status: 400 })
    }
    if (hasAiPrompt) {
      const promptError = validateAiCustomPrompt(parsed.aiCommandPrompt!)
      if (promptError) return NextResponse.json({ error: promptError }, { status: 400 })
    }
    if (hasAiModel && !isValidAiModelName(parsed.aiCommandModel!)) {
      return NextResponse.json(
        { error: `模型名不合法，最多 ${MAX_AI_MODEL_NAME} 个字符且只能包含字母、数字和 @ / . _ : -` },
        { status: 400 },
      )
    }
    const tickIntervalMinutes = getTickIntervalMinutes()
    for (const [, minutes] of taskEntries) {
      if (minutes < tickIntervalMinutes) {
        return NextResponse.json(
          { error: `任务间隔不能小于系统触发间隔 ${tickIntervalMinutes} 分钟` },
          { status: 400 },
        )
      }
    }
    const db = getDb()
    if (dailyChannelIds && dailyChannelIds.length > 0) {
      const owned = await db.query.channels.findMany({
        where: and(inArray(channels.id, [...new Set(dailyChannelIds)]), eq(channels.userId, userId)),
        columns: { id: true },
      })
      if (owned.length !== new Set(dailyChannelIds).size) {
        return NextResponse.json({ error: "日报通道不存在" }, { status: 400 })
      }
    }
    if (weeklyChannelIds && weeklyChannelIds.length > 0) {
      const owned = await db.query.channels.findMany({
        where: and(inArray(channels.id, [...new Set(weeklyChannelIds)]), eq(channels.userId, userId)),
        columns: { id: true },
      })
      if (owned.length !== new Set(weeklyChannelIds).size) {
        return NextResponse.json({ error: "每周报告通道不存在" }, { status: 400 })
      }
    }
    if (hasRetention) {
      await setRetentionDays(db, parsed.pushHistoryRetentionDays!)
    }
    if (hasAiToggle) {
      await setAiCommandEnabled(db, parsed.aiCommandEnabled!)
    }
    if (hasAiModel) {
      await setAiCommandModel(db, parsed.aiCommandModel!)
    }
    if (hasAiPrompt) {
      await setAiCommandPrompt(db, parsed.aiCommandPrompt!)
    }
    if (hasTimezone) {
      await setTimezone(db, parsed.timezone!)
    }
    for (const [task, minutes] of taskEntries) {
      await setTaskInterval(db, task, minutes)
    }
    if (daily) {
      const currentDaily = await getDailyReportConfig(db)
      await setDailyReportConfig(db, {
        enabled: daily.enabled ?? currentDaily.enabled,
        time: daily.time ?? currentDaily.time,
        channelIds: dailyChannelIds ?? currentDaily.channelIds,
      })
    }
    if (weekly) {
      const current = await getWeeklyReportConfig(db)
      await setWeeklyReportConfig(db, {
        enabled: weekly.enabled ?? current.enabled,
        weekday: weekly.weekday ?? current.weekday,
        time: weekly.time ?? current.time,
        channelIds: weeklyChannelIds ?? current.channelIds,
      })
    }
    return NextResponse.json({
      pushHistoryRetentionDays: await getRetentionDays(db),
      tickIntervalMinutes,
      taskIntervals: await getTaskIntervals(db, tickIntervalMinutes),
      dailyReport: await getDailyReportConfig(db),
      weeklyReport: await getWeeklyReportConfig(db),
      aiCommandEnabled: await isAiCommandEnabled(db),
      aiCommandModel: await getAiCommandModel(db),
      aiCommandPrompt: await getAiCommandPrompt(db),
      timezone: await getTimezone(db),
    })
  } catch (error) {
    if (error instanceof z.ZodError) return zodErrorResponse(error)
    console.error("[SETTINGS_POST]", error)
    return NextResponse.json({ error: "保存失败" }, { status: 500 })
  }
}
