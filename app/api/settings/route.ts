import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireUserId } from "@/lib/api-auth"
import { getDb } from "@/lib/db"
import { getRetentionDays, setRetentionDays } from "@/lib/push-history"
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

const taskIntervalsSchema = z.object(
  Object.fromEntries(SCHEDULED_TASK_KEYS.map((k) => [k, intervalSchema.optional()])) as Record<
    ScheduledTaskKey,
    z.ZodOptional<typeof intervalSchema>
  >,
)

const updateSchema = z.object({
  pushHistoryRetentionDays: retentionSchema.optional(),
  taskIntervals: taskIntervalsSchema.optional(),
})

export async function GET() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  const tickIntervalMinutes = getTickIntervalMinutes()
  return NextResponse.json({
    pushHistoryRetentionDays: await getRetentionDays(db),
    tickIntervalMinutes,
    taskIntervals: await getTaskIntervals(db, tickIntervalMinutes),
  })
}

export async function POST(request: NextRequest) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  try {
    const parsed = updateSchema.parse(await request.json())
    const hasRetention = parsed.pushHistoryRetentionDays !== undefined
    const taskEntries = Object.entries(parsed.taskIntervals ?? {}).filter(
      (e): e is [ScheduledTaskKey, number] => typeof e[1] === "number",
    )
    if (!hasRetention && taskEntries.length === 0) {
      return NextResponse.json({ error: "没有可保存的设置" }, { status: 400 })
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
    if (hasRetention) {
      await setRetentionDays(db, parsed.pushHistoryRetentionDays!)
    }
    for (const [task, minutes] of taskEntries) {
      await setTaskInterval(db, task, minutes)
    }
    return NextResponse.json({
      pushHistoryRetentionDays: await getRetentionDays(db),
      tickIntervalMinutes,
      taskIntervals: await getTaskIntervals(db, tickIntervalMinutes),
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    console.error("[SETTINGS_POST]", error)
    return NextResponse.json({ error: "保存失败" }, { status: 500 })
  }
}
