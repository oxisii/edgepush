import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"

import {
  QQ_MAX_TEXT_LENGTH,
  QqApiError,
  buildAddFriendLink,
  fetchAppAccessToken,
  generateShareUrl,
  getBotMe,
  parseRobotUinFromShareUrl,
  sendC2cText,
  splitText,
} from "@/lib/qq/api"
import { QqChannel } from "@/lib/channels/qq"
import { CHANNEL_TYPES } from "@/lib/channels"
import { buildChannelTestMessage } from "@/lib/channels/test-payload"
import { insertChannelSchema } from "@/lib/db/schema/channels"
import { handleDispatch } from "@/workers/do/qq/inbound"
import { resolveRecipient } from "@/workers/do/qq/recipients"
import { handleFetch } from "@/workers/do/qq/router"
import { QqConnection } from "@/workers/do/qq/connection"
import {
  LAST_INBOUND_KEY,
  MSG_SEQ_KEY,
  RECIPIENT_KEY,
  parseGatewayFrame,
  type QqLastInbound,
  type QqRecipient,
} from "@/workers/do/qq/protocol"

// ---- 内存版 DurableObjectStorage，模拟 DO 存储 ----
function createMemoryStorage() {
  const map = new Map<string, unknown>()
  return {
    get: async <T>(key: string): Promise<T | undefined> => map.get(key) as T | undefined,
    put: async (key: string, value: unknown) => { map.set(key, value) },
    delete: async (key: string) => { map.delete(key) },
    _map: map,
  }
}

function createQqRuntime(storage = createMemoryStorage()) {
  return {
    env: {} as CloudflareEnv,
    storage: storage as unknown as DurableObjectStorage,
    waitUntil: (promise: Promise<unknown>) => { void promise },
    _storage: storage,
  }
}

function createHost(runtime: ReturnType<typeof createQqRuntime>, connection: QqConnection) {
  return {
    ...runtime,
    connection,
    serviceName: () => "qq-bot-gateway",
    json: (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { "content-type": "application/json; charset=utf-8" },
      }),
    errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  }
}

// ---- QQ 官方 API 本地替身 ----
interface RecordedRequest {
  method: string
  url: string
  authorization: string | null
  body: string
}

let stubServer: Server
let stubBase: string
let recorded: RecordedRequest[]
const stubBehavior: { sendError?: { status: number; body: Record<string, unknown> } } = {}

beforeAll(async () => {
  recorded = []
  stubServer = createServer((req, res) => {
    let body = ""
    req.on("data", (chunk) => { body += chunk })
    req.on("end", () => {
      recorded.push({
        method: req.method || "",
        url: req.url || "",
        authorization: req.headers.authorization || null,
        body,
      })
      const url = req.url || ""
      const json = (status: number, value: Record<string, unknown>) => {
        res.writeHead(status, { "content-type": "application/json" })
        res.end(JSON.stringify(value))
      }
      if (url === "/app/getAppAccessToken") {
        const parsed = JSON.parse(body || "{}")
        if (parsed.appId === "bad") {
          return json(400, { err_code: 40001, message: "appId 无效" })
        }
        return json(200, { access_token: `token-for-${parsed.appId}`, expires_in: 7200 })
      }
      if (stubBehavior.sendError && url.startsWith("/v2/users/")) {
        return json(stubBehavior.sendError.status, stubBehavior.sendError.body)
      }
      if (url === "/gateway") {
        return json(200, { url: "wss://example.invalid/websocket" })
      }
      if (url === "/users/@me") {
        return json(200, { id: "BOT_OPENID_1", username: "OnPush 测试机器人", avatar: "https://qlogo.cn/a.png" })
      }
      if (url === "/v2/generate_url_link") {
        return json(200, { data: { url: "https://qun.qq.com/qunpro/robot/qunshare?robot_appid=102000000&robot_uin=3700000001&data=abc" } })
      }
      if (url.startsWith("/v2/users/") && req.method === "POST") {
        return json(200, { id: "msg_stub_1", timestamp: "2026-12-11T00:00:00+08:00" })
      }
      json(404, { err_code: 404, message: "not found" })
    })
  })
  await new Promise<void>((resolve) => stubServer.listen(0, "127.0.0.1", resolve))
  const { port } = stubServer.address() as AddressInfo
  stubBase = `http://127.0.0.1:${port}`
})

afterAll(async () => {
  await new Promise<void>((resolve) => stubServer.close(() => resolve()))
})

