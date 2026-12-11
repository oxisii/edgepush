// @ts-ignore generated at OpenNext build time
import { default as handler } from "../.open-next/worker.js"
import { drizzle } from "drizzle-orm/d1"
import * as schema from "../lib/db/schema"
import { pollWeixinChannels } from "../lib/weixin/poll"
import {
  runHeartbeatSweep,
  runMonitorSweep,
  runPendingRechecks,
  runScheduledPushes,
} from "../lib/monitors/run"
import { runFollowingSweep } from "../lib/following/run"
import { readRsshubConfig } from "../lib/following/rsshub-config"
import { cleanupExpiredPushHistory } from "../lib/push-history"
import {
  getTaskIntervals,
  getTaskLastRun,
  getTickIntervalMinutes,
  isTaskDue,
  markTaskRan,
  WEIXIN_POLL_INTERVAL_MINUTES,
  WEIXIN_POLL_TASK_KEY,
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
    // 监控巡检 + pending 复查（复查并入监控任务，随监控间隔走）
    ctx.waitUntil(
      task("monitor", async () => {
        await runMonitorSweep(db, now)
        await runPendingRechecks(db, now)
      }),
    )
    ctx.waitUntil(task("heartbeat", () => runHeartbeatSweep(db, now)))
    ctx.waitUntil(task("scheduled_push", () => runScheduledPushes(db, now)))
    // 推送历史过期清理：只删过期记录
    ctx.waitUntil(task("history_cleanup", () => cleanupExpiredPushHistory(db, now)))
    // 个人微信轮询：固定节奏，不在系统设置面开放
    ctx.waitUntil(runTask(WEIXIN_POLL_TASK_KEY, WEIXIN_POLL_INTERVAL_MINUTES, () => pollWeixinChannels(env)))
  },
} satisfies ExportedHandler<CloudflareEnv>
