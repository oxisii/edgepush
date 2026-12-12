export const COMMAND_NAMES = [
  "help",
  "status",
  "monitor",
  "track",
  "confirm",
  "mute",
  "resume",
  "test",
] as const
export type CommandName = (typeof COMMAND_NAMES)[number]

export const COMMAND_SCOPES = ["global", "channel"] as const
type CommandScope = (typeof COMMAND_SCOPES)[number]

export interface ParsedCommand {
  name: CommandName
  minutes?: number
  scope?: CommandScope
}

export const MAX_MUTE_MINUTES = 7 * 24 * 60

const HELP_WORDS = ["帮助", "帮助一下", "help", "h", "?", "？"]
const STATUS_WORDS = ["状态", "status"]
const MONITOR_WORDS = ["监控", "监控列表", "monitor", "monitors"]
const TRACK_WORDS = ["追踪", "追踪列表", "track", "following", "followings"]
const CONFIRM_WORDS = ["最近", "最近告警", "确认", "确认告警", "confirm", "ack", "recent"]
const TEST_WORDS = ["测试", "测试推送", "测试推送一下", "test", "testpush", "test push"]
const RESUME_WORDS = ["恢复", "解除静默", "取消静默", "resume"]
const MUTE_WORDS = ["静默", "mute"]
const CHANNEL_SCOPE_WORDS = [
  "此通道",
  "本通道",
  "这个通道",
  "当前通道",
  "此渠道",
  "本渠道",
  "这个渠道",
  "当前渠道",
  "此机器人",
  "本机器人",
]

const CN_DIGITS: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}
const CN_UNITS: Record<string, number> = { 十: 10, 百: 100 }
const NUMBER_TOKEN = "(?:\\d+(?:\\.\\d+)?|[零一二两三四五六七八九十百]+)"

function normalize(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/^[!/／]+/, "")
    .replace(/@[a-z0-9_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function parseNumberToken(raw: string): number | null {
  const token = raw.trim()
  if (!token) return null
  if (/^\d+(?:\.\d+)?$/.test(token)) return Number(token)
  if (token === "半") return 0.5
  let total = 0
  let digit: number | null = null
  for (const ch of token) {
    if (CN_DIGITS[ch] !== undefined) {
      digit = CN_DIGITS[ch]
      continue
    }
    const unit = CN_UNITS[ch]
    if (unit === undefined) return null
    total += (digit ?? 1) * unit
    digit = null
  }
  if (digit === null) return total > 0 ? total : null
  return total + digit
}

function parseScope(text: string): CommandScope {
  return CHANNEL_SCOPE_WORDS.some((word) => text.includes(word)) ? "channel" : "global"
}

function capMinutes(minutes: number): number | null {
  if (!Number.isFinite(minutes)) return null
  const rounded = Math.round(minutes)
  return rounded >= 1 ? Math.min(rounded, MAX_MUTE_MINUTES) : null
}

function stripScopeWords(text: string): string {
  let rest = text
  for (const word of CHANNEL_SCOPE_WORDS) rest = rest.split(word).join(" ")
  return rest.replace(/\s+/g, " ").trim()
}

export function parseMuteMinutes(text: string): number | null {
  const lower = normalize(text)
  if (!MUTE_WORDS.some((w) => lower.startsWith(w))) return null
  const duration = stripScopeWords(lower)

  const hourAndHalf = duration.match(
    new RegExp(`(${NUMBER_TOKEN})\\s*(?:个)?\\s*半\\s*(?:小时|钟头|hour|hours)`),
  )
  if (hourAndHalf) {
    const base = parseNumberToken(hourAndHalf[1])
    return base === null ? null : capMinutes((base + 0.5) * 60)
  }

  const halfHour = duration.match(/半\s*(?:个)?\s*(?:小时|钟头|hour|hours)/)
  if (halfHour) return 30

  const halfDay = duration.match(/半\s*(?:个)?\s*(?:天|日|day|days)/)
  if (halfDay) return capMinutes(720)

  const dayMatch = duration.match(new RegExp(`(${NUMBER_TOKEN})\\s*(天|日|day|days)`))
  if (dayMatch) {
    const value = parseNumberToken(dayMatch[1])
    return value === null ? null : capMinutes(value * 1440)
  }

  const hourMatch = duration.match(
    new RegExp(`(${NUMBER_TOKEN})\\s*(小时|钟头|点钟|hour|hours|hr|hrs|h)`),
  )
  if (hourMatch) {
    const value = parseNumberToken(hourMatch[1])
    return value === null ? null : capMinutes(value * 60)
  }

  const minuteMatch = duration.match(
    new RegExp(`(${NUMBER_TOKEN})\\s*(分钟|分|min|mins|minute|minutes|m)`),
  )
  if (minuteMatch) {
    const value = parseNumberToken(minuteMatch[1])
    return value === null ? null : capMinutes(value)
  }

  const bareMatch = duration.match(new RegExp(`(${NUMBER_TOKEN})\\s*$`))
  if (bareMatch) {
    const value = parseNumberToken(bareMatch[1])
    return value === null ? null : capMinutes(value)
  }
  return null
}

export function parseCommand(raw: string): ParsedCommand | null {
  const text = normalize(raw)
  if (!text) return null

  if (MUTE_WORDS.some((w) => text.startsWith(w))) {
    const command: ParsedCommand = { name: "mute", minutes: parseMuteMinutes(text) ?? undefined }
    if (parseScope(text) === "channel") command.scope = "channel"
    return command
  }

  if (HELP_WORDS.includes(text)) return { name: "help" }
  if (STATUS_WORDS.includes(text)) return { name: "status" }
  if (MONITOR_WORDS.includes(text)) return { name: "monitor" }
  if (TRACK_WORDS.includes(text)) return { name: "track" }
  if (CONFIRM_WORDS.includes(text)) return { name: "confirm" }
  if (TEST_WORDS.includes(text)) return { name: "test" }
  if (RESUME_WORDS.includes(text)) return { name: "resume" }
  if (RESUME_WORDS.some((w) => text.startsWith(w)) && parseScope(text) === "channel") {
    return { name: "resume", scope: "channel" }
  }
  return null
}

export function commandDisplayName(name: CommandName): string {
  const map: Record<CommandName, string> = {
    help: "帮助",
    status: "状态",
    monitor: "监控",
    track: "追踪",
    confirm: "最近",
    mute: "静默",
    resume: "恢复",
    test: "测试",
  }
  return map[name]
}

export function helpText(): string {
  return [
    "OnPush commands",
    "/status - monitors and trackers overview",
    "/monitors - monitor list and status",
    "/following - trackers and latest updates",
    "/recent - latest alerts, acknowledge the newest",
    "/ack - same as /recent",
    "/test - send a test push to this channel",
    "/mute 30 - mute 30 minutes, /mute 2h also works",
    "/resume - end mute early",
    "/bind <key> - bind an MCP key",
    "/help - this list",
    "中文别名：状态 监控 追踪 最近 确认 测试 静默 恢复 绑定 帮助",
    "静默示例：静默 30 分钟、静默此通道十分钟",
  ].join("\n")
}
