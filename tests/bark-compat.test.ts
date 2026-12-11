import { describe, expect, it } from "vitest"
import {
  barkErrorResponse,
  barkResultResponse,
  barkSuccessResponse,
  buildBarkPayload,
  decodeBarkSegment,
} from "@/lib/bark-compat"

describe("decodeBarkSegment", () => {
  it("解码 URL 编码的标题与正文", () => {
    expect(decodeBarkSegment("%E6%A0%87%E9%A2%98%20one")).toBe("标题 one")
  })

  it("非法编码序列回退原值", () => {
    expect(decodeBarkSegment("100%")).toBe("100%")
  })
})

describe("buildBarkPayload", () => {
  it("三段式：title/body 进变量，text 镜像 body，Bark 参数透传", () => {
    const result = buildBarkPayload({
      title: "标题",
      body: "内容",
      params: {
        group: "deploy",
        sound: "minuet",
        level: "timeSensitive",
        url: "https://example.com/a?b=1",
      },
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.payload.title).toBe("标题")
    expect(result.payload.body).toBe("内容")
    expect(result.payload.text).toBe("内容")
    expect(result.payload.group).toBe("deploy")
    expect(result.payload.sound).toBe("minuet")
    expect(result.payload.level).toBe("timeSensitive")
    expect(result.payload.url).toBe("https://example.com/a?b=1")
  })

  it("两段式：无 title 时变量里没有 title，text 仍为正文", () => {
    const result = buildBarkPayload({ body: "只有正文" })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect("title" in result.payload).toBe(false)
    expect(result.payload.body).toBe("只有正文")
    expect(result.payload.text).toBe("只有正文")
  })

  it("device_key 剔除、空值剔除，数字与布尔参数原样保留", () => {
    const result = buildBarkPayload({
      body: "正文",
      params: {
        device_key: "abc123",
        badge: 3,
        autoCopy: true,
        isArchive: false,
        icon: "https://example.com/icon.png",
        copy: undefined,
      },
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect("device_key" in result.payload).toBe(false)
    expect(result.payload.badge).toBe(3)
    expect(result.payload.autoCopy).toBe(true)
    expect(result.payload.isArchive).toBe(false)
    expect(result.payload.icon).toBe("https://example.com/icon.png")
    expect("copy" in result.payload).toBe(false)
  })

  it("body 缺失或空白返回参数错误", () => {
    expect(buildBarkPayload({})).toEqual({ ok: false, message: "body 不能为空" })
    expect(buildBarkPayload({ body: "   " })).toEqual({ ok: false, message: "body 不能为空" })
    expect(buildBarkPayload({ title: "标题" })).toEqual({ ok: false, message: "body 不能为空" })
  })

  it("空 title 视为未提供", () => {
    const result = buildBarkPayload({ title: "  ", body: "正文" })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect("title" in result.payload).toBe(false)
  })
})

describe("Bark 信封", () => {
  it("成功信封 code 200 message success", async () => {
    const res = barkSuccessResponse()
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.code).toBe(200)
    expect(body.message).toBe("success")
    expect(typeof body.timestamp).toBe("number")
  })

  it("错误信封 code 与 HTTP 状态一致", async () => {
    const res = barkErrorResponse(404, "推送接口不存在")
    expect(res.status).toBe(404)
    const body = (await res.json()) as any
    expect(body.code).toBe(404)
    expect(body.message).toBe("推送接口不存在")
    expect(typeof body.timestamp).toBe("number")
  })

  it("非 4xx/5xx 状态归一到 500", async () => {
    const res = barkErrorResponse(301, "Moved")
    expect(res.status).toBe(500)
    const body = (await res.json()) as any
    expect(body.code).toBe(500)
  })

  it("推送结果映射到对应信封", async () => {
    const ok = await (barkResultResponse({ ok: true, status: 200, message: "推送成功" })).json() as any
    expect(ok.code).toBe(200)
    expect(ok.message).toBe("success")
    const fail = await (barkResultResponse({ ok: false, status: 403, message: "推送接口已禁用" })).json() as any
    expect(fail.code).toBe(403)
    expect(fail.message).toBe("推送接口已禁用")
  })
})
