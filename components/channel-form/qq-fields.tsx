"use client"

import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { StatusBadge } from "@/components/ui/status-badge"
import { Copy, Loader2 } from "lucide-react"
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
import { formatZoneDateTime } from "@/lib/timezone"

interface QqFieldsProps {
  form: UseFormReturn<ChannelFormData>
  channelId?: string
}

interface QqBotInfo {
  id: string
  name: string
  avatar: string
  uin: string | null
  shareUrl: string
  addFriendLink: string | null
  fetchedAt: number
}

interface QqStatus {
  configured: boolean
  connected: boolean
  ready: boolean
  hasRecipient: boolean
  recipient: { id: string; source: string; updatedAt: number | null } | null
  bot: QqBotInfo | null
  bindingWindow: { active: boolean; until: number | null; remainingMs: number }
  shortConnect: { failures: number; pausedUntil: number; lastSuccessAt: number | null; lastError: string | null }
  pollIntervalMinutes: number
  pendingSends: number
  retainedSends: Array<{ id: string; to: string; attempts: number; lastError: string | null }>
  lastConnectAt: number | null
  lastError: string | null
}

export function QqFields({ form, channelId }: QqFieldsProps) {
  const { toast } = useToast()
  const [status, setStatus] = useState<QqStatus | null>(null)
  const [qrSvg, setQrSvg] = useState("")
  const [bot, setBot] = useState<QqBotInfo | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [loadingBot, setLoadingBot] = useState(false)
  const [testing, setTesting] = useState(false)

  const appId = String(form.watch("botToken") || "").trim()
  const appSecret = String(form.watch("secret") || "").trim()
  const credentialsFilled = Boolean(appId && appSecret)
  const boundRecipient = status?.hasRecipient && status.recipient ? status.recipient : null

  const refreshStatus = useCallback(async () => {
    if (!channelId) return
    setRefreshing(true)
    try {
      const response = await fetch(`/api/qq/status?channelId=${encodeURIComponent(channelId)}`)
      const data = (await response.json()) as QqStatus & { ok?: boolean; error?: string }
      if (!response.ok || data.ok === false) {
        throw new Error(data.error || "获取状态失败")
      }
      setStatus({
        configured: Boolean(data.configured),
        connected: Boolean(data.connected),
        ready: Boolean(data.ready),
        hasRecipient: Boolean(data.hasRecipient),
        recipient: data.recipient ?? null,
        bot: data.bot ?? null,
        bindingWindow: data.bindingWindow ?? { active: false, until: null, remainingMs: 0 },
        shortConnect: data.shortConnect ?? { failures: 0, pausedUntil: 0, lastSuccessAt: null, lastError: null },
        pollIntervalMinutes: Number(data.pollIntervalMinutes ?? 5),
        pendingSends: Number(data.pendingSends ?? 0),
        retainedSends: data.retainedSends ?? [],
        lastConnectAt: data.lastConnectAt ?? null,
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
      const response = await fetch("/api/qq/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId }),
      })
      const data = (await response.json()) as { ok: boolean; error?: string; message?: string }
      if (!response.ok || !data.ok) {
        throw new Error(data.message || data.error || "连接失败")
      }
      toast({
        title: "绑定窗口已打开（10 分钟）",
        description: "窗口期内用手机 QQ 给机器人发一条消息即可完成绑定，发完即断开；到时也会自动断开",
      })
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

  async function loadBotInfo() {
    if (!channelId) {
      toast({ title: "请先保存通知渠道", description: "保存 AppID/AppSecret 后再获取机器人名片" })
      return
    }
    setLoadingBot(true)
    try {
      const response = await fetch(`/api/qq/bot-info?channelId=${encodeURIComponent(channelId)}`)
      const data = (await response.json()) as { ok: boolean; bot?: QqBotInfo; qrSvg?: string; error?: string; message?: string }
      if (!response.ok || !data.ok || !data.bot || !data.qrSvg) {
        throw new Error(data.message || data.error || "获取机器人信息失败")
      }
      setBot(data.bot)
      setQrSvg(data.qrSvg)
      toast({ title: "已获取机器人名片", description: "请用手机 QQ 扫码加好友" })
      await refreshStatus()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "获取机器人信息失败",
        description: error instanceof Error ? error.message : "请稍后重试",
      })
    } finally {
      setLoadingBot(false)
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

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast({ title: `${label}已复制` })
    } catch {
      toast({ variant: "destructive", title: "复制失败", description: "请手动选择复制" })
    }
  }

  const formatTime = (ts: number | null) =>
    ts ? formatZoneDateTime(new Date(ts)) : "无"

  const formatRemaining = (ms: number) => {
    const total = Math.max(0, Math.ceil(ms / 1000))
    const m = Math.floor(total / 60)
    const s = total % 60
    return `${m} 分 ${String(s).padStart(2, "0")} 秒`
  }

  const connection = !credentialsFilled
    ? { tone: "idle" as const, label: "未连接", detail: "未填写本通道的 AppID/AppSecret" }
    : !status
      ? channelId
        ? { tone: "pending" as const, label: "查询中", detail: "" }
        : { tone: "idle" as const, label: "未连接", detail: "保存渠道后可查询连接状态" }
      : status.bindingWindow.active
        ? {
            tone: "pending" as const,
            label: "绑定窗口内",
            detail: `剩余 ${formatRemaining(status.bindingWindow.remainingMs)}，发一条消息即绑定并断开`,
          }
        : status.connected
          ? { tone: "success" as const, label: "短连中", detail: "正在收指令" }
          : {
              tone: "idle" as const,
              label: "短连轮询",
              detail: `每 ${status.pollIntervalMinutes} 分钟收一次入站，推送走 REST API`,
            }

  return (
    <>
      <div className="flex items-center gap-1 text-sm font-medium">
        QQ 官方机器人（q.qq.com 创建）
        <InfoHint label="说明">
          走 QQ 官方机器人 API（api.bot.qq.com），不是个人号协议。在 q.qq.com 建机器人时「开发设置 → IP 白名单」请留空，否则 Worker 出口 IP 会被拦截。接收人、入站消息按通道各自保存，互不影响。用户私聊机器人发来的消息由系统短连收取：按「系统设置 → 系统任务频率 → QQ 短连」的间隔，默认每 5 分钟短连网关一次，取完积压入站、执行指令后断开，失败按次数退避
        </InfoHint>
      </div>

      <FormField
        control={form.control}
        name="botToken"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              AppID
              <span className="text-kumo-text-danger ml-1">*</span>
            </FormLabel>
            <FormControl>
              <Input
                type="password"
                autoComplete="off"
                placeholder="请输入 QQ 机器人的 AppID"
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="secret"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              AppSecret
              <span className="text-kumo-text-danger ml-1">*</span>
            </FormLabel>
            <FormControl>
              <Input
                type="password"
                autoComplete="off"
                placeholder="请输入 QQ 机器人的 AppSecret"
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" onClick={connectGateway} disabled={connecting || !credentialsFilled || !channelId}>
            {connecting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            建立连接
          </Button>
          <InfoHint label="绑定窗口说明">
            点开后 10 分钟内，用手机 QQ 给机器人发一条消息即可完成绑定，发完自动断开；到点也会自动断开
          </InfoHint>
        </div>
        <Button type="button" variant="outline" onClick={loadBotInfo} disabled={loadingBot || !credentialsFilled || !channelId}>
          {loadingBot && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          二维码
        </Button>
        <Button type="button" variant="outline" onClick={refreshStatus} disabled={refreshing || !channelId}>
          {refreshing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          刷新
        </Button>
        <Button type="button" variant="outline" onClick={sendTest} disabled={testing || !credentialsFilled}>
          {testing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          测试
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">连接状态</span>
        <StatusBadge tone={connection.tone}>{connection.label}</StatusBadge>
        {connection.detail ? <span className="text-muted-foreground">{connection.detail}</span> : null}
      </div>
      {credentialsFilled && status?.configured && (
        <div className="space-y-1 text-sm text-muted-foreground">
          <div>
            短连轮询：
            <span className="ml-1 font-medium text-foreground">
              每 {status.pollIntervalMinutes} 分钟一次 · 上次成功 {formatTime(status.shortConnect.lastSuccessAt)}
            </span>
            {status.shortConnect.failures > 0 && (
              <span className="ml-2 text-kumo-text-danger">
                连续失败 {status.shortConnect.failures} 次，退避至 {formatTime(status.shortConnect.pausedUntil)}
              </span>
            )}
          </div>
          <div>
            默认接收人：
            {boundRecipient ? (
              <span className="ml-1 inline-flex flex-wrap items-center gap-x-2 gap-y-1 align-middle">
                <span className="break-all font-mono font-medium text-foreground">{boundRecipient.id}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => copyText(boundRecipient.id, "默认接收人 openid")}
                >
                  <Copy className="mr-1 h-3 w-3" />
                  复制
                </Button>
                <span className="text-xs">
                  （{boundRecipient.source === "inbound" ? "已绑定，最近入站发送方" : boundRecipient.source}）
                </span>
              </span>
            ) : (
              <span className="ml-1 inline-flex items-center gap-1 align-middle">
                <span className="font-medium text-foreground">尚未绑定</span>
                <InfoHint label="绑定说明">
                  扫码加机器人为好友后，点上方「建立连接」打开 10 分钟绑定窗口，窗口内给机器人发任意一句话即完成绑定
                </InfoHint>
              </span>
            )}
          </div>
          {status.lastError && (
            <div className="break-words text-kumo-text-danger">最近错误：{status.lastError}</div>
          )}
          {(status.pendingSends > 0 || status.retainedSends.length > 0) && (
            <div>
              待发队列：
              <span className="ml-1 font-medium text-foreground">
                待重试 {status.pendingSends} 条{status.retainedSends.length > 0 ? `，已保留 ${status.retainedSends.length} 条（三次重试失败，不会丢弃）` : ""}
              </span>
            </div>
          )}
        </div>
      )}

      {bot && qrSvg && (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-kumo-hairline bg-kumo-base p-4">
          <div className="flex items-center gap-2">
            {bot.avatar && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={bot.avatar} alt={bot.name} className="h-8 w-8 rounded-full" />
            )}
            <div className="text-sm">
              <div className="font-medium text-foreground">{bot.name || "QQ 机器人"}</div>
              {bot.uin && <div className="text-xs text-muted-foreground">机器人 QQ 号：{bot.uin}</div>}
            </div>
          </div>
          <div
            className="aspect-square h-auto w-full max-w-[13rem] text-foreground sm:max-w-[13.5rem]"
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
          <div className="flex items-center gap-1 text-sm text-muted-foreground">
            <span>用手机 QQ 扫码加好友</span>
            <InfoHint label="加好友说明">
              加完后点「建立连接」开 10 分钟绑定窗口，窗口内发任意一句话即登记为默认接收人；也可以在手机 QQ 里搜索「{bot.name || "机器人昵称"}」添加。二维码内容只含加好友链接，不含 AppSecret
            </InfoHint>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => copyText(bot.shareUrl, "加好友链接")}>
              <Copy className="mr-1 h-3 w-3" />
              加好友链接
            </Button>
            {bot.uin && (
              <Button type="button" variant="outline" size="sm" onClick={() => copyText(bot.uin!, "机器人 QQ 号")}>
                <Copy className="mr-1 h-3 w-3" />
                QQ 号
              </Button>
            )}
            {bot.addFriendLink && (
              <Button type="button" variant="outline" size="sm" onClick={() => copyText(bot.addFriendLink!, "名片 scheme 链接")}>
                <Copy className="mr-1 h-3 w-3" />
                名片链接
              </Button>
            )}
          </div>
        </div>
      )}

      <FormField
        control={form.control}
        name="chatId"
        render={({ field }) => (
          <FormItem>
            <div className="flex items-center gap-1">
              <FormLabel>接收人 openid（可选）</FormLabel>
              <InfoHint label="接收人 openid">填用户的 user_openid（一串字符），不是 QQ 号</InfoHint>
            </div>
            <FormControl>
              <Input placeholder="留空则发给绑定的默认接收人" className="font-mono" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  )
}
