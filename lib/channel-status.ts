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

type ChannelStatusTone = "success" | "pending" | "idle"

type ChannelStatusKey = "connection" | "authorized" | "silent" | "inbound" | "disabled"

export interface ChannelStatusChip {
  key: ChannelStatusKey
  label: string
  tone: ChannelStatusTone
  detail: string
}

export interface ChannelStatusInput {
  type: string
  status?: string | null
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

interface ChannelStatusContext {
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

export function channelAuthorizedCount(channel: ChannelStatusInput): number {
  return trimmed(channel.chatId) ? 1 : 0
}

function connectionChip(channel: ChannelStatusInput): ChannelStatusChip | null {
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

  return null
}

function authorizedChip(channel: ChannelStatusInput): ChannelStatusChip | null {
  const count = channelAuthorizedCount(channel)
  if (count <= 0) return null
  return {
    key: "authorized",
    label: `授权 ${count} 人`,
    tone: "success",
    detail: `绑定的接收人 ${trimmed(channel.chatId)}，指令只认这个接收人`,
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
      label: "静默中",
      tone: "idle",
      detail: `指令静默中，${clockText(timezone, new Date(mutedUntil))} 自动恢复`,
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
    label: "静默中",
    tone: "idle",
    detail: `静默时段内的推送先暂存，${trimmed(channel.silentEnd) || "08:00"} 时段结束后合并补发`,
  }
}

function inboundChip(context: ChannelStatusContext): ChannelStatusChip | null {
  const raw = trimmed(context.lastInboundAt)
  const at = raw ? new Date(raw) : null
  if (!at || !Number.isFinite(at.getTime())) return null
  return {
    key: "inbound",
    label: "最近入站",
    tone: "idle",
    detail: `最近一条入站消息 ${stampText(context.timezone, at)}`,
  }
}

function disabledChip(): ChannelStatusChip {
  return { key: "disabled", label: "已停用", tone: "idle", detail: "停用后本通道不再推送" }
}

export function buildChannelStatus(
  channel: ChannelStatusInput,
  context: ChannelStatusContext,
): ChannelStatus {
  const now = context.now ?? new Date()
  const bidirectional = isBidirectionalChannel(channel.type)
  const chips: ChannelStatusChip[] = []

  if (channel.status === "inactive") chips.push(disabledChip())

  const connection = connectionChip(channel)
  if (connection) chips.push(connection)

  const authorized = bidirectional ? authorizedChip(channel) : null
  if (authorized) chips.push(authorized)

  const silent = silentChip(channel, context.timezone, now)
  if (silent) chips.push(silent)

  const inbound = bidirectional ? inboundChip(context) : null
  if (inbound) chips.push(inbound)

  return {
    bidirectional,
    chips,
    detail: chips.map((chip) => `${chip.label}：${chip.detail}`).join("\n"),
  }
}
