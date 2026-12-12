export class OutboundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "OutboundError"
  }
}

const MAX_REDIRECTS = 5

const BLOCKED_PORTS = new Set([
  21, 22, 23, 25, 53, 69, 110, 111, 135, 139, 143, 161, 389, 445, 465,
  512, 513, 514, 587, 623, 993, 995, 1433, 1521, 2049, 2375, 2376, 3306,
  3389, 5432, 5601, 5672, 5900, 5984, 6379, 6443, 7077, 9200, 9300, 11211,
  27017, 27018,
])

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal"]

function parseIPv4(host: string): number[] | null {
  const parts = host.split(".")
  if (parts.length !== 4) return null
  const bytes: number[] = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number(part)
    if (n > 255) return null
    bytes.push(n)
  }
  return bytes
}

function isPrivateIPv4(bytes: number[]): boolean {
  const [a, b] = bytes
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 0) return true
  if (a === 192 && b === 168) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a >= 224) return true
  return false
}

function isPrivateIPv6Groups(groups: number[]): boolean {
  const allZero = groups.every((g) => g === 0)
  if (allZero) return true
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true
  if ((groups[0] & 0xfe00) === 0xfc00) return true
  if ((groups[0] & 0xffc0) === 0xfe80) return true
  if (groups[5] === 0xffff && groups.slice(0, 5).every((g) => g === 0)) {
    return isPrivateIPv4([groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff])
  }
  if (groups.slice(0, 6).every((g) => g === 0)) {
    return isPrivateIPv4([groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff])
  }
  if (groups[0] === 0x2002) {
    return isPrivateIPv4([groups[1] >> 8, groups[1] & 0xff, groups[2] >> 8, groups[2] & 0xff])
  }
  if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) {
    return isPrivateIPv4([groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff])
  }
  return false
}

function expandIPv6(host: string): number[] | null {
  let h = host.trim().toLowerCase().replace(/^\[|\]$/g, "")
  const zoneIndex = h.indexOf("%")
  if (zoneIndex !== -1) h = h.slice(0, zoneIndex)
  const lastColon = h.lastIndexOf(":")
  if (lastColon === -1) return null
  const tail = h.slice(lastColon + 1)
  if (tail.includes(".")) {
    const v4 = parseIPv4(tail)
    if (!v4) return null
    h = `${h.slice(0, lastColon + 1)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`
  }
  const halves = h.split("::")
  if (halves.length > 2) return null
  let parts: string[]
  if (halves.length === 2) {
    const head = halves[0] ? halves[0].split(":") : []
    const tailGroups = halves[1] ? halves[1].split(":") : []
    const missing = 8 - head.length - tailGroups.length
    if (missing < 0) return null
    parts = [...head, ...Array<string>(missing).fill("0"), ...tailGroups]
  } else {
    parts = h.split(":")
  }
  if (parts.length !== 8) return null
  const groups: number[] = []
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null
    groups.push(Number.parseInt(part, 16))
  }
  return groups
}

function isPrivateIPv6(host: string): boolean {
  const groups = expandIPv6(host)
  if (!groups) return true
  return isPrivateIPv6Groups(groups)
}

export function isPrivateOutboundAddress(address: string): boolean {
  if (process.env.OUTBOUND_ALLOW_PRIVATE === "true") return false
  const bare = address.trim().replace(/^\[|\]$/g, "")
  if (bare.includes(":")) return isPrivateIPv6(bare)
  const v4 = parseIPv4(bare)
  if (v4) return isPrivateIPv4(v4)
  return true
}

export function isLiteralIpAddress(host: string): boolean {
  const bare = host.trim().replace(/^\[|\]$/g, "")
  if (parseIPv4(bare)) return true
  return expandIPv6(bare) !== null
}

