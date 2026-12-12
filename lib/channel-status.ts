import { CHANNEL_TYPES } from "@/lib/channels"
import { isInSilentPeriod } from "@/lib/channels/events"
import { isValidSecretFormat } from "@/lib/telegram/webhook"
import { parseWeixinConfig } from "@/lib/weixin/config"
import { zoneParts } from "@/lib/timezone"

export const BIDIRECTIONAL_CHANNEL_TYPES: string[] = [
  CHANNEL_TYPES.TELEGRAM,
  CHANNEL_TYPES.WEIXIN,
  CHANNEL_TYPES.QQ,
  CHANNEL_TYPES.CMCC,
]

export type ChannelStatusTone = "success" | "pending" | "idle"

export type ChannelStatusKey = "connection" | "recipient" | "authorized" | "silent" | "inbound"

export interface ChannelStatusChip {
  key: ChannelStatusKey
  label: string
  tone: ChannelStatusTone
  detail: string
}

export interface ChannelStatusInput {
  type: string
  botToken?: string | null
  secret?: string | null
  webhook?: string | null
  chatId?: string | null
  config?: string | null
  silentEnabled?: boolean | null
  silentStart?: string | null
  silentEnd?: string | null
  commandMutedUntil?: number | null
}

export interface ChannelStatusContext {
  timezone: string
  now?: Date
  lastInboundAt?: string | null
}

export interface ChannelStatus {
  bidirectional: boolean
  chips: ChannelStatusChip[]
  detail: string
}

export function isBidirectionalChannel(type: string): boolean {
  return BIDIRECTIONAL_CHANNEL_TYPES.includes(type)
}

function trimmed(value?: string | null): string {
  return String(value ?? "").trim()
}

