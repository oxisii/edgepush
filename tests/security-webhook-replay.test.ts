import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  parseStripeTimestamp,
  verifyGithubSignature,
  verifyStripeSignature,
} from "@/lib/integrations/verify"
import { handleIntegrationWebhook } from "@/lib/integrations/dispatch"
import type { PushDb } from "@/lib/push"

vi.mock("@/lib/push", () => ({
  pushToTarget: vi.fn(async () => ({ ok: true, status: 200, message: "推送成功" })),
}))

const { pushToTarget } = vi.mocked(await import("@/lib/push")) as any as { pushToTarget: any }

async function hmacHex(key: string, data: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data))
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("")
}

const NOW_MS = new Date("2026-12-12T12:00:00.000Z").getTime()

function makeStripePayload(id: string) {
  return {
    id,
    type: "charge.succeeded",
    data: { object: { amount: 1000, currency: "usd", customer: "cus_x", id: "ch_x" } },
  }
}

async function signedStripe(secret: string, payload: any, tsSec: number) {
  const raw = JSON.stringify(payload)
  const v1 = await hmacHex(secret, `${tsSec}.${raw}`)
  return { raw, header: `t=${tsSec},v1=${v1}` }
}

async function signedGithub(secret: string, raw: string) {
  const sig = await hmacHex(secret, raw)
  return `sha256=${sig}`
}

describe("F07 Stripe 时间戳校验", () => {
  it("解析合法时间戳，拒绝非整数", () => {
    expect(parseStripeTimestamp("t=1734000000,v1=abc")).toBe(1734000000)
    expect(parseStripeTimestamp("t=abc,v1=abc")).toBeNull()
    expect(parseStripeTimestamp(null)).toBeNull()
    expect(parseStripeTimestamp("v1=abc")).toBeNull()
  })

  it("时差 5 分钟内通过，超时差拒绝", async () => {
    const secret = "whsec_test"
    const raw = JSON.stringify(makeStripePayload("evt_1"))
    const inWindow = await signedStripe(secret, makeStripePayload("evt_1"), NOW_MS / 1000 - 200)
    expect(await verifyStripeSignature(raw, inWindow.header, secret, NOW_MS)).toBe(true)
    const stale = await signedStripe(secret, makeStripePayload("evt_1"), NOW_MS / 1000 - 3600)
    expect(await verifyStripeSignature(raw, stale.header, secret, NOW_MS)).toBe(false)
    const future = await signedStripe(secret, makeStripePayload("evt_1"), NOW_MS / 1000 + 3600)
    expect(await verifyStripeSignature(raw, future.header, secret, NOW_MS)).toBe(false)
  })

  it("签名不匹配仍拒绝", async () => {
    const raw = JSON.stringify(makeStripePayload("evt_1"))
    const bad = "t=" + NOW_MS / 1000 + ",v1=" + "0".repeat(64)
    expect(await verifyStripeSignature(raw, bad, "whsec_test", NOW_MS)).toBe(false)
  })

  it("GitHub 签名校验保持逐字节比较", async () => {
    const raw = JSON.stringify({ ref: "refs/heads/main" })
    const header = await signedGithub("gh_secret", raw)
    expect(await verifyGithubSignature(raw, header, "gh_secret")).toBe(true)
    expect(await verifyGithubSignature(raw, header, "other")).toBe(false)
  })
})

function integrationDbStub(secret: string, provider: "stripe" | "github" = "stripe") {
  const seen = new Set<string>()
  const inserted: string[] = []
  const db = {
    query: {
      integrations: {
        findFirst: async () => ({
          id: "it1",
          userId: "u1",
          name: "回调",
          provider,
          secret,
          targetType: "endpoint",
          targetId: "ep1",
          rule: null,
          isActive: true,
        }),
      },
    },
    insert: () => ({
      values: (v: any) => ({
        onConflictDoNothing: () => ({
          returning: async () => {
            if (seen.has(v.key)) return []
            seen.add(v.key)
            inserted.push(v.key)
            return [{ key: v.key }]
          },
        }),
      }),
    }),
  } as unknown as PushDb
  return { db, inserted }
}

