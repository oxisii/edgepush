"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PageHeader } from "@/components/shell/page-header"

export function SettingsManager({
  initialRetentionDays,
}: {
  initialRetentionDays: number
}) {
  const [days, setDays] = useState(String(initialRetentionDays))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")

  async function save() {
    setBusy(true)
    setMessage("")
    try {
      const value = Number.parseInt(days, 10)
      if (!Number.isFinite(value) || value < 1) throw new Error("保留天数至少 1 天")
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pushHistoryRetentionDays: value }),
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
          {message ? (
            <p className="text-xs text-muted-foreground">{message}</p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
