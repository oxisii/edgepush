"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { InfoHint } from "@/components/shell/info-hint"
import { PageHeader } from "@/components/shell/page-header"
import {
  formatIntervalMinutes,
  SCHEDULED_TASKS,
  taskIntervalOptions,
  type TaskIntervals,
} from "@/lib/task-schedule"
import { WEEKDAY_LABELS, type WeeklyReportConfig } from "@/lib/weekly-report"
import { setActiveTimezone, timezoneChoices } from "@/lib/timezone"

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
      <div className="space-y-4">
        <div className="kumo-panel max-w-md p-4">
          <div className="space-y-2">
            <Label>时区</Label>
            <Select value={timezone} onValueChange={setTimezone}>
              <SelectTrigger className="h-9 w-full">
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
            <p className="text-xs text-muted-foreground">
              全站时间显示与每日/每周时刻按此时区解释，跨夏令时按 IANA 规则换算，数据存储与系统运行保持 UTC，修改时区不影响已有数据
            </p>
          </div>
        </div>
        <div className="kumo-panel max-w-md p-4">
          <div className="space-y-2">
            <Label htmlFor="retention-days">推送历史保留天数</Label>
            <div className="flex items-center gap-2">
              <Input
                id="retention-days"
                type="number"
                min={1}
                className="h-9 w-32"
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
              <span className="text-sm text-muted-foreground">天，过期记录由定时任务自动清理</span>
            </div>
          </div>
        </div>
        <div className="kumo-panel max-w-md p-4">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="digest-time">每日摘要时间</Label>
              <InfoHint>
                <p>开启「每日摘要」的追踪把新条目攒到该时间，每条追踪合成一条推送</p>
                <p>按新加坡时间判断，无新条目不推送</p>
              </InfoHint>
            </div>
            <Input
              id="digest-time"
              type="time"
              className="h-9 w-32"
              value={digestTime}
              onChange={(e) => setDigestTime(e.target.value)}
            />
          </div>
        </div>
        <div className="kumo-panel max-w-md p-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Switch
                id="weekly-report"
                checked={weekly.enabled}
                onCheckedChange={(v) => setWeekly((prev) => ({ ...prev, enabled: v }))}
              />
              <Label htmlFor="weekly-report">每周报告</Label>
              <InfoHint>
                <p>到点把本周推送成败、追踪新条目、监控故障恢复与心跳超时汇总成一条</p>
                <p>按新加坡时间判断，数据全空不推送</p>
              </InfoHint>
            </div>
            <div className="flex items-center gap-2">
              <Label className="w-14 shrink-0">时间</Label>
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
              <Input
                type="time"
                className="h-9 w-28"
                value={weekly.time}
                onChange={(e) => setWeekly((prev) => ({ ...prev, time: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>目标通道</Label>
              {channels.length === 0 ? (
                <p className="text-xs text-muted-foreground">还没有通知通道，请先在「通道」页创建</p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
            </div>
          </div>
        </div>
        <div className="kumo-panel max-w-md p-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Switch
                id="ai-command"
                checked={aiCommandEnabled}
                onCheckedChange={setAiCommandEnabled}
              />
              <Label htmlFor="ai-command">AI 识别渠道自然语言指令</Label>
            </div>
            <p className="text-xs text-muted-foreground">
              关闭后只有精确指令（帮助/状态/监控/追踪/确认/静默/恢复）生效，无法识别的消息只回复帮助提示
            </p>
          </div>
        </div>
        <div className="kumo-panel max-w-md p-4">
          <div className="space-y-3">
            <div>
              <Label>系统任务频率</Label>
              <p className="text-xs text-muted-foreground">
                系统每 {tickIntervalMinutes} 分钟触发一次，任务间隔下限 {tickIntervalMinutes} 分钟；修改触发频率需调整仓库机密 CRON_INTERVAL_MINUTES 并重新部署
              </p>
            </div>
            {SCHEDULED_TASKS.map((t) => (
              <div key={t.key} className="flex items-center gap-2">
                <Label className="w-32 shrink-0">{t.label}</Label>
                <Select
                  value={String(intervals[t.key])}
                  onValueChange={(v) =>
                    setIntervals((prev) => ({ ...prev, [t.key]: Number.parseInt(v, 10) } as TaskIntervals))
                  }
                >
                  <SelectTrigger className="h-9 w-32">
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
              </div>
            ))}
          </div>
        </div>
        {message ? <p className="text-xs text-muted-foreground">{message}</p> : null}
      </div>
    </div>
  )
}
