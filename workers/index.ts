// @ts-ignore generated at OpenNext build time
import { default as handler } from "../.open-next/worker.js"
import { drizzle } from "drizzle-orm/d1"
import * as schema from "../lib/db/schema"
import { pollWeixinChannels } from "../lib/weixin/poll"
import { pollCmccChannels } from "../lib/cmcc/poll"
import { maybeAutoResumeMute } from "../lib/commands/reply"
import {
  runMonitorSweep,
  runPendingRechecks,
} from "../lib/monitors/run"
import { runHeartbeatSweep } from "../lib/monitors/heartbeats"
import { runScheduledPushes } from "../lib/schedules/run"
import { runFollowingSweep } from "../lib/following/run"
import { readRsshubConfig } from "../lib/following/rsshub-config"
import { cleanupExpiredPushHistory } from "../lib/push-history"
import { runDigestDelivery } from "../lib/digest"
import { runWeeklyReportTask } from "../lib/weekly-report"
import {
  getTaskIntervals,
  getTaskLastRun,
  getTickIntervalMinutes,
  isTaskDue,
  markTaskRan,
  type ScheduledTaskKey,
} from "../lib/task-schedule"

export { CmccGateway } from "./do/cmcc-gateway"
export { QqGateway } from "./do/qq-gateway"

export default {
  fetch: handler.fetch,

  async scheduled(_controller: ScheduledController, env: CloudflareEnv, ctx: ExecutionContext) {
    const db = drizzle(env.DB, { schema })
    const now = new Date()
    const tickMinutes = getTickIntervalMinutes(env)
    const intervals = await getTaskIntervals(db, tickMinutes)

    const runTask = async (task: string, intervalMinutes: number, fn: () => Promise<unknown>) => {
      try {
        const lastRun = await getTaskLastRun(db, task)
        if (!isTaskDue(lastRun, intervalMinutes, now)) return
      } catch (error) {
        console.warn(`[tasks] read last run failed for ${task}, running anyway`, error)
      }
      try {
        await fn()
      } catch (error) {
        console.warn(`[tasks] ${task} failed`, error)
      } finally {
        await markTaskRan(db, task, now).catch((error) => {
          console.warn(`[tasks] mark last run failed for ${task}`, error)
        })
      }
    }

    const task = (key: ScheduledTaskKey, fn: () => Promise<unknown>) =>
      runTask(key, intervals[key], fn)

    // 追踪（GitHub 新版本 / RSS / RSSHub）：按 lastCheckedAt 错峰，每个关注最多每 30 分钟一次
    ctx.waitUntil(task("following", () => runFollowingSweep(db, now, readRsshubConfig(env))))
    ctx.waitUntil(
      task("monitor", async () => {
        await runMonitorSweep(db, now)
        await runPendingRechecks(db, now)
      }),
    )
    ctx.waitUntil(task("heartbeat", () => runHeartbeatSweep(db, now)))
    ctx.waitUntil(task("scheduled_push", () => runScheduledPushes(db, now)))
    ctx.waitUntil(task("history_cleanup", () => cleanupExpiredPushHistory(db, now)))
<<<<<<< HEAD
    ctx.waitUntil(task("digest_delivery", () => runDigestDelivery(db, now)))
    ctx.waitUntil(task("weekly_report", () => runWeeklyReportTask(db, now)))
    ctx.waitUntil(runTask(WEIXIN_POLL_TASK_KEY, WEIXIN_POLL_INTERVAL_MINUTES, () => pollWeixinChannels(env)))
=======
    ctx.waitUntil(task("weixin_poll", () => pollWeixinChannels(env)))
    ctx.waitUntil(task("cmcc_poll", () => pollCmccChannels(env)))
    ctx.waitUntil(
      maybeAutoResumeMute(db, env, now.getTime()).catch((error) => {
        console.warn("[tasks] auto resume mute failed", error)
      }),
    )
>>>>>>> 05332bc (feat: Claw 渠道指令体系（帮助/状态/监控/追踪/确认/静默/恢复）+ AI 意图识别 + QQ webhook 回调 + CMCC 短连轮询)
  },
} satisfies ExportedHandler<CloudflareEnv>
