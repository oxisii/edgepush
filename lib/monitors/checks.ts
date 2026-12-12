import { getNestedValue } from "@/lib/utils"
import type { Monitor } from "@/lib/db/schema/monitors"
import { outboundFetch, OutboundError, validateOutboundTarget, isLiteralIpAddress, isPrivateOutboundAddress } from "@/lib/outbound"
import { readBodyLimited, HttpBodyLimitError, CHECK_BODY_LIMIT_BYTES } from "@/lib/http-body"

export interface CheckResult {
  ok: boolean
  latencyMs: number | null
  statusCode: number | null
  detail: string | null
}

const DEFAULT_TIMEOUT_MS = 10000

function interpolateVars(input: string, vars: Record<string, any>): string {
  return input.replace(/\$\{([\w.]+)}/g, (_, path) => {
    const value = getNestedValue(vars, path)
    return value === undefined || value === null ? "" : String(value)
  })
}

function statusOk(status: number, expected?: number | string): boolean {
  if (expected === undefined || expected === null || expected === "") {
    return status >= 200 && status < 300
  }
  if (typeof expected === "number") return status === expected
  const m = String(expected).match(/^(\d{3})\s*-\s*(\d{3})$/)
  if (m) return status >= parseInt(m[1], 10) && status <= parseInt(m[2], 10)
  const single = parseInt(String(expected), 10)
  return status === single
}

export async function withResponseTimeout<T>(timeoutMs: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fn(controller.signal)
  } finally {
    clearTimeout(timer)
  }
}

async function readCheckBody(response: Response): Promise<string> {
  try {
    return await readBodyLimited(response, CHECK_BODY_LIMIT_BYTES)
  } catch (error) {
    if (error instanceof HttpBodyLimitError) {
      throw new CheckBodyError()
    }
    throw error
  }
}

class CheckBodyError extends Error {
  constructor() {
    super("响应体超过大小限制")
    this.name = "CheckBodyError"
  }
}

async function checkHttp(config: any): Promise<CheckResult> {
  const url = config.url
  if (!url || typeof url !== "string") {
    return { ok: false, latencyMs: null, statusCode: null, detail: "缺少 url" }
  }
  const timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS
  try {
    return await withResponseTimeout(timeoutMs, async (signal) => {
      const started = Date.now()
      const response = await outboundFetch(url, {
        method: (config.method || "GET").toUpperCase(),
        headers: config.headers || undefined,
        body: ["POST", "PUT", "PATCH"].includes((config.method || "GET").toUpperCase())
          ? config.body
          : undefined,
        signal,
      })
      const latencyMs = Date.now() - started
      let text: string
      try {
        text = await readCheckBody(response)
      } catch (error) {
        return {
          ok: false,
          latencyMs,
          statusCode: response.status,
          detail: error instanceof CheckBodyError ? error.message : "响应体读取失败",
        }
      }
      if (!statusOk(response.status, config.expectedStatus)) {
        return {
          ok: false,
          latencyMs,
          statusCode: response.status,
          detail: `状态码 ${response.status} 不符合预期`,
        }
      }
      const keywords: string[] = Array.isArray(config.keywords) ? config.keywords : []
      const missing = keywords.filter((k) => k && !text.includes(k))
      if (missing.length > 0) {
        return {
          ok: false,
          latencyMs,
          statusCode: response.status,
          detail: `内容缺少关键字: ${missing.join(", ")}`,
        }
      }
      return { ok: true, latencyMs, statusCode: response.status, detail: null }
    })
  } catch (error) {
    return {
      ok: false,
      latencyMs: null,
      statusCode: null,
      detail: error instanceof Error ? error.message : String(error),
    }
  }
}

async function checkTcp(config: any): Promise<CheckResult> {
  const host = config.host
  const port = Number(config.port)
  if (!host || !port) {
    return { ok: false, latencyMs: null, statusCode: null, detail: "缺少 host 或 port" }
  }
  const timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS
  try {
    validateOutboundTarget(String(host), port)
  } catch (error) {
    return {
      ok: false,
      latencyMs: null,
      statusCode: null,
      detail: error instanceof OutboundError ? error.message : "目标地址不允许",
    }
  }
  const started = Date.now()
  // TCP 用 node:net：Workers 需 nodejs_compat（wrangler 已开），本地 Node 直接可用；cloudflare:sockets 会让 OpenNext 打包 esbuild 无法解析
  const net = await import(/* webpackIgnore: true */ "node:net")
  const dns = await import(/* webpackIgnore: true */ "node:dns")
  let socket: any = null
  try {
    let connectHost = String(host)
    if (!isLiteralIpAddress(connectHost)) {
      let addresses: Array<{ address: string }>
      try {
        addresses = await dns.promises.lookup(String(host), { all: true })
      } catch {
        throw new OutboundError("目标主机解析失败")
      }
      if (addresses.length === 0) throw new OutboundError("目标主机解析失败")
      for (const item of addresses) {
        if (isPrivateOutboundAddress(item.address)) throw new OutboundError("目标地址不允许")
      }
      connectHost = addresses[0].address
    }
    socket = net.connect({ host: connectHost, port })
    socket.on("error", () => {})
    await Promise.race([
      new Promise<void>((resolve, reject) => {
        socket.once("connect", () => resolve())
        socket.once("error", (err: Error) => reject(err))
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("连接超时")), timeoutMs)),
    ])
    return { ok: true, latencyMs: Date.now() - started, statusCode: null, detail: null }
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      statusCode: null,
      detail: error instanceof Error ? error.message : String(error),
    }
  } finally {
    if (socket) {
      socket.destroy()
    }
  }
}

