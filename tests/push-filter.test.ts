import { describe, expect, it } from "vitest"
import { sendToChannels } from "@/lib/push"
import type { PushDb } from "@/lib/push"
import { getZoneOffsetMs } from "@/lib/timezone"

interface Captured {
  table: string
  values: Record<string, any>
}

function pushDbStub(timezone?: string) {
  const inserts: Captured[] = []
  const db = {
    query: {
      appSettings: {
        findFirst: async () => (timezone ? { key: "app_timezone", value: timezone } : undefined),
      },
    },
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

function nowSilentWindow(zone: string): { start: string; end: string } {
  const now = new Date()
  const offsetMinutes = Math.round(getZoneOffsetMs(zone, now) / 60000)
  const zoneMinutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + offsetMinutes) % 1440
  return { start: fmt(zoneMinutes - 10), end: fmt(zoneMinutes + 10) }
}

describe("发送层统一过滤", () => {
  it("未订阅的通道跳过且不外发，静默通道暂存，正常通道才尝试发送", async () => {
    const { db, inserts } = pushDbStub()
    const window = nowSilentWindow("Asia/Singapore")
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

  it("设置时区后静默窗口按新时区墙钟判定", async () => {
    const { db } = pushDbStub("America/New_York")
    const nyWindow = nowSilentWindow("America/New_York")
    const sgWindow = nowSilentWindow("Asia/Singapore")
    const result = await sendToChannels(
      db,
      [
        channelRow("ny-hold", { silentEnabled: true, silentStart: nyWindow.start, silentEnd: nyWindow.end }),
        channelRow("sg-send", { silentEnabled: true, silentStart: sgWindow.start, silentEnd: sgWindow.end }),
      ],
      { event: "monitor.down", title: "【监控故障】站点", body: "挂了" },
      { type: "monitor", label: "站点", userId: "user-1" },
    )

    const byId = Object.fromEntries(result.details.map((d) => [d.channelId, d]))
    expect(byId["ny-hold"].status).toBe("hold")
    expect(byId["sg-send"].status).toBe("send")
  })
})
