"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table"
import { TablePanel } from "@/components/shell/table-panel"
import { formatDate } from "@/lib/utils"
import type { Heartbeat } from "@/lib/db/schema/monitors"

interface Target {
  id: string
  name: string
}

interface FormState {
  name: string
  cron: string
  targetType: string
  targetId: string
}

const emptyForm: FormState = { name: "", cron: "*/5 * * * *", targetType: "", targetId: "" }

export function HeartbeatsManager({
  initial,
  endpoints,
  groups,
}: {
  initial: Heartbeat[]
  endpoints: Target[]
  groups: Target[]
}) {
  const router = useRouter()
  const [list, setList] = useState<Heartbeat[]>(initial)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Heartbeat | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  function openCreate() {
    setEditing(null)
    setForm({ ...emptyForm })
    setError("")
    setOpen(true)
  }

  function openEdit(h: Heartbeat) {
    setEditing(h)
    setForm({
      name: h.name,
      cron: h.cron,
      targetType: h.targetType ?? "",
      targetId: h.targetId ?? "",
    })
    setError("")
    setOpen(true)
  }

  async function submit() {
    setBusy(true)
    setError("")
    try {
      const body = {
        name: form.name,
        cron: form.cron,
        targetType: form.targetType || null,
        targetId: form.targetType ? form.targetId : null,
      }
      const res = await fetch(
        editing ? `/api/monitors/heartbeats/${editing.id}` : "/api/monitors/heartbeats",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      )
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as any
        throw new Error(data.error || "保存失败")
      }
      setOpen(false)
      router.refresh()
      setList(await fetch("/api/monitors/heartbeats").then((r) => r.json() as Promise<any>))
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败")
    } finally {
      setBusy(false)
    }
  }

  async function remove(h: Heartbeat) {
    if (!window.confirm(`确认删除心跳「${h.name}」？`)) return
    await fetch(`/api/monitors/heartbeats/${h.id}`, { method: "DELETE" })
    router.refresh()
    setList((prev) => prev.filter((x) => x.id !== h.id))
  }

  const targetOptions = form.targetType === "group" ? groups : endpoints

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Button size="sm" onClick={openCreate}>新建心跳</Button>
      </div>
      {list.length === 0 ? (
        <div className="kumo-panel flex min-h-[160px] items-center justify-center px-4 py-10 text-sm text-muted-foreground">
          还没有心跳监控
        </div>
      ) : (
        <TablePanel minWidthClass="lg:min-w-[820px]">
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead className="hidden sm:table-cell">cron</TableHead>
              <TableHead className="hidden sm:table-cell">下次到期</TableHead>
              <TableHead className="hidden sm:table-cell">上次打卡</TableHead>
              <TableHead className="hidden sm:table-cell">打卡地址</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((h) => (
              <TableRow key={h.id}>
                <TableCell className="font-medium text-foreground">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{h.name}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground sm:hidden">
                    <span className="font-mono">{h.cron}</span>
                    <span>{formatDate(h.nextDueAt)}</span>
                    <span>{h.lastPingAt ? formatDate(h.lastPingAt) : "从未打卡"}</span>
                    <span className="truncate font-mono">/hb/{h.id}</span>
                  </div>
                </TableCell>
                <TableCell className="hidden font-mono text-xs text-muted-foreground sm:table-cell">{h.cron}</TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(h.nextDueAt)}</TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">
                  {h.lastPingAt ? formatDate(h.lastPingAt) : "从未打卡"}
                </TableCell>
                <TableCell className="hidden font-mono text-xs text-muted-foreground sm:table-cell">/hb/{h.id}</TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1 sm:gap-2">
                    <Button size="sm" variant="outline" className="px-1.5 sm:px-2.5" onClick={() => openEdit(h)}>编辑</Button>
                    <Button size="sm" variant="destructive" className="px-1.5 sm:px-2.5" onClick={() => remove(h)}>删除</Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </TablePanel>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{editing ? "编辑心跳" : "新建心跳"}</DialogTitle>
            <DialogDescription>
              到点未收到 GET /hb/:id 打卡即推送一次（挂着期间不重复推）。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label>名称</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="每小时备份" />
            </div>
            <div className="grid gap-1.5">
              <Label>cron 表达式（分 时 日 月 周）</Label>
              <Input
                className="font-mono text-xs"
                value={form.cron}
                onChange={(e) => setForm({ ...form, cron: e.target.value })}
                placeholder="*/5 * * * *"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>推送目标类型</Label>
                <Select value={form.targetType || "none"} onValueChange={(v) => setForm({ ...form, targetType: v === "none" ? "" : v, targetId: "" })}>
                  <SelectTrigger><SelectValue placeholder="不推送" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">不推送</SelectItem>
                    <SelectItem value="endpoint">推送接口</SelectItem>
                    <SelectItem value="group">推送接口组</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>目标</Label>
                <Select value={form.targetId || "none"} onValueChange={(v) => setForm({ ...form, targetId: v === "none" ? "" : v })} disabled={!form.targetType}>
                  <SelectTrigger><SelectValue placeholder="选择目标" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">不选择</SelectItem>
                    {targetOptions.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>取消</Button>
            <Button onClick={submit} disabled={busy}>{busy ? "保存中…" : "保存"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
