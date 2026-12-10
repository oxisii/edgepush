"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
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
import type { Following } from "@/lib/db/schema/followings"

interface Target {
  id: string
  name: string
}

const TYPE_LABELS: Record<string, string> = {
  github: "GitHub 新版本",
  rss: "RSS 订阅",
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  active: { label: "追踪中", cls: "kumo-badge kumo-badge-success" },
  paused: { label: "已暂停", cls: "kumo-badge kumo-badge-neutral" },
  invalid: { label: "源失效", cls: "kumo-badge" },
}

const SOURCE_PLACEHOLDER: Record<string, string> = {
  github: "vercel/next.js 或 https://github.com/vercel/next.js",
  rss: "https://example.com/feed.xml 或站点首页（自动发现订阅地址）",
}

export function FollowingManager({
  initialFollowings,
  endpoints,
}: {
  initialFollowings: Following[]
  endpoints: Target[]
}) {
  const router = useRouter()
  const [list, setList] = useState<Following[]>(initialFollowings)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [form, setForm] = useState({
    type: "github",
    source: "",
    targetId: "",
    notify: true,
    includePrerelease: false,
  })

  function openCreate() {
    setForm({ type: "github", source: "", targetId: "", notify: true, includePrerelease: false })
    setError("")
    setOpen(true)
  }

  async function refresh() {
    router.refresh()
    const fresh = await fetch("/api/followings").then((r) => r.json() as Promise<any>)
    setList(fresh)
  }

  async function submit() {
    setBusy(true)
    setError("")
    try {
      const res = await fetch("/api/followings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: form.type,
          source: form.source,
          targetId: form.targetId,
          notify: form.notify,
          includePrerelease: form.type === "github" ? form.includePrerelease : false,
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as any
        throw new Error(data.error || "创建失败")
      }
      setOpen(false)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建失败")
    } finally {
      setBusy(false)
    }
  }

  async function remove(f: Following) {
    if (!window.confirm(`确认删除追踪「${f.name}」？`)) return
    await fetch(`/api/followings/${f.id}`, { method: "DELETE" })
    router.refresh()
    setList((prev) => prev.filter((x) => x.id !== f.id))
  }

  async function runNow(f: Following) {
    await fetch(`/api/followings/${f.id}/run`, { method: "POST" })
    await refresh()
  }

  async function toggleNotify(f: Following) {
    await fetch(`/api/followings/${f.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notify: !f.notify }),
    })
    await refresh()
  }

  async function resume(f: Following) {
    await fetch(`/api/followings/${f.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resume: true }),
    })
    await refresh()
  }

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Button size="sm" onClick={openCreate}>新建追踪</Button>
      </div>

      {list.length === 0 ? (
        <div className="kumo-panel flex min-h-[160px] items-center justify-center px-4 py-10 text-sm text-muted-foreground">
          还没有追踪，点击右上角新建一个
        </div>
      ) : (
        <TablePanel minWidthClass="lg:min-w-[860px]">
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead className="hidden sm:table-cell">类型</TableHead>
              <TableHead className="hidden sm:table-cell">源</TableHead>
              <TableHead className="hidden sm:table-cell">上次检查</TableHead>
              <TableHead className="hidden sm:table-cell">最新条目</TableHead>
              <TableHead className="hidden sm:table-cell">状态</TableHead>
              <TableHead className="hidden sm:table-cell">推送</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((f) => {
              const meta = STATUS_META[f.status] ?? STATUS_META.active
              return (
                <TableRow key={f.id}>
                  <TableCell className="font-medium text-foreground">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">{f.name}</span>
                      <span className={`${meta.cls} sm:hidden`}>{meta.label}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground sm:hidden">
                      <span>{TYPE_LABELS[f.type] ?? f.type}</span>
                      <span className="truncate">{f.sourceLabel}</span>
                      <span>{f.lastCheckedAt ? formatDate(f.lastCheckedAt) : "未检查"}</span>
                      <span className="truncate">{f.latestItemTitle ?? "暂无条目"}</span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{TYPE_LABELS[f.type] ?? f.type}</TableCell>
                  <TableCell className="hidden max-w-[200px] text-muted-foreground sm:table-cell">
                    {f.type === "github" ? (
                      <a
                        className="truncate text-kumo-link hover:underline"
                        href={`https://github.com/${f.sourceLabel}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {f.sourceLabel}
                      </a>
                    ) : (
                      <a
                        className="truncate text-kumo-link hover:underline"
                        href={f.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {f.sourceLabel}
                      </a>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {f.lastCheckedAt ? formatDate(f.lastCheckedAt) : "—"}
                  </TableCell>
                  <TableCell className="hidden max-w-[220px] text-muted-foreground sm:table-cell">
                    {f.latestItemUrl ? (
                      <a
                        className="truncate text-kumo-link hover:underline"
                        href={f.latestItemUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {f.latestItemTitle ?? f.latestItemUrl}
                      </a>
                    ) : (
                      f.latestItemTitle ?? "—"
                    )}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <span className={meta.cls}>{meta.label}</span>
                    {f.lastError ? (
                      <div className="mt-1 max-w-[180px] truncate text-xs text-muted-foreground" title={f.lastError}>
                        {f.lastError}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Switch checked={f.notify} onCheckedChange={() => toggleNotify(f)} />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1 sm:gap-2">
                      {f.status !== "active" ? (
                        <Button size="sm" variant="outline" className="px-1.5 sm:px-2.5" onClick={() => resume(f)}>恢复</Button>
                      ) : null}
                      <Button size="sm" variant="outline" className="px-1.5 sm:px-2.5" onClick={() => runNow(f)}>检查</Button>
                      <Button size="sm" variant="destructive" className="px-1.5 sm:px-2.5" onClick={() => remove(f)}>删除</Button>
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
            <DialogTitle>新建追踪</DialogTitle>
            <DialogDescription>
              创建时只记录当前已有条目、不推送，之后有新内容才推送（GitHub 跟踪 Releases，不支持私有仓库）。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>类型</Label>
                <Select
                  value={form.type}
                  onValueChange={(v) => setForm({ ...form, type: v, source: "", includePrerelease: false })}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="github">GitHub 新版本</SelectItem>
                    <SelectItem value="rss">RSS/Atom 订阅</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>推送目标接口</Label>
                <Select value={form.targetId || "none"} onValueChange={(v) => setForm({ ...form, targetId: v === "none" ? "" : v })}>
                  <SelectTrigger><SelectValue placeholder="选择接口" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">请选择</SelectItem>
                    {endpoints.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>源地址</Label>
              <Input
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
                placeholder={SOURCE_PLACEHOLDER[form.type]}
              />
            </div>
            <div className="flex flex-wrap items-center gap-6">
              <div className="flex items-center gap-2">
                <Switch
                  id="following-notify"
                  checked={form.notify}
                  onCheckedChange={(v) => setForm({ ...form, notify: v })}
                />
                <Label htmlFor="following-notify">推送</Label>
              </div>
              {form.type === "github" ? (
                <div className="flex items-center gap-2">
                  <Switch
                    id="following-prerelease"
                    checked={form.includePrerelease}
                    onCheckedChange={(v) => setForm({ ...form, includePrerelease: v })}
                  />
                  <Label htmlFor="following-prerelease">含预发布</Label>
                </div>
              ) : null}
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>取消</Button>
            <Button onClick={submit} disabled={busy || !form.targetId || !form.source}>
              {busy ? "创建中…" : "创建"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
