import type { PushDb } from "@/lib/push"
import { recordPushHistory } from "@/lib/push-history"
import { classifyCommandWithAi, type AiLike } from "./ai"
import { executeCommand, unknownCommandText } from "./execute"
import { commandDisplayName, helpText, parseCommand, type ParsedCommand } from "./parser"
import { isAiCommandEnabled, isRateLimited } from "./store"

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
  | { handled: true; command: string | null; reply: string; flushStash?: boolean }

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

export async function processInboundText(req: InboundRequest): Promise<InboundOutcome> {
  if (!isBoundRecipient(req.senderId, req.boundRecipientId)) {
    return { handled: false, reason: "not_bound" }
  }

  if (await isRateLimited(req.db, req.channel.id, (req.now ?? new Date()).getTime())) {
    const reply = "指令过于频繁，请稍后再试"
    await req.reply(reply).catch(() => {})
    return { handled: true, command: null, reply }
  }

  let command = parseCommand(req.text)
  let viaAi = false
  if (!command) {
    const aiEnabled = await isAiCommandEnabled(req.db)
    const ai = aiEnabled ? (req.env?.AI as AiLike | undefined) : undefined
    if (ai) {
      const result = await classifyCommandWithAi(ai, req.text, req.now ?? new Date())
      if (result.kind === "command") {
        command = result.command
        viaAi = true
      } else {
        const reply = result.kind === "error" ? helpText() : unknownCommandText()
        await req.reply(reply).catch(() => {})
        await recordCommandHistory(req.db, req, null, reply, true)
        return { handled: true, command: null, reply }
      }
    } else {
      const reply = helpText()
      await req.reply(reply).catch(() => {})
      await recordCommandHistory(req.db, req, null, reply, true)
      return { handled: true, command: null, reply }
    }
  }

  try {
    const result = await executeCommand(req.db, command, { userId: req.userId, now: req.now })
    await req.reply(result.text).catch(() => {})
    await recordCommandHistory(req.db, req, command.name, result.text, true)
    return { handled: true, command: viaAi ? `${command.name}(ai)` : command.name, reply: result.text, flushStash: result.flushStash }
  } catch (error) {
    console.warn(`[commands] execute ${command.name} failed`, error)
    const reply = "指令执行失败，请稍后再试或回复「帮助」"
    await req.reply(reply).catch(() => {})
    await recordCommandHistory(req.db, req, command.name, reply, false)
    return { handled: true, command: command.name, reply }
  }
}
