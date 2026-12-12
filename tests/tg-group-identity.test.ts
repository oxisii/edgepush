import { describe, expect, it, vi, afterEach } from "vitest"
import { handleTelegramUpdate, extractTelegramText, type TelegramUpdate } from "@/lib/telegram/inbound"
import type { PushDb } from "@/lib/push"

const NOW = new Date("2026-12-12T13:08:00.000Z")

const state = vi.hoisted(() => ({
  binding: null as any,
}))

function settingsDbStub(rows: Record<string, string> = {}, data: Record<string, any[]> = {}) {
  const extractKey = (where: any): string => {
    const param = (where?.queryChunks ?? []).find((c: any) => c?.constructor?.name === "Param")
    return param?.value ?? ""
  }
  return {
    query: {
      appSettings: {
        findFirst: async ({ where }: any) => {
          const key = extractKey(where)
          return rows[key] !== undefined ? { key, value: rows[key] } : undefined
        },
      },
      monitors: { findMany: async () => data.monitors ?? [] },
      followings: { findMany: async () => data.followings ?? [] },
      channels: { findMany: async () => data.channels ?? [], findFirst: async () => undefined },
      channelKeyBindings: {
        findFirst: async ({ where }: any) => {
          const params: unknown[] = []
          const walk = (node: any) => {
            if (!node || typeof node !== "object") return
            if (node.constructor?.name === "Param") {
              params.push(node.value)
              return
            }
            if (Array.isArray(node.queryChunks)) node.queryChunks.forEach(walk)
          }
          walk(where)
          return state.binding && params.includes(state.binding.senderId) ? state.binding : undefined
        },
        findMany: async () => [],
      },
      mcpKeys: {
        findFirst: async () =>
          state.binding
            ? { id: "k1", name: "群密钥", tier: state.binding.tier, enabled: true, keyValue: "opm_k", keyHash: null }
            : undefined,
        findMany: async () => [],
      },
      incidents: { findMany: async () => data.incidents ?? [] },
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
        const param = (where?.queryChunks ?? []).find((c: any) => c?.constructor?.name === "Param")
        if (param) delete rows[param.value]
      },
    }),
  } as unknown as PushDb
}

function telegramChannel(chatId: string) {
  return {
    id: "tg1",
    name: "TG 机器人",
    type: "telegram",
    status: "active",
    botToken: "123:abc",
    chatId,
    secret: "s",
    userId: "u1",
  } as any
}

const originalFetch = globalThis.fetch

function stubFetch() {
  const sent: Array<{ url: string; body: any }> = []
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input)
    sent.push({ url, body: JSON.parse(String(init?.body ?? "{}")) })
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 })
  }) as typeof fetch
  return {
    sent,
    restore: () => {
      globalThis.fetch = originalFetch
    },
  }
}

afterEach(() => {
  state.binding = null
})

describe("TG 群聊身份", () => {
  it("缺少 from 的消息无法确定身份，直接忽略", () => {
    expect(extractTelegramText({ message: { text: "帮助", chat: { id: 555 } } })).toBeNull()
  })

  it("渠道绑定到群时群成员不共享 owner", async () => {
    const chat = stubFetch()
    try {
      const db = settingsDbStub({ ai_command_enabled: "0" })
      const channel = telegramChannel("-100777")
      const update: TelegramUpdate = {
        message: {
          text: "/mute@bot 20",
          chat: { id: -100777, type: "group" },
          from: { id: 424242 },
        },
      }
      const outcome = await handleTelegramUpdate(db, {} as CloudflareEnv, channel, update, NOW)
      expect(outcome).toEqual({ handled: false, reason: "not_bound" })
      expect(chat.sent.filter((c) => c.url.includes("/sendMessage"))).toHaveLength(0)
    } finally {
      chat.restore()
    }
  })

  it("绑定接收人的私聊保持 owner 行为", async () => {
    const chat = stubFetch()
    try {
      const db = settingsDbStub({ ai_command_enabled: "0" })
      const channel = telegramChannel("880011")
      const update: TelegramUpdate = {
        message: {
          text: "/status",
          chat: { id: 880011, type: "private" },
          from: { id: 880011 },
        },
      }
      const outcome = await handleTelegramUpdate(db, {} as CloudflareEnv, channel, update, NOW)
      expect(outcome?.handled).toBe(true)
      const sent = chat.sent.filter((c) => c.url.includes("/sendMessage"))
      expect(sent[0].body.chat_id).toBe("880011")
    } finally {
      chat.restore()
    }
  })

  it("绑定接收人在其他群发消息也不得 owner", async () => {
    const chat = stubFetch()
    try {
      const db = settingsDbStub({ ai_command_enabled: "0" })
      const channel = telegramChannel("880011")
      const update: TelegramUpdate = {
        message: {
          text: "帮助",
          chat: { id: -100999, type: "group" },
          from: { id: 880011 },
        },
      }
      const outcome = await handleTelegramUpdate(db, {} as CloudflareEnv, channel, update, NOW)
      expect(outcome).toEqual({ handled: false, reason: "not_bound" })
      expect(chat.sent.filter((c) => c.url.includes("/sendMessage"))).toHaveLength(0)
    } finally {
      chat.restore()
    }
  })

  it("群成员按自己的 from.id 绑定密钥获得对应档位", async () => {
    const chat = stubFetch()
    try {
      state.binding = { id: "b1", channelId: "tg1", senderId: "424242", mcpKeyId: "k1", createdAt: NOW.toISOString() }
      ;(state.binding as any).tier = "push"
      const db = settingsDbStub({ ai_command_enabled: "0" })
      const channel = telegramChannel("-100777")
      const update: TelegramUpdate = {
        message: {
          text: "/status",
          chat: { id: -100777, type: "group" },
          from: { id: 424242 },
        },
      }
      const outcome = await handleTelegramUpdate(db, {} as CloudflareEnv, channel, update, NOW)
      expect(outcome?.handled).toBe(true)
      expect(outcome?.handled && outcome.access).toBe("push")
      const sent = chat.sent.filter((c) => c.url.includes("/sendMessage"))
      expect(sent[0].body.chat_id).toBe("-100777")
    } finally {
      chat.restore()
    }
  })
})
