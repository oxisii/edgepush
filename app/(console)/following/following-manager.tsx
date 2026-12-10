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
import { Checkbox } from "@/components/ui/checkbox"
import { TablePanel } from "@/components/shell/table-panel"
import { formatDate } from "@/lib/utils"
import { CHANNEL_LABELS } from "@/lib/channels"
import type { FollowingWithChannels, FollowingChannelSummary } from "@/lib/db/schema/followings"

interface ChannelOption {
  id: string
  name: string
  type: string
}

interface RsshubStatus {
  configured: boolean
  baseUrl: string | null
  hasAccessKey: boolean
}

const TYPE_LABELS: Record<string, string> = {
  github: "GitHub 新版本",
  rss: "RSS 订阅",
  telegram: "Telegram 频道",
  x: "X 用户",
  youtube: "YouTube 频道",
}

/** 新建表单里的 RSSHub 目标（提交时映射为 type=rsshub + rsshubTarget） */
const RSSHUB_FORM_TYPES = ["telegram", "x", "youtube"] as const

function typeLabel(f: FollowingWithChannels): string {
  if (f.type === "rsshub") return TYPE_LABELS[f.rsshubTarget ?? ""] ?? "RSSHub"
  return TYPE_LABELS[f.type] ?? f.type
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  active: { label: "追踪中", cls: "kumo-badge kumo-badge-success" },
  paused: { label: "已暂停", cls: "kumo-badge kumo-badge-neutral" },
  invalid: { label: "源失效", cls: "kumo-badge" },
}

const SOURCE_PLACEHOLDER: Record<string, string> = {
  github: "vercel/next.js 或 https://github.com/vercel/next.js",
  rss: "https://example.com/feed.xml 或站点首页（自动发现订阅地址）",
  telegram: "@durov 或 durov",
  x: "@elonmusk 或 elonmusk",
  youtube: "@handle、用户名、UC 开头的频道 ID 或频道链接",
}

function channelTypeLabel(type: string): string {
  return CHANNEL_LABELS[type as keyof typeof CHANNEL_LABELS] ?? type
}

function ChannelBadges({ channels }: { channels: FollowingChannelSummary[] }) {
  if (channels.length === 0) {
    return <span className="text-xs text-muted-foreground">未挂通道</span>
  }
  return (
    <div className="flex max-w-[200px] flex-wrap gap-1">
      {channels.map((c) => (
        <span key={c.id} className="kumo-badge" title={channelTypeLabel(c.type)}>
          {c.name}
        </span>
      ))}
    </div>
  )
}

