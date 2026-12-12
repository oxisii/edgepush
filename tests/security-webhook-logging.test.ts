import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { WebhookChannel } from "@/lib/channels/webhook"
import { sendToChannels } from "@/lib/push"
import type { PushDb } from "@/lib/push"

vi.mock("@/lib/outbound", () => ({
  outboundFetch: vi.fn(),
  validateOutboundUrl: vi.fn(),
  OutboundError: class extends Error {},
  validateOutboundTarget: vi.fn(),
}))

vi.mock("@/lib/channels", () => ({
  getChannel: vi.fn(() => ({ config: { templates: [] } })),
  sendChannelMessage: vi.fn(),
  CHANNEL_TYPES: { WEIXIN: "weixin", QQ: "qq", CMCC: "cmcc" },
}))

vi.mock("@/lib/push-history", () => ({
  recordPushHistory: vi.fn(),
}))

const { outboundFetch } = await import("@/lib/outbound") as any
const { sendChannelMessage } = await import("@/lib/channels") as any

describe("F11 Webhook 日志去正文与请求头", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("发送时不打印请求头与正文", async () => {
    const channel = new WebhookChannel()
    outboundFetch.mockResolvedValue(
      new Response("{}", { status: 200 }),
    )
    await channel.sendMessage(
      {
        method: "POST",
        headers: { Authorization: "Bearer sk-secret" },
        body: JSON.stringify({ token: "abc", text: "机密正文" }),
      },
      { webhook: "https://example.com/hook", channelId: "ch1" } as any,
    )
    const logged = (console.log as any).mock.calls.map((c: any) => JSON.stringify(c))
    for (const line of logged) {
      expect(line).not.toContain("sk-secret")
      expect(line).not.toContain("机密正文")
      expect(line).not.toContain("sendWebhookMessage")
    }
  })

  it("下游错误只保留状态码，不携带响应正文", async () => {
    const channel = new WebhookChannel()
    outboundFetch.mockResolvedValue(
      new Response("internal downstream secret body", { status: 500 }),
    )
    await expect(
      channel.sendMessage(
        { body: "{}" },
        { webhook: "https://example.com/hook", channelId: "ch1" } as any,
      ),
    ).rejects.toThrow("Webhook 请求失败: HTTP 500")

    const errorCalls = (console.error as any).mock.calls.map((c: any) => JSON.stringify(c))
    const logCalls = (console.log as any).mock.calls.map((c: any) => JSON.stringify(c))
    for (const line of [...errorCalls, ...logCalls]) {
      expect(line).not.toContain("internal downstream secret body")
    }
  })
})

function pushDb() {
  return {
    query: {
      appSettings: { findFirst: async () => undefined },
      channelHoldQueue: { findMany: async () => [] },
    },
    insert: () => ({
      values: () => ({
        onConflictDoNothing: async () => {},
      }),
    }),
  } as unknown as PushDb
}

function webhookChannelRow() {
  return {
    id: "ch1",
    name: "通用 Hook",
    type: "webhook",
    userId: "u1",
    status: "active",
    webhook: "https://example.com/hook",
    config: {},
    subscribedEvents: null,
    silentEnabled: false,
    silentStart: null,
    silentEnd: null,
    createdAt: "2026-12-01T00:00:00.000Z",
  } as any
}

describe("F11 渠道错误信息长度上限", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("下游超长错误在推送详情里被截断", async () => {
    const longMessage = "E".repeat(500)
    sendChannelMessage.mockImplementation(async () => {
      throw new Error(longMessage)
    })
    const result = await sendToChannels(pushDb(), [webhookChannelRow()], { title: "t" })
    const failed = result.details.find((d) => !d.ok)
    expect(failed).toBeDefined()
    expect(failed!.message.length).toBeLessThanOrEqual(201)
    expect(failed!.message.endsWith("…")).toBe(true)
    expect(result.message.length).toBeLessThanOrEqual(220)
  })
})
