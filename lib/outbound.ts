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

function normalizeIPv6(host: string): string {
  return host
    .replace(/^\[|\]$/g, "")
    .toLowerCase()
    .replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/, "$1")
}

function isPrivateIPv6(host: string): boolean {
  const h = normalizeIPv6(host)
  if (h.includes(":") && !/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const v4 = parseIPv4(h)
    if (v4) return isPrivateIPv4(v4)
    if (h === "::1" || h === "::") return true
    const firstGroup = parseInt(h.split(":")[0] || "0", 16)
    if ((firstGroup & 0xfe00) === 0xfc00) return true
    if ((firstGroup & 0xffc0) === 0xfe80) return true
    return false
  }
  const v4 = parseIPv4(h)
  if (v4) return isPrivateIPv4(v4)
  return false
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

export async function outboundFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let current = validateOutboundUrl(url)
  let method = init.method ?? "GET"
  let body = init.body
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(current, { ...init, method, body, redirect: "manual" })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location")
      if (!location) return response
      if (hop === MAX_REDIRECTS) throw new OutboundError("重定向次数过多")
      current = validateOutboundUrl(new URL(location, current).toString())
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