export function FollowingManager({
  initialFollowings,
  channels,
  initialRsshub,
}: {
  initialFollowings: FollowingWithChannels[]
  channels: ChannelOption[]
  initialRsshub: RsshubStatus
}) {
  const router = useRouter()
  const [list, setList] = useState<FollowingWithChannels[]>(initialFollowings)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [form, setForm] = useState({
    type: "github",
    source: "",
    channelIds: [] as string[],
    notify: true,
    includePrerelease: false,
  })
  const [rsshub, setRsshub] = useState<RsshubStatus>(initialRsshub)
  const [rsshubForm, setRsshubForm] = useState({ baseUrl: initialRsshub.baseUrl ?? "", accessKey: "" })
  const [rsshubBusy, setRsshubBusy] = useState(false)
  const [rsshubMsg, setRsshubMsg] = useState("")

  function toggleChannel(id: string, checked: boolean) {
    setForm((prev) => ({
      ...prev,
      channelIds: checked ? [...prev.channelIds, id] : prev.channelIds.filter((x) => x !== id),
    }))
  }

  function openCreate() {
    setForm({ type: "github", source: "", channelIds: [], notify: true, includePrerelease: false })
    setError("")
    setOpen(true)
  }

  async function saveRsshub() {
    setRsshubBusy(true)
    setRsshubMsg("")
    try {
      const res = await fetch("/api/followings/rsshub-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: rsshubForm.baseUrl,
          ...(rsshubForm.accessKey ? { accessKey: rsshubForm.accessKey } : {}),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as any
      if (!res.ok) throw new Error(data.error || "保存失败")
      setRsshub({ configured: data.configured, baseUrl: data.baseUrl, hasAccessKey: data.hasAccessKey })
      setRsshubForm((prev) => ({ ...prev, baseUrl: data.baseUrl ?? prev.baseUrl, accessKey: "" }))
      setRsshubMsg(data.hasAccessKey ? "已保存（密钥已加密存储，不会显示原文）" : "已保存")
    } catch (e) {
      setRsshubMsg(e instanceof Error ? e.message : "保存失败")
    } finally {
      setRsshubBusy(false)
    }
  }

  async function testRsshub() {
    setRsshubBusy(true)
    setRsshubMsg("")
    try {
      const res = await fetch("/api/followings/rsshub-settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: rsshubForm.baseUrl,
          ...(rsshubForm.accessKey ? { accessKey: rsshubForm.accessKey } : {}),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as any
      if (!res.ok) throw new Error(data.error || "测试失败")
      setRsshubMsg(data.ok ? "连接成功" : data.message || "连接失败")
    } catch (e) {
      setRsshubMsg(e instanceof Error ? e.message : "测试失败")
    } finally {
      setRsshubBusy(false)
    }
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
      const isRsshub = (RSSHUB_FORM_TYPES as readonly string[]).includes(form.type)
      const res = await fetch("/api/followings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: isRsshub ? "rsshub" : form.type,
          rsshubTarget: isRsshub ? form.type : undefined,
          source: form.source,
          channelIds: form.channelIds,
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

  async function remove(f: FollowingWithChannels) {
    if (!window.confirm(`确认删除追踪「${f.name}」？`)) return
    await fetch(`/api/followings/${f.id}`, { method: "DELETE" })
    router.refresh()
    setList((prev) => prev.filter((x) => x.id !== f.id))
  }

  async function runNow(f: FollowingWithChannels) {
    await fetch(`/api/followings/${f.id}/run`, { method: "POST" })
    await refresh()
  }

  async function toggleNotify(f: FollowingWithChannels) {
    await fetch(`/api/followings/${f.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notify: !f.notify }),
    })
    await refresh()
  }

  async function resume(f: FollowingWithChannels) {
    await fetch(`/api/followings/${f.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resume: true }),
    })
    await refresh()
  }

  return (
    <div>
      <div className="kumo-panel mb-3 flex flex-wrap items-end gap-3 px-3 py-3">
        <div className="grid gap-1.5">
          <Label htmlFor="rsshub-base">RSSHub 实例地址</Label>
          <Input
            id="rsshub-base"
            className="w-64"
            value={rsshubForm.baseUrl}
            onChange={(e) => setRsshubForm({ ...rsshubForm, baseUrl: e.target.value })}
            placeholder="https://rsshub.example.com"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rsshub-key">密钥（可选）</Label>
          <Input
            id="rsshub-key"
            type="password"
            className="w-48"
            value={rsshubForm.accessKey}
            onChange={(e) => setRsshubForm({ ...rsshubForm, accessKey: e.target.value })}
            placeholder={rsshub.hasAccessKey ? "已保存密钥，留空则保留" : "实例配置了 ACCESS_KEY 时填写"}
            autoComplete="off"
          />
        </div>
        <Button size="sm" variant="outline" onClick={saveRsshub} disabled={rsshubBusy || !rsshubForm.baseUrl}>
          保存设置
        </Button>
        <Button size="sm" variant="outline" onClick={testRsshub} disabled={rsshubBusy || !rsshubForm.baseUrl}>
          测试连接
        </Button>
        <span className="text-xs text-muted-foreground">
          {rsshubMsg ||
            (rsshub.configured
              ? `已配置实例${rsshub.baseUrl ? `（${rsshub.baseUrl}）` : ""}${rsshub.hasAccessKey ? "，已配密钥" : ""}`
              : "未配置实例：配置后可追踪 Telegram / X / YouTube")}
        </span>
      </div>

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
              <TableHead className="hidden sm:table-cell">通道</TableHead>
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
                      <span>{typeLabel(f)}</span>
                      <span>{(f.channels ?? []).map((c) => c.name).join("、") || "未挂通道"}</span>
                      <span className="truncate">{f.sourceLabel}</span>
                      <span>{f.lastCheckedAt ? formatDate(f.lastCheckedAt) : "未检查"}</span>
                      <span className="truncate">{f.latestItemTitle ?? "暂无条目"}</span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{typeLabel(f)}</TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <ChannelBadges channels={f.channels ?? []} />
                  </TableCell>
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
                    ) : f.type === "rsshub" ? (
                      rsshub.baseUrl ? (
                        <a
                          className="truncate text-kumo-link hover:underline"
                          href={`${rsshub.baseUrl}${f.sourceUrl}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {f.sourceLabel}
                        </a>
                      ) : (
                        <span className="truncate" title={f.sourceUrl}>{f.sourceLabel}</span>
                      )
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
            <DialogDescription>创建时只记录现状不推送，之后有新内容才推送。</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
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
                  <SelectItem value="telegram" disabled={!rsshub.configured}>Telegram 频道</SelectItem>
                  <SelectItem value="x" disabled={!rsshub.configured}>X 用户</SelectItem>
                  <SelectItem value="youtube" disabled={!rsshub.configured}>YouTube 频道</SelectItem>
                </SelectContent>
              </Select>
              {!rsshub.configured ? (
                <p className="text-xs text-muted-foreground">
                  未配置 RSSHub 实例，以上三个目标不可选，请先在页面上方填写实例地址并保存
                </p>
              ) : null}
            </div>
            <div className="grid gap-1.5">
              <Label>{(RSSHUB_FORM_TYPES as readonly string[]).includes(form.type) ? "名字或 ID" : "源地址"}</Label>
              <Input
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
                placeholder={SOURCE_PLACEHOLDER[form.type]}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>
                推送通道
                <span className="text-kumo-text-danger ml-1">*</span>
              </Label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {channels.map((c) => (
                  <label
                    key={c.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-kumo-hairline px-3 py-2"
                  >
                    <Checkbox
                      checked={form.channelIds.includes(c.id)}
                      onCheckedChange={(checked) => toggleChannel(c.id, checked === true)}
                    />
                    <span className="min-w-0 truncate text-sm">{c.name}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                      {channelTypeLabel(c.type)}
                    </span>
                  </label>
                ))}
              </div>
              {channels.length === 0 ? (
                <p className="text-xs text-muted-foreground">还没有通知通道，请先在「通道」页创建</p>
              ) : null}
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
            <Button onClick={submit} disabled={busy || form.channelIds.length === 0 || !form.source}>
              {busy ? "创建中…" : "创建"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
