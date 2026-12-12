"use client"

import { Fragment, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { PageHeader } from "@/components/shell/page-header"
import { SettingsRow, SettingsSection } from "./settings-layout"
import {
  formatIntervalMinutes,
  SCHEDULED_TASKS,
  taskIntervalOptions,
  type ScheduledTaskKey,
  type TaskIntervals,
} from "@/lib/task-schedule"
import { WEEKDAY_LABELS, type WeeklyReportConfig } from "@/lib/weekly-report"
import { setActiveTimezone, timezoneChoices } from "@/lib/timezone"

const CHANNEL_KEEPALIVE_TASK_KEYS: ScheduledTaskKey[] = ["weixin_poll", "cmcc_poll", "qq_poll"]

export function SettingsManager({
  initialRetentionDays,
  initialTaskIntervals,
  tickIntervalMinutes,
  initialDigestTime,
  initialWeeklyReport,
  channels,
  initialAiCommandEnabled,
  initialTimezone,
}: {
  initialRetentionDays: number
  initialTaskIntervals: TaskIntervals
  tickIntervalMinutes: number
  initialDigestTime: string
  initialWeeklyReport: WeeklyReportConfig
  channels: { id: string; name: string; type: string }[]
  initialAiCommandEnabled: boolean
  initialTimezone: string
}) {
  const router = useRouter()
  const [days, setDays] = useState(String(initialRetentionDays))
  const [intervals, setIntervals] = useState<TaskIntervals>(initialTaskIntervals)
  const [digestTime, setDigestTime] = useState(initialDigestTime)
  const [weekly, setWeekly] = useState<WeeklyReportConfig>(initialWeeklyReport)
  const [aiCommandEnabled, setAiCommandEnabled] = useState(initialAiCommandEnabled)
  const [timezone, setTimezone] = useState(initialTimezone)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const options = taskIntervalOptions(tickIntervalMinutes)
  const zoneOptions = timezoneChoices()

  function toggleWeeklyChannel(id: string, checked: boolean) {
    setWeekly((prev) => ({
      ...prev,
      channelIds: checked ? [...prev.channelIds, id] : prev.channelIds.filter((x) => x !== id),
    }))
  }

  async function save() {
    setBusy(true)
    setMessage("")
    try {
      const value = Number.parseInt(days, 10)
      if (!Number.isFinite(value) || value < 1) throw new Error("保留天数至少 1 天")
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pushHistoryRetentionDays: value,
          taskIntervals: intervals,
          digestTime,
          aiCommandEnabled,
          timezone,
          weeklyReport: {
            enabled: weekly.enabled,
            weekday: weekly.weekday,
            time: weekly.time,
            channelIds: weekly.channelIds,
          },
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as any
        throw new Error(data.error || "保存失败")
      }
      setActiveTimezone(timezone)
      router.refresh()
      setMessage("已保存")
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "保存失败")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="系统设置"
        actions={
          <Button size="sm" disabled={busy} onClick={save}>
            保存
          </Button>
        }
      />
      <div className="mx-auto max-w-3xl space-y-4">
        <SettingsSection title="通用">
          <SettingsRow
            label="时区"
            hint={
              <p>全站时间显示与每日/每周时刻按此时区解释，跨夏令时按 IANA 规则换算，数据存储与系统运行保持 UTC，修改时区不影响已有数据</p>
            }
          >
            <Select value={timezone} onValueChange={setTimezone}>
              <SelectTrigger className="h-9 w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {zoneOptions.map((zone) => (
                  <SelectItem key={zone.value} value={zone.value}>
                    {zone.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsRow>
          <SettingsRow
            label="AI 识别自然语言指令"
            htmlFor="ai-command"
            hint={
              <>
                <p>开启后渠道消息里的自然语言也能识别为指令</p>
                <p>关闭后只有精确指令（帮助/状态/监控/追踪/确认/静默/恢复）生效，无法识别的消息只回复帮助提示</p>
              </>
            }
          >
            <Switch
              id="ai-command"
              checked={aiCommandEnabled}
              onCheckedChange={setAiCommandEnabled}
            />
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title="摘要与报告">
          <SettingsRow
            label="每日摘要时间"
            htmlFor="digest-time"
            hint={
              <>
                <p>开启「每日摘要」的追踪把新条目攒到该时间，每条追踪合成一条推送</p>
                <p>按设置时区判断，无新条目不推送</p>
              </>
            }
          >
            <Input
              id="digest-time"
              type="time"
              className="h-9 w-32"
              value={digestTime}
              onChange={(e) => setDigestTime(e.target.value)}
            />
          </SettingsRow>
          <SettingsRow
            label="每周报告"
            htmlFor="weekly-report"
            hint={
              <>
                <p>到点把本周推送成败、追踪新条目、监控故障恢复与心跳超时汇总成一条</p>
                <p>按设置时区判断，数据全空不推送</p>
              </>
            }
          >
            <Switch
              id="weekly-report"
              checked={weekly.enabled}
              onCheckedChange={(v) => setWeekly((prev) => ({ ...prev, enabled: v }))}
            />
          </SettingsRow>
          <SettingsRow label="发送星期">
            <Select
              value={String(weekly.weekday)}
              onValueChange={(v) =>
                setWeekly((prev) => ({ ...prev, weekday: Number.parseInt(v, 10) }))
              }
            >
              <SelectTrigger className="h-9 w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WEEKDAY_LABELS.map((label, i) => (
                  <SelectItem key={label} value={String(i)}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsRow>
          <SettingsRow label="发送时间">
            <Input
              type="time"
              className="h-9 w-28"
              value={weekly.time}
              onChange={(e) => setWeekly((prev) => ({ ...prev, time: e.target.value }))}
            />
          </SettingsRow>
          <SettingsRow label="目标通道">
            {channels.length === 0 ? (
              <p className="text-xs text-muted-foreground">还没有通知通道，请先在「通道」页创建</p>
            ) : (
              <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                {channels.map((c) => (
                  <label
                    key={c.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-kumo-hairline px-3 py-2"
                  >
                    <Checkbox
                      checked={weekly.channelIds.includes(c.id)}
                      onCheckedChange={(checked) => toggleWeeklyChannel(c.id, checked === true)}
                    />
                    <span className="min-w-0 truncate text-sm">{c.name}</span>
                  </label>
                ))}
              </div>
            )}
          </SettingsRow>
        </SettingsSection>
        <SettingsSection
          title="任务频率"
          hint={
            <>
              <p>系统每 {tickIntervalMinutes} 分钟触发一次，任务间隔下限 {tickIntervalMinutes} 分钟</p>
              <p>修改触发频率需调整仓库机密 CRON_INTERVAL_MINUTES 并重新部署</p>
            </>
          }
        >
          {SCHEDULED_TASKS.map((t, i) => (
            <Fragment key={t.key}>
              {i === 0 || t.key === CHANNEL_KEEPALIVE_TASK_KEYS[0] ? (
                <h3 className="text-sm font-semibold text-foreground">
                  {CHANNEL_KEEPALIVE_TASK_KEYS.includes(t.key) ? "通道保活" : "系统任务"}
                </h3>
              ) : null}
              <SettingsRow label={t.label}>
                <Select
                  value={String(intervals[t.key])}
                  onValueChange={(v) =>
                    setIntervals((prev) => ({ ...prev, [t.key]: Number.parseInt(v, 10) } as TaskIntervals))
                  }
                >
                  <SelectTrigger className="h-9 w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((m) => (
                      <SelectItem key={m} value={String(m)}>
                        {formatIntervalMinutes(m)}
                        {m === tickIntervalMinutes ? "（下限）" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingsRow>
            </Fragment>
          ))}
        </SettingsSection>
        <SettingsSection title="数据保留">
          <SettingsRow
            label="推送历史保留天数"
            htmlFor="retention-days"
            hint={<p>过期记录由定时任务自动清理</p>}
          >
            <Input
              id="retention-days"
              type="number"
              min={1}
              className="h-9 w-28"
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
            <span className="text-sm text-muted-foreground">天</span>
          </SettingsRow>
        </SettingsSection>
        {message ? <p className="text-xs text-muted-foreground">{message}</p> : null}
      </div>
    </div>
  )
}
