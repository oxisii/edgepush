import { describe, expect, it } from "vitest"
import { processInboundText } from "@/lib/commands/engine"
import { aiUnavailableText, unknownCommandText } from "@/lib/commands/execute"
import { helpText } from "@/lib/commands/parser"
import { UNKNOWN_MENU_COOLDOWN_MS } from "@/lib/commands/store"
import type { AiLike } from "@/lib/commands/ai"
import { handleTelegramUpdate } from "@/lib/telegram/inbound"

function settingsDbStub(rows: Record<string, string>) {
  const extractKey = (where: any): string => {
    const param = (where?.queryChunks ?? []).find((c: any) => c?.constructor?.name === "Param")
    return param?.value ?? ""
  }
  return {
    query: {
      appSettings: {
        findFirst: async ({ where }: any) => {
          const key = extractKey(where)
          if (key === "owner_user_id" && rows[key] === undefined) return { key, value: "u1" }
          return rows[key] !== undefined ? { key, value: rows[key] } : undefined
        },
      },
      monitors: { findMany: async () => [] },
      followings: { findMany: async () => [] },
      channels: { findMany: async () => [], findFirst: async () => undefined },
      channelKeyBindings: { findFirst: async () => undefined, findMany: async () => [] },
      mcpKeys: { findFirst: async () => undefined, findMany: async () => [] },
      incidents: { findMany: async () => [] },
    },
    insert: () => ({
      values: (v: any) => ({
        onConflictDoUpdate: async ({ set }: any) => {
          rows[v.key] = set.value
        },
      }),
    }),
    update: () => ({ set: () => ({ where: async () => {} }) }),
    delete: () => ({
      where: async (where: any) => {
        delete rows[extractKey(where)]
      },
    }),
  } as any
}

const NOW = new Date("2026-12-12T13:08:00.000Z")

function at(offsetMs: number): Date {
  return new Date(NOW.getTime() + offsetMs)
}

interface SendOptions {
  db: any
  text: string
  senderId?: string
  channelId?: string
  languageCode?: string | null
  env?: CloudflareEnv
  now?: Date
}

async function send(opts: SendOptions) {
  const replies: string[] = []
  const senderId = opts.senderId ?? "555"
  const outcome = await processInboundText({
    db: opts.db,
    env: (opts.env ?? {}) as CloudflareEnv,
    channel: { id: opts.channelId ?? "tg1", name: "TG 机器人", type: "telegram" },
    userId: "u1",
    senderId,
    boundRecipientId: senderId,
    text: opts.text,
    languageCode: opts.languageCode ?? "en-US",
    reply: async (text: string) => void replies.push(text),
    now: opts.now ?? NOW,
  })
  return { outcome, replies }
}

