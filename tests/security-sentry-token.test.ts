import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SENTRY_TOKEN_HEADER, verifySentryToken, verifyTokenParam } from "@/lib/integrations/verify"
import { handleIntegrationWebhook } from "@/lib/integrations/dispatch"
import type { PushDb } from "@/lib/push"

vi.mock("@/lib/push", () => ({
  pushToTarget: vi.fn(async () => ({ ok: true, status: 200, message: "推送成功" })),
}))

const { pushToTarget } = vi.mocked(await import("@/lib/push")) as any as { pushToTarget: any }

const SECRET = "sentry_shared_token_0123456789"

function sentryDbStub() {
  const db = {
    query: {
      integrations: {
        findFirst: async () => ({
          id: "it-sentry",
          userId: "u1",
          name: "Sentry 回调",
          provider: "sentry",
          secret: SECRET,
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
            if (v.key.startsWith("whdedup:")) return [{ key: v.key }]
            return [{ key: v.key }]
          },
        }),
      }),
    }),
  } as unknown as PushDb
  return db
}

function sentryPayload() {
  return JSON.stringify({
    event: {
      title: "Error: test failure",
      culprit: "app.test.ts",
      message: "boom",
    },
    project: { slug: "onpush" },
  })
}

function sentryRequest(extraHeaders: Record<string, string>, query = "") {
  return new Request(`http://localhost/api/integrations/hook/sentry/it-sentry${query}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...extraHeaders },
    body: sentryPayload(),
  })
}

describe("F16 Sentry token 恒时比较", () => {
  it("仅完整相等通过，前缀或错位拒绝", () => {
    expect(verifyTokenParam(SECRET, SECRET)).toBe(true)
    expect(verifyTokenParam(SECRET.slice(0, -1), SECRET)).toBe(false)
    expect(verifyTokenParam(SECRET + "x", SECRET)).toBe(false)
    expect(verifyTokenParam("", SECRET)).toBe(false)
    expect(verifyTokenParam(null, SECRET)).toBe(false)
  })

  it("请求头凭据与查询串凭据均可通过", () => {
    expect(verifySentryToken(SECRET, null, SECRET)).toBe(true)
    expect(verifySentryToken(null, SECRET, SECRET)).toBe(true)
    expect(verifySentryToken(null, null, SECRET)).toBe(false)
    expect(verifySentryToken("wrong", null, SECRET)).toBe(false)
  })

  it("请求头存在时优先校验请求头", () => {
    expect(verifySentryToken("wrong", SECRET, SECRET)).toBe(false)
  })
})

describe("F16 Sentry 回调入口", () => {
  beforeEach(() => {
    pushToTarget.mockClear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("现有 URL token 方式回调保持可用", async () => {
    const res = await handleIntegrationWebhook(
      sentryDbStub(),
      "sentry",
      "it-sentry",
      sentryRequest({}, `?token=${encodeURIComponent(SECRET)}`),
    )
    expect(res.status).toBe(200)
    expect(pushToTarget).toHaveBeenCalledTimes(1)
  })

  it("请求头凭据回调无需查询串即可通过", async () => {
    const res = await handleIntegrationWebhook(
      sentryDbStub(),
      "sentry",
      "it-sentry",
      sentryRequest({ [SENTRY_TOKEN_HEADER]: SECRET }),
    )
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ ok: true, event: "alert" })
    expect(pushToTarget).toHaveBeenCalledTimes(1)
  })

  it("错误 token 返回 401 且不回显凭据", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const log = vi.spyOn(console, "log").mockImplementation(() => {})
    const res = await handleIntegrationWebhook(
      sentryDbStub(),
      "sentry",
      "it-sentry",
      sentryRequest({}, `?token=${encodeURIComponent("wrong_token_value")}`),
    )
    expect(res.status).toBe(401)
    expect(JSON.stringify(res.body)).not.toContain(SECRET)
    for (const spy of [warn, error, log]) {
      for (const call of spy.mock.calls) {
        const logged = call.map((c) => (typeof c === "string" ? c : JSON.stringify(c))).join(" ")
        expect(logged).not.toContain("wrong_token_value")
      }
    }
    expect(pushToTarget).not.toHaveBeenCalled()
  })
})
