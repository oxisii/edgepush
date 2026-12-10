import { getNestedValue } from "@/lib/utils"
import type { Monitor } from "@/lib/db/schema/monitors"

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

async function fetchTimed(url: string, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const started = Date.now()
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    return { response, latencyMs: Date.now() - started }
  } finally {
    clearTimeout(timer)
  }
}

async function checkHttp(config: any): Promise<CheckResult> {
  const url = config.url
  if (!url || typeof url !== "string") {
    return { ok: false, latencyMs: null, statusCode: null, detail: "缺少 url" }
  }
  const timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS
  try {
    const { response, latencyMs } = await fetchTimed(
      url,
      {
        method: (config.method || "GET").toUpperCase(),
        headers: config.headers || undefined,
        body: ["POST", "PUT", "PATCH"].includes((config.method || "GET").toUpperCase())
          ? config.body
          : undefined,
      },
      timeoutMs,
    )
    const text = await response.text().catch(() => "")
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
  const started = Date.now()
  // TCP 用 node:net：Workers 需 nodejs_compat（wrangler 已开），本地 Node 直接可用；cloudflare:sockets 会让 OpenNext 打包 esbuild 无法解析
  const net = await import(/* webpackIgnore: true */ "node:net")
  let socket: any = null
  try {
    socket = net.connect({ host, port })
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
    const { response, latencyMs } = await fetchTimed(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${encodeURIComponent(recordType)}`,
      { headers: { accept: "application/dns-json" } },
      timeoutMs,
    )
    const data = (await response.json()) as any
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
      const { response } = await fetchTimed(
        url,
        { method: (step.method || "GET").toUpperCase(), headers, body },
        timeoutMs,
      )
      const text = await response.text().catch(() => "")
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

/** 证书到期（天），失败返回 null。优先 crt.sh JSON。 */
export async function fetchCertExpiryDays(hostname: string): Promise<number | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    const response = await fetch(
      `https://crt.sh/?q=${encodeURIComponent(hostname)}&output=json`,
      { headers: { accept: "application/json" }, signal: controller.signal },
    )
    clearTimeout(timer)
    if (!response.ok) return null
    const certs = (await response.json()) as any[]
    if (!Array.isArray(certs) || certs.length === 0) return null
    const now = Date.now()
    const valid = certs.filter((c) => c?.not_before && new Date(c.not_before).getTime() <= now)
    const pool = valid.length > 0 ? valid : certs
    let latest: number | null = null
    for (const cert of pool) {
      if (!cert?.not_after) continue
      const t = new Date(cert.not_after).getTime()
      if (Number.isFinite(t) && (latest === null || t > latest)) latest = t
    }
    if (latest === null) return null
    return Math.floor((latest - now) / 86400000)
  } catch {
    return null
  }
}

/** 域名到期（天），失败返回 null。走 RDAP（rdap.org）。 */
export async function fetchDomainExpiryDays(hostname: string): Promise<number | null> {
  try {
    const domain = hostname.replace(/^\*\./, "").split(".").slice(-2).join(".")
    if (!domain.includes(".")) return null
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    const response = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      headers: { accept: "application/rdap+json, application/json" },
      signal: controller.signal,
    })
    clearTimeout(timer)
    if (!response.ok) return null
    const data = (await response.json()) as any
    const expiration = Array.isArray(data?.events)
      ? data.events.find((e: any) => e?.eventAction === "expiration")
      : null
    if (!expiration?.eventDate) return null
    const t = new Date(expiration.eventDate).getTime()
    if (!Number.isFinite(t)) return null
    return Math.floor((t - Date.now()) / 86400000)
  } catch {
    return null
  }
}
