"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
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
import type { ScheduledPush } from "@/lib/db/schema/schedules"

interface Target {
  id: string
  name: string
}

interface FormState {
  title: string
  content: string
  targetType: string
  targetId: string
  fireAt: string
  repeat: string
}

function defaultFireAt() {
  const d = new Date(Date.now() + 60_000)
  d.setSeconds(0, 0)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const emptyForm: FormState = {
  title: "",
  content: "",
  targetType: "",
  targetId: "",
  fireAt: defaultFireAt(),
  repeat: "none",
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  pending: { label: "待发送", cls: "kumo-badge kumo-badge-neutral" },
  sent: { label: "已发送", cls: "kumo-badge kumo-badge-success" },
  cancelled: { label: "已取消", cls: "kumo-badge kumo-badge-neutral" },
}

export function SchedulesManager({
  initial,
  endpoints,
  groups,
}: {
  initial: ScheduledPush[]
  endpoints: Target[]
  groups: Target[]
}) {
  const router = useRouter()
  const [list, setList] = useState<ScheduledPush[]>(initial)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>({ ...emptyForm })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function submit() {
    setBusy(true)
    setError("")
    try {
      if (!form.targetType || !form.targetId) throw new Error("请选择推送目标")
      const res = await fetch("/api/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title,
          content: form.content,
          targetType: form.targetType,
          targetId: form.targetId,
          fireAt: new Date(form.fireAt).toISOString(),
          repeat: form.repeat,
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as any
        throw new Error(data.error || "创建失败")
      }
      setOpen(false)
      setForm({ ...emptyForm, fireAt: defaultFireAt() })
      router.refresh()
      setList(await fetch("/api/schedules").then((r) => r.json() as Promise<any>))
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建失败")
    } finally {
      setBusy(false)
    }
  }

  async function cancel(s: ScheduledPush) {
    await fetch(`/api/schedules/${s.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel" }),
    })
    router.refresh()
    setList(await fetch("/api/schedules").then((r) => r.json() as Promise<any>))
  }

  async function remove(s: ScheduledPush) {
    if (!window.confirm("确认删除这条定时推送？")) return
    await fetch(`/api/schedules/${s.id}`, { method: "DELETE" })
    router.refresh()
    setList((prev) => prev.filter((x) => x.id !== s.id))
  }

  const targetOptions = form.targetType === "group" ? groups : endpoints

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Button size="sm" onClick={() => { setForm({ ...emptyForm, fireAt: defaultFireAt() }); setError(""); setOpen(true) }}>
          新建定时推送
        </Button>
      </div>
      {list.length === 0 ? (
        <div className="kumo-panel flex min-h-[160px] items-center justify-center px-4 py-10 text-sm text-muted-foreground">
          还没有定时推送
        </div>
      ) : (
        <TablePanel minWidthClass="lg:min-w-[760px]">
          <TableHeader>
            <TableRow>
              <TableHead>标题</TableHead>
              <TableHead className="hidden sm:table-cell">内容</TableHead>
              <TableHead className="hidden sm:table-cell">触发时间</TableHead>
              <TableHead className="hidden sm:table-cell">重复</TableHead>
              <TableHead className="hidden sm:table-cell">状态</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((s) => {
              const meta = STATUS_META[s.status] ?? STATUS_META.pending
              return (
                <TableRow key={s.id}>
                  <TableCell className="font-medium text-foreground">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">{s.title || "（无标题）"}</span>
                      <span className={`${meta.cls} sm:hidden`}>{meta.label}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground sm:hidden">
                      <span>{formatDate(s.fireAt)}</span>
                      <span>{s.repeat === "daily" ? "每天" : "一次"}</span>
                      <span className="truncate">{s.content}</span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden max-w-[280px] truncate text-muted-foreground sm:table-cell">{s.content}</TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(s.fireAt)}</TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{s.repeat === "daily" ? "每天" : "一次"}</TableCell>
                  <TableCell className="hidden sm:table-cell"><span className={meta.cls}>{meta.label}</span></TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1 sm:gap-2">
                      {s.status === "pending" ? (
                        <Button size="sm" variant="outline" className="px-1.5 sm:px-2.5" onClick={() => cancel(s)}>取消</Button>
                      ) : null}
                      <Button size="sm" variant="destructive" className="px-1.5 sm:px-2.5" onClick={() => remove(s)}>删除</Button>
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </TablePanel>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>新建定时推送</DialogTitle>
            <DialogDescription>每分钟巡检一次，到点即发送。</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label>标题</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="定时提醒" />
            </div>
            <div className="grid gap-1.5">
              <Label>内容</Label>
              <Textarea rows={4} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="推送内容，模板里可用 ${body.title} / ${body.body}" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>推送目标类型</Label>
                <Select value={form.targetType || "none"} onValueChange={(v) => setForm({ ...form, targetType: v === "none" ? "" : v, targetId: "" })}>
                  <SelectTrigger><SelectValue placeholder="选择类型" /></SelectTrigger>
                  <SelectContent>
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
                    {targetOptions.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>触发时间</Label>
                <Input type="datetime-local" value={form.fireAt} onChange={(e) => setForm({ ...form, fireAt: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label>重复</Label>
                <Select value={form.repeat} onValueChange={(v) => setForm({ ...form, repeat: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">一次</SelectItem>
                    <SelectItem value="daily">每天</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>取消</Button>
            <Button onClick={submit} disabled={busy}>{busy ? "创建中…" : "创建"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
