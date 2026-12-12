import { describe, expect, it, afterEach } from "vitest"
import {
  OutboundError,
  outboundFetch,
  validateOutboundTarget,
  validateOutboundUrl,
} from "@/lib/outbound"
import { fetchFeed, FeedError } from "@/lib/following/feeds"
import { runCheck } from "@/lib/monitors/checks"
import { WebhookChannel } from "@/lib/channels/webhook"

const ORIGINAL_ALLOW = process.env.OUTBOUND_ALLOW_PRIVATE
afterEach(() => {
  if (ORIGINAL_ALLOW === undefined) delete process.env.OUTBOUND_ALLOW_PRIVATE
  else process.env.OUTBOUND_ALLOW_PRIVATE = ORIGINAL_ALLOW
  globalThis.fetch = ORIGINAL_FETCH
})

const ORIGINAL_FETCH = globalThis.fetch

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    return handler(String(input), init)
  }) as typeof fetch
}

describe("出站地址校验", () => {
  it("公网 http/https 与常用端口放行", () => {
    expect(validateOutboundUrl("https://example.com/feed").hostname).toBe("example.com")
    expect(validateOutboundUrl("http://example.com:8080/hook").port).toBe("8080")
    expect(validateOutboundUrl("http://1.2.3.4/x").hostname).toBe("1.2.3.4")
  })

  it("非 http 协议拒绝", () => {
    expect(() => validateOutboundUrl("ftp://example.com/x")).toThrow(OutboundError)
    expect(() => validateOutboundUrl("file:///etc/passwd")).toThrow(OutboundError)
  })

  it("环回、私网、链路本地与元数据地址拒绝", () => {
    for (const url of [
      "http://127.0.0.1:3000/x",
      "http://localhost:3000/x",
      "http://10.0.0.5/x",
      "http://172.16.1.1/x",
      "http://192.168.1.1/x",
      "http://169.254.169.254/latest/meta-data",
      "http://metadata.google.internal/computeMetadata/v1",
      "http://[::1]/x",
      "http://[fe80::1]/x",
      "http://db.internal:8080/x",
      "http://printer.local/x",
    ]) {
      expect(() => validateOutboundUrl(url), url).toThrow(OutboundError)
    }
  })

  it("数据库与远控等敏感端口拒绝", () => {
    for (const url of [
      "http://example.com:22/x",
      "http://example.com:3306/x",
      "http://example.com:5432/x",
      "http://example.com:6379/x",
      "http://example.com:27017/x",
    ]) {
      expect(() => validateOutboundUrl(url), url).toThrow(OutboundError)
    }
  })

  it("TCP 探测目标走同一校验", () => {
    expect(() => validateOutboundTarget("example.com", 443)).not.toThrow()
    expect(() => validateOutboundTarget("127.0.0.1", 8080)).toThrow(OutboundError)
    expect(() => validateOutboundTarget("example.com", 22)).toThrow(OutboundError)
    expect(() => validateOutboundTarget("", 80)).toThrow(OutboundError)
  })
})

describe("出站重定向逐跳校验", () => {
  it("重定向到公网地址放行并命中最终目标", async () => {
    const seen: string[] = []
    stubFetch((url) => {
      seen.push(url)
      if (url === "https://a.example.com/feed") {
        return new Response(null, { status: 302, headers: { location: "https://b.example.com/feed" } })
      }
      return new Response("<rss></rss>", { status: 200 })
    })
    const res = await outboundFetch("https://a.example.com/feed")
    expect(res.status).toBe(200)
    expect(seen).toEqual(["https://a.example.com/feed", "https://b.example.com/feed"])
  })

  it("重定向到私网地址被拒绝，不再发起请求", async () => {
    const seen: string[] = []
    stubFetch((url) => {
      seen.push(url)
      return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/x" } })
    })
    await expect(outboundFetch("https://a.example.com/feed")).rejects.toThrow(OutboundError)
    expect(seen).toEqual(["https://a.example.com/feed"])
  })

  it("重定向到非 http 协议被拒绝", async () => {
    stubFetch(() => new Response(null, { status: 302, headers: { location: "gopher://x/y" } }))
    await expect(outboundFetch("https://a.example.com/feed")).rejects.toThrow(OutboundError)
  })

  it("301/302 时 POST 降级为 GET 且不带请求体", async () => {
    const seen: Array<{ url: string; method: string; body?: unknown }> = []
    stubFetch((url, init) => {
      seen.push({ url, method: String(init?.method), body: init?.body })
      if (url === "https://a.example.com/hook") {
        return new Response(null, { status: 302, headers: { location: "https://b.example.com/hook" } })
      }
      return new Response("{}", { status: 200 })
    })
    const res = await outboundFetch("https://a.example.com/hook", { method: "POST", body: "payload" })
    expect(res.status).toBe(200)
    expect(seen[0].method).toBe("POST")
    expect(seen[1]).toMatchObject({ url: "https://b.example.com/hook", method: "GET", body: undefined })
  })

  it("重定向超过五跳被拒绝", async () => {
    stubFetch((url) => new Response(null, { status: 302, headers: { location: `${url}x` } }))
    await expect(outboundFetch("https://a.example.com/feed")).rejects.toThrow("重定向次数过多")
  })
})

