"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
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
import type { Monitor } from "@/lib/db/schema/monitors"

const TYPE_LABELS: Record<string, string> = {
  http: "网站",
  tcp: "TCP 端口",
  dns: "DNS 记录",
  api: "多步 API",
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  up: { label: "正常", cls: "kumo-badge kumo-badge-success" },
  down: { label: "故障", cls: "kumo-badge" },
  pending: { label: "复查中", cls: "kumo-badge kumo-badge-neutral" },
  unknown: { label: "未知", cls: "kumo-badge kumo-badge-neutral" },
}

const CONFIG_PLACEHOLDER: Record<string, string> = {
  http: '{"url":"https://example.com","method":"GET","expectedStatus":"200-299","keywords":["OK"],"timeoutMs":10000}',
  tcp: '{"host":"example.com","port":443,"timeoutMs":8000}',
  dns: '{"domain":"example.com","recordType":"A","expected":["1.2.3.4"]}',
  api: '{"timeoutMs":10000,"steps":[{"name":"登录","method":"POST","url":"https://api.example.com/login","body":"{}","extract":{"token":"token"}},{"name":"查询","url":"https://api.example.com/data","headers":{"Authorization":"Bearer ${token}"},"keywords":["ok"]}]}',
}

interface Target {
  id: string
  name: string
}

interface FormState {
  name: string
  type: string
  intervalMinutes: string
  targetType: string
  targetId: string
  config: string
  isActive: boolean
}

const emptyForm: FormState = {
  name: "",
  type: "http",
  intervalMinutes: "5",
  targetType: "",
  targetId: "",
  config: CONFIG_PLACEHOLDER.http,
  isActive: true,
}

