// @ts-ignore generated at OpenNext build time
import { default as handler } from "../.open-next/worker.js"
import { drizzle } from "drizzle-orm/d1"
import * as schema from "../lib/db/schema"
import { pollWeixinChannels } from "../lib/weixin/poll"
import { runMonitorSweep, runMinuteSweep } from "../lib/monitors/run"
import { runFollowingSweep } from "../lib/following/run"
import { readRsshubConfig } from "../lib/following/rsshub-config"
import { cleanupExpiredPushHistory } from "../lib/push-history"

export { CmccGateway } from "./do/cmcc-gateway"
export { QqGateway } from "./do/qq-gateway"

export default {
  fetch: handler.fetch,

  async scheduled(controller: ScheduledController, env: CloudflareEnv, ctx: ExecutionContext) {
    const db = drizzle(env.DB, { schema })
    const cron = controller.cron

    // 每分钟：pending 复查 + 心跳到期检查 + 到点定时推送
    if (cron === "* * * * *") {
      ctx.waitUntil(
        runMinuteSweep(db).catch((error) => {
          console.warn("minute sweep failed", error)
        }),
      )
      return
    }

    // 每 5 分钟：监控巡检 + 证书/域名到期 + 个人微信轮询
    // 兜底：账号 cron 上限挂不上每分钟触发器时，5 分钟巡检里也跑一次分钟任务（复查/心跳/定时），粒度变 5 分钟
    ctx.waitUntil(
      runMinuteSweep(db).catch((error) => {
        console.warn("minute sweep failed", error)
      }),
    )
    ctx.waitUntil(
      pollWeixinChannels(env).catch((error) => {
        console.warn("weixin scheduled poll failed", error)
      }),
    )
    ctx.waitUntil(
      runMonitorSweep(db).catch((error) => {
        console.warn("monitor sweep failed", error)
      }),
    )
    // 追踪（GitHub 新版本 / RSS / RSSHub）：按 lastCheckedAt 错峰，每个关注最多每 30 分钟一次
    ctx.waitUntil(
      runFollowingSweep(db, new Date(), readRsshubConfig(env)).catch((error) => {
        console.warn("following sweep failed", error)
      }),
    )
    // 推送历史过期清理：只删过期记录
    ctx.waitUntil(
      cleanupExpiredPushHistory(db).catch((error) => {
        console.warn("push history cleanup failed", error)
      }),
    )
  },
} satisfies ExportedHandler<CloudflareEnv>
