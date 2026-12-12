import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  FEED_BODY_LIMIT_BYTES,
  CHECK_BODY_LIMIT_BYTES,
  readBodyLimited,
  readRequestBodyLimited,
  readStreamLimited,
  HttpBodyLimitError,
} from "@/lib/http-body"
import { parseFeed, fetchFeed } from "@/lib/following/feeds"
import { runCheck } from "@/lib/monitors/checks"
import type { Monitor } from "@/lib/db/schema/monitors"

vi.mock("@/lib/outbound", () => ({
  outboundFetch: vi.fn(),
  OutboundError: class extends Error {},
  validateOutboundTarget: vi.fn(),
}))

const { outboundFetch } = await import("@/lib/outbound") as any

function streamOf(chunks: string[], chunkSize = 8192): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (chunks.length === 0) {
        controller.close()
        return
      }
      const chunk = chunks.shift()!
      controller.enqueue(encoder.encode(chunk))
    },
  })
}

describe("F13 响应体大小限制", () => {
  beforeEach(() => {
    outboundFetch.mockReset()
  })

  it("超限读取抛 HttpBodyLimitError，未超限完整解码", async () => {
    const ok = await readStreamLimited(streamOf(["hello ", "world"]), 100)
    expect(ok).toBe("hello world")
    await expect(
      readStreamLimited(streamOf(["x".repeat(64 * 1024), "x".repeat(64 * 1024)]), 100 * 1024),
    ).rejects.toThrow(HttpBodyLimitError)
  })

  it("readBodyLimited 按 Response 流读取并计数", async () => {
    const response = new Response("a".repeat(2048), { status: 200 })
    expect(await readBodyLimited(response, 4096)).toHaveLength(2048)
    const big = new Response("a".repeat(2048), { status: 200 })
    await expect(readBodyLimited(big, 1024)).rejects.toThrow(HttpBodyLimitError)
  })

  it("入站请求先看 content-length 再读体", async () => {
    const oversized = new Request("http://localhost/x", {
      method: "POST",
      headers: { "content-length": String(WEBHOOK_LIMIT + 1) },
      body: "x",
    })
    await expect(readRequestBodyLimited(oversized, WEBHOOK_LIMIT)).rejects.toThrow(HttpBodyLimitError)
  })

  it("订阅抓取超限转为 FeedError", async () => {
    outboundFetch.mockResolvedValue(
      new Response(streamOf(["x".repeat(1024 * 1024), "x".repeat(1024 * 1024), "x".repeat(1024 * 1024)]), {
        status: 200,
      }),
    )
    await expect(fetchFeed("https://example.com/feed.xml")).rejects.toThrow("订阅内容超过大小限制")
  })

  it("XML 条目数量被截断到上限", () => {
    const items = Array.from({ length: 300 }, (_, i) => `item-${i}`)
    const xml =
      `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>` +
      items
        .map(
          (id) =>
            `<item><guid>${id}</guid><link>https://example.com/${id}</link><title>${id}</title><pubDate>Thu, 11 Dec 2026 00:00:00 GMT</pubDate></item>`,
        )
        .join("") +
      `</channel></rss>`
    const feed = parseFeed(xml)
    expect(feed.items.length).toBe(200)
  })

  it("HTTP 探测响应体超限判定失败且不吞关键字结果", async () => {
    outboundFetch.mockResolvedValue(
      new Response(streamOf(["y".repeat(1024 * 1024), "y".repeat(1024 * 1024)]), { status: 200 }),
    )
    const monitor = {
      id: "m1",
      type: "http",
      status: "up",
      config: JSON.stringify({ url: "https://example.com", method: "GET" }),
    } as Monitor
    const result = await runCheck(monitor)
    expect(result.ok).toBe(false)
    expect(result.detail).toContain("响应体超过大小限制")
  })

  it("超时延续到响应体读完：读体期间被中止判定失败", async () => {
    let streamController: ReadableStreamDefaultController<Uint8Array> | null = null
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        streamController = c
        c.enqueue(new TextEncoder().encode("partial"))
      },
      pull() {
        return new Promise(() => {})
      },
    })
    outboundFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      init?.signal?.addEventListener("abort", () => {
        streamController?.error(new DOMException("aborted", "AbortError"))
      })
      return new Response(stream, { status: 200 })
    })
    const monitor = {
      id: "m2",
      type: "http",
      status: "up",
      config: JSON.stringify({ url: "https://example.com/slow", timeoutMs: 150 }),
    } as Monitor
    const started = Date.now()
    const result = await runCheck(monitor)
    expect(Date.now() - started).toBeLessThan(5000)
    expect(result.ok).toBe(false)
    expect(result.detail).toBeTruthy()
  })

  it("体积上限常量满足监控与订阅需要", () => {
    expect(CHECK_BODY_LIMIT_BYTES).toBeGreaterThan(64 * 1024)
    expect(FEED_BODY_LIMIT_BYTES).toBeGreaterThan(1024 * 1024)
  })
})

const WEBHOOK_LIMIT = 256 * 1024
