import { describe, expect, it } from "vitest"
import { parseCommand } from "@/lib/commands/parser"
import { helpText } from "@/lib/commands/parser"
import { parseBindRequest } from "@/lib/commands/binding"
import { processInboundText } from "@/lib/commands/engine"
import { executeCommand } from "@/lib/commands/execute"
import { handleTelegramUpdate, type TelegramUpdate } from "@/lib/telegram/inbound"
import {
  TELEGRAM_COMMAND_MENU,
  UNBOUND_TELEGRAM_MENU,
  telegramMenuFor,
} from "@/lib/telegram/menu"

const NOW = new Date("2026-12-12T13:08:00.000Z")

const SLASH_SET = [
  "/help",
  "/status",
  "/monitors",
  "/following",
  "/recent",
  "/ack",
  "/mute 30",
  "/resume",
  "/test",
  "/bind",
]

function settingsDbStub(rows: Record<string, string>, data: Record<string, any[]> = {}) {
  const extractKey = (where: any): string => {
    const param = (where?.queryChunks ?? []).find((c: any) => c?.constructor?.name === "Param")
    return param?.value ?? ""
  }
  return {
    query: {
      appSettings: {
        findFirst: async ({ where }: any) => {
          const key = extractKey(where)
          if (key === "owner_user_id" && rows[key] === undefined) {
            return { key, value: "u1" }
          }
          return rows[key] !== undefined ? { key, value: rows[key] } : undefined
        },
      },
      users: { findFirst: async () => ({ id: "u1" }) },
      monitors: { findMany: async () => data.monitors ?? [] },
      followings: { findMany: async () => data.followings ?? [] },
      channels: { findMany: async () => data.channels ?? [], findFirst: async () => (data.channels ?? [])[0] },
      channelKeyBindings: { findFirst: async () => undefined, findMany: async () => [] },
      mcpKeys: { findFirst: async () => undefined, findMany: async () => [] },
      incidents: { findMany: async () => data.incidents ?? [] },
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

function telegramChannel(overrides: Record<string, unknown> = {}) {
  return {
    id: "tg1",
    name: "TG 机器人",
    type: "telegram",
    status: "active",
    botToken: "123:abc",
    chatId: "555",
    secret: "secret_value",
    userId: "u1",
    ...overrides,
  } as any
}

function stubFetch(calls: Array<{ url: string; body: any }>) {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input)
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null })
    const result = url.includes("getWebhookInfo") ? { url: "", pending_update_count: 0 } : true
    return new Response(JSON.stringify({ ok: true, result }), { status: 200 })
  }) as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

