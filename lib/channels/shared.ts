import type { SendMessageOptions } from "./base"
import { outboundFetch } from "@/lib/outbound"

export const MAX_TEXT = 4000
export const MESSAGE_EMPTY = "消息内容不能为空"

export async function postChannelJson(
  url: string,
  body: unknown,
  failWith: (response: Response) => Promise<string>,
): Promise<Response> {
  const response = await outboundFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    throw new Error(await failWith(response))
  }
  return response
}

export function requireWebhook(
  options: SendMessageOptions,
  missingMessage: string
): string {
  const { webhook } = options
  if (!webhook) {
    throw new Error(missingMessage)
  }
  return webhook
}

export function createGatewayErrorThrower<
  T extends { message?: string }
>(config: {
  fallbackMessage: string
  sensitiveMatch: string
  sensitiveMessage: string
}) {
  return (result: T): never => {
    const message = result.message || config.fallbackMessage
    if (message.includes(config.sensitiveMatch)) {
      throw new Error(config.sensitiveMessage)
    }
    throw new Error(`${config.fallbackMessage}: ${message}`)
  }
}

export function extractTrimmedText(message: {
  text?: string
  content?: string
}): string {
  return String(message.text ?? message.content ?? "").trim()
}

export function mergeTitleText(title: string, text: string): string {
  return title && text ? `${title}\n${text}` : title || text
}

export function pushSuccessResponse(payload: Record<string, unknown>): Response {
  return new Response(JSON.stringify({ message: "推送成功", ...payload }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })
}