export function MonitorsManager({
  initialMonitors,
  endpoints,
  groups,
}: {
  initialMonitors: Monitor[]
  endpoints: Target[]
  groups: Target[]
}) {
  const router = useRouter()
  const [list, setList] = useState<Monitor[]>(initialMonitors)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Monitor | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  function openCreate() {
    setEditing(null)
    setForm({ ...emptyForm })
    setError("")
    setOpen(true)
  }

  function openEdit(m: Monitor) {
    setEditing(m)
    let config = m.config
    try {
      config = JSON.stringify(JSON.parse(m.config), null, 2)
    } catch {}
    setForm({
      name: m.name,
      type: m.type,
      intervalMinutes: String(m.intervalMinutes),
      targetType: m.targetType ?? "",
      targetId: m.targetId ?? "",
      config,
      isActive: m.isActive,
    })
    setError("")
    setOpen(true)
  }

  async function submit() {
    setBusy(true)
    setError("")
    try {
      let config: any
      try {
        config = JSON.parse(form.config || "{}")
      } catch {
        throw new Error("config 不是合法 JSON")
      }
      const body = {
        name: form.name,
        type: form.type,
        config,
        intervalMinutes: Number(form.intervalMinutes),
        targetType: form.targetType || null,
        targetId: form.targetType ? form.targetId : null,
        isActive: form.isActive,
      }
      const res = await fetch(
        editing ? `/api/monitors/${editing.id}` : "/api/monitors",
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
      const fresh = await fetch("/api/monitors").then((r) => r.json() as Promise<any>)
      setList(fresh)
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败")
    } finally {
      setBusy(false)
    }
  }

  async function remove(m: Monitor) {
    if (!window.confirm(`确认删除监控「${m.name}」？`)) return
    await fetch(`/api/monitors/${m.id}`, { method: "DELETE" })
    router.refresh()
    setList((prev) => prev.filter((x) => x.id !== m.id))
  }

  async function runNow(m: Monitor) {
    await fetch(`/api/monitors/${m.id}/run`, { method: "POST" })
    router.refresh()
    const fresh = await fetch("/api/monitors").then((r) => r.json() as Promise<any>)
    setList(fresh)
  }

  const targetOptions = form.targetType === "group" ? groups : endpoints

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Link href="/monitors/heartbeats" className="text-sm text-kumo-link hover:underline">
          心跳监控 →
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" asChild>
            <a href="/status" target="_blank" rel="noopener noreferrer">
              公开状态页
            </a>
          </Button>
          <Button size="sm" onClick={openCreate}>新建监控</Button>
        </div>
      </div>

      {list.length === 0 ? (
        <div className="kumo-panel flex min-h-[160px] items-center justify-center px-4 py-10 text-sm text-muted-foreground">
          还没有监控，点击右上角新建一个
        </div>
      ) : (
        <TablePanel minWidthClass="lg:min-w-[820px]">
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead className="hidden sm:table-cell">类型</TableHead>
              <TableHead className="hidden sm:table-cell">间隔</TableHead>
              <TableHead className="hidden sm:table-cell">状态</TableHead>
              <TableHead className="hidden sm:table-cell">上次检查</TableHead>
              <TableHead className="hidden sm:table-cell">推送目标</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((m) => {
              const meta = STATUS_META[m.status] ?? STATUS_META.unknown
              return (
                <TableRow key={m.id}>
                  <TableCell className="font-medium text-foreground">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">{m.name}</span>
                      <span className={`${meta.cls} sm:hidden`}>{meta.label}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground sm:hidden">
                      <span>{TYPE_LABELS[m.type] ?? m.type}</span>
                      <span>{m.intervalMinutes} 分钟</span>
                      <span>{m.lastCheckAt ? formatDate(m.lastCheckAt) : "未检查"}</span>
                      <span>
                        {m.targetType === "group" ? "组" : m.targetType === "endpoint" ? "推送接口" : "不推送"}
                        {m.targetId ? ` ${m.targetId.slice(0, 8)}…` : ""}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{TYPE_LABELS[m.type] ?? m.type}</TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{m.intervalMinutes} 分钟</TableCell>
                  <TableCell className="hidden sm:table-cell"><span className={meta.cls}>{meta.label}</span></TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {m.lastCheckAt ? formatDate(m.lastCheckAt) : "—"}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {m.targetType === "group" ? "组" : m.targetType === "endpoint" ? "推送接口" : "不推送"}
                    {m.targetId ? ` ${m.targetId.slice(0, 8)}…` : ""}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1 sm:gap-2">
                      <Button size="sm" variant="outline" className="px-1.5 sm:px-2.5" onClick={() => runNow(m)}>检查</Button>
                      <Button size="sm" variant="outline" className="px-1.5 sm:px-2.5" onClick={() => openEdit(m)}>编辑</Button>
                      <Button size="sm" variant="destructive" className="px-1.5 sm:px-2.5" onClick={() => remove(m)}>删除</Button>
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </TablePanel>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>{editing ? "编辑监控" : "新建监控"}</DialogTitle>
            <DialogDescription>
              首次失败会延迟 1 分钟复查，确认故障后只推送一次；恢复时再推送一次并带故障时长。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label>名称</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="官网首页" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>类型</Label>
                <Select
                  value={form.type}
                  onValueChange={(v) => setForm({ ...form, type: v, config: CONFIG_PLACEHOLDER[v] ?? form.config })}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="http">网站（状态码/关键字/耗时）</SelectItem>
                    <SelectItem value="tcp">TCP 端口</SelectItem>
                    <SelectItem value="dns">DNS 记录</SelectItem>
                    <SelectItem value="api">多步 API（最多 5 步）</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>巡检间隔</Label>
                <Select value={form.intervalMinutes} onValueChange={(v) => setForm({ ...form, intervalMinutes: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[1, 5, 15, 30, 60].map((n) => (
                      <SelectItem key={n} value={String(n)}>{n} 分钟</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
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
            <div className="grid gap-1.5">
              <Label>配置（JSON）</Label>
              <Textarea
                rows={8}
                className="font-mono text-xs"
                value={form.config}
                onChange={(e) => setForm({ ...form, config: e.target.value })}
              />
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
