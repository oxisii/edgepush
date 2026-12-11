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
import {
  PageToolbar,
  ToolbarButton,
  ToolbarSecondaryButton,
} from "@/components/shell/page-toolbar"
import { formatDate } from "@/lib/utils"
import { CHANNEL_LABELS } from "@/lib/channels"
import { stripPlatformSuffix } from "@/lib/following/name"
import { channelNamesPreview } from "@/lib/following/channel-preview"
import { filterFollowingsByName } from "@/lib/following/search"
import { ChannelBadges } from "@/components/channel-badges"
import { SearchInput } from "@/components/search-input"
import { followingTypeLabel } from "@/lib/following/type-label"
import {
  RSSHUB_SOURCE_CATEGORIES,
  joinSourceFields,
  rsshubCategoryOf,
  rsshubSourceDef,
  rsshubSourcesOfCategory,
  splitSourceFields,
  type RsshubSourceCategory,
} from "@/lib/following/rsshub-sources"
import { RSSHUB_TARGETS, type RssHubTarget } from "@/lib/db/schema/followings"
import type { FollowingWithChannels } from "@/lib/db/schema/followings"

interface ChannelOption {
  id: string
  name: string
  type: string
}

/** RSSHub 配置只暴露「是否已配置」，地址与密钥由部署注入，页面不展示 */
interface RsshubStatus {
  configured: boolean
}

/** 新建/编辑表单里的 RSSHub 目标（提交时映射为 type=rsshub + rsshubTarget） */
const RSSHUB_FORM_TYPES = RSSHUB_TARGETS

/** 表单类型值：三类来源在表单里先显示为 `cat:<分类>`，再选具体来源 */
const CATEGORY_FORM_PREFIX = "cat:"

function isRsshubFormType(type: string): boolean {
  return (RSSHUB_FORM_TYPES as readonly string[]).includes(type)
}

function formTypeValue(type: string): string {
  const category = rsshubCategoryOf(type as RssHubTarget)
  return category ? `${CATEGORY_FORM_PREFIX}${category}` : type
}

/** 新来源各字段的默认值（下拉字段取第一个常用项） */
function defaultFieldValues(target: RssHubTarget): string[] {
  const def = rsshubSourceDef(target)
  return (def?.fields ?? []).map((f) => f.options?.[0]?.value ?? "")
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
  youtube: "@handle、用户名、UC 开头的频道 ID 或频道链接",
}

function channelTypeLabel(type: string): string {
  return CHANNEL_LABELS[type as keyof typeof CHANNEL_LABELS] ?? type
}

