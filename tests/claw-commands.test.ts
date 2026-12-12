import { describe, expect, it } from "vitest"
import {
  MAX_MUTE_MINUTES,
  commandDisplayName,
  helpText,
  parseCommand,
  parseMuteMinutes,
} from "@/lib/commands/parser"
import { isBoundRecipient, processInboundText } from "@/lib/commands/engine"
import { aiUnavailableText, executeCommand, unknownCommandText } from "@/lib/commands/execute"
import {
  classifyCommandWithAi,
  extractJsonObject,
  validateAiCommand,
  type AiLike,
} from "@/lib/commands/ai"
import {
  clearMute,
  isGlobalMuted,
  setMuteUntil,
  stashMutedPush,
  takeMutedStash,
  MAX_STASHED_PUSHES,
  isAiCommandEnabled,
  setAiCommandEnabled,
} from "@/lib/commands/store"
import {
  backoffDelayMs,
  isShortConnectPaused,
  nextShortConnectState,
  SHORT_CONNECT_BASE_BACKOFF_MS,
  SHORT_CONNECT_MAX_BACKOFF_MS,
} from "@/workers/do/short-connect"
import { extractWeixinText } from "@/lib/weixin/poll"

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
          if (key === "owner_user_id" && rows[key] === undefined) {
            return { key, value: "user1" }
          }
          return rows[key] !== undefined ? { key, value: rows[key] } : undefined
        },
      },
      users: { findFirst: async () => ({ id: "user1" }) },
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
    delete: () => ({
      where: async (where: any) => {
        delete rows[extractKey(where)]
      },
    }),
  } as any
}

describe("指令解析", () => {
  it("中文与英文别名都能识别", () => {
    expect(parseCommand("帮助")?.name).toBe("help")
    expect(parseCommand("help")?.name).toBe("help")
    expect(parseCommand("状态")?.name).toBe("status")
    expect(parseCommand("status")?.name).toBe("status")
    expect(parseCommand("监控")?.name).toBe("monitor")
    expect(parseCommand("追踪")?.name).toBe("track")
    expect(parseCommand("确认")?.name).toBe("confirm")
    expect(parseCommand("恢复")?.name).toBe("resume")
    expect(parseCommand("解除静默")?.name).toBe("resume")
    expect(parseCommand("  帮助  ")?.name).toBe("help")
  })

  it("静默时长解析：分钟/小时/英文缩写", () => {
    expect(parseCommand("静默 30 分钟")).toEqual({ name: "mute", minutes: 30 })
    expect(parseCommand("静默 1 小时")).toEqual({ name: "mute", minutes: 60 })
    expect(parseCommand("静默30分钟")).toEqual({ name: "mute", minutes: 30 })
    expect(parseCommand("静默 2 小时")).toEqual({ name: "mute", minutes: 120 })
    expect(parseCommand("mute 45m")?.name).toBe("mute")
    expect(parseCommand("mute 2h")?.minutes).toBe(120)
    expect(parseMuteMinutes("静默 8 天")).toBe(MAX_MUTE_MINUTES)
    expect(parseCommand("静默")).toEqual({ name: "mute", minutes: undefined })
    expect(parseCommand("静默一下")?.name).toBe("mute")
  })

  it("静默上限封顶 7 天，非法时长不算静默指令参数", () => {
    expect(parseMuteMinutes("静默 20000 分钟")).toBe(MAX_MUTE_MINUTES)
    expect(parseMuteMinutes("静默 0 分钟")).toBeNull()
    expect(parseCommand("今天天气不错")).toBeNull()
    expect(parseCommand("删除所有监控")).toBeNull()
  })

  it("指令展示名与帮助文案", () => {
    expect(commandDisplayName("mute")).toBe("静默")
    expect(commandDisplayName("test")).toBe("测试")
    expect(parseCommand("测试")?.name).toBe("test")
    expect(helpText()).toContain("/mute 30")
    expect(helpText()).toContain("/test - send a test push to this channel")
    expect(helpText().endsWith("。")).toBe(false)
  })
})

describe("绑定接收人校验", () => {
  it("只认绑定接收人", () => {
    expect(isBoundRecipient("u_abc", "u_abc")).toBe(true)
    expect(isBoundRecipient("u_abc ", " u_abc")).toBe(true)
    expect(isBoundRecipient("u_xyz", "u_abc")).toBe(false)
    expect(isBoundRecipient("", "u_abc")).toBe(false)
    expect(isBoundRecipient("u_abc", "")).toBe(false)
  })
})

