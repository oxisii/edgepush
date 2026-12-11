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
import type { Integration } from "@/lib/db/schema/integrations"

interface Target {
  id: string
  name: string
}

const PROVIDER_LABELS: Record<string, string> = {
  github: "GitHub（X-Hub-Signature-256）",
  vercel: "Vercel（Bearer token）",
  stripe: "Stripe（Stripe-Signature）",
  sentry: "Sentry（URL token）",
}

interface FormState {
  name: string
  provider: string
  targetType: string
  targetId: string
  rule: string
}

const emptyForm: FormState = {
  name: "",
  provider: "github",
  targetType: "endpoint",
  targetId: "",
  rule: "",
}

export function IntegrationsManager({
  initial,
  endpoints,
  groups,
}: {
  initial: Integration[]
  endpoints: Target[]
  groups: Target[]
}) {
  const router = useRouter()
  const [list, setList] = useState<Integration[]>(initial)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Integration | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [origin, setOrigin] = useState("")

  useState(() => {
    if (typeof window !== "undefined") setOrigin(window.location.origin)
  })

  function webhookUrl(i: Integration) {
    const base = `${origin}/api/integrations/hook/${i.provider}/${i.id}`
    return i.provider === "sentry" ? `${base}?token=${i.secret}` : base
  }

  function openCreate() {
    setEditing(null)
    setForm({ ...emptyForm })
    setError("")
    setOpen(true)
  }

  function openEdit(i: Integration) {
    setEditing(i)
    setForm({
      name: i.name,
      provider: i.provider,
      targetType: i.targetType,
      targetId: i.targetId,
      rule: i.rule ?? "",
    })
    setError("")
    setOpen(true)
  }

  async function submit() {
    setBusy(true)
    setError("")
    try {
      if (!form.targetId) throw new Error("请选择推送目标")
      const body = {
        name: form.name,
        provider: form.provider,
        targetType: form.targetType,
        targetId: form.targetId,
        rule: form.rule || null,
      }
      const res = await fetch(
        editing ? `/api/integrations/${editing.id}` : "/api/integrations",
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
      setList(await fetch("/api/integrations").then((r) => r.json() as Promise<any>))
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败")
    } finally {
      setBusy(false)
    }
  }

  async function rotate(i: Integration) {
    if (!window.confirm("轮换密钥后需要同步更新第三方平台的 webhook 密钥，确认轮换？")) return
    await fetch(`/api/integrations/${i.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rotateSecret: true }),
    })
    router.refresh()
    setList(await fetch("/api/integrations").then((r) => r.json() as Promise<any>))
  }

  async function remove(i: Integration) {
    if (!window.confirm(`确认删除集成「${i.name}」？`)) return
    await fetch(`/api/integrations/${i.id}`, { method: "DELETE" })
    router.refresh()
    setList((prev) => prev.filter((x) => x.id !== i.id))
  }

  const targetOptions = form.targetType === "group" ? groups : endpoints

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Button size="sm" onClick={openCreate}>新建集成</Button>
      </div>
      {list.length === 0 ? (
        <div className="kumo-panel flex min-h-[160px] items-center justify-center px-4 py-10 text-sm text-muted-foreground">
          还没有 Webhook 集成
        </div>
      ) : (
        <TablePanel minWidthClass="lg:min-w-[860px]">
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead className="hidden sm:table-cell">平台</TableHead>
              <TableHead className="hidden sm:table-cell">Webhook 地址</TableHead>
              <TableHead className="hidden sm:table-cell">密钥</TableHead>
              <TableHead className="hidden sm:table-cell">状态</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((i) => (
              <TableRow key={i.id}>
                <TableCell className="font-medium text-foreground">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{i.name}</span>
                    {i.isActive ? (
                      <span className="kumo-badge kumo-badge-success sm:hidden">启用</span>
                    ) : (
                      <span className="kumo-badge kumo-badge-neutral sm:hidden">停用</span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground sm:hidden">
                    <span>{PROVIDER_LABELS[i.provider] ?? i.provider}</span>
                    <span className="font-mono">{i.secret.slice(0, 6)}…</span>
                  </div>
                </TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">{PROVIDER_LABELS[i.provider] ?? i.provider}</TableCell>
                <TableCell className="hidden break-all font-mono text-xs text-muted-foreground sm:table-cell" title={webhookUrl(i)}>
                  {webhookUrl(i)}
                </TableCell>
                <TableCell className="hidden font-mono text-xs text-muted-foreground sm:table-cell">
                  {i.secret.slice(0, 6)}…
                </TableCell>
                <TableCell className="hidden whitespace-nowrap sm:table-cell">
                  {i.isActive ? (
                    <span className="kumo-badge kumo-badge-success">启用</span>
                  ) : (
                    <span className="kumo-badge kumo-badge-neutral">停用</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex flex-wrap justify-end gap-1.5 sm:gap-2 lg:flex-nowrap">
                    <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(webhookUrl(i))}><span>复制<span className="hidden sm:inline">地址</span></span></Button>
                    <Button size="sm" variant="outline" onClick={() => rotate(i)}><span>轮换<span className="hidden sm:inline">密钥</span></span></Button>
                    <Button size="sm" variant="outline" onClick={() => openEdit(i)}>编辑</Button>
                    <Button size="sm" variant="destructive" onClick={() => remove(i)}>删除</Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </TablePanel>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle>{editing ? "编辑集成" : "新建集成"}</DialogTitle>
            <DialogDescription>
              事件会归一化成 body 推送到目标（模板占位符 ${"${body.title}"}、${"${body.body}"}、${"${body.event}"} 等）。留空消息模板时按目标推送接口自身规则渲染。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label>名称</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="GitHub 告警" />
            </div>
            <div className="grid gap-1.5">
              <Label>平台</Label>
              <Select value={form.provider} onValueChange={(v) => setForm({ ...form, provider: v })} disabled={!!editing}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(PROVIDER_LABELS).map(([v, label]) => (
                    <SelectItem key={v} value={v}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>推送目标类型</Label>
                <Select value={form.targetType} onValueChange={(v) => setForm({ ...form, targetType: v, targetId: "" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="endpoint">推送接口</SelectItem>
                    <SelectItem value="group">推送接口组</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>目标</Label>
                <Select value={form.targetId || "none"} onValueChange={(v) => setForm({ ...form, targetId: v === "none" ? "" : v })}>
                  <SelectTrigger><SelectValue placeholder="选择目标" /></SelectTrigger>
                  <SelectContent>
                    {targetOptions.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>消息模板（可选，JSON，占位符 ${"${body.xxx}"})</Label>
              <Textarea
                rows={5}
                className="font-mono text-xs"
                value={form.rule}
                onChange={(e) => setForm({ ...form, rule: e.target.value })}
                placeholder={'留空则按目标推送接口规则渲染；例如 {"text":"${body.title}\n${body.body}"}（钉钉/企微/飞书 text 模板）'}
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