describe("QQ 渠道注册与表单校验", () => {
  it("渠道类型 qq 已注册，标签为 QQ 机器人", () => {
    const channel = new QqChannel()
    expect(CHANNEL_TYPES.QQ).toBe("qq")
    expect(channel.getLabel()).toBe("QQ 机器人")
    expect(channel.config.templates[0].type).toBe("text")
  })

  it("qq 类型必须填写 AppID(botToken) 和 AppSecret(secret)，webhook 不再必填", () => {
    const base = { name: "qq 渠道", type: "qq" }
    const missing = insertChannelSchema.safeParse(base)
    expect(missing.success).toBe(false)

    const noSecret = insertChannelSchema.safeParse({ ...base, botToken: "102000000" })
    expect(noSecret.success).toBe(false)

    const ok = insertChannelSchema.safeParse({ ...base, botToken: "102000000", secret: "app-secret" })
    expect(ok.success).toBe(true)
  })

  it("测试消息为纯文本模板", () => {
    const message = buildChannelTestMessage(CHANNEL_TYPES.QQ, "我的渠道")
    expect(message.msgtype).toBe("text")
    expect(String(message.text)).toContain("我的渠道")
  })

  it("未填写凭据时直接报错，不触碰网关", async () => {
    const channel = new QqChannel()
    await expect(
      channel.sendMessage({ msgtype: "text", text: "hi" }, { channelId: "c1", botToken: "", secret: "" }),
    ).rejects.toThrow(/AppID\/AppSecret/)
  })
})

describe("QQ 官方 API 客户端（本地替身）", () => {
  // 延迟求值：stubBase 在 beforeAll 里才拿到端口
  const endpoints = () => ({ tokenUrl: `${stubBase}/app/getAppAccessToken`, apiBase: stubBase })

  it("getAppAccessToken 发送 appId/clientSecret 并解析 access_token", async () => {
    const token = await fetchAppAccessToken({ appId: "102000000", appSecret: "s3cret" }, endpoints())
    expect(token.accessToken).toBe("token-for-102000000")
    expect(token.expiresIn).toBe(7200)
    const last = recorded[recorded.length - 1]
    expect(last.method).toBe("POST")
    expect(JSON.parse(last.body)).toEqual({ appId: "102000000", clientSecret: "s3cret" })
  })

  it("发私聊 POST /v2/users/{openid}/messages，带 QQBot 头与 msg_type=0", async () => {
    const result = await sendC2cText("USER_OPENID_A", "你好", "tok-1", {
      msgId: "msgid-1",
      msgSeq: 2,
      endpoints: endpoints(),
    })
    expect(result.id).toBe("msg_stub_1")
    const last = recorded[recorded.length - 1]
    expect(last.method).toBe("POST")
    expect(last.url).toBe("/v2/users/USER_OPENID_A/messages")
    expect(last.authorization).toBe("QQBot tok-1")
    expect(JSON.parse(last.body)).toEqual({ msg_type: 0, content: "你好", msg_id: "msgid-1", msg_seq: 2 })
  })

  it("主动消息（无 msg_id）显式传 msg_seq 时也一并发送，不再缺省为 1", async () => {
    await sendC2cText("USER_OPENID_A", "你好", "tok-1", { msgSeq: 7, endpoints: endpoints() })
    const last = recorded[recorded.length - 1]
    expect(JSON.parse(last.body)).toEqual({ msg_type: 0, content: "你好", msg_seq: 7 })
  })

  it("主动消息无权限 40034105 映射为 QqApiError", async () => {
    stubBehavior.sendError = { status: 400, body: { err_code: 40034105, message: "主动消息失败, 无权限" } }
    await expect(sendC2cText("USER_OPENID_A", "hi", "tok-1", { endpoints: endpoints() })).rejects.toMatchObject({
      name: "QqApiError",
      code: 40034105,
      status: 400,
    })
    stubBehavior.sendError = undefined
  })

  it("机器人详情 / 分享链接 / robot_uin 解析 / 加好友 scheme", async () => {
    const me = await getBotMe("tok-1", endpoints())
    expect(me).toEqual({ id: "BOT_OPENID_1", username: "OnPush 测试机器人", avatar: "https://qlogo.cn/a.png" })

    const shareUrl = await generateShareUrl("tok-1", endpoints())
    expect(shareUrl).toContain("robot_uin=3700000001")
    expect(parseRobotUinFromShareUrl(shareUrl)).toBe("3700000001")
    expect(parseRobotUinFromShareUrl("https://example.com/nope")).toBeNull()
    expect(buildAddFriendLink("3700000001")).toBe(
      "mqqapi://card/show_pslcard?src_type=internal&version=1&uin=3700000001",
    )
  })

  it("超长文本按 4000 字拆条", () => {
    expect(splitText("abc", 4000)).toEqual(["abc"])
    expect(splitText("", 4000)).toEqual([])
    const long = "x".repeat(QQ_MAX_TEXT_LENGTH * 2 + 100)
    const chunks = splitText(long)
    expect(chunks.map((c) => c.length)).toEqual([4000, 4000, 100])
  })
})

