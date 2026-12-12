import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { OutboundError, isPrivateOutboundAddress, validateOutboundUrl } from "@/lib/outbound"
import { BarkChannel } from "@/lib/channels/bark"
import { DiscordChannel } from "@/lib/channels/discord"
import { FeishuChannel } from "@/lib/channels/feishu"
import { WecomChannel } from "@/lib/channels/wecom"
import { DingTalkChannel } from "@/lib/channels/dingtalk"
import { callTelegramApi } from "@/lib/telegram/api"
import { fetchWithTimeout } from "@/lib/weixin/transport"
import { runCheck } from "@/lib/monitors/checks"

const ORIGINAL_FETCH = globalThis.fetch
const requested: string[] = []

beforeEach(() => {
  requested.length = 0
  globalThis.fetch = (async (input: any) => {
    const url = String(input)
    requested.push(url)
    if (url.includes("oapi.dingtalk.com")) {
      return new Response(JSON.stringify({ errcode: 0, errmsg: "ok" }), { status: 200 })
    }
    if (url.includes("api.telegram.org")) {
      return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 })
    }
    return new Response("{}", { status: 200 })
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH
  vi.restoreAllMocks()
})

describe("R03 渠道出站统一接入策略", () => {
  it("Bark 私网服务器地址被拒绝", async () => {
    const channel = new BarkChannel()
    await expect(
      channel.sendMessage({ body: "hi" }, { webhook: "http://192.168.1.10:8080/push" } as any),
    ).rejects.toThrow(OutboundError)
    expect(requested.length).toBe(0)
  })

  it("Bark 公网服务器地址正常发送", async () => {
    const channel = new BarkChannel()
    const res = await channel.sendMessage({ body: "hi" }, { webhook: "https://api.day.app/push" } as any)
    expect(res.status).toBe(200)
    expect(requested).toEqual(["https://api.day.app/push"])
  })

  it("Discord 私网与非官方主机被拒绝", async () => {
    const channel = new DiscordChannel()
    await expect(
      channel.sendMessage({ content: "hi" }, { webhook: "http://10.0.0.8/webhook" } as any),
    ).rejects.toThrow(OutboundError)
    await expect(
      channel.sendMessage({ content: "hi" }, { webhook: "https://evil.example.com/webhook" } as any),
    ).rejects.toThrow(OutboundError)
    expect(requested.length).toBe(0)
  })

  it("Discord 官方主机正常发送", async () => {
    const channel = new DiscordChannel()
    const res = await channel.sendMessage(
      { content: "hi" },
      { webhook: "https://discord.com/api/webhooks/1/x" } as any,
    )
    expect(res.status).toBe(200)
  })

  it("飞书非官方主机被拒绝，官方主机放行", async () => {
    const channel = new FeishuChannel()
    await expect(
      channel.sendMessage({ msg_type: "text", content: { text: "hi" } } as any, { webhook: "https://hook.example.com/bot" } as any),
    ).rejects.toThrow(OutboundError)
    const res = await channel.sendMessage(
      { msg_type: "text", content: { text: "hi" } },
      { webhook: "https://open.feishu.cn/open-apis/bot/v2/hook/x" } as any,
    )
    expect(res.status).toBe(200)
  })

  it("企业微信机器人非官方主机被拒绝，官方主机放行", async () => {
    const channel = new WecomChannel()
    await expect(
      channel.sendMessage({ msgtype: "text" }, { webhook: "https://evil.example.com/cgi-bin/webhook" } as any),
    ).rejects.toThrow(OutboundError)
    const res = await channel.sendMessage(
      { msgtype: "text", text: { content: "hi" } },
      { webhook: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x" } as any,
    )
    expect(res.status).toBe(200)
  })

  it("钉钉非官方主机被拒绝，官方主机放行", async () => {
    const channel = new DingTalkChannel()
    await expect(
      channel.sendMessage({ msgtype: "text" }, { webhook: "https://evil.example.com/robot/send" } as any),
    ).rejects.toThrow(OutboundError)
    const res = await channel.sendMessage(
      { msgtype: "text", text: { content: "hi" } },
      { webhook: "https://oapi.dingtalk.com/robot/send?access_token=x" } as any,
    )
    expect(res.status).toBe(200)
  })

  it("Telegram 调用固定 api.telegram.org 主机", async () => {
    await expect(callTelegramApi("12:x", "getMe")).resolves.toBeDefined()
    expect(requested).toEqual(["https://api.telegram.org/bot12:x/getMe"])
  })

  it("微信 transport 私网基址被拒绝", async () => {
    await expect(
      fetchWithTimeout("http://127.0.0.1:8080/ilink/bot/sendmessage", {}, 1000),
    ).rejects.toThrow("weixin_upstream_unreachable")
    await expect(
      fetchWithTimeout("https://192.168.0.9/ilink/bot/sendmessage", {}, 1000),
    ).rejects.toThrow("weixin_upstream_unreachable")
    expect(requested.length).toBe(0)
  })

  it("微信 transport 公网 HTTPS 基址正常请求", async () => {
    await expect(
      fetchWithTimeout("https://weixin.example.com/ilink/bot/sendmessage", { method: "POST" }, 1000),
    ).resolves.toBeDefined()
    expect(requested).toEqual(["https://weixin.example.com/ilink/bot/sendmessage"])
  })
})

describe("R03 IPv4 映射 IPv6 标准化补全", () => {
  it("十进制与十六进制形式的映射地址均被拒绝", () => {
    for (const url of [
      "http://[::ffff:127.0.0.1]/x",
      "http://[::ffff:10.0.0.1]/x",
      "http://[0:0:0:0:0:ffff:c0a8:101]/x",
      "http://[::ffff:a00:1]/x",
      "http://[64:ff9b::a00:1]/x",
      "http://[2002:c000:0200::1]/x",
      "http://[::192.168.1.1]/x",
      "http://[fe80::1%25eth0]/x",
    ]) {
      expect(() => validateOutboundUrl(url), url).toThrow(OutboundError)
    }
  })

  it("公网 IPv6 与映射公网地址放行", () => {
    expect(() => validateOutboundUrl("http://[2606:4700::6810:85e5]/x")).not.toThrow()
    expect(() => validateOutboundUrl("http://[::ffff:8.8.8.8]/x")).not.toThrow()
    expect(() => validateOutboundUrl("http://[2600::1]/x")).not.toThrow()
  })

  it("isPrivateOutboundAddress 覆盖解析后的实际地址", () => {
    expect(isPrivateOutboundAddress("169.254.169.254")).toBe(true)
    expect(isPrivateOutboundAddress("10.1.2.3")).toBe(true)
    expect(isPrivateOutboundAddress("::ffff:10.1.2.3")).toBe(true)
    expect(isPrivateOutboundAddress("fd12::1")).toBe(true)
    expect(isPrivateOutboundAddress("8.8.8.8")).toBe(false)
    expect(isPrivateOutboundAddress("2606:4700::1")).toBe(false)
  })
})

const dnsState = vi.hoisted(() => ({
  mode: "real" as "real" | "mock",
  addresses: [] as Array<{ address: string; family: number }>,
}))

const netState = vi.hoisted(() => ({
  connectImpl: null as null | ((opts: any) => any),
}))

vi.mock("node:net", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:net")>()
  return {
    ...actual,
    connect: ((opts: any) =>
      netState.connectImpl ? netState.connectImpl(opts) : (actual.connect as any)(opts)) as any,
  }
})