describe("指令引擎", () => {
  const baseReq = (db: any, overrides: Record<string, unknown> = {}) => ({
    db,
    env: {} as CloudflareEnv,
    channel: { id: "ch1", name: "测试渠道", type: "qq" },
    userId: "user1",
    senderId: "bound_user",
    boundRecipientId: "bound_user",
    text: "帮助",
    reply: async () => {},
    ...overrides,
  })

  it("非绑定接收人忽略且不回复", async () => {
    const db = settingsDbStub({})
    let replied = ""
    const outcome = await processInboundText(baseReq(db, {
      senderId: "stranger",
      reply: async (t: string) => { replied = t },
    }))
    expect(outcome.handled).toBe(false)
    expect(replied).toBe("")
  })

  it("绑定接收人精确指令直接执行并回复", async () => {
    const db = settingsDbStub({})
    let replied = ""
    const outcome = await processInboundText(baseReq(db, {
      text: "帮助",
      reply: async (t: string) => { replied = t },
    }))
    expect(outcome.handled).toBe(true)
    expect(outcome.handled && outcome.command).toBe("help")
    expect(replied).toBe(helpText())
  })

  it("无法识别文本在 AI 关闭时回复提示与指令菜单", async () => {
    const db = settingsDbStub({ ai_command_enabled: "0" })
    const replies: string[] = []
    const outcome = await processInboundText(baseReq(db, {
      text: "今晚别吵我",
      reply: async (t: string) => void replies.push(t),
    }))
    expect(outcome.handled).toBe(true)
    expect(outcome.handled && outcome.command).toBeNull()
    expect(replies[0]).toBe(unknownCommandText())
    expect(replies[1]).toBe(helpText())
  })

  it("AI 低置信度回复确认/帮助而不是乱执行", async () => {
    const db = settingsDbStub({})
    const ai: AiLike = {
      run: async () => ({ response: '{"command":"mute","minutes":600,"confidence":0.2}' }),
    }
    const replies: string[] = []
    const outcome = await processInboundText(baseReq(db, {
      env: { AI: ai } as unknown as CloudflareEnv,
      text: "随便聊聊",
      reply: async (t: string) => void replies.push(t),
    }))
    expect(outcome.handled).toBe(true)
    expect(outcome.handled && outcome.command).toBeNull()
    expect(replies[0]).toBe(unknownCommandText())
    expect(replies[1]).toBe(helpText())
  })

  it("AI 高置信度映射到指令并执行", async () => {
    const db = settingsDbStub({})
    const ai: AiLike = {
      run: async () => ({ response: '```json\n{"command":"mute","minutes":120,"confidence":0.95}\n```' }),
    }
    let replied = ""
    const outcome = await processInboundText(baseReq(db, {
      env: { AI: ai } as unknown as CloudflareEnv,
      text: "今晚别吵我到明天早上",
      reply: async (t: string) => { replied = t },
    }))
    expect(outcome.handled).toBe(true)
    expect(outcome.handled && outcome.command).toBe("mute(ai)")
    expect(replied).toContain("已全局静默")
    expect(await isGlobalMuted(db)).toBe(true)
  })

  it("AI 调用失败回复提示与指令菜单且精确指令不受影响", async () => {
    const db = settingsDbStub({})
    const ai: AiLike = { run: async () => { throw new Error("ai down") } }
    const replies: string[] = []
    let replied = ""
    const failed = await processInboundText(baseReq(db, {
      env: { AI: ai } as unknown as CloudflareEnv,
      text: "你好呀",
      reply: async (t: string) => { replies.push(t); replied = t },
    }))
    expect(failed.handled).toBe(true)
    expect(replies[0]).toBe(aiUnavailableText())
    expect(replies[1]).toBe(helpText())
    replied = ""
    const exact = await processInboundText(baseReq(db, {
      env: { AI: ai } as unknown as CloudflareEnv,
      text: "状态",
      reply: async (t: string) => { replied = t },
    }))
    expect(exact.handled && exact.command).toBe("status")
  })
})

describe("静默与恢复", () => {
  it("设置/查询/清除静默", async () => {
    const db = settingsDbStub({})
    expect(await isGlobalMuted(db)).toBe(false)
    await setMuteUntil(db, Date.now() + 30 * 60_000)
    expect(await isGlobalMuted(db)).toBe(true)
    await clearMute(db)
    expect(await isGlobalMuted(db)).toBe(false)
  })

  it("静默到期不算静默", async () => {
    const db = settingsDbStub({})
    await setMuteUntil(db, Date.now() - 1000)
    expect(await isGlobalMuted(db)).toBe(false)
  })

  it("暂存封顶", async () => {
    const db = settingsDbStub({})
    for (let i = 0; i < MAX_STASHED_PUSHES + 5; i++) {
      await stashMutedPush(db, { title: `t${i}`, summary: "", sourceLabel: "测试", at: new Date().toISOString() })
    }
    const stash = await takeMutedStash(db)
    expect(stash.length).toBe(MAX_STASHED_PUSHES)
    expect(stash[0].title).toBe("t5")
  })

  it("executeCommand 静默缺时长回复提示，恢复返回待补发标记", async () => {
    const db = settingsDbStub({})
    const noMinutes = await executeCommand(db, { name: "mute" }, { userId: "u1" })
    expect(noMinutes.text).toContain("请带上时长")
    const resume = await executeCommand(db, { name: "resume" }, { userId: "u1", globalMuteAllowed: true })
    expect(resume.flushStash).toBe(true)
    expect(resume.text).toContain("已解除静默")
  })

  it("AI 开关默认开，显式关闭后关闭", async () => {
    const dbOn = settingsDbStub({})
    expect(await isAiCommandEnabled(dbOn)).toBe(true)
    const dbOff = settingsDbStub({})
    await setAiCommandEnabled(dbOff, false)
    expect(await isAiCommandEnabled(dbOff)).toBe(false)
  })
})

