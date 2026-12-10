import {
  commonHeaders,
  fetchWithTimeout,
  normalizeBaseUrl,
  readJson,
  requestHeaders,
  type WeixinRuntimeEnv,
} from "./transport"

const LOGIN_BASE_URL = "https://ilinkai.weixin.qq.com/"
const QR_TIMEOUT_MS = 20_000

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const TICKET_SECONDS = 5 * 60

type TicketPayload = {
  uid: string
  qrcode: string
  baseUrl: string
  iat: number
  exp: number
}

export type WeixinQrPollResult =
  | { status: "redirect"; baseUrl: string }
  | {
      status: "confirmed"
      account: {
        botToken: string
        botId: string
        baseUrl: string
        scannerUserId: string
      }
    }
  | { status: "wait" | "scaned" | "need_verifycode" | "verify_code_blocked" | "expired" | "binded_redirect" | "unknown" }

function normalizeRedirectHost(value: string) {
  if (typeof value !== "string" || value.length > 253 || !/^[A-Za-z0-9.-]+$/u.test(value)) {
    throw new Error("invalid_weixin_redirect_host")
  }
  const url = new URL(`https://${value}`)
  if (url.hostname !== value.toLowerCase() || !url.hostname.includes(".")) {
    throw new Error("invalid_weixin_redirect_host")
  }
  return `${url.origin}/`
}

export async function startQrLogin(existingTokens: string[], env: WeixinRuntimeEnv) {
  const url = new URL("ilink/bot/get_bot_qrcode?bot_type=3", LOGIN_BASE_URL)
  let response: Response
  try {
    response = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: requestHeaders(env, { json: true }),
        body: JSON.stringify({ local_token_list: existingTokens.slice(0, 10) }),
      },
      15_000,
    )
  } catch (error) {
    if (error instanceof Error && (error.message === "weixin_upstream_timeout" || error.message === "weixin_upstream_unreachable")) {
      throw error
    }
    throw new Error("weixin_qr_start_failed")
  }
  if (!response.ok) throw new Error(`weixin_qr_upstream_http_${response.status}`)
  const result = await readJson(response, 16 * 1024)
  if (typeof result.qrcode !== "string" || result.qrcode.length > 4096) {
    throw new Error("invalid_weixin_qr_response")
  }
  if (typeof result.qrcode_img_content !== "string" || result.qrcode_img_content.length > 8192) {
    throw new Error("invalid_weixin_qr_response")
  }
  return {
    qrcode: result.qrcode,
    qrcodeImgContent: result.qrcode_img_content,
    baseUrl: LOGIN_BASE_URL,
  }
}

export async function pollQrLogin(
  { qrcode, baseUrl, verifyCode }: { qrcode: string; baseUrl: string; verifyCode?: string },
  env: WeixinRuntimeEnv,
): Promise<WeixinQrPollResult> {
  if (!qrcode || qrcode.length > 4096) throw new Error("invalid_qr_ticket")
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl)
  if (verifyCode !== undefined && !/^\d{1,12}$/u.test(verifyCode)) {
    throw new Error("invalid_verify_code")
  }
  const url = new URL("ilink/bot/get_qrcode_status", normalizedBaseUrl)
  url.searchParams.set("qrcode", qrcode)
  if (verifyCode) url.searchParams.set("verify_code", verifyCode)
  const response = await fetchWithTimeout(
    url,
    { method: "GET", headers: commonHeaders(env) },
    QR_TIMEOUT_MS,
  )
  if (!response.ok) throw new Error("weixin_qr_poll_failed")
  const result = await readJson(response, 16 * 1024)
  const status = result.status
  if (status === "scaned_but_redirect") {
    return {
      status: "redirect" as const,
      baseUrl: typeof result.redirect_host === "string"
        ? normalizeRedirectHost(result.redirect_host)
        : normalizedBaseUrl,
    }
  }
  if (status === "confirmed") {
    if (typeof result.bot_token !== "string" || result.bot_token.length > 4096) {
      throw new Error("invalid_weixin_login_response")
    }
    if (typeof result.ilink_bot_id !== "string" || result.ilink_bot_id.length > 512) {
      throw new Error("invalid_weixin_login_response")
    }
    if (typeof result.ilink_user_id !== "string" || result.ilink_user_id.length > 512) {
      throw new Error("invalid_weixin_login_response")
    }
    return {
      status: "confirmed" as const,
      account: {
        botToken: result.bot_token,
        botId: result.ilink_bot_id,
        baseUrl: normalizeBaseUrl(typeof result.baseurl === "string" ? result.baseurl : normalizedBaseUrl),
        scannerUserId: result.ilink_user_id,
      },
    }
  }
  const supported = ["wait", "scaned", "need_verifycode", "verify_code_blocked", "expired", "binded_redirect"] as const
  const next = String(status)
  if ((supported as readonly string[]).includes(next)) {
    return { status: next as typeof supported[number] }
  }
  return { status: "unknown" }
}

function toBase64Url(bytes: Uint8Array) {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "")
}

function fromBase64Url(value: string) {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error("invalid_encoding")
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4)
  const binary = atob(padded)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function hmacKey(secret: string) {
  const material = await crypto.subtle.digest("SHA-256", encoder.encode(`weixin-qr-ticket-v1:${secret}`))
  return crypto.subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])
}

function requiredSecret() {
  const secret = process.env.AUTH_SECRET
  if (!secret || secret.length < 8) throw new Error("auth_secret_not_configured")
  return secret
}

export async function sealWeixinTicket(input: { uid: string; qrcode: string; baseUrl: string; iat?: number; exp?: number }) {
  const now = Math.floor(Date.now() / 1000)
  const payload: TicketPayload = {
    uid: input.uid,
    qrcode: input.qrcode,
    baseUrl: input.baseUrl,
    iat: input.iat ?? now,
    exp: input.exp ?? now + TICKET_SECONDS,
  }
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)))
  const key = await hmacKey(requiredSecret())
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(body))
  return `${body}.${toBase64Url(new Uint8Array(signature))}`
}

export async function openWeixinTicket(token: string, uid: string) {
  if (typeof token !== "string" || token.length > 12_000) return null
  const parts = token.split(".")
  if (parts.length !== 2) return null
  try {
    const key = await hmacKey(requiredSecret())
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64Url(parts[1]), encoder.encode(parts[0]))
    if (!valid) return null
    const payload = JSON.parse(decoder.decode(fromBase64Url(parts[0]))) as TicketPayload
    if (!payload || payload.uid !== uid || payload.exp <= Math.floor(Date.now() / 1000)) return null
    if (typeof payload.qrcode !== "string" || typeof payload.baseUrl !== "string") return null
    return payload
  } catch {
    return null
  }
}
