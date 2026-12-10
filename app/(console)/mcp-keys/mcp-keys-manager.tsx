"use client"

import { useState } from "react"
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

export interface McpKeyItem {
  id: string
  name: string
  keyHashMasked: string
  tier: string
  enabled: boolean
  createdAt: string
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
    await fetch(`/api/mcp-keys/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !item.enabled }),
    })
    await refresh()
  }

  async function remove(item: McpKeyItem) {
    if (!window.confirm(`确认删除密钥「${item.name}」？删除后立即失效。`)) return
    await fetch(`/api/mcp-keys/${item.id}`, { method: "DELETE" })
    await refresh()
  }

  return (
    <div>
      <TablePanel minWidthClass="lg:min-w-[640px]">
        <TableHeader>
          <TableRow>
            <TableHead>名称</TableHead>
            <TableHead className="hidden sm:table-cell">密钥</TableHead>
            <TableHead className="hidden sm:table-cell">权限</TableHead>
            <TableHead className="hidden sm:table-cell">状态</TableHead>
            <TableHead className="hidden lg:table-cell">创建时间</TableHead>
            <TableHead className="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="text-center text-muted-foreground">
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
                    <span className="font-mono sm:hidden">{item.keyHashMasked}</span>
                    <span className="sm:hidden">{item.tier === "full" ? "全部（full）" : "推送（push）"}</span>
                    <span>{formatDate(item.createdAt)}</span>
                  </div>
                </TableCell>
                <TableCell className="hidden font-mono text-xs sm:table-cell">{item.keyHashMasked}</TableCell>
                <TableCell className="hidden sm:table-cell">{item.tier === "full" ? "全部（full）" : "推送（push）"}</TableCell>
                <TableCell className="hidden sm:table-cell">
                  <Switch checked={item.enabled} onCheckedChange={() => toggle(item)} />
                </TableCell>
                <TableCell className="hidden text-muted-foreground lg:table-cell">{formatDate(item.createdAt)}</TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" onClick={() => remove(item)}>
                    删除
                  </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </TablePanel>

      <div className="mt-4">
        <Button onClick={() => { setError(""); setRawKey(null); setOpen(true) }}>
          创建密钥
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>创建 MCP 密钥</DialogTitle>
            <DialogDescription>
              原始密钥只在本次展示一次，请立即复制保存。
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

      <Dialog open={rawKey !== null} onOpenChange={(o) => { if (!o) setRawKey(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>密钥已创建</DialogTitle>
            <DialogDescription>
              这是唯一一次展示原始密钥，之后只能看到掩码。请立即复制。
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md bg-muted p-3 font-mono text-sm break-all select-all">
            {rawKey}
          </div>
          <DialogFooter>
            <Button onClick={() => setRawKey(null)}>我已保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
