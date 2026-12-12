import { describe, expect, it } from "vitest"
import { composeDigestMessage, DIGEST_MAX_ITEMS, deliverPendingDigests } from "@/lib/digest"
import { composeHoldMessage } from "@/lib/hold-queue"
import { followingDeliveryMode } from "@/lib/following/run"

const NOW = new Date("2026-12-12T01:00:00.000Z")

function item(i: number, url = true) {
  return {
    title: `标题 ${i}`,
    url: url ? `https://example.com/${i}` : null,
    publishedAt: `2026-12-11T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
    seenAt: "2026-12-11T20:00:00.000Z",
  }
}

describe("每日摘要合成", () => {
  it("无条目不推", () => {
    expect(composeDigestMessage("示例", [], NOW)).toBeNull()
  })

  it("标题含追踪名与条数，正文逐条列标题带链接", () => {
    const message = composeDigestMessage("示例追踪", [item(1), item(2, false)], NOW)!
    expect(message.title).toBe("【每日摘要】示例追踪 2 条新内容")
    expect(message.body).toContain("· 标题 1\n  https://example.com/1")
    expect(message.body).toContain("· 标题 2")
    expect(message.body).not.toContain("example.com/2")
    expect(message.count).toBe(2)
  })

  it("条数过多截断并注明余数", () => {
    const items = Array.from({ length: DIGEST_MAX_ITEMS + 7 }, (_, i) => item(i))
    const message = composeDigestMessage("示例追踪", items, NOW)!
    expect(message.title).toBe(`【每日摘要】示例追踪 ${items.length} 条新内容`)
    expect(message.body).toContain(`另有 7 条未列出`)
    expect(message.body).not.toContain(`标题 ${DIGEST_MAX_ITEMS}`)
  })
})

describe("投递模式（静音不入队）", () => {
  it("静音：不推也不进摘要队列", () => {
    expect(followingDeliveryMode({ notify: false, digestEnabled: true })).toBe("mute")
    expect(followingDeliveryMode({ notify: false, digestEnabled: false })).toBe("mute")
  })

  it("摘要开关开：攒批；关：即时推", () => {
    expect(followingDeliveryMode({ notify: true, digestEnabled: true })).toBe("digest")
    expect(followingDeliveryMode({ notify: true, digestEnabled: false })).toBe("immediate")
  })
})

describe("暂存合并补发", () => {
  it("逐条列出事件与标题，注明暂存条数", () => {
    const rows = [
      {
        eventType: "monitor_down",
        payload: JSON.stringify({ title: "【监控故障】站点", url: "https://example.com" }),
        source: JSON.stringify({ type: "monitor", label: "站点", userId: "u1" }),
      },
      {
        eventType: "following_update",
        payload: JSON.stringify({ text: "新版本 v1\n详情" }),
        source: null,
      },
    ]
    const message = composeHoldMessage(rows, NOW)!
    expect(message.title).toBe("【补发】静默期间 2 条暂存消息")
    expect(message.body).toContain("· 【监控故障】站点")
    expect(message.body).toContain("https://example.com")
    expect(message.body).toContain("· 【追踪更新】新版本 v1")
    expect(message.count).toBe(2)
  })

  it("空队列不补发", () => {
    expect(composeHoldMessage([], NOW)).toBeNull()
  })
})

describe("摘要投递", () => {
  it("队列空时不投递、不触发发送", async () => {
    const db = {
      query: {
        followingItems: { findMany: async () => [] },
      },
    } as any
    const result = await deliverPendingDigests(db, NOW)
    expect(result).toEqual({ followingsDelivered: 0, itemsDelivered: 0 })
  })
})