describe("RSS 抓取走出站策略", () => {
  it("私网订阅地址被拒绝且报 FeedError", async () => {
    await expect(fetchFeed("http://169.254.169.254/feed")).rejects.toThrow(FeedError)
    await expect(fetchFeed("http://127.0.0.1:8080/feed")).rejects.toThrow("拉取订阅失败")
  })

  it("正常公网订阅可抓取", async () => {
    stubFetch(() => new Response("<rss><channel><title>t</title></channel></rss>", { status: 200 }))
    const result = await fetchFeed("https://example.com/feed")
    expect(result.notModified).toBe(false)
    expect(result.xml).toContain("<rss>")
  })
})

describe("监控探测走出站策略", () => {
  it("HTTP 监控私网目标失败且带拒绝原因", async () => {
    const result = await runCheck({
      id: "m1",
      userId: "u1",
      name: "内网探测",
      type: "http",
      config: JSON.stringify({ url: "http://192.168.0.10:8080/status" }),
      intervalMinutes: 5,
      targetType: null,
      targetId: null,
      isActive: true,
      createdAt: "",
      updatedAt: "",
    } as any)
    expect(result.ok).toBe(false)
    expect(result.detail).toContain("目标地址不允许")
  })

  it("TCP 监控私网主机失败且不发连接", async () => {
    const result = await runCheck({
      id: "m2",
      userId: "u1",
      name: "内网端口",
      type: "tcp",
      config: JSON.stringify({ host: "10.0.0.8", port: 6379 }),
      intervalMinutes: 5,
      targetType: null,
      targetId: null,
      isActive: true,
      createdAt: "",
      updatedAt: "",
    } as any)
    expect(result.ok).toBe(false)
    expect(result.detail).toContain("不允许")
  })

  it("公网 HTTP 监控正常执行", async () => {
    stubFetch(() => new Response("ok", { status: 200 }))
    const result = await runCheck({
      id: "m3",
      userId: "u1",
      name: "公网探测",
      type: "http",
      config: JSON.stringify({ url: "https://example.com/status" }),
      intervalMinutes: 5,
      targetType: null,
      targetId: null,
      isActive: true,
      createdAt: "",
      updatedAt: "",
    } as any)
    expect(result.ok).toBe(true)
  })
})

describe("通用 Webhook 走出站策略", () => {
  it("公网 Webhook 正常发送", async () => {
    const seen: string[] = []
    stubFetch((url) => {
      seen.push(url)
      return new Response("{}", { status: 200 })
    })
    const channel = new WebhookChannel()
    const res = await channel.sendMessage(
      { body: JSON.stringify({ text: "hello" }) },
      { webhook: "https://example.com/hook" } as any,
    )
    expect(res.status).toBe(200)
    expect(seen).toEqual(["https://example.com/hook"])
  })

  it("私网 Webhook 被拒绝", async () => {
    const channel = new WebhookChannel()
    await expect(
      channel.sendMessage(
        { body: JSON.stringify({ text: "hello" }) },
        { webhook: "http://127.0.0.1:9000/hook" } as any,
      ),
    ).rejects.toThrow(OutboundError)
  })
})
