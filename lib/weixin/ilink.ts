import {
  baseInfo,
  fetchWithTimeout,
  normalizeBaseUrl,
  readJson,
  requestHeaders,
  type WeixinRuntimeEnv,
} from "./transport"

const UPDATES_TIMEOUT_MS = 45_000
const SEND_TIMEOUT_MS = 15_000

export type WeixinAccount = {
  botToken: string
  baseUrl: string
  defaultRecipient: string
  contextToken?: string
  getUpdatesBuf?: string
}

export class WeixinSendError extends Error {
  upstreamStatus?: number
  upstreamRet?: number
  upstreamErrcode?: number

  constructor(message: string, extras?: { upstreamStatus?: number; upstreamRet?: number; upstreamErrcode?: number }) {
    super(message)
    this.name = "WeixinSendError"
    this.upstreamStatus = extras?.upstreamStatus
    this.upstreamRet = extras?.upstreamRet
    this.upstreamErrcode = extras?.upstreamErrcode
  }
}

export async function pollUpdates(account: WeixinAccount, env: WeixinRuntimeEnv) {
  const baseUrl = normalizeBaseUrl(account.baseUrl)
  if (!account.botToken) throw new Error("account_send_not_configured")
  const endpoint = new URL("ilink/bot/getupdates", baseUrl)
  const response = await fetchWithTimeout(
    endpoint,
    {
      method: "POST",
      headers: requestHeaders(env, { token: account.botToken, json: true }),
      body: JSON.stringify({
        get_updates_buf: account.getUpdatesBuf || "",
        base_info: baseInfo(env),
      }),
    },
    UPDATES_TIMEOUT_MS,
  )
  if (!response.ok) throw new Error("weixin_updates_failed")
  const result = await readJson(response, 256 * 1024)
  if (result.ret !== undefined && result.ret !== 0) throw new Error("weixin_updates_failed")
  if (result.msgs !== undefined && !Array.isArray(result.msgs)) throw new Error("invalid_weixin_updates_response")
  if (result.get_updates_buf !== undefined && (typeof result.get_updates_buf !== "string" || result.get_updates_buf.length > 16_384)) {
    throw new Error("invalid_weixin_updates_response")
  }
  return {
    getUpdatesBuf: typeof result.get_updates_buf === "string" ? result.get_updates_buf : account.getUpdatesBuf || "",
    messages: ((result.msgs as Array<Record<string, unknown>>) || []).slice(-200),
  }
}

export async function sendText(account: WeixinAccount, text: string, env: WeixinRuntimeEnv) {
  const baseUrl = normalizeBaseUrl(account.baseUrl)
  if (!account.botToken || !account.defaultRecipient) {
    throw new Error("account_send_not_configured")
  }
  if (!account.contextToken) {
    throw new Error("weixin_context_missing")
  }
  const endpoint = new URL("ilink/bot/sendmessage", baseUrl)
  const response = await fetchWithTimeout(
    endpoint,
    {
      method: "POST",
      headers: requestHeaders(env, { token: account.botToken, json: true }),
      body: JSON.stringify({
        msg: {
          from_user_id: "",
          to_user_id: account.defaultRecipient,
          client_id: crypto.randomUUID(),
          message_type: 2,
          message_state: 2,
          context_token: account.contextToken,
          item_list: [{ type: 1, text_item: { text } }],
        },
        base_info: baseInfo(env),
      }),
    },
    SEND_TIMEOUT_MS,
  )
  const result = await readJson(response)
  if (!response.ok || (result.ret !== undefined && result.ret !== 0)) {
    throw new WeixinSendError("weixin_send_failed", {
      upstreamStatus: response.status,
      upstreamRet: Number.isInteger(result.ret) ? Number(result.ret) : undefined,
      upstreamErrcode: Number.isInteger(result.errcode) ? Number(result.errcode) : undefined,
    })
  }
  return { messageId: typeof result.message_id === "string" ? result.message_id : null }
}