describe("Telegram 英文斜杠指令全集", () => {
  it("/help /status /monitors /following /recent /ack /mute /resume /test 都解析成对应指令", () => {
    expect(parseCommand("/help")).toEqual({ name: "help" })
    expect(parseCommand("/status")).toEqual({ name: "status" })
    expect(parseCommand("/monitors")).toEqual({ name: "monitor" })
    expect(parseCommand("/following")).toEqual({ name: "track" })
    expect(parseCommand("/recent")).toEqual({ name: "confirm" })
    expect(parseCommand("/ack")).toEqual({ name: "confirm" })
    expect(parseCommand("/resume")).toEqual({ name: "resume" })
    expect(parseCommand("/test")).toEqual({ name: "test" })
  })

  it("/mute 带参数字段解析成分钟，中文写法等价", () => {
    expect(parseCommand("/mute 30")).toEqual({ name: "mute", minutes: 30 })
    expect(parseCommand("/mute 2h")).toEqual({ name: "mute", minutes: 120 })
    expect(parseCommand("/mute 30 此通道")).toEqual({
      name: "mute",
      minutes: 30,
      scope: "channel",
    })
    expect(parseCommand("静默 30 分钟")).toEqual({ name: "mute", minutes: 30 })
  })

  it("群聊 @机器人名 后缀在所有斜杠指令上都剥得掉", () => {
    const cases: Array<[string, string]> = [
      ["/help@onpush_bot", "help"],
      ["/status@onpush_bot", "status"],
      ["/monitors@onpush_bot", "monitor"],
      ["/following@onpush_bot", "track"],
      ["/recent@onpush_bot", "confirm"],
      ["/ack@onpush_bot", "confirm"],
      ["/test@onpush_bot", "test"],
      ["/resume@onpush_bot", "resume"],
    ]
    for (const [text, name] of cases) {
      expect(parseCommand(text)?.name).toBe(name)
    }
    expect(parseCommand("/mute@onpush_bot 20")).toEqual({ name: "mute", minutes: 20 })
    expect(parseCommand("/mute@onpush_bot 20 本通道")).toEqual({
      name: "mute",
      minutes: 20,
      scope: "channel",
    })
  })

  it("/bind 带密钥与 @机器人名 后缀都能识别", () => {
    expect(parseBindRequest("/bind")).toEqual({ kind: "start" })
    expect(parseBindRequest("/bind@onpush_bot")).toEqual({ kind: "start" })
    expect(parseBindRequest("/bind opm_abc")).toEqual({ kind: "key", key: "opm_abc" })
    expect(parseBindRequest("/bind@onpush_bot opm_abc")).toEqual({ kind: "key", key: "opm_abc" })
    expect(parseBindRequest("绑定 opm_abc")).toEqual({ kind: "key", key: "opm_abc" })
    expect(parseBindRequest("今天天气不错")).toBeNull()
  })

  it("带 @机器人名 的状态指令走完入站分发并回复原会话", async () => {
    const calls: Array<{ url: string; body: any }> = []
    const restore = stubFetch(calls)
    try {
      const db = settingsDbStub({ ai_command_enabled: "0" }, {
        monitors: [
          { id: "m1", name: "蓝点网", status: "up", isActive: true, lastCheckAt: NOW.toISOString() },
        ],
      })
      const update: TelegramUpdate = {
        message: {
          text: "/status@onpush_bot",
          chat: { id: 555, type: "private" },
          from: { id: 555 },
        },
      }
      const outcome = await handleTelegramUpdate(
        db,
        {} as CloudflareEnv,
        telegramChannel(),
        update,
        NOW,
      )
      expect(outcome?.handled && outcome.command).toBe("status")
      const sent = calls.filter((c) => c.url.includes("/sendMessage"))
      expect(sent).toHaveLength(1)
      expect(sent[0].body.chat_id).toBe("555")
      expect(sent[0].body.text).toContain("监控 1 正常")
    } finally {
      restore()
    }
  })

  it("/mute 带参数在渠道内静默当前通道，/resume 提前恢复", async () => {
    const db = settingsDbStub({})
    const muted = await processInboundText({
      db,
      channel: { id: "tg1", name: "TG 机器人", type: "telegram" },
      userId: "u1",
      senderId: "555",
      boundRecipientId: "555",
      text: "/mute 30 此通道",
      reply: async () => {},
      now: NOW,
    })
    expect(muted.handled && muted.reply).toContain("已静默本通道 30 分钟")

    const resumed = await executeCommand(
      db,
      { name: "resume", scope: "channel" },
      { userId: "u1", channelId: "tg1", now: NOW },
    )
    expect(resumed.text).toBe("已恢复本通道推送")
  })

  it("帮助把英文斜杠指令排在前，中文别名退到最后两行", () => {
    const lines = helpText("zh").split("\n")
    expect(lines[0]).toBe("OnPush 指令")
    for (const slash of SLASH_SET) {
      expect(helpText("zh")).toContain(slash)
    }
    const slashLines = lines.filter((line) => line.startsWith("/"))
    expect(slashLines).toHaveLength(10)
    expect(slashLines.every((line) => /^\/[a-z]+/.test(line))).toBe(true)
    expect(slashLines.some((line) => /[\u4e00-\u9fa5]/.test(line))).toBe(true)
    expect(lines.at(-2)).toContain("中文别名")
    expect(lines.at(-1)).toContain("静默 30 分钟")
    expect(lines.at(-1)).toContain("静默此通道十分钟")
    for (const lang of ["zh", "en"] as const) {
      expect(helpText(lang).endsWith("。")).toBe(false)
      expect(helpText(lang).endsWith(".")).toBe(false)
    }
    expect(helpText()).toBe(helpText("en"))
    expect(helpText("zh")).not.toBe(helpText("en"))
  })

  it("菜单按使用频率排全部档，档位菜单同口径裁掉高级指令", () => {
    expect(TELEGRAM_COMMAND_MENU.map((entry) => entry.command)).toEqual([
      "status",
      "monitors",
      "following",
      "recent",
      "test",
      "mute",
      "resume",
      "help",
    ])
    expect(TELEGRAM_COMMAND_MENU.some((entry) => entry.command === "ack")).toBe(false)
    expect(UNBOUND_TELEGRAM_MENU.map((entry) => entry.command)).toEqual(["bind", "help"])
    expect(telegramMenuFor("push").map((entry) => entry.command)).toEqual(["test", "help"])
    expect(telegramMenuFor("full")).toEqual(TELEGRAM_COMMAND_MENU)
    expect(telegramMenuFor("owner")).toEqual(TELEGRAM_COMMAND_MENU)
    for (const entry of [...TELEGRAM_COMMAND_MENU, ...UNBOUND_TELEGRAM_MENU]) {
      expect(entry.description.length).toBeLessThanOrEqual(256)
      expect(entry.description).not.toMatch(/[\u4e00-\u9fa5]/)
      expect(entry.description.endsWith(".")).toBe(false)
    }
  })
})
