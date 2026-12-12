import { afterEach, describe, expect, it } from "vitest"
import { trustedOrigin } from "@/lib/trusted-origin"
import { AUTH_SESSION_MAX_AGE, authCookies } from "@/lib/auth-cookies"

describe("F21 固定可信 origin", () => {
  afterEach(() => {
    delete process.env.AUTH_URL
  })

  it("配置 AUTH_URL 时忽略请求侧可伪造的 origin", () => {
    process.env.AUTH_URL = "https://onpush.example.com"
    expect(trustedOrigin("http://evil.attacker")).toBe("https://onpush.example.com")
  })

  it("未配置时回退请求 origin", () => {
    delete process.env.AUTH_URL
    expect(trustedOrigin("https://real.example.com")).toBe("https://real.example.com")
  })

  it("AUTH_URL 非法时回退请求 origin", () => {
    process.env.AUTH_URL = "::not a url::"
    expect(trustedOrigin("https://real.example.com")).toBe("https://real.example.com")
  })

  it("带路径的 AUTH_URL 只取 origin", () => {
    process.env.AUTH_URL = "https://onpush.example.com/console"
    expect(trustedOrigin("http://fallback")).toBe("https://onpush.example.com")
  })
})

describe("F21 显式 Cookie 属性", () => {
  it("全部会话相关 Cookie 显式 HttpOnly、SameSite=Lax、Path=/", () => {
    const cookies = authCookies()
    for (const key of ["sessionToken", "callbackUrl", "csrfToken", "pkceCodeVerifier", "state", "nonce"]) {
      expect(cookies[key as keyof typeof cookies].options).toMatchObject({
        httpOnly: true,
        sameSite: "lax",
        path: "/",
      })
    }
  })

  it("state 与 PKCE 校验器显式 15 分钟有效期", () => {
    const cookies = authCookies()
    expect(cookies.state.options.maxAge).toBe(15 * 60)
    expect(cookies.pkceCodeVerifier.options.maxAge).toBe(15 * 60)
  })

  it("会话有效期显式为 30 天", () => {
    expect(AUTH_SESSION_MAX_AGE).toBe(30 * 24 * 60 * 60)
  })
})
