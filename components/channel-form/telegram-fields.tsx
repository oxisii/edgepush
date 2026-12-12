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

interface TelegramFieldsProps {
  form: UseFormReturn<ChannelFormData>
  channelId?: string
}

interface TelegramWebhookStatus {
  configured: boolean
  url: string
  expectedUrl: string
  secretSet: boolean
  pendingUpdateCount: number
  lastErrorMessage: string | null
}

export function TelegramFields({ form, channelId }: TelegramFieldsProps) {
  const [isLoading, setIsLoading] = useState(false)
  const [status, setStatus] = useState<TelegramWebhookStatus | null>(null)
  const [statusError, setStatusError] = useState("")
  const [refreshing, setRefreshing] = useState(false)
  const [setting, setSetting] = useState(false)
  const [removing, setRemoving] = useState(false)
  const { toast } = useToast()

  const refreshStatus = useCallback(async () => {
    if (!channelId) return
    setRefreshing(true)
    setStatusError("")
    try {
      const response = await fetch(
        `/api/telegram/webhook/status?channelId=${encodeURIComponent(channelId)}`,
      )
      const data = (await response.json()) as TelegramWebhookStatus & {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!response.ok || data.ok === false) {
        throw new Error(data.message || data.error || "获取状态失败")
      }
      setStatus({
        configured: Boolean(data.configured),
        url: String(data.url || ""),
        expectedUrl: String(data.expectedUrl || ""),
        secretSet: Boolean(data.secretSet),
        pendingUpdateCount: Number(data.pendingUpdateCount || 0),
        lastErrorMessage: data.lastErrorMessage ?? null,
      })
    } catch (error) {
      setStatus(null)
      setStatusError(error instanceof Error ? error.message : "读取失败，请稍后重试")
    } finally {
      setRefreshing(false)
    }
  }, [channelId])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  async function setupWebhook() {
    if (!channelId) return
    setSetting(true)
    try {
      const response = await fetch("/api/telegram/webhook/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId }),
      })
      const data = (await response.json()) as {
        ok?: boolean
        message?: string
        commandsOk?: boolean
        commandsError?: string | null
      }
      if (!response.ok || data.ok === false) {
        throw new Error(data.message || "设置 webhook 失败")
      }
      toast({
        title: "已设置 webhook",
        description:
          data.commandsOk === false
            ? `webhook 已指向本通道，指令菜单注册失败：${data.commandsError || "请稍后重试"}`
            : "webhook 已指向本通道，指令菜单已注册",
      })
      await refreshStatus()
    } catch (error) {
      toast({
        title: "设置失败",
        description: error instanceof Error ? error.message : "请稍后重试",
        variant: "destructive",
      })
    } finally {
      setSetting(false)
    }
  }

  async function removeWebhook() {
    if (!channelId) return
    setRemoving(true)
    try {
      const response = await fetch("/api/telegram/webhook/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId }),
      })
      const data = (await response.json()) as { ok?: boolean; message?: string }
      if (!response.ok || data.ok === false) {
        throw new Error(data.message || "删除 webhook 失败")
      }
      toast({ title: "已删除 webhook", description: "现在可以重新用获取会话 ID 或改回轮询" })
      await refreshStatus()
    } catch (error) {
      toast({
        title: "删除失败",
        description: error instanceof Error ? error.message : "请稍后重试",
        variant: "destructive",
      })
    } finally {
      setRemoving(false)
    }
  }

  async function getChatId() {
    const botToken = form.getValues("botToken")
    if (!botToken) {
      toast({
        title: "错误",
        description: "请先输入 Bot Token",
        variant: "destructive",
      })
      return
    }

    setIsLoading(true)
    try {
      const response = await fetch(
        `https://api.telegram.org/bot${botToken}/getUpdates`
      )
      const data = await response.json() as { 
        ok: boolean
        result: Array<{
          message: {
            chat: {
              id: number
            }
          }
        }>
        description?: string
      }
      
      if (!response.ok) {
        throw new Error(data.description || "获取失败")
      }

      if (!data.result?.length) {
        throw new Error("未找到任何消息,请先发送一条消息给机器人")
      }

      const chatId = data.result[0].message.chat.id
      form.setValue("chatId", chatId.toString())
      
      toast({
        title: "成功",
        description: "已获取到 Chat ID",
      })
    } catch (error) {
      toast({
        title: "获取失败",
        description: error instanceof Error ? error.message : "请稍后重试",
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <>
      <FormField
        control={form.control}
        name="botToken"
        render={({ field }) => (
          <FormItem>
            <div className="flex items-center gap-1">
              <FormLabel>
                Bot Token
                <span className="text-kumo-text-danger ml-1">*</span>
              </FormLabel>
              <InfoHint label="如何获取 Bot Token">
                通过{" "}
                <a
                  href="https://t.me/BotFather"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium underline underline-offset-4"
                >
                  Bot Father
                </a>{" "}
                申请创建一个新的机器人，之后在下方输入获取到的令牌
              </InfoHint>
            </div>
            <FormControl>
              <Input 
                placeholder="请输入 Bot Token" 
                className="font-mono"
                {...field} 
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="chatId"
        render={({ field }) => (
          <FormItem>
            <div className="flex items-center gap-1">
              <FormLabel>
                Chat ID
                <span className="text-kumo-text-danger ml-1">*</span>
              </FormLabel>
              <InfoHint label="如何获取 Chat ID">
                点击你的机器人，随便发送一条消息，之后点击上方的「获取会话 ID」按钮
              </InfoHint>
            </div>
            <div className="flex gap-2">
              <FormControl>
                <Input 
                  placeholder="请输入 Chat ID" 
                  {...field} 
                />
              </FormControl>
              <Button 
                type="button"
                variant="outline"
                disabled={isLoading}
                onClick={getChatId}
              >
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                获取会话 ID
              </Button>
            </div>
            <FormMessage />
          </FormItem>
        )}
      />
      {channelId ? (
        <div className="rounded-md border border-kumo-hairline px-3 py-3">
          <div className="flex items-center gap-1">
            <span className="kumo-title-group">双向指令</span>
            <InfoHint label="双向指令说明">
              <p>点「设置菜单」会把 webhook 指到本通道专属地址并带上密钥，同时注册原生指令菜单，两件事一并完成</p>
              <p>菜单按会话绑定的密钥档位显示：未绑定只有绑定与帮助，绑定推送档少几项，绑定全部档才全</p>
              <p>菜单里有帮助、状态、监控、追踪、最近告警、静默、恢复与测试，斜杠指令、中文指令与自然语言都能用</p>
              <p>测试会往本通道发一条测试推送，用来确认这个通道能收到消息</p>
              <p>webhook 与 getUpdates 互斥，设置之后「获取会话 ID」取不到消息，需要先删除 webhook 才能恢复</p>
              <p>改了 Bot Token 或换了访问域名要重新点一次，通道先保存再设置</p>
            </InfoHint>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={setting} onClick={setupWebhook}>
              {setting && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              设置菜单
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={refreshing}
              onClick={() => void refreshStatus()}
            >
              刷新状态
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={removing}
              onClick={removeWebhook}
            >
              {removing && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              删除 webhook
            </Button>
          </div>
          <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
            {refreshing ? <p>正在读取 webhook 状态</p> : null}
            {!refreshing && !status ? (
              <p>尚未读到 webhook 状态，点刷新状态重试{statusError ? `：${statusError}` : ""}</p>
            ) : null}
            {!refreshing && status && !status.configured ? <p>尚未设置 webhook</p> : null}
            {!refreshing && status && status.configured ? (
              <p className="break-all">webhook：{status.url || status.expectedUrl}</p>
            ) : null}
            {!refreshing && status && status.configured ? (
              <p>
                待处理更新 {status.pendingUpdateCount} 条
                {status.secretSet ? "" : "，密钥未写入需要重新设置"}
              </p>
            ) : null}
            {!refreshing && status && status.configured && status.lastErrorMessage ? (
              <p className="break-all">最近错误：{status.lastErrorMessage}</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  )
}