describe("未识别回复的完整菜单冷却", () => {
  it("同一发送者首次未识别附完整菜单，冷却内只回简短提示", async () => {
    const db = settingsDbStub({ ai_command_enabled: "0" })
    const first = await send({ db, text: "今天天气不错" })
    expect(first.outcome.handled).toBe(true)
    expect(first.outcome.handled && first.outcome.command).toBeNull()
    expect(first.replies).toEqual([unknownCommandText(), helpText("en")])
    expect(first.outcome.handled && first.outcome.menu).toBe(helpText("en"))

    const second = await send({ db, text: "随便聊聊", now: at(5 * 60_000) })
    expect(second.replies).toEqual([unknownCommandText()])
    expect(second.outcome.handled && second.outcome.menu).toBeUndefined()
    expect(second.replies[0]).toContain("/help")
    expect(second.replies[0].endsWith("。")).toBe(false)

    const third = await send({ db, text: "还是不懂", now: at(UNKNOWN_MENU_COOLDOWN_MS - 1) })
    expect(third.replies).toHaveLength(1)
  })

  it("冷却结束后首次未识别重新附完整菜单", async () => {
    const db = settingsDbStub({ ai_command_enabled: "0" })
    await send({ db, text: "今天天气不错" })
    const cooled = await send({ db, text: "过十分钟了", now: at(UNKNOWN_MENU_COOLDOWN_MS) })
    expect(cooled.replies).toEqual([unknownCommandText(), helpText("en")])
    expect(cooled.outcome.handled && cooled.outcome.menu).toBe(helpText("en"))

    const within = await send({ db, text: "紧接着", now: at(UNKNOWN_MENU_COOLDOWN_MS + 60_000) })
    expect(within.replies).toEqual([unknownCommandText()])
  })

  it("不同发送者互不影响：一人冷却内，另一人照常附菜单", async () => {
    const db = settingsDbStub({ ai_command_enabled: "0" })
    await send({ db, text: "今天天气不错", senderId: "555" })

    const other = await send({ db, text: "我也不懂", senderId: "777", now: at(60_000) })
    expect(other.replies).toEqual([unknownCommandText(), helpText("en")])

    const first = await send({ db, text: "我再看一眼", senderId: "555", now: at(60_000) })
    expect(first.replies).toHaveLength(1)

    const third = await send({ db, text: "我是新人", senderId: "999", now: at(90_000) })
    expect(third.replies).toHaveLength(2)
  })

  it("冷却按渠道隔离，同一发送者换渠道重新附菜单", async () => {
    const db = settingsDbStub({ ai_command_enabled: "0" })
    await send({ db, text: "今天天气不错", channelId: "tg1" })
    const otherChannel = await send({ db, text: "今天天气不错", channelId: "tg2", now: at(60_000) })
    expect(otherChannel.replies).toHaveLength(2)
    const sameChannel = await send({ db, text: "还是不懂", channelId: "tg1", now: at(60_000) })
    expect(sameChannel.replies).toHaveLength(1)
  })

  it("语言跟随发送者：中文菜单只在中文用户冷却到期时附上", async () => {
    const db = settingsDbStub({ ai_command_enabled: "0" })
    const first = await send({ db, text: "今天天气不错", languageCode: "zh-CN" })
    expect(first.replies).toEqual([unknownCommandText(), helpText("zh")])
    const second = await send({ db, text: "还是不懂", languageCode: "zh-CN", now: at(60_000) })
    expect(second.replies).toEqual([unknownCommandText()])
    expect(second.replies[0].endsWith("。")).toBe(false)
  })

  it("AI 不可用的提示同样受冷却，不重复追加菜单", async () => {
    const db = settingsDbStub({})
    const ai: AiLike = {
      run: async () => {
        throw new Error("ai down")
      },
    }
    const env = { AI: ai } as unknown as CloudflareEnv
    const first = await send({ db, text: "你好呀", env })
    expect(first.replies).toEqual([aiUnavailableText(), helpText("en")])
    const second = await send({ db, text: "喂喂", env, now: at(60_000) })
    expect(second.replies).toEqual([aiUnavailableText()])
  })

  it("已识别指令不占用冷却，未识别才计时", async () => {
    const db = settingsDbStub({ ai_command_enabled: "0" })
    const status = await send({ db, text: "状态" })
    expect(status.outcome.handled && status.outcome.command).toBe("status")
    expect(status.replies).toHaveLength(1)
    const unknown = await send({ db, text: "随便聊聊", now: at(1_000) })
    expect(unknown.replies).toEqual([unknownCommandText(), helpText("en")])
  })
})

function stubFetch(calls: Array<{ url: string; body: any }>) {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input)
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null })
    const result =
      url.includes("setWebhook") || url.includes("setMyCommands") || url.includes("sendMessage")
        ? true
        : {}
    return new Response(JSON.stringify({ ok: true, result }), { status: 200 })
  }) as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

describe("未识别回复冷却的 Telegram 端到端", () => {
  it("同一发送者一分钟内第二条未识别只发一条简短提示", async () => {
    const calls: Array<{ url: string; body: any }> = []
    const restore = stubFetch(calls)
    try {
      const db = settingsDbStub({ ai_command_enabled: "0" })
      const channel = {
        id: "tg1",
        name: "TG 机器人",
        type: "telegram",
        status: "active",
        botToken: "123:abc",
        chatId: "555",
        userId: "u1",
      } as any
      const update = (text: string) => ({
        message: { text, chat: { id: 555 }, from: { id: 555, language_code: "en-US" } },
      })

      const first = await handleTelegramUpdate(db, {} as CloudflareEnv, channel, update("今天有点热"), NOW)
      expect(first?.handled && first.menu).toBe(helpText("en"))
      const firstSent = calls.filter((c) => c.url.includes("/sendMessage"))
      expect(firstSent.map((c) => c.body.text)).toEqual([unknownCommandText(), helpText("en")])

      calls.length = 0
      const again = await handleTelegramUpdate(db, {} as CloudflareEnv, channel, update("还是热"), at(60_000))
      expect(again?.handled && again.menu).toBeUndefined()
      const second = calls.filter((c) => c.url.includes("/sendMessage"))
      expect(second).toHaveLength(1)
      expect(second[0].body.text).toBe(unknownCommandText())
    } finally {
      restore()
    }
  })
})