async function checkDns(config: any): Promise<CheckResult> {
  const domain = config.domain
  const recordType = (config.recordType || "A").toUpperCase()
  if (!domain) {
    return { ok: false, latencyMs: null, statusCode: null, detail: "缺少 domain" }
  }
  const timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS
  try {
    const { response, latencyMs } = await withResponseTimeout(timeoutMs, async (signal) => {
      const started = Date.now()
      const response = await outboundFetch(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${encodeURIComponent(recordType)}`,
        { headers: { accept: "application/dns-json" }, signal },
      )
      return { response, latencyMs: Date.now() - started }
    })
    const data = (await readCheckBody(response).then((text) => JSON.parse(text))) as any
    const answers: string[] = Array.isArray(data?.Answer)
      ? data.Answer.map((a: any) => String(a.data ?? ""))
      : []
    const expected: string[] = Array.isArray(config.expected)
      ? config.expected.map(String)
      : config.expected
        ? [String(config.expected)]
        : []
    let ok = answers.length > 0
    if (ok && expected.length > 0) {
      ok = expected.some((e) => answers.some((a) => a.replace(/"/g, "").includes(e)))
    }
    return {
      ok,
      latencyMs,
      statusCode: data?.Status ?? null,
      detail: ok ? null : `DNS ${recordType} 记录${expected.length ? ` 不含 ${expected.join(",")}` : " 无记录"}，实际: ${answers.join(" | ") || "空"}`,
    }
  } catch (error) {
    return {
      ok: false,
      latencyMs: null,
      statusCode: null,
      detail: error instanceof Error ? error.message : String(error),
    }
  }
}

async function checkApi(config: any): Promise<CheckResult> {
  const steps = Array.isArray(config.steps) ? config.steps.slice(0, 5) : []
  if (steps.length === 0) {
    return { ok: false, latencyMs: null, statusCode: null, detail: "缺少 steps" }
  }
  const timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS
  const vars: Record<string, any> = {}
  const started = Date.now()
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    const url = interpolateVars(step.url || "", vars)
    if (!url) {
      return { ok: false, latencyMs: Date.now() - started, statusCode: null, detail: `第 ${i + 1} 步缺少 url` }
    }
    const headers: Record<string, string> = {}
    if (step.headers && typeof step.headers === "object") {
      for (const [k, v] of Object.entries(step.headers)) {
        headers[k] = interpolateVars(String(v), vars)
      }
    }
    const body = step.body ? interpolateVars(String(step.body), vars) : undefined
    try {
      const { response, text, bodyError } = await withResponseTimeout(timeoutMs, async (signal) => {
        const response = await outboundFetch(url, {
          method: (step.method || "GET").toUpperCase(),
          headers,
          body,
          signal,
        })
        let text = ""
        let bodyError: string | null = null
        try {
          text = await readCheckBody(response)
        } catch (error) {
          bodyError = error instanceof CheckBodyError ? error.message : "响应体读取失败"
        }
        return { response, text, bodyError }
      })
      if (bodyError) {
        return {
          ok: false,
          latencyMs: Date.now() - started,
          statusCode: response.status,
          detail: `第 ${i + 1} 步${bodyError}`,
        }
      }
      if (!statusOk(response.status, step.expectStatus)) {
        return {
          ok: false,
          latencyMs: Date.now() - started,
          statusCode: response.status,
          detail: `第 ${i + 1} 步${step.name ? `（${step.name}）` : ""}状态码 ${response.status} 不符合预期`,
        }
      }
      const keywords: string[] = Array.isArray(step.keywords) ? step.keywords : []
      const missing = keywords.filter((k) => k && !text.includes(k))
      if (missing.length > 0) {
        return {
          ok: false,
          latencyMs: Date.now() - started,
          statusCode: response.status,
          detail: `第 ${i + 1} 步缺少关键字: ${missing.join(", ")}`,
        }
      }
      if (step.extract && typeof step.extract === "object") {
        for (const [path, as] of Object.entries(step.extract)) {
          let value: any
          try {
            value = getNestedValue(JSON.parse(text), path)
          } catch {
            value = getNestedValue({ raw: text }, path)
          }
          vars[String(as)] = value
        }
      }
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        statusCode: null,
        detail: `第 ${i + 1} 步请求失败: ${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }
  return { ok: true, latencyMs: Date.now() - started, statusCode: null, detail: null }
}

export async function runCheck(monitor: Monitor): Promise<CheckResult> {
  let config: any = {}
  try {
    config = JSON.parse(monitor.config || "{}")
  } catch {
    return { ok: false, latencyMs: null, statusCode: null, detail: "config JSON 解析失败" }
  }
  switch (monitor.type) {
    case "http":
      return checkHttp(config)
    case "tcp":
      return checkTcp(config)
    case "dns":
      return checkDns(config)
    case "api":
      return checkApi(config)
    default:
      return { ok: false, latencyMs: null, statusCode: null, detail: `未知监控类型: ${monitor.type}` }
  }
}