/** 设置面板里的最新条目（标题 + 链接 + 时间） */
function LatestItem({ f }: { f: FollowingWithChannels }) {
  const item = f.latestItem ?? null
  if (!item || (!item.title && !item.url)) {
    return <p className="text-sm text-muted-foreground">暂无条目</p>
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {item.url ? (
        <a
          className="truncate text-kumo-link hover:underline"
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {item.title || item.url}
        </a>
      ) : (
        <span className="truncate">{item.title}</span>
      )}
      {item.publishedAt ? (
        <span className="text-xs text-muted-foreground">{formatDate(item.publishedAt)}</span>
      ) : null}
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
  /** 正在编辑的条目；null = 新建模式 */
  const [editing, setEditing] = useState<FollowingWithChannels | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [form, setForm] = useState({
    name: "",
    type: "github",
    source: "",
    channelIds: [] as string[],
    notify: true,
    includePrerelease: false,
  })
  /** 三类来源的分类（app-update / weather / news）；空串表示未选分类 */
  const [category, setCategory] = useState<RsshubSourceCategory | "">("")
  /** 三类来源各字段值（与来源定义里的 fields 按位对应） */
  const [fieldValues, setFieldValues] = useState<string[]>([])
  /** 面板打开时显示的名字（已去平台后缀）：名字没被改过就不提交 name，绝不顺手改写库里的存值 */
  const [nameSeed, setNameSeed] = useState("")
  const [searchQuery, setSearchQuery] = useState("")
  const [rsshub, setRsshub] = useState<RsshubStatus>(initialRsshub)
  const [rsshubBusy, setRsshubBusy] = useState(false)
  const [rsshubMsg, setRsshubMsg] = useState("")

  function toggleChannel(id: string, checked: boolean) {
    setForm((prev) => ({
      ...prev,
      channelIds: checked ? [...prev.channelIds, id] : prev.channelIds.filter((x) => x !== id),
    }))
  }

  function openCreate() {
    setEditing(null)
    setNameSeed("")
    setForm({ name: "", type: "github", source: "", channelIds: [], notify: true, includePrerelease: false })
    setCategory("")
    setFieldValues([])
    setError("")
    setOpen(true)
  }

  /** 每行「设置」入口：打开该条目的设置面板（编辑模式，复用新建表单） */
  function openSettings(f: FollowingWithChannels) {
    setEditing(f)
    const displayName = stripPlatformSuffix(f.name)
    setNameSeed(displayName)
    const target = f.type === "rsshub" ? (f.rsshubTarget ?? "telegram") : null
    const def = target ? rsshubSourceDef(target as RssHubTarget) : undefined
    setForm({
      name: displayName,
      type: target ?? f.type,
      source: f.sourceLabel,
      channelIds: (f.channels ?? []).map((c) => c.id),
      notify: f.notify,
      includePrerelease: f.includePrerelease,
    })
    setCategory(def ? def.category : "")
    setFieldValues(def ? splitSourceFields(def, f.sourceLabel) : [])
    setError("")
    setOpen(true)
  }

  async function testRsshub() {
    setRsshubBusy(true)
    setRsshubMsg("")
    try {
      const res = await fetch("/api/followings/rsshub-test", { method: "POST" })
      const data = (await res.json().catch(() => ({}))) as any
      if (!res.ok) throw new Error(data.error || data.message || "测试失败")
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

  function requestBody() {
    const isRsshub = isRsshubFormType(form.type)
    const def = isRsshub ? rsshubSourceDef(form.type as RssHubTarget) : undefined
    return {
      type: isRsshub ? "rsshub" : form.type,
      rsshubTarget: isRsshub ? form.type : undefined,
      source: def ? joinSourceFields(def, fieldValues) : form.source,
      channelIds: form.channelIds,
      notify: form.notify,
      includePrerelease: form.type === "github" ? form.includePrerelease : false,
    }
  }

  function selectFormType(value: string) {
    if (value.startsWith(CATEGORY_FORM_PREFIX)) {
      const cat = value.slice(CATEGORY_FORM_PREFIX.length) as RsshubSourceCategory
      const first = rsshubSourcesOfCategory(cat)[0]
      setCategory(cat)
      setForm({ ...form, type: first.target, source: "", includePrerelease: false })
      setFieldValues(defaultFieldValues(first.target))
    } else {
      setCategory("")
      setFieldValues([])
      setForm({ ...form, type: value, source: "", includePrerelease: false })
    }
  }

  function selectSource(target: string) {
    setForm({ ...form, type: target, source: "", includePrerelease: false })
    setFieldValues(defaultFieldValues(target as RssHubTarget))
  }

  function setFieldValue(index: number, value: string) {
    setFieldValues((prev) => prev.map((v, i) => (i === index ? value : v)))
  }

  async function submit() {
    setBusy(true)
    setError("")
    try {
      if (editing) {
        const res = await fetch(`/api/followings/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            // 名字没改过就不提交：展示层与库里的原始存值各归各的
            ...(form.name.trim() && form.name.trim() !== nameSeed
              ? { name: form.name.trim() }
              : {}),
            ...requestBody(),
          }),
        })
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as any
          throw new Error(data.error || "保存失败")
        }
      } else {
        const res = await fetch("/api/followings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: form.name.trim() || undefined, ...requestBody() }),
        })
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as any
          throw new Error(data.error || "创建失败")
        }
      }
      setOpen(false)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败")
    } finally {
      setBusy(false)
    }
  }

  async function remove(f: FollowingWithChannels) {
    if (!window.confirm(`确认删除追踪「${stripPlatformSuffix(f.name)}」？`)) return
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

  const activeSourceDef = isRsshubFormType(form.type) ? rsshubSourceDef(form.type as RssHubTarget) : undefined
  const sourceFilled = activeSourceDef
    ? activeSourceDef.fields.every((f, i) => !f.required || (fieldValues[i] ?? "").trim() !== "")
    : !!form.source
  const canSubmit = !busy && form.channelIds.length > 0 && sourceFilled
  const filteredList = filterFollowingsByName(list, searchQuery)
  const rsshubStatus = rsshubMsg || (rsshub.configured ? "" : "未配置实例，需先在仓库机密里配置并部署")

  return (
    <div>
      <PageToolbar
        start={
          <SearchInput
            placeholder="搜索追踪..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        }
        actions={
          <div className="kumo-panel flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2 sm:h-10 sm:w-auto sm:flex-nowrap sm:py-0">
            <span className="shrink-0 text-sm font-medium">RSSHub</span>
            <span className={rsshub.configured ? "shrink-0 kumo-badge kumo-badge-success" : "shrink-0 kumo-badge"}>
              {rsshub.configured ? "已配置" : "未配置"}
            </span>
            {rsshubStatus ? (
              <span
                className="min-w-0 max-w-full text-xs text-muted-foreground sm:truncate"
                title={rsshubMsg || undefined}
              >
                {rsshubStatus}
              </span>
            ) : null}
            <div className="ml-auto flex shrink-0 items-center gap-2 sm:ml-1">
              <ToolbarSecondaryButton
                onClick={testRsshub}
                disabled={rsshubBusy || !rsshub.configured}
              >
                测试连接
              </ToolbarSecondaryButton>
              <ToolbarButton onClick={openCreate}>新建追踪</ToolbarButton>
            </div>
          </div>
        }
      />

      {list.length === 0 ? (
        <div className="kumo-panel flex min-h-[160px] items-center justify-center px-4 py-10 text-sm text-muted-foreground">
          还没有追踪，点击右上角新建一个
        </div>
      ) : (
        <TablePanel minWidthClass="lg:min-w-[720px]">
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead className="hidden sm:table-cell">类型</TableHead>
              <TableHead className="hidden sm:table-cell">通道</TableHead>
              <TableHead className="hidden sm:table-cell">上次检查</TableHead>
              <TableHead className="hidden sm:table-cell">状态</TableHead>
              <TableHead className="hidden sm:table-cell">推送</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredList.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  未找到匹配的追踪
                </TableCell>
              </TableRow>
            ) : null}
            {filteredList.map((f) => {
              const meta = STATUS_META[f.status] ?? STATUS_META.active
              return (
                <TableRow key={f.id}>
                  <TableCell className="font-medium text-foreground">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">{stripPlatformSuffix(f.name)}</span>
                      <span className={`${meta.cls} sm:hidden`}>{meta.label}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground sm:hidden">
                      <span>{followingTypeLabel(f)}</span>
                      <span>
                        {channelNamesPreview((f.channels ?? []).map((c) => c.name)) || "未挂通道"}
                      </span>
                      <span>{f.lastCheckedAt ? formatDate(f.lastCheckedAt) : "未检查"}</span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{followingTypeLabel(f)}</TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <ChannelBadges
                      channels={f.channels ?? []}
                      titleFor={(c) => channelTypeLabel(c.type)}
                      emptyLabel="未挂通道"
                    />
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {f.lastCheckedAt ? formatDate(f.lastCheckedAt) : "—"}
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
                      <Button size="sm" variant="outline" className="px-1.5 sm:px-2.5" onClick={() => openSettings(f)}>设置</Button>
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
            <DialogTitle>{editing ? "追踪设置" : "新建追踪"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "修改名称、源与推送设置；改源后会重新记录现状（只记不推），之后只推新内容。"
                : "创建时只记录现状不推送，之后有新内容才推送。"}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label htmlFor="following-name">名称</Label>
              <Input
                id="following-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={editing ? form.name : "留空自动取源名称"}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>类型</Label>
              <Select value={formTypeValue(form.type)} onValueChange={selectFormType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="github">GitHub 新版本</SelectItem>
                  <SelectItem value="rss">RSS/Atom 订阅</SelectItem>
                  <SelectItem value="telegram" disabled={!rsshub.configured}>Telegram 频道</SelectItem>
                  <SelectItem value="youtube" disabled={!rsshub.configured}>YouTube 频道</SelectItem>
                  {RSSHUB_SOURCE_CATEGORIES.map((c) => (
                    <SelectItem key={c.key} value={`${CATEGORY_FORM_PREFIX}${c.key}`} disabled={!rsshub.configured}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!rsshub.configured ? (
                <p className="text-xs text-muted-foreground">
                  未配置 RSSHub 实例，RSSHub 类目标不可选；请在 GitHub 仓库机密里添加 RSSHUB_BASE_URL（可选 RSSHUB_ACCESS_KEY）并部署
                </p>
              ) : null}
            </div>
            {category ? (
              <div className="grid gap-1.5">
                <Label>来源</Label>
                <Select value={form.type} onValueChange={selectSource} disabled={!rsshub.configured}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {rsshubSourcesOfCategory(category).map((s) => (
                      <SelectItem key={s.target} value={s.target}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {activeSourceDef ? (
              activeSourceDef.fields.map((field, i) => (
                <div className="grid gap-1.5" key={field.key}>
                  <Label>
                    {field.label}
                    {field.required ? <span className="text-kumo-text-danger ml-1">*</span> : null}
                  </Label>
                  {field.options ? (
                    <Select value={fieldValues[i] ?? ""} onValueChange={(v) => setFieldValue(i, v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {field.options.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      value={fieldValues[i] ?? ""}
                      onChange={(e) => setFieldValue(i, e.target.value)}
                      placeholder={field.placeholder}
                    />
                  )}
                </div>
              ))
            ) : (
              <div className="grid gap-1.5">
                <Label>{isRsshubFormType(form.type) ? "名字或 ID" : "源地址"}</Label>
                <Input
                  value={form.source}
                  onChange={(e) => setForm({ ...form, source: e.target.value })}
                  placeholder={SOURCE_PLACEHOLDER[form.type]}
                />
              </div>
            )}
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
            {editing ? (
              <div className="grid gap-1.5 rounded-md border border-kumo-hairline px-3 py-2">
                <Label className="text-muted-foreground">最新条目</Label>
                <LatestItem f={editing} />
              </div>
            ) : null}
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>取消</Button>
            <Button onClick={submit} disabled={!canSubmit}>
              {busy ? (editing ? "保存中…" : "创建中…") : editing ? "保存" : "创建"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