describe("短连退避", () => {
  it("失败次数拉长退避并封顶", () => {
    expect(backoffDelayMs(1)).toBe(SHORT_CONNECT_BASE_BACKOFF_MS)
    expect(backoffDelayMs(2)).toBe(SHORT_CONNECT_BASE_BACKOFF_MS * 2)
    expect(backoffDelayMs(3)).toBe(SHORT_CONNECT_BASE_BACKOFF_MS * 4)
    expect(backoffDelayMs(100)).toBe(SHORT_CONNECT_MAX_BACKOFF_MS)
  })

  it("连续失败进入停损，成功后清零", () => {
    const now = 1_000_000
    let state = nextShortConnectState(undefined, false, now, "boom")
    expect(state.failures).toBe(1)
    expect(isShortConnectPaused(state, now)).toBe(true)
    expect(isShortConnectPaused(state, state.pausedUntil + 1)).toBe(false)
    state = nextShortConnectState(state, false, now, "boom")
    expect(state.failures).toBe(2)
    expect(state.pausedUntil).toBe(now + SHORT_CONNECT_BASE_BACKOFF_MS * 2)
    state = nextShortConnectState(state, true, now + 1)
    expect(state.failures).toBe(0)
    expect(isShortConnectPaused(state, now + 1)).toBe(false)
    expect(state.lastSuccessAt).toBe(now + 1)
  })
})

describe("AI 意图映射与兜底", () => {
  it("结构化 JSON 校验", () => {
    expect(validateAiCommand({ command: "status", confidence: 0.9 })).toEqual({ name: "status" })
    expect(validateAiCommand({ command: "mute", minutes: 60, confidence: 0.9 })).toEqual({ name: "mute", minutes: 60 })
    expect(validateAiCommand({ command: "mute", confidence: 0.9 })).toBeNull()
    expect(validateAiCommand({ command: "status", confidence: 0.1 })).toBeNull()
    expect(validateAiCommand({ command: "delete_all", confidence: 1 })).toBeNull()
    expect(validateAiCommand({ command: "mute", minutes: 999999, confidence: 0.9 })).toBeNull()
    expect(validateAiCommand("not an object")).toBeNull()
  })

  it("extractJsonObject 兼容代码块与裸 JSON", () => {
    expect(extractJsonObject('```json\n{"a":1}\n```')).toBe('{"a":1}')
    expect(extractJsonObject('前缀 {"a":1} 后缀')).toBe('{"a":1}')
    expect(extractJsonObject("没有 json")).toBeNull()
  })

  it("mock AI：正常映射 / 失败兜底 / 非法输出兜底", async () => {
    const okAi: AiLike = { run: async () => ({ response: '{"command":"confirm","confidence":0.88}' }) }
    const ok = await classifyCommandWithAi(okAi, "帮我确认一下告警")
    expect(ok).toEqual({ kind: "command", command: { name: "confirm" } })

    const badAi: AiLike = { run: async () => ({ response: "我听不懂" }) }
    expect((await classifyCommandWithAi(badAi, "你好")).kind).toBe("no_match")

    const errAi: AiLike = { run: async () => { throw new Error("rate limited") } }
    expect((await classifyCommandWithAi(errAi, "你好")).kind).toBe("error")

    const strAi: AiLike = { run: async () => '{"command":"track","confidence":0.99}' }
    expect((await classifyCommandWithAi(strAi, "看看追踪")).kind).toBe("command")
  })
})

describe("微信入站文本提取", () => {
  it("item_list 中拼出文本", () => {
    expect(extractWeixinText({ item_list: [{ type: 1, text_item: { text: "帮助" } }] })).toBe("帮助")
    expect(extractWeixinText({ item_list: [{ type: 2 }, { type: 1, text_item: { text: "状" } }, { type: 1, text_item: { text: "态" } }] })).toBe("状态")
    expect(extractWeixinText({})).toBe("")
    expect(extractWeixinText({ item_list: "bad" })).toBe("")
  })
})
