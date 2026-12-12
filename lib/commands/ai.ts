import { z } from "zod"
import { COMMAND_NAMES, MAX_MUTE_MINUTES, type CommandName, type ParsedCommand } from "./parser"

export const AI_COMMAND_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
export const AI_MIN_CONFIDENCE = 0.7

export interface AiLike {
  run(model: string, input: unknown): Promise<unknown>
}

const aiOutputSchema = z.object({
  command: z.enum(COMMAND_NAMES),
  minutes: z.number().int().positive().max(MAX_MUTE_MINUTES).optional(),
  confidence: z.number().min(0).max(1),
})

export type AiClassifyResult =
  | { kind: "command"; command: ParsedCommand }
  | { kind: "no_match" }
  | { kind: "error" }

function buildPrompt(text: string, now: Date): string {
  return [
    "你是 OnPush 的指令意图识别器。用户从推送渠道（微信/QQ/CMCC）回复了一条自然语言消息，请判断其意图并映射到下面的指令集之一。",
    "指令集：",
    "- help 帮助：列出指令",
    "- status 状态：监控与追踪概览",
    "- monitor 监控：监控列表与状态",
    "- track 追踪：追踪列表与最近更新",
    "- confirm 确认：确认最近未确认告警",
    "- mute 静默：全局静默一段时间，需要 minutes 参数（分钟数，如「静默 1 小时」=60，「今晚别吵我到明天早上」按当前时间估算到明天早上 8 点的分钟数）",
    "- resume 恢复：提前解除静默",
    `当前时间：${now.toISOString()}`,
    "只允许输出一个 JSON 对象，不要输出任何其他文字：",
    '{"command": "help|status|monitor|track|confirm|mute|resume", "minutes": 可选，仅 mute 需要, "confidence": 0 到 1 的置信度}',
    "如果无法映射到以上任何指令，command 填 help 且 confidence 填 0.1。",
    `用户消息：${text}`,
  ].join("\n")
}

export function extractJsonObject(raw: string): string | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1] : raw
  const start = candidate.indexOf("{")
  const end = candidate.lastIndexOf("}")
  if (start < 0 || end <= start) return null
  return candidate.slice(start, end + 1)
}

export function validateAiCommand(payload: unknown): ParsedCommand | null {
  const parsed = aiOutputSchema.safeParse(payload)
  if (!parsed.success) return null
  const { command, minutes, confidence } = parsed.data
  if (confidence < AI_MIN_CONFIDENCE) return null
  if (command === "mute") {
    if (typeof minutes !== "number" || minutes < 1) return null
    return { name: command as CommandName, minutes }
  }
  return { name: command as CommandName }
}

export async function classifyCommandWithAi(ai: AiLike, text: string, now = new Date()): Promise<AiClassifyResult> {
  let raw: unknown
  try {
    raw = await ai.run(AI_COMMAND_MODEL, {
      messages: [
        { role: "system", content: "你是指令意图识别器，只输出 JSON" },
        { role: "user", content: buildPrompt(text, now) },
      ],
    })
  } catch (error) {
    console.warn("[commands] ai classify failed", error)
    return { kind: "error" }
  }
  const content =
    typeof raw === "string"
      ? raw
      : typeof (raw as { response?: unknown })?.response === "string"
        ? (raw as { response: string }).response
        : JSON.stringify(raw)
  const json = extractJsonObject(content)
  if (!json) return { kind: "no_match" }
  try {
    const command = validateAiCommand(JSON.parse(json))
    return command ? { kind: "command", command } : { kind: "no_match" }
  } catch {
    return { kind: "no_match" }
  }
}