function isPrivateHost(hostname: string): boolean {
  if (process.env.OUTBOUND_ALLOW_PRIVATE === "true") return false
  const host = hostname.toLowerCase().replace(/\.$/, "")
  if (host === "localhost" || host === "metadata" || host === "metadata.google.internal") return true
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true
  const bare = host.replace(/^\[|\]$/g, "")
  if (bare.includes(":")) return isPrivateIPv6(bare)
  const v4 = parseIPv4(bare)
  if (v4) return isPrivateIPv4(v4)
  if (/^0x[0-9a-f]+$/.test(bare)) {
    const decimal = parseInt(bare, 16)
    if (isPrivateIPv4([(decimal >>> 24) & 255, (decimal >>> 16) & 255, (decimal >>> 8) & 255, decimal & 255])) return true
  }
  if (/^\d+$/.test(bare)) {
    const n = Number(bare)
    if (n < 256 && isPrivateIPv4([0, 0, 0, n & 255])) return true
  }
  return false
}

export function validateOutboundUrl(url: string): URL {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new OutboundError("目标地址无效")
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new OutboundError("仅支持 http/https 目标地址")
  }
  const port = Number(parsed.port || (parsed.protocol === "https:" ? "443" : "80"))
  if (BLOCKED_PORTS.has(port)) {
    throw new OutboundError("目标端口不允许")
  }
  if (isPrivateHost(parsed.hostname)) {
    throw new OutboundError("目标地址不允许")
  }
  return parsed
}

export function validateOutboundTarget(host: string, port: number): void {
  const hostname = String(host || "").trim()
  if (!hostname) throw new OutboundError("目标主机不能为空")
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new OutboundError("目标端口不允许")
  }
  if (BLOCKED_PORTS.has(port)) throw new OutboundError("目标端口不允许")
  if (isPrivateHost(hostname)) throw new OutboundError("目标地址不允许")
}

const PLATFORM_HOST_ALLOWLIST: Record<string, readonly string[]> = {
  telegram: ["api.telegram.org"],
  wecom: ["qyapi.weixin.qq.com"],
  dingtalk: ["oapi.dingtalk.com"],
  feishu: ["open.feishu.cn", "open.larksuite.com"],
  discord: ["discord.com", "discordapp.com"],
}

export function validateOutboundPlatformUrl(platform: string, url: string): URL {
  const allowed = PLATFORM_HOST_ALLOWLIST[platform]
  if (!allowed) throw new OutboundError("未知渠道平台")
  const parsed = validateOutboundUrl(url)
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "")
  if (!allowed.includes(host)) throw new OutboundError("目标地址不允许")
  return parsed
}

const SAFE_REDIRECT_HEADERS = new Set([
  "accept",
  "accept-language",
  "content-type",
  "user-agent",
])

function stripRedirectHeaders(headers: HeadersInit | undefined): HeadersInit | undefined {
  if (!headers) return undefined
  const kept = new Headers(headers)
  for (const key of [...kept.keys()]) {
    if (!SAFE_REDIRECT_HEADERS.has(key.toLowerCase())) kept.delete(key)
  }
  return kept
}

export async function outboundFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let current = validateOutboundUrl(url)
  let method = init.method ?? "GET"
  let body = init.body
  let headers = init.headers
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(current, { ...init, method, body, headers, redirect: "manual" })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location")
      if (!location) return response
      if (hop === MAX_REDIRECTS) throw new OutboundError("重定向次数过多")
      const previous = current
      current = validateOutboundUrl(new URL(location, current).toString())
      const crossOrigin = current.origin !== previous.origin
      const bodyPreserved = response.status === 307 || response.status === 308
      if (crossOrigin) {
        if (bodyPreserved && body !== undefined) {
          throw new OutboundError("跨 origin 重定向不允许转发请求体")
        }
        headers = stripRedirectHeaders(headers)
      }
      if (response.status === 301 || response.status === 302 || response.status === 303) {
        if (method !== "GET" && method !== "HEAD") {
          method = "GET"
          body = undefined
        }
      }
      continue
    }
    return response
  }
  throw new OutboundError("重定向次数过多")
}
