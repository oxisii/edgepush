import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { getRetentionDays } from "@/lib/push-history"
import { getTaskIntervals, getTickIntervalMinutes } from "@/lib/task-schedule"
<<<<<<< HEAD
import { getDigestTime } from "@/lib/digest"
import { getWeeklyReportConfig, type WeeklyReportConfig } from "@/lib/weekly-report"
import { channels } from "@/lib/db/schema/channels"
import { eq } from "drizzle-orm"
=======
import { isAiCommandEnabled } from "@/lib/commands/store"
>>>>>>> 05332bc (feat: Claw 渠道指令体系（帮助/状态/监控/追踪/确认/静默/恢复）+ AI 意图识别 + QQ webhook 回调 + CMCC 短连轮询)
import { SettingsManager } from "./settings-manager"

export const dynamic = "force-dynamic"

export default async function SettingsPage() {
  const session = await auth()
  const db = getDb()
  const retentionDays = await getRetentionDays(db)
  const tickIntervalMinutes = getTickIntervalMinutes()
  const taskIntervals = await getTaskIntervals(db, tickIntervalMinutes)
<<<<<<< HEAD
  const digestTime = await getDigestTime(db)
  const weeklyReport: WeeklyReportConfig = await getWeeklyReportConfig(db)
  const channelList = session?.user?.id
    ? await db.query.channels.findMany({
        where: eq(channels.userId, session.user.id),
        columns: { id: true, name: true, type: true },
        orderBy: (channels, { desc }) => [desc(channels.createdAt)],
      })
    : []
=======
  const aiCommandEnabled = await isAiCommandEnabled(db)
>>>>>>> 05332bc (feat: Claw 渠道指令体系（帮助/状态/监控/追踪/确认/静默/恢复）+ AI 意图识别 + QQ webhook 回调 + CMCC 短连轮询)

  return (
    <SettingsManager
      initialRetentionDays={retentionDays}
      initialTaskIntervals={taskIntervals}
      tickIntervalMinutes={tickIntervalMinutes}
<<<<<<< HEAD
      initialDigestTime={digestTime}
      initialWeeklyReport={weeklyReport}
      channels={channelList}
=======
      initialAiCommandEnabled={aiCommandEnabled}
>>>>>>> 05332bc (feat: Claw 渠道指令体系（帮助/状态/监控/追踪/确认/静默/恢复）+ AI 意图识别 + QQ webhook 回调 + CMCC 短连轮询)
    />
  )
}
