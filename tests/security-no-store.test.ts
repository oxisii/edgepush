import { describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  mcpKeyRow: { id: "k1", name: "主密钥", keyValue: "opm_secret_key", keyHash: null, enabled: true, tier: "full" },
  integrationRows: [
    { id: "it1", userId: "u1", name: "回调", provider: "github", secret: "whsec_1", targetType: "endpoint", targetId: "ep1", rule: null, isActive: true },
  ],
  channelRows: [
    { id: "ch1", userId: "u1", name: "通道", secret: "sec", botToken: "tok", webhook: null, corpId: null, agentId: null, chatId: null, config: null, status: "active", createdAt: "2026-12-12", updatedAt: "2026-12-12" },
  ],
}))

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    query: {
      mcpKeys: {
        findFirst: async () => state.mcpKeyRow,
        findMany: async () => [state.mcpKeyRow],
      },
      integrations: {
        findMany: async () => state.integrationRows,
        findFirst: async () => state.integrationRows[0],
      },
      channels: {
        findMany: async () => state.channelRows,
      },
    },
    insert: () => ({
      values: () => ({}),
    }),
    update: () => ({
      set: () => ({
        where: async () => {},
      }),
    }),
    delete: () => ({
      where: async () => {},
    }),
  }),
}))

vi.mock("@/lib/api-auth", async () => {
  const { NextResponse } = await import("next/server")
  return {
    requireUser: async () => "u1",
    requireOwner: async () => "u1",
    requireChannelUser: async () => "u1",
    zodErrorResponse: (error: any) =>
      NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 }),
  }
})

vi.mock("@/lib/auth-guard", () => ({
  getValidSession: async () => ({ user: { id: "u1" } }),
}))

import { GET as revealGet } from "@/app/api/mcp-keys/[id]/reveal/route"
import { POST as mcpKeysPost } from "@/app/api/mcp-keys/route"
import { POST as regeneratePost } from "@/app/api/mcp-keys/[id]/regenerate/route"
import { GET as integrationsGet } from "@/app/api/integrations/route"
import { GET as channelsGet } from "@/app/api/channels/route"

describe("F19 原文与凭据响应 Cache-Control no-store", () => {
  it("MCP 密钥原文接口返回 no-store", async () => {
    const res = await revealGet(new Request("http://localhost/api/mcp-keys/k1/reveal") as any, {
      params: Promise.resolve({ id: "k1" }),
    })
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(await res.json()).toEqual({ key: "opm_secret_key" })
  })

  it("MCP 密钥创建与轮换返回 no-store", async () => {
    const created = await mcpKeysPost(
      new Request("http://localhost/api/mcp-keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "新密钥", tier: "push" }),
      }),
    )
    expect(created.status).toBe(201)
    expect(created.headers.get("cache-control")).toBe("no-store")

    const regenerated = await regeneratePost(
      new Request("http://localhost/api/mcp-keys/k1/regenerate", { method: "POST" }) as any,
      { params: Promise.resolve({ id: "k1" }) },
    )
    expect(regenerated.headers.get("cache-control")).toBe("no-store")
  })

  it("集成列表返回 no-store", async () => {
    const res = await integrationsGet()
    expect(res.headers.get("cache-control")).toBe("no-store")
    const body = (await res.json()) as any[]
    expect(body[0].secret).toBe("whsec_1")
  })

  it("通道列表返回 no-store", async () => {
    const res = await channelsGet()
    expect(res.headers.get("cache-control")).toBe("no-store")
    const body = (await res.json()) as any[]
    expect(body[0].botToken).toBe("tok")
  })
})
