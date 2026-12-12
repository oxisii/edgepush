import type { PushDb } from "@/lib/push"
import { recordPushHistory } from "@/lib/push-history"
import { classifyCommandWithAi, type AiLike } from "./ai"
import { collectAiCommandContext } from "./context"
import {
  aiUnavailableText,
  executeCommand,
  muteDurationText,
  unknownCommandText,
} from "./execute"
import { getAiCommandModel } from "./model"
import { commandDisplayName, helpText, parseCommand, type ParsedCommand } from "./parser"
import { isAiCommandEnabled, isRateLimited, getAiCommandPrompt } from "./store"

export interface InboundChannel {
  id: string
  name: string
  type: string
}

export interface InboundRequest {
  db: PushDb
  env?: CloudflareEnv
  channel: InboundChannel
  userId: string
  senderId: string
  boundRecipientId: string
  text: string
  reply: (text: string) => Promise<void>
  now?: Date
}

export type InboundOutcome =
  | { handled: false; reason: "not_bound" }
  | { handled: true; command: string | null; reply: string; menu?: string; flushStash?: boolean }

export function isBoundRecipient(senderId: string, boundRecipientId: string): boolean {
  const sender = senderId.trim()
  const bound = boundRecipientId.trim()
  return Boolean(sender) && Boolean(bound) && sender === bound
}

async function recordCommandHistory(
  db: PushDb,
  req: InboundRequest,
  commandName: string | null,
  replyText: string,
  ok: boolean,
): Promise<void> {
  await recordPushHistory(db, {
    source: {
      type: "command",
      label: `${req.channel.name} 指令`,
      userId: req.userId,
    },
    messageObj: { title: commandName ? `指令：${commandDisplayName(commandName as ParsedCommand["name"])}` : "无法识别" },
    details: [
      {
        channelId: req.channel.id,
        channelName: req.channel.name,
        ok,
        message: replyText.slice(0, 100),
      },
    ],
    ok,
  })
}

async function replyNoticeWithMenu(
  req: InboundRequest,
  text: string,
  commandName: string | null,
): Promise<InboundOutcome> {
  const menu = helpText()
  await req.reply(text).catch(() => {})
  await req.reply(menu).catch(() => {})
  await recordCommandHistory(req.db, req, commandName, text, true)
  return { handled: true, command: commandName, reply: text, menu }
}

function needsAiClassification(command: ParsedCommand | null): boolean {
  if (!command) return true
  return command.name === "mute" && command.minutes === undefined
}

export async function processInboundText(req: InboundRequest): Promise<InboundOutcome> {
  if (!isBoundRecipient(req.senderId, req.boundRecipientId)) {
    return { handled: false, reason: "not_bound" }
  }

  const now = req.now ?? new Date()
  if (await isRateLimited(req.db, req.channel.id, now.getTime())) {
    const reply = "指令过于频繁，请稍后再试"
    await req.reply(reply).catch(() => {})
    return { handled: true, command: null, reply }
  }

  const exact = parseCommand(req.text)
  let command = exact
  let viaAi = false

  if (needsAiClassification(exact)) {
    const aiEnabled = await isAiCommandEnabled(req.db)
    const ai = aiEnabled ? (req.env?.AI as AiLike | undefined) : undefined
    if (ai) {
      const context = await collectAiCommandContext(req.db, {
        channel: req.channel,
        userId: req.userId,
        now,
      })
      const model = await getAiCommandModel(req.db)
      const customPrompt = await getAiCommandPrompt(req.db)
      const result = await classifyCommandWithAi(ai, req.text, { now, context, customPrompt, model })
      if (result.kind === "command") {
        command = result.command
        viaAi = true
      } else if (exact) {
        return replyNoticeWithMenu(req, muteDurationText(), exact.name)
      } else {
        const text = result.kind === "error" ? aiUnavailableText() : unknownCommandText()
        return replyNoticeWithMenu(req, text, null)
      }
    } else {
      return replyNoticeWithMenu(
        req,
        exact ? muteDurationText() : unknownCommandText(),
        exact ? exact.name : null,
      )
    }
  }

  const resolved = command as ParsedCommand
  try {
    const result = await executeCommand(req.db, resolved, {
      userId: req.userId,
      channelId: req.channel.id,
      now,
    })
    await req.reply(result.text).catch(() => {})
    await recordCommandHistory(req.db, req, resolved.name, result.text, true)
    return {
      handled: true,
      command: viaAi ? `${resolved.name}(ai)` : resolved.name,
      reply: result.text,
      flushStash: result.flushStash,
    }
  } catch (error) {
    console.warn(`[commands] execute ${resolved.name} failed`, error)
    const reply = "指令执行失败，请稍后再试或回复「帮助」"
    await req.reply(reply).catch(() => {})
    await recordCommandHistory(req.db, req, resolved.name, reply, false)
    return { handled: true, command: resolved.name, reply }
  }
}
