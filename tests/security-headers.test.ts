import { describe, expect, it } from "vitest"
import {
  applySecurityHeaders,
  contentSecurityPolicy,
  generateNonce,
  STATIC_SECURITY_HEADERS,
} from "@/lib/security-headers"

describe("F17 动态页面安全头", () => {
  it("CSP 包含 nonce、frame-ancestors 与基础指令", () => {
    const csp = contentSecurityPolicy("abcd1234", false)
    expect(csp).toContain("script-src 'self' 'nonce-abcd1234' 'strict-dynamic'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'self'")
    expect(csp).toContain("form-action 'self'")
    expect(csp).toContain("default-src 'self'")
    expect(csp).not.toContain("unsafe-eval")
    const scriptSrc = csp.split(";").find((d) => d.trim().startsWith("script-src"))
    expect(scriptSrc).not.toContain("unsafe-inline")
  })

  it("开发模式补充 unsafe-eval 与 ws 连接源", () => {
    const csp = contentSecurityPolicy("abcd1234", true)
    expect(csp).toContain("'unsafe-eval'")
    expect(csp).toContain("connect-src 'self' ws: wss:")
  })

  it("静态安全头包含 XFO、Referrer-Policy 与 nosniff", () => {
    expect(STATIC_SECURITY_HEADERS["x-frame-options"]).toBe("DENY")
    expect(STATIC_SECURITY_HEADERS["referrer-policy"]).toBe("strict-origin-when-cross-origin")
    expect(STATIC_SECURITY_HEADERS["x-content-type-options"]).toBe("nosniff")
  })

  it("applySecurityHeaders 设置全部安全头且保留既有头", () => {
    const headers = new Headers({ "content-type": "text/html", "set-cookie": "a=b" })
    applySecurityHeaders(headers, "n0nce", false)
    expect(headers.get("content-security-policy")).toContain("'nonce-n0nce'")
    expect(headers.get("x-frame-options")).toBe("DENY")
    expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin")
    expect(headers.get("x-content-type-options")).toBe("nosniff")
    expect(headers.get("set-cookie")).toBe("a=b")
    expect(headers.get("content-type")).toBe("text/html")
  })

  it("每次生成的 nonce 不同且无连字符", () => {
    const seen = new Set<string>()
    for (let i = 0; i < 8; i++) {
      const nonce = generateNonce()
      expect(nonce).not.toContain("-")
      seen.add(nonce)
    }
    expect(seen.size).toBe(8)
  })
})
