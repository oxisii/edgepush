import { describe, expect, it } from "vitest"
import { sendToChannels } from "@/lib/push"
import type { PushDb } from "@/lib/push"

interface Captured {
  table: string
  values: Record<string, any>
}

function pushDbStub() {
  const inserts: Captured[] = []
  const db = {
    insert: (table: any) => ({
      values: (values: any) => ({
        async onConflictDoUpdate() {
          inserts.push({ table: (table as any)[Symbol.for("drizzle:Name")] ?? "", values })
        },
        async onConflictDoNothing() {},
        then: async (resolve: any) => {
          inserts.push({ table: (table as any)[Symbol.for("drizzle:Name")] ?? "", values })
          return resolve?.()
        },
      }),
    }),
  } as any
  return { db: db as PushDb, inserts }
}

function channelRow(id: string, overrides: Record<string, any> = {}) {
  return {
    id,
    name: `通道 ${id}`,
    type: "webhook",
    webhook: "http://127.0.0.1:9/unreachable",
    secret: null,
    corpId: null,
    agentId: null,
    botToken: null,
    chatId: null,
    config: null,
    status: "active",
    userId: "user-1",
    createdAt: "2026-12-01T00:00:00.000Z",
    subscribedEvents: null,
    silentEnabled: false,
    silentStart: null,
    silentEnd: null,
    ...overrides,
  } as any
}

function fmt(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
}

/** 以当前时刻为中心的 20 分钟静默窗（跨越午夜时自然成为跨午夜窗口） */
function nowSilentWindow(): { start: string; end: string } {
  const now = new Date()
  const sgtMinutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 8 * 60) % 1440
  return { start: fmt(sgtMinutes - 10), end: fmt(sgtMinutes + 10) }
}

describe("发送层统一过滤", () => {
  it("未订阅的通道跳过且不外发，静默通道暂存，正常通道才尝试发送", async () => {
    const { db, inserts } = pushDbStub()
    const window = nowSilentWindow()
    const result = await sendToChannels(
      db,
      [
        channelRow("skip", { subscribedEvents: '["mcp_push"]' }),
        channelRow("hold", { silentEnabled: true, silentStart: window.start, silentEnd: window.end }),
        channelRow("send"),
      ],
      { event: "monitor.down", title: "【监控故障】站点", body: "挂了" },
      { type: "monitor", label: "站点", userId: "user-1" },
    )

    const byId = Object.fromEntries(result.details.map((d) => [d.channelId, d]))
    expect(byId.skip.message).toBe("未订阅该事件，已跳过")
    expect(byId.skip.status).toBe("skip")
    expect(byId.hold.message).toBe("静默时段，已暂存待补发")
    expect(byId.hold.status).toBe("hold")
    expect(byId.send.status).toBe("send")
    expect(byId.send.ok).toBe(false)

    const holdInsert = inserts.find((i) => i.values.channelId === "hold")
    expect(holdInsert).toBeDefined()
    expect(holdInsert!.values.eventType).toBe("monitor_down")
    expect(JSON.parse(holdInsert!.values.payload).event).toBe("monitor.down")

    expect(result.successCount).toBe(0)
    expect(result.details.length).toBe(3)
  })
})
