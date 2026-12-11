"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/shell/page-header"
import {
  formatIntervalMinutes,
  SCHEDULED_TASKS,
  taskIntervalOptions,
  type TaskIntervals,
} from "@/lib/task-schedule"

export function SettingsManager({
  initialRetentionDays,
  initialTaskIntervals,
  tickIntervalMinutes,
}: {
  initialRetentionDays: number
  initialTaskIntervals: TaskIntervals
  tickIntervalMinutes: number
}) {
  const [days, setDays] = useState(String(initialRetentionDays))
  const [intervals, setIntervals] = useState<TaskIntervals>(initialTaskIntervals)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const options = taskIntervalOptions(tickIntervalMinutes)

  async function save() {
    setBusy(true)
    setMessage("")
    try {
      const value = Number.parseInt(days, 10)
      if (!Number.isFinite(value) || value < 1) throw new Error("保留天数至少 1 天")
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pushHistoryRetentionDays: value, taskIntervals: intervals }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as any
        throw new Error(data.error || "保存失败")
      }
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