vi.mock("node:dns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns")>()
  return {
    promises: {
      lookup: ((host: string, opts: any) =>
        dnsState.mode === "mock"
          ? Promise.resolve(dnsState.addresses)
          : actual.promises.lookup(host, opts)) as any,
    },
  }
})

describe("R03 TCP 监控校验解析后的实际地址", () => {
  function tcpMonitor(host: string) {
    return {
      id: "m-tcp",
      userId: "u1",
      name: "TCP",
      type: "tcp",
      config: JSON.stringify({ host, port: 443 }),
      intervalMinutes: 5,
      targetType: null,
      targetId: null,
      isActive: true,
      createdAt: "",
      updatedAt: "",
    } as any
  }

  afterEach(() => {
    dnsState.mode = "real"
    dnsState.addresses = []
  })

  it("localhost 解析到环回地址被拒绝", async () => {
    const result = await runCheck(tcpMonitor("localhost"))
    expect(result.ok).toBe(false)
    expect(result.detail).toContain("目标地址不允许")
  })

  it("解析结果含私网地址时拒绝且不发起连接", async () => {
    dnsState.mode = "mock"
    dnsState.addresses = [
      { address: "203.0.113.10", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ]
    const result = await runCheck(tcpMonitor("rebind.example.com"))
    expect(result.ok).toBe(false)
    expect(result.detail).toContain("目标地址不允许")
  })

  it("解析结果全部为公网时按解析地址连接", async () => {
    const { EventEmitter } = await import("node:events")
    const connectHosts: string[] = []
    netState.connectImpl = (opts: any) => {
      const socket = new EventEmitter() as any
      socket.destroy = () => {}
      connectHosts.push(`${opts.host}:${opts.port}`)
      setImmediate(() => socket.emit("connect"))
      return socket
    }
    dnsState.mode = "mock"
    dnsState.addresses = [{ address: "203.0.113.10", family: 4 }]
    const result = await runCheck(tcpMonitor("public.example.com"))
    netState.connectImpl = null
    expect(result.ok).toBe(true)
    expect(connectHosts).toEqual(["203.0.113.10:443"])
  })
})