function clockText(timezone: string, at: Date): string {
  const parts = zoneParts(timezone, at)
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`
}

function stampText(timezone: string, at: Date): string {
  const parts = zoneParts(timezone, at)
  const month = String(parts.month).padStart(2, "0")
  const day = String(parts.day).padStart(2, "0")
  return `${month}-${day} ${clockText(timezone, at)}`
}

function connectionChip(channel: ChannelStatusInput): ChannelStatusChip {
  const botToken = trimmed(channel.botToken)
  const secret = trimmed(channel.secret)

  if (channel.type === CHANNEL_TYPES.TELEGRAM) {
    if (!botToken) {
      return { key: "connection", label: "未连接", tone: "idle", detail: "还没填 Bot Token" }
    }
    if (!isValidSecretFormat(secret)) {
      return {
        key: "connection",
        label: "待设置菜单",
        tone: "pending",
        detail: "webhook 还没指到本通道，点编辑页的「设置菜单」",
      }
    }
    return {
      key: "connection",
      label: "已连接",
      tone: "success",
      detail: "webhook 已指向本通道，入站密钥已就绪",
    }
  }

  if (channel.type === CHANNEL_TYPES.WEIXIN) {
    if (!botToken || !trimmed(channel.webhook)) {
      return { key: "connection", label: "未连接", tone: "idle", detail: "还没扫码连接微信" }
    }
    if (!parseWeixinConfig(channel.config).contextToken) {
      return {
        key: "connection",
        label: "待会话",
        tone: "pending",
        detail: "让收件人给这个微信发一条消息，会话就绪后即可收发",
      }
    }
    return { key: "connection", label: "已连接", tone: "success", detail: "扫码会话就绪，收发都通" }
  }

  if (channel.type === CHANNEL_TYPES.QQ) {
    if (!botToken || !secret) {
      return { key: "connection", label: "未配置", tone: "idle", detail: "还缺 AppID 或 AppSecret" }
    }
    return {
      key: "connection",
      label: "已配置",
      tone: "success",
      detail: "凭据齐全，入站按 QQ 短连间隔拉取",
    }
  }

  if (channel.type === CHANNEL_TYPES.CMCC) {
    if (!secret) {
      return { key: "connection", label: "未配置", tone: "idle", detail: "还缺 CMCC_API_KEY" }
    }
    return {
      key: "connection",
      label: "已配置",
      tone: "success",
      detail: "密钥齐全，入站按 CMCC 短连间隔拉取",
    }
  }

  return { key: "connection", label: "仅推送", tone: "idle", detail: "本类型只做单向下发，不收指令" }
}

function recipientChip(channel: ChannelStatusInput): ChannelStatusChip {
  const chatId = trimmed(channel.chatId)
  if (!chatId) {
    return {
      key: "recipient",
      label: "未绑接收人",
      tone: "pending",
      detail: "还没绑定接收人，指令与推送都发不出去",
    }
  }
  return {
    key: "recipient",
    label: "已绑接收人",
    tone: "success",
    detail: `绑定的接收人 ${chatId}`,
  }
}

function authorizedChip(channel: ChannelStatusInput): ChannelStatusChip {
  const bound = trimmed(channel.chatId) !== ""
  return {
    key: "authorized",
    label: bound ? "授权 1 人" : "授权 0 人",
    tone: bound ? "success" : "idle",
    detail: bound ? "指令只认绑定的接收人，别人发消息不执行" : "没有绑定接收人，谁发指令都不执行",
  }
}

function silentChip(
  channel: ChannelStatusInput,
  timezone: string,
  now: Date,
): ChannelStatusChip | null {
  const mutedUntil = channel.commandMutedUntil ?? 0
  if (Number.isFinite(mutedUntil) && mutedUntil > now.getTime()) {
    return {
      key: "silent",
      label: `静默至 ${clockText(timezone, new Date(mutedUntil))}`,
      tone: "idle",
      detail: "指令静默中，到点自动恢复",
    }
  }
  const silent = isInSilentPeriod(timezone, now, {
    silentEnabled: Boolean(channel.silentEnabled),
    silentStart: channel.silentStart ?? null,
    silentEnd: channel.silentEnd ?? null,
  })
  if (!silent) return null
  return {
    key: "silent",
    label: `静默至 ${trimmed(channel.silentEnd) || "08:00"}`,
    tone: "idle",
    detail: "静默时段内的推送先暂存，时段结束后合并补发",
  }
}

function inboundChip(context: ChannelStatusContext): ChannelStatusChip {
  const raw = trimmed(context.lastInboundAt)
  const at = raw ? new Date(raw) : null
  if (!at || !Number.isFinite(at.getTime())) {
    return { key: "inbound", label: "无入站", tone: "idle", detail: "还没收到过这个通道的入站消息" }
  }
  const now = context.now ?? new Date()
  const nowParts = zoneParts(context.timezone, now)
  const atParts = zoneParts(context.timezone, at)
  const sameDay =
    nowParts.year === atParts.year && nowParts.month === atParts.month && nowParts.day === atParts.day
  const stamp = stampText(context.timezone, at)
  return {
    key: "inbound",
    label: sameDay ? `入站 ${clockText(context.timezone, at)}` : `入站 ${stamp.slice(0, 5)}`,
    tone: "idle",
    detail: `最近一条入站消息 ${stamp}`,
  }
}

export function buildChannelStatus(
  channel: ChannelStatusInput,
  context: ChannelStatusContext,
): ChannelStatus {
  const now = context.now ?? new Date()
  const bidirectional = isBidirectionalChannel(channel.type)
  const chips: ChannelStatusChip[] = [connectionChip(channel)]

  if (bidirectional) {
    chips.push(recipientChip(channel))
    chips.push(authorizedChip(channel))
  }

  const silent = silentChip(channel, context.timezone, now)
  if (silent) chips.push(silent)

  if (bidirectional) chips.push(inboundChip(context))

  return {
    bidirectional,
    chips,
    detail: chips.map((chip) => `${chip.label}：${chip.detail}`).join("\n"),
  }
}