describe("网关协议与绑定流程（模拟入站事件）", () => {
  it("解析网关帧 op/s/t/d", () => {
    const frame = parseGatewayFrame(JSON.stringify({ op: 0, s: 7, t: "C2C_MESSAGE_CREATE", d: { id: "m1" } }))
    expect(frame).toEqual({ op: 0, s: 7, t: "C2C_MESSAGE_CREATE", d: { id: "m1" } })
    expect(parseGatewayFrame("not json")).toBeNull()
    expect(parseGatewayFrame(JSON.stringify([1, 2]))).toBeNull()
    const binary = new TextEncoder().encode(JSON.stringify({ op: 10, d: { heartbeat_interval: 41250 } }))
    expect(parseGatewayFrame(binary.buffer)?.op).toBe(10)
  })

  it("C2C_MESSAGE_CREATE 登记默认接收人与最近入站消息", async () => {
    const runtime = createQqRuntime()
    const connection = new QqConnection(runtime)
    const event = {
      id: "ROBOT1.0_msg_1",
      author: { user_openid: "USER_OPENID_A", username: "Roye", bot: false },
      content: "你好",
      timestamp: "2026-12-11T10:00:00+08:00",
      message_type: 0,
    }
    await handleDispatch(connection, "C2C_MESSAGE_CREATE", event)

    const recipient = await runtime._storage.get<QqRecipient>(RECIPIENT_KEY)
    expect(recipient).toMatchObject({ id: "USER_OPENID_A", source: "inbound", messageId: "ROBOT1.0_msg_1" })
    const last = await runtime._storage.get<QqLastInbound>(LAST_INBOUND_KEY)
    expect(last).toMatchObject({ msgId: "ROBOT1.0_msg_1", from: "USER_OPENID_A", content: "你好", seq: 0 })

    const host = { ...runtime, env: {} as CloudflareEnv } as never
    const resolved = await resolveRecipient(host, "")
    expect(resolved?.id).toBe("USER_OPENID_A")
  })

  it("非私聊事件不登记接收人", async () => {
    const runtime = createQqRuntime()
    const connection = new QqConnection(runtime)
    await handleDispatch(connection, "GROUP_AT_MESSAGE_CREATE", { author: { member_openid: "X" } })
    expect(await runtime._storage.get(RECIPIENT_KEY)).toBeUndefined()
  })
})

