"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { PageToolbar, ToolbarButton } from "@/components/shell/page-toolbar"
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table"
import { TablePanel } from "@/components/shell/table-panel"
import { useToast } from "@/components/ui/use-toast"
import { MoreHorizontal } from "lucide-react"
import { formatDate } from "@/lib/utils"

export interface McpKeyItem {
  id: string
  name: string
  tier: string
  enabled: boolean
  createdAt: string
  hasKeyValue: boolean
}

const TIER_LABELS: Record<string, string> = {
  full: "全部（full）",
  push: "推送（push）",
}

export function McpKeysManager({
  initial,
  userName,
}: {
  initial: McpKeyItem[]
  userName: string
}) {
  const [list, setList] = useState<McpKeyItem[]>(initial)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [tier, setTier] = useState("push")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [rawKey, setRawKey] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<McpKeyItem | null>(null)
  const [renameValue, setRenameValue] = useState("")
  const [resetTarget, setResetTarget] = useState<McpKeyItem | null>(null)
  const [resetBusy, setResetBusy] = useState(false)
  const [tierTarget, setTierTarget] = useState<McpKeyItem | null>(null)
  const [tierValue, setTierValue] = useState("push")
  const [keyCache, setKeyCache] = useState<Record<string, string>>({})
  const { toast } = useToast()

  async function refresh() {
    const res = await fetch("/api/mcp-keys")
    if (res.ok) setList((await res.json()) as McpKeyItem[])
  }

  async function submit() {
    setBusy(true)
    setError("")
    try {
      const res = await fetch("/api/mcp-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, tier }),
      })
      const data = (await res.json()) as any
      if (!res.ok) throw new Error(data.error || "创建失败")
      setRawKey(data.rawKey as string)
      setOpen(false)
      setName("")
      setTier("push")
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建失败")
    } finally {
      setBusy(false)
    }
  }

  async function toggle(item: McpKeyItem) {
    await patch(item, { enabled: !item.enabled })
  }

  async function patch(item: McpKeyItem, body: Record<string, unknown>) {
    await fetch(`/api/mcp-keys/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    await refresh()
  }

  async function fetchKey(item: McpKeyItem): Promise<string> {
    const res = await fetch(`/api/mcp-keys/${item.id}/reveal`)
    const data = (await res.json()) as { key?: string; error?: string }
    if (!res.ok || !data.key) throw new Error(data.error || "复制失败")
    setKeyCache((cache) => ({ ...cache, [item.id]: data.key as string }))
    return data.key
  }

  async function prefetchKey(item: McpKeyItem) {
    if (!item.hasKeyValue || keyCache[item.id]) return
    await fetchKey(item).catch(() => undefined)
  }

  async function copyKey(item: McpKeyItem) {
    try {
      const cached = keyCache[item.id]
      const key = cached ?? (await fetchKey(item))
      await navigator.clipboard.writeText(key)
      toast({ description: "密钥已复制" })
    } catch (e) {
      toast({
        variant: "destructive",
        description: e instanceof Error ? e.message : "复制失败",
      })
    }
  }

  async function resetKey() {
    const item = resetTarget
    if (!item) return
    setResetBusy(true)
    try {
      const res = await fetch(`/api/mcp-keys/${item.id}/regenerate`, { method: "POST" })
      const data = (await res.json()) as { key?: string; error?: string }
      if (!res.ok || !data.key) {
        toast({ variant: "destructive", description: data.error || "重置密钥失败" })
        return
      }
      setRawKey(data.key)
      setKeyCache((cache) => {
        const next = { ...cache }
        delete next[item.id]
        return next
      })
      setResetTarget(null)
      await refresh()
      toast({ description: "密钥已重置" })
    } finally {
      setResetBusy(false)
    }
  }

  async function remove(item: McpKeyItem) {
    if (!window.confirm(`确认删除密钥「${item.name}」？删除后立即失效`)) return
    await fetch(`/api/mcp-keys/${item.id}`, { method: "DELETE" })
    await refresh()
  }

  function openRename(item: McpKeyItem) {
    setRenaming(item)
    setRenameValue(item.name)
  }

  function openTier(item: McpKeyItem) {
    setTierTarget(item)
    setTierValue(item.tier)
  }

  return (
    <div>
      <PageToolbar
        actions={
          <ToolbarButton onClick={() => { setError(""); setRawKey(null); setOpen(true) }}>
            创建密钥
          </ToolbarButton>
        }
      />
      <TablePanel minWidthClass="lg:min-w-[640px]">
        <TableHeader>
          <TableRow>
            <TableHead>名称</TableHead>
            <TableHead className="hidden sm:table-cell">权限</TableHead>
            <TableHead className="hidden sm:table-cell">状态</TableHead>
            <TableHead className="hidden lg:table-cell">创建时间</TableHead>
            <TableHead className="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="text-center text-muted-foreground">
                暂无 MCP 密钥
              </TableCell>
            </TableRow>
          ) : (
            list.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="font-medium">
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <span className="truncate">{item.name}</span>
                    <Switch
                      className="sm:hidden"
                      checked={item.enabled}
                      onCheckedChange={() => toggle(item)}
                    />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground lg:hidden">
                    <span className="sm:hidden">{TIER_LABELS[item.tier] ?? item.tier}</span>
                    <span>{formatDate(item.createdAt)}</span>
                  </div>
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  {TIER_LABELS[item.tier] ?? item.tier}
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <Switch checked={item.enabled} onCheckedChange={() => toggle(item)} />
                </TableCell>
                <TableCell className="hidden text-muted-foreground lg:table-cell">
                  {formatDate(item.createdAt)}
                </TableCell>
                <TableCell className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-9 w-9 p-0 sm:h-8 sm:w-8"
                        onPointerDown={() => prefetchKey(item)}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        disabled={!item.hasKeyValue}
                        onClick={() => copyKey(item)}
                      >
                        <span className="flex flex-col">
                          复制密钥
                          {!item.hasKeyValue && (
                            <span className="text-xs text-muted-foreground">
                              旧密钥无法查看原文
                            </span>
                          )}
                        </span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => openRename(item)}>
                        更改备注
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => openTier(item)}>
                        修改权限
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-kumo-text-warning"
                        onClick={() => setResetTarget(item)}
                      >
                        重置密钥
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-kumo-text-danger"
                        onClick={() => remove(item)}
                      >
                        删除
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </TablePanel>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>创建 MCP 密钥</DialogTitle>
            <DialogDescription>
              创建后可在操作菜单里随时复制密钥
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="mcp-key-name">名称</Label>
              <Input
                id="mcp-key-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={`例如：${userName || "主"}的 AI 客户端`}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>权限档位</Label>
              <Select value={tier} onValueChange={setTier}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="push">push（仅推送与只读查询）</SelectItem>
                  <SelectItem value="full">full（全部管理功能）</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              取消
            </Button>
            <Button onClick={submit} disabled={busy || !name.trim()}>
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={renaming !== null} onOpenChange={(o) => { if (!o) setRenaming(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>更改备注</DialogTitle>
            <DialogDescription>备注只用于区分密钥，不影响密钥本身</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mcp-key-rename">备注</Label>
            <Input
              id="mcp-key-rename"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenaming(null)}>
              取消
            </Button>
            <Button
              disabled={!renameValue.trim()}
              onClick={async () => {
                if (!renaming) return
                await patch(renaming, { name: renameValue.trim() })
                setRenaming(null)
                toast({ description: "备注已更新" })
              }}
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={tierTarget !== null} onOpenChange={(o) => { if (!o) setTierTarget(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>修改权限</DialogTitle>
          </DialogHeader>
          <Select value={tierValue} onValueChange={setTierValue}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="push">push（仅推送与只读查询）</SelectItem>
              <SelectItem value="full">full（全部管理功能）</SelectItem>
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTierTarget(null)}>
              取消
            </Button>
            <Button
              onClick={async () => {
                if (!tierTarget) return
                await patch(tierTarget, { tier: tierValue })
                setTierTarget(null)
              }}
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={resetTarget !== null} onOpenChange={(o) => { if (!o) setResetTarget(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>重置密钥</AlertDialogTitle>
            <AlertDialogDescription>
              重置「{resetTarget?.name}」的密钥后旧密钥立即失效，需要把新密钥更新到客户端里
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resetBusy}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={resetBusy}
              onClick={(e) => {
                e.preventDefault()
                void resetKey()
              }}
              className="border border-kumo-text-warning bg-transparent text-kumo-text-warning shadow-none hover:bg-kumo-text-warning/10"
            >
              重置密钥
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={rawKey !== null} onOpenChange={(o) => { if (!o) setRawKey(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>密钥已生成</DialogTitle>
            <DialogDescription>
              复制保存后关闭，之后可在操作菜单里再次复制
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md bg-muted p-3 font-mono text-sm break-all select-all">
            {rawKey}
          </div>
          <DialogFooter>
            <Button onClick={() => setRawKey(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