describe("F07 回调事件原子去重", () => {
  beforeEach(() => {
    pushToTarget.mockClear()
  })

  it("Stripe 合法新事件首次投递推送一次", async () => {
    const secret = "whsec_test"
    const { db } = integrationDbStub(secret)
    const ts = Math.floor(Date.now() / 1000)
    const payload = makeStripePayload("evt_fresh")
    const { raw, header } = await signedStripe(secret, payload, ts)
    const res = await handleIntegrationWebhook(
      db,
      "stripe",
      "it1",
      new Request("http://localhost/hook", {
        method: "POST",
        headers: { "stripe-signature": header },
        body: raw,
      }),
    )
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ ok: true, event: "payment_succeeded" })
    expect(pushToTarget).toHaveBeenCalledTimes(1)
  })

  it("Stripe 同一事件重复投递被拒且不再推送", async () => {
    const secret = "whsec_test"
    const { db } = integrationDbStub(secret)
    const ts = Math.floor(Date.now() / 1000)
    const payload = makeStripePayload("evt_dup_1")
    const { raw, header } = await signedStripe(secret, payload, ts)
    const first = await handleIntegrationWebhook(
      db,
      "stripe",
      "it1",
      new Request("http://localhost/hook", {
        method: "POST",
        headers: { "stripe-signature": header },
        body: raw,
      }),
    )
    expect(first.status).toBe(200)
    expect(first.body).toEqual({ ok: true, event: "payment_succeeded" })
    expect(pushToTarget).toHaveBeenCalledTimes(1)

    const second = await handleIntegrationWebhook(
      db,
      "stripe",
      "it1",
      new Request("http://localhost/hook", {
        method: "POST",
        headers: { "stripe-signature": header },
        body: raw,
      }),
    )
    expect(second.status).toBe(200)
    expect(second.body).toEqual({ duplicate: true })
    expect(pushToTarget).toHaveBeenCalledTimes(1)
  })

  it("GitHub 按 x-github-delivery 去重", async () => {
    const secret = "gh_secret"
    const { db } = integrationDbStub(secret, "github")
    const raw = JSON.stringify({
      action: "published",
      repository: { full_name: "a/b" },
      release: { tag_name: "v1.0.0", name: "v1.0.0", html_url: "https://github.com/a/b" },
    })
    const sig = await signedGithub(secret, raw)
    const headers = {
      "x-hub-signature-256": sig,
      "x-github-event": "release",
      "x-github-delivery": "d-123",
    }
    const first = await handleIntegrationWebhook(
      db,
      "github",
      "it1",
      new Request("http://localhost/hook", { method: "POST", headers, body: raw }),
    )
    expect(first.status).toBe(200)
    expect(pushToTarget).toHaveBeenCalledTimes(1)
    const second = await handleIntegrationWebhook(
      db,
      "github",
      "it1",
      new Request("http://localhost/hook", { method: "POST", headers, body: raw }),
    )
    expect(second.body).toEqual({ duplicate: true })
    expect(pushToTarget).toHaveBeenCalledTimes(1)
  })

  it("Stripe 时间戳过期的事件被拒绝且不入去重表", async () => {
    const secret = "whsec_test"
    const { db, inserted } = integrationDbStub(secret)
    const staleSec = Math.floor(Date.now() / 1000) - 3600
    const payload = makeStripePayload("evt_stale")
    const { raw, header } = await signedStripe(secret, payload, staleSec)
    const res = await handleIntegrationWebhook(
      db,
      "stripe",
      "it1",
      new Request("http://localhost/hook", {
        method: "POST",
        headers: { "stripe-signature": header },
        body: raw,
      }),
    )
    expect(res.status).toBe(401)
    expect(inserted).toHaveLength(0)
    expect(pushToTarget).not.toHaveBeenCalled()
  })
})

describe("F13 入站体积先于验签", () => {
  it("超限请求体返回 413 且不推送", async () => {
    const secret = "whsec_test"
    const { db } = integrationDbStub(secret)
    const res = await handleIntegrationWebhook(
      db,
      "stripe",
      "it1",
      new Request("http://localhost/hook", {
        method: "POST",
        headers: { "content-length": String(1024 * 1024) },
        body: "x",
      }),
    )
    expect(res.status).toBe(413)
    expect(pushToTarget).not.toHaveBeenCalled()
  })

  it("合法签名但体积超限同样被拒", async () => {
    const secret = "whsec_test"
    const { db } = integrationDbStub(secret)
    const huge = "x".repeat(300 * 1024)
    const res = await handleIntegrationWebhook(
      db,
      "stripe",
      "it1",
      new Request("http://localhost/hook", {
        method: "POST",
        headers: { "stripe-signature": "t=1,v1=abc" },
        body: huge,
      }),
    )
    expect(res.status).toBe(413)
    expect(pushToTarget).not.toHaveBeenCalled()
  })
})