describe("DO 路由 /push 链路（本地替身）", () => {
  function buildPushHost(seed: { recipient?: QqRecipient; lastInbound?: QqLastInbound }, sendImpl: QqConnection["sendC2cText"]) {
    const runtime = createQqRuntime()
    if (seed.recipient) runtime._storage._map.set(RECIPIENT_KEY, seed.recipient)
    if (seed.lastInbound) runtime._storage._map.set(LAST_INBOUND_KEY, seed.lastInbound)
    const connection = new QqConnection(runtime)
    connection.sendC2cText = sendImpl
    return createHost(runtime, connection)
  }

  it("有绑定接收人时发送成功，且窗口内入站优先走被动回复（带 msg_id/msg_seq 递增）", async () => {
    const calls: Array<{ openid: string; content: string; options: { msgId?: string; msgSeq?: number } }> = []
    const host = buildPushHost(
      {
        recipient: { id: "USER_OPENID_A", source: "inbound", updatedAt: Date.now() },
        lastInbound: { msgId: "ROBOT1.0_msg_1", from: "USER_OPENID_A", content: "你好", at: Date.now(), seq: 0 },
      },
      async (openid, content, options) => {
        calls.push({ openid, content, options: options ?? {} })
        return { id: "msg_out_1", raw: {} }
      },
    )
    const response = await handleFetch(host as never, new Request("https://qq-gateway.internal/push", {
      method: "POST",
      headers: { "content-type": "application/json", "x-qq-app-id": "102000000", "x-qq-app-secret": "s" },
      body: JSON.stringify({ title: "告警", body: "磁盘不足" }),
    }))
    const data = await response.json() as { ok: boolean; data: { mode: string; to: string; messageId: string } }
    expect(response.status).toBe(200)
    expect(data.ok).toBe(true)
    expect(data.data.mode).toBe("passive")
    expect(data.data.to).toBe("USER_OPENID_A")
    expect(data.data.messageId).toBe("msg_out_1")
    expect(calls).toHaveLength(1)
    expect(calls[0].content).toBe("告警\n磁盘不足")
    expect(calls[0].options ?? {}).toEqual({ msgId: "ROBOT1.0_msg_1", msgSeq: 1 })
  })

  it("主动消息每次发送都取新的 msg_seq（持久化计数器），连续两次不会被去重", async () => {
    const runtime = createQqRuntime()
    runtime._storage._map.set(RECIPIENT_KEY, {
      id: "USER_OPENID_A",
      source: "inbound",
      updatedAt: Date.now(),
    } satisfies QqRecipient)
    const connection = new QqConnection(runtime)
    const calls: Array<{ msgId?: string; msgSeq?: number }> = []
    connection.sendC2cText = async (_openid, _content, options) => {
      calls.push(options ?? {})
      return { id: `msg_out_${calls.length}`, raw: {} }
    }
    const host = createHost(runtime, connection)
    const send = async () => {
      const response = await handleFetch(host as never, new Request("https://qq-gateway.internal/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "重复内容" }),
      }))
      return (await response.json()) as { ok: boolean; data: { mode: string } }
    }

    expect((await send()).data.mode).toBe("active")
    expect((await send()).data.mode).toBe("active")
    expect(calls[0]).toEqual({ msgSeq: 1 })
    expect(calls[1]).toEqual({ msgSeq: 2 })
    expect(await runtime._storage.get<number>(MSG_SEQ_KEY)).toBe(2)
  })

  it("被动回复遇 40034005 时 fallback 走主动消息，序号同样取计数器而非空对象", async () => {
    const runtime = createQqRuntime()
    runtime._storage._map.set(RECIPIENT_KEY, {
      id: "USER_OPENID_A",
      source: "inbound",
      updatedAt: Date.now(),
    } satisfies QqRecipient)
    runtime._storage._map.set(LAST_INBOUND_KEY, {
      msgId: "ROBOT1.0_msg_1",
      from: "USER_OPENID_A",
      content: "你好",
      at: Date.now(),
      seq: 0,
    } satisfies QqLastInbound)
    const connection = new QqConnection(runtime)
    const calls: Array<{ msgId?: string; msgSeq?: number }> = []
    connection.sendC2cText = async (_openid, _content, options) => {
      const call = options ?? {}
      calls.push(call)
      if (call.msgId) {
        throw new QqApiError("QQ API 回复窗口已过期 (code=40034005, HTTP 500)", 500, 40034005)
      }
      return { id: "msg_out_fallback", raw: {} }
    }
    const host = createHost(runtime, connection)
    const response = await handleFetch(host as never, new Request("https://qq-gateway.internal/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "hi" }),
    }))
    const data = await response.json() as { ok: boolean; data: { mode: string; messageId: string } }
    expect(data.ok).toBe(true)
    expect(data.data.mode).toBe("active_fallback")
    expect(data.data.messageId).toBe("msg_out_fallback")
    expect(calls).toHaveLength(2)
    expect(calls[0]).toEqual({ msgId: "ROBOT1.0_msg_1", msgSeq: 1 })
    expect(calls[1]).toEqual({ msgSeq: 1 })
  })

  it("无绑定接收人时报错提示先加好友发消息", async () => {
    const host = buildPushHost({}, async () => ({ id: "x", raw: {} }))
    const response = await handleFetch(host as never, new Request("https://qq-gateway.internal/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "hi" }),
    }))
    expect(response.status).toBe(500)
    const data = await response.json() as { ok: boolean; message: string }
    expect(data.ok).toBe(false)
    expect(data.message).toContain("加机器人为好友")
  })

  it("上游 40034105 映射为无权限提示", async () => {
    const host = buildPushHost(
      { recipient: { id: "USER_OPENID_A", source: "inbound", updatedAt: Date.now() } },
      async () => { throw new QqApiError("主动消息失败, 无权限 (code=40034105, HTTP 400)", 400, 40034105) },
    )
    const response = await handleFetch(host as never, new Request("https://qq-gateway.internal/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "hi" }),
    }))
    expect(response.status).toBe(502)
    const data = await response.json() as { ok: boolean; code: number; message: string }
    expect(data.ok).toBe(false)
    expect(data.code).toBe(40034105)
    expect(data.message).toContain("无权限")
  })

  it("超过 4000 字拒绝发送（拆条由渠道层完成）", async () => {
    const host = buildPushHost(
      { recipient: { id: "USER_OPENID_A", source: "inbound", updatedAt: Date.now() } },
      async () => ({ id: "x", raw: {} }),
    )
    const response = await handleFetch(host as never, new Request("https://qq-gateway.internal/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "y".repeat(4001) }),
    }))
    expect(response.status).toBe(400)
  })
})
