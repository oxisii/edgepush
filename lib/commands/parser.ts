export const COMMAND_NAMES = ["help", "status", "monitor", "track", "confirm", "mute", "resume"] as const
export type CommandName = (typeof COMMAND_NAMES)[number]

export interface ParsedCommand {
  name: CommandName
  minutes?: number
}

export const MAX_MUTE_MINUTES = 7 * 24 * 60

const HELP_WORDS = ["帮助", "帮助一下", "help", "h", "?", "？"]
const STATUS_WORDS = ["状态", "status"]
const MONITOR_WORDS = ["监控", "监控列表", "monitor"]
const TRACK_WORDS = ["追踪", "追踪列表", "track"]
const CONFIRM_WORDS = ["确认", "确认告警", "confirm"]
const RESUME_WORDS = ["恢复", "解除静默", "取消静默", "resume"]
const MUTE_WORDS = ["静默", "mute"]

function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ")
}

export function parseMuteMinutes(text: string): number | null {
  const lower = normalize(text)
  if (!MUTE_WORDS.some((w) => lower.startsWith(w))) return null
  const dayMatch = lower.match(/(\d+(?:\.\d+)?)\s*(天|日|day|days)/)
  if (dayMatch) {
    const minutes = Math.round(Number(dayMatch[1]) * 1440)
    return minutes >= 1 ? Math.min(minutes, MAX_MUTE_MINUTES) : null
  }
  const hourMatch = lower.match(/(\d+(?:\.\d+)?)\s*(小时|点钟|hour|hours|hr|hrs|h)/)
  if (hourMatch) {
    const minutes = Math.round(Number(hourMatch[1]) * 60)
    return minutes >= 1 ? Math.min(minutes, MAX_MUTE_MINUTES) : null
  }
  const minuteMatch = lower.match(/(\d+(?:\.\d+)?)\s*(分钟|分|min|mins|minute|minutes|m)/)
  if (minuteMatch) {
    const minutes = Math.round(Number(minuteMatch[1]))
    return minutes >= 1 ? Math.min(minutes, MAX_MUTE_MINUTES) : null
  }
  return null
}

export function parseCommand(raw: string): ParsedCommand | null {
  const text = normalize(raw)
  if (!text) return null

  const muteMinutes = parseMuteMinutes(text)
  if (muteMinutes !== null) return { name: "mute", minutes: muteMinutes }
  if (MUTE_WORDS.some((w) => text.startsWith(w))) {
    return { name: "mute", minutes: undefined }
  }

  if (HELP_WORDS.includes(text)) return { name: "help" }
  if (STATUS_WORDS.includes(text)) return { name: "status" }
  if (MONITOR_WORDS.includes(text)) return { name: "monitor" }
  if (TRACK_WORDS.includes(text)) return { name: "track" }
  if (CONFIRM_WORDS.includes(text)) return { name: "confirm" }
  if (RESUME_WORDS.includes(text)) return { name: "resume" }
  return null
}

export function commandDisplayName(name: CommandName): string {
  const map: Record<CommandName, string> = {
    help: "帮助",
    status: "状态",
    monitor: "监控",
    track: "追踪",
    confirm: "确认",
    mute: "静默",
    resume: "恢复",
  }
  return map[name]
}

export function helpText(): string {
  return [
    "可用指令：",
    "帮助：查看本列表",
    "状态：监控与追踪概览",
    "监控：监控列表与状态",
    "追踪：追踪列表与最近更新",
    "确认：确认最近未确认告警",
    "静默 X：全局静默 X 分钟/小时（如「静默 30 分钟」），到时自动恢复",
    "恢复：提前解除静默",
  ].join("\n")
}
