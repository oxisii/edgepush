import { describe, expect, it } from "vitest"
import {
  cleanupExpiredPushHistory,
  extractPushContent,
  getRetentionDays,
  listPushHistory,
  recordPushHistory,
  retentionCutoff,
  setRetentionDays,
  SUMMARY_LENGTH,
  DEFAULT_RETENTION_DAYS,
} from "@/lib/push-history"

function insertStub(capture: { values?: any }, fail = false) {
  return {
    insert: () => ({
      values: async (v: any) => {
        if (fail) throw new Error("db down")
        capture.values = v
      },
    }),
    delete: () => ({
      where: async () => ({ meta: { changes: 3 } }),
    }),
    query: {
      appSettings: { findFirst: async () => null },
    },
  } as any
}

describe("extractPushContent", () => {
  it("标题完整保留，正文截断到前 100 字", () => {
    const longBody = "字".repeat(300)
    const { title, summary } = extractPushContent({ title: "完整标题", text: longBody })
    expect(title).toBe("完整标题")
    expect(summary).toHaveLength(SUMMARY_LENGTH)
    expect(summary).toBe("字".repeat(100))
  })

  it("正文空白折叠后再截断，无标题时 title 为 null", () => {
    const { title, summary } = extractPushContent({
      body: "  第一段\n\n  第二段  ",
    })
    expect(title).toBeNull()
    expect(summary).toBe("第一段 第二段")
  })

  it("text 缺失时回落 body/content", () => {
    expect(extractPushContent({ content: "内容体" }).summary).toBe("内容体")
  })
})

describe("recordPushHistory", () => {
  const details = [
    { channelId: "c1", channelName: "echo", ok: true, message: "推送成功" },
    { channelId: "c2", channelName: "bad", ok: false, message: "连接失败" },
  ]

  it("写入来源、摘要与逐通道结果，含 IP/UA", async () => {
    const capture: { values?: any } = {}
    await recordPushHistory(insertStub(capture), {
      source: { type: "endpoint", label: "告警接口", userId: "u1", ip: "1.2.3.4", userAgent: "curl/8" },
      messageObj: { title: "标题", text: "正文".repeat(80) },
      details,
      ok: false,
    })
    expect(capture.values.userId).toBe("u1")
    expect(capture.values.sourceType).toBe("endpoint")
    expect(capture.values.sourceLabel).toBe("告警接口")
    expect(capture.values.title).toBe("标题")
    expect(capture.values.summary).toHaveLength(SUMMARY_LENGTH)
    expect(capture.values.ok).toBe(false)
    expect(JSON.parse(capture.values.channels)).toEqual(details)
    expect(capture.values.ip).toBe("1.2.3.4")
    expect(capture.values.userAgent).toBe("curl/8")
  })

  it("写库失败不抛出，无 userId 不写入", async () => {
    const capture: { values?: any } = {}
    await expect(
      recordPushHistory(insertStub(capture, true), {
        source: { type: "mcp", userId: "u1" },
        messageObj: { title: "t", text: "b" },
        details,
        ok: true,
      }),
    ).resolves.toBeUndefined()
    await recordPushHistory(insertStub(capture), {
      source: { type: "mcp" },
      messageObj: {},
      details,
      ok: true,
    })
    expect(capture.values).toBeUndefined()
  })
})

describe("保留天数与清理", () => {
  it("无设置行时返回默认 30 天", async () => {
    expect(await getRetentionDays(insertStub({}))).toBe(DEFAULT_RETENTION_DAYS)
  })

  it("读取已保存的保留天数", async () => {
    const db = {
      query: {
        appSettings: { findFirst: async () => ({ key: "push_history_retention_days", value: "7" }) },
      },
    } as any
    expect(await getRetentionDays(db)).toBe(7)
  })

  it("cutoff 按天数回推", () => {
    const now = new Date("2026-12-11T12:00:00.000Z")
    expect(retentionCutoff(now, 30)).toBe("2026-11-11T12:00:00.000Z")
  })

  it("清理只删过期记录并返回删除数", async () => {
    const db = {
      ...insertStub({}),
      query: {
        appSettings: { findFirst: async () => ({ key: "push_history_retention_days", value: "1" }) },
      },
    } as any
    const changes = await cleanupExpiredPushHistory(db, new Date("2026-12-11T12:00:00.000Z"))
    expect(changes).toBe(3)
  })

  it("保存保留天数走 upsert", async () => {
    const capture: { values?: any; conflict?: any } = {}
    const db = {
      insert: () => ({
        values: (v: any) => {
          capture.values = v
          return {
            onConflictDoUpdate: (c: any) => {
              capture.conflict = c
              return Promise.resolve()
            },
          }
        },
      }),
    } as any
    await setRetentionDays(db, 15)
    expect(capture.values.value).toBe("15")
    expect(capture.conflict.set.value).toBe("15")
  })
})

describe("listPushHistory", () => {
  const rows = [
    {
      id: "h2", userId: "u1", sourceType: "mcp", sourceLabel: "key1（full）",
      title: "t2", summary: "s2", ok: true, channels: JSON.stringify([{ channelId: "c1", channelName: "echo", ok: true, message: "推送成功" }]),
      ip: null, userAgent: null, createdAt: "2026-12-11T10:00:00.000Z",
    },
    {
      id: "h1", userId: "u1", sourceType: "endpoint", sourceLabel: "接口A",
      title: "t1", summary: "s1", ok: false, channels: JSON.stringify([{ channelId: "c2", channelName: "bad", ok: false, message: "失败" }]),
      ip: "1.1.1.1", userAgent: "ua", createdAt: "2026-12-11T09:00:00.000Z",
    },
  ]

  function dbWith(rowsIn: any[]) {
    return {
      query: { pushHistory: { findMany: async () => rowsIn } },
    } as any
  }

  it("按来源类型与成败筛选", async () => {
    const bySource = await listPushHistory(dbWith(rows), "u1", { sourceType: "mcp" })
    expect(bySource.map((r) => r.id)).toEqual(["h2"])
    const byOk = await listPushHistory(dbWith(rows), "u1", { ok: false })
    expect(byOk.map((r) => r.id)).toEqual(["h1"])
  })

  it("按通道名筛选并限制条数", async () => {
    const byChannel = await listPushHistory(dbWith(rows), "u1", { channel: "echo" })
    expect(byChannel.map((r) => r.id)).toEqual(["h2"])
    const limited = await listPushHistory(dbWith(rows), "u1", { limit: 1 })
    expect(limited).toHaveLength(1)
  })
})
