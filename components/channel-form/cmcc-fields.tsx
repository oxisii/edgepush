"use client"

import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Loader2 } from "lucide-react"
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { UseFormReturn } from "react-hook-form"
import type { ChannelFormData } from "@/lib/db/schema/channels"
import { useCallback, useEffect, useState } from "react"
import { useToast } from "@/components/ui/use-toast"
import { InfoHint } from "@/components/shell/info-hint"

interface CmccFieldsProps {
  form: UseFormReturn<ChannelFormData>
  channelId?: string
}

interface CmccStatus {
  configured: boolean
  connected: boolean
  authenticated: boolean
  hasRecipient: boolean
  recipient: { id: string; source: string; updatedAt: number | null } | null
  lastError: string | null
}

export function CmccFields({ form, channelId }: CmccFieldsProps) {
  const { toast } = useToast()
  const [status, setStatus] = useState<CmccStatus | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [testing, setTesting] = useState(false)

  const apiKey = String(form.watch("secret") || "").trim()
  const keyFilled = Boolean(apiKey)

  const refreshStatus = useCallback(async () => {
    if (!channelId) return
    setRefreshing(true)
    try {
      const response = await fetch(`/api/cmcc/status?channelId=${encodeURIComponent(channelId)}`)
      const data = (await response.json()) as CmccStatus & { ok?: boolean; error?: string }
      if (!response.ok || data.ok === false) {
        throw new Error(data.error || "获取状态失败")
      }
      setStatus({
        configured: Boolean(data.configured),
        connected: Boolean(data.connected),
        authenticated: Boolean(data.authenticated),
        hasRecipient: Boolean(data.hasRecipient),
        recipient: data.recipient ?? null,
        lastError: data.lastError ?? null,
      })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "获取连接状态失败",
        description: error instanceof Error ? error.message : "请稍后重试",
      })
    } finally {
      setRefreshing(false)
    }
  }, [channelId, toast])

  useEffect(() => {
    refreshStatus()
  }, [refreshStatus])

  async function connectGateway() {
    if (!channelId) {
      toast({ title: "请先保存通知渠道", description: "保存后再建立连接" })
      return
    }
    setConnecting(true)
    try {
      const response = await fetch("/api/cmcc/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId }),
      })
      const data = (await response.json()) as { ok: boolean; error?: string; message?: string }
      if (!response.ok || !data.ok) {
        throw new Error(data.message || data.error || "连接失败")
      }
      toast({ title: "CMCC 网关已连接" })
      await refreshStatus()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "连接失败",
        description: error instanceof Error ? error.message : "请稍后重试",
      })
    } finally {
      setConnecting(false)
    }
  }

  async function sendTest() {
    if (!channelId) {
      toast({ title: "请先保存通知渠道", description: "保存后再发送测试消息" })
      return
    }
    setTesting(true)
    try {
      const response = await fetch(`/api/channels/${channelId}/test`, { method: "POST" })
      const data = (await response.json()) as { ok: boolean; error?: string; message?: string }
      if (!response.ok || !data.ok) {
        throw new Error(data.message || data.error || "发送失败")
      }
      toast({ title: "测试消息已发送" })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "发送失败",
        description: error instanceof Error ? error.message : "请稍后重试",
      })
    } finally {
      setTesting(false)
    }
  }

  const connectedText = !keyFilled
    ? "未填写本通道的 CMCC_API_KEY"
    : !status
      ? channelId
        ? "查询中"
        : "保存渠道后可查询连接状态"
      : status.connected && status.authenticated
        ? "已连接并完成鉴权"
        : status.connected
          ? "已连接，等待鉴权"
          : "未连接"

  return (
    <>
      <div className="flex items-center gap-1 text-sm font-medium">
        中国移动新消息 ClawBot
        <InfoHint label="说明">
          每个 CMCC 通道使用自己的 CMCC_API_KEY，一个通道对应一个独立的网关连接（各自连接中国移动、各自保存接收人与入站消息）。同一个 key 配置到多个通道时各自独立连接；不同 key 彻底分开。发送经该通道专属的 CMCC_GATEWAY Durable Object 走中国移动 WebSocket
        </InfoHint>
      </div>

      <FormField
        control={form.control}
        name="secret"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              CMCC_API_KEY
              <span className="text-kumo-text-danger ml-1">*</span>
            </FormLabel>
            <FormControl>
              <Input
                type="password"
                autoComplete="off"
                placeholder="请输入本通道的 CMCC_API_KEY"
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      {!keyFilled && (
        <p className="text-sm font-medium text-kumo-text-danger">
          请填写本通道的 CMCC_API_KEY，填写并保存后才能建立连接和测试推送
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={refreshStatus} disabled={refreshing || !channelId}>
          {refreshing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          刷新状态
        </Button>
        <Button type="button" variant="outline" onClick={connectGateway} disabled={connecting || !keyFilled || !channelId}>
          {connecting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          建立连接
        </Button>
        <Button type="button" variant="outline" onClick={sendTest} disabled={testing || !keyFilled}>
          {testing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          测试
        </Button>
      </div>

      <div className="text-sm">
        连接状态：
        <span className="ml-1 font-medium text-foreground">{connectedText}</span>
      </div>
      {keyFilled && status?.configured && (
        <div className="text-sm text-muted-foreground">
          默认接收人：
          <span className="ml-1 font-medium text-foreground">
            {status.hasRecipient && status.recipient
              ? `${status.recipient.id}（${status.recipient.source === "inbound" ? "最近入站发送方" : status.recipient.source}）`
              : "尚未识别，留空接收人时将发给最近一次入站发送方"}
          </span>
          {status.lastError && (
            <span className="ml-2 text-kumo-text-danger">最近错误：{status.lastError}</span>
          )}
        </div>
      )}

      <FormField
        control={form.control}
        name="chatId"
        render={({ field }) => (
          <FormItem>
            <div className="flex items-center gap-1">
              <FormLabel>接收人（可选）</FormLabel>
              <InfoHint label="接收人">
                留空时默认发送给最近一次给该 ClawBot 发消息的发送方；填写后优先发给该接收人
              </InfoHint>
            </div>
            <FormControl>
              <Input placeholder="留空则使用最近一次入站发送方" className="font-mono" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  )
}
