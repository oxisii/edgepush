import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { OutboundError, outboundFetch } from "@/lib/outbound"
import { WebhookChannel } from "@/lib/channels/webhook"

const ORIGINAL_FETCH = globalThis.fetch

interface Hop {
  url: string
  method: string
  headers: Record<string, string>
  body?: unknown
}

let hops: Hop[] = []

function respond(location?: string, status = 302) {
  if (location) {
    return new Response(null, { status, headers: { location } })
  }
  return new Response("{}", { status: 200 })
}

function stubRedirect(handler: (hop: Hop) => Response) {
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    const headers: Record<string, string> = {}
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value
    })
    const hop: Hop = { url: String(input), method: String(init?.method ?? "GET"), headers, body: init?.body }
    hops.push(hop)
    return handler(hop)
  }) as typeof fetch
}

beforeEach(() => {
  hops = []
})

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH
})

describe("R04 跨 origin 重定向凭据处理", () => {
  it("跨 origin 重定向剥离 Authorization、Cookie 与自定义头", async () => {
    stubRedirect((hop) =>
      hop.url === "https://a.example.com/hook"
        ? respond("https://b.example.com/hook")
        : respond(),
    )
    const res = await outboundFetch("https://a.example.com/hook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer secret-token",
        Cookie: "session=abc",
        "X-Custom-Key": "k1",
        Accept: "application/json",
      },
      body: "payload",
    })
    expect(res.status).toBe(200)
    expect(hops.length).toBe(2)
    expect(hops[0].headers.authorization).toBe("Bearer secret-token")
    expect(hops[1].headers.authorization).toBeUndefined()
    expect(hops[1].headers.cookie).toBeUndefined()
    expect(hops[1].headers["x-custom-key"]).toBeUndefined()
    expect(hops[1].headers["content-type"]).toBe("application/json")
    expect(hops[1].headers.accept).toBe("application/json")
  })

  it("同 origin 重定向保留凭据头", async () => {
    stubRedirect((hop) =>
      hop.url === "https://a.example.com/hook"
        ? respond("https://a.example.com/hook2")
        : respond(),
    )
    await outboundFetch("https://a.example.com/hook", {
      method: "POST",
      headers: { Authorization: "Bearer secret-token", "Content-Type": "application/json" },
      body: "payload",
    })
    expect(hops.length).toBe(2)
    expect(hops[1].headers.authorization).toBe("Bearer secret-token")
  })

  it("307/308 跨 origin 且带请求体时拒绝", async () => {
    stubRedirect(() => respond("https://b.example.com/hook", 307))
    await expect(
      outboundFetch("https://a.example.com/hook", {
        method: "POST",
        headers: { Authorization: "Bearer t" },
        body: "secret-body",
      }),
    ).rejects.toThrow(OutboundError)
    expect(hops.length).toBe(1)
  })

  it("307/308 同 origin 保留请求体", async () => {
    stubRedirect((hop) =>
      hop.url === "https://a.example.com/hook"
        ? respond("https://a.example.com/hook2", 307)
        : respond(),
    )
    const res = await outboundFetch("https://a.example.com/hook", {
      method: "POST",
      body: "payload",
    })
    expect(res.status).toBe(200)
    expect(hops[1].method).toBe("POST")
    expect(hops[1].body).toBe("payload")
  })

  it("HTTPS 降级到 HTTP 视为跨 origin 并剥离凭据", async () => {
    stubRedirect((hop) =>
      hop.url === "https://a.example.com/hook"
        ? respond("http://a.example.com/hook")
        : respond(),
    )
    await outboundFetch("https://a.example.com/hook", {
      method: "GET",
      headers: { Authorization: "Bearer secret-token" },
    })
    expect(hops.length).toBe(2)
    expect(hops[1].url).toBe("http://a.example.com/hook")
    expect(hops[1].headers.authorization).toBeUndefined()
  })

  it("跨 origin 重定向目标仍逐跳验出站策略", async () => {
    stubRedirect(() => respond("http://169.254.169.254/latest"))
    await expect(
      outboundFetch("https://a.example.com/hook", { headers: { Authorization: "Bearer t" } }),
    ).rejects.toThrow(OutboundError)
    expect(hops.length).toBe(1)
  })

  it("自定义 Webhook 凭据头不随跨 origin 重定向转发", async () => {
    stubRedirect((hop) =>
      hop.url === "https://a.example.com/hook"
        ? respond("https://b.example.com/hook")
        : respond(),
    )
    const channel = new WebhookChannel()
    const res = await channel.sendMessage(
      {
        headers: { Authorization: "Bearer upstream-key", "X-Sign": "sig" },
        body: JSON.stringify({ text: "hello" }),
      },
      { webhook: "https://a.example.com/hook" } as any,
    )
    expect(res.status).toBe(200)
    expect(hops[0].headers.authorization).toBe("Bearer upstream-key")
    expect(hops[0].headers["x-sign"]).toBe("sig")
    expect(hops[1].headers.authorization).toBeUndefined()
    expect(hops[1].headers["x-sign"]).toBeUndefined()
  })
})
