import { QqApiError } from "@/lib/qq/api"
import type { QqHost } from "./connection"
import {
  BOT_INFO_KEY,
  LAST_INBOUND_KEY,
  MAX_TEXT_LENGTH,
  MSG_SEQ_KEY,
  PASSIVE_REPLY_WINDOW_MS,
  RECIPIENT_KEY,
  type QqBotInfo,
  type QqLastInbound,
  type QqRecipient,
} from "./protocol"
import { requireRecipient, resolveRecipient } from "./recipients"
import { INBOX_KEY } from "../shared"
import { queueSnapshot, sendWithRetryQueue } from "../send-queue"
import { inboxResponse, pushOutcomeResponse, routeError, routeNotFound } from "../shared"
import { randomId } from "../cmcc/message-format"
import {
  SHORT_CONNECT_DRAIN_WAIT_MS,
  getShortConnectState,
  isShortConnectPaused,
  nextShortConnectState,
  saveShortConnectState,
} from "../short-connect"

export const QQ_APP_ID_HEADER = "x-qq-app-id"
export const QQ_APP_SECRET_HEADER = "x-qq-app-secret"

export async function handleFetch(host: QqHost, request: Request): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname

  try {
    const appId = String(request.headers.get(QQ_APP_ID_HEADER) || "").trim()
    const appSecret = String(request.headers.get(QQ_APP_SECRET_HEADER) || "").trim()
    if (appId && appSecret) {
      await host.connection.setCredentials(appId, appSecret)
    }

    if (path === "/health") {
      return await healthResponse(host)
    }
    if (path === "/connect" && request.method === "POST") {
      // 只为换接收人打开一个 10 分钟绑定窗口
      const window = await host.connection.openBindingWindow()
      return host.json({
        ok: true,
        connected: host.connection.isOpen(),
        ready: host.connection.ready,
        bindingWindow: {
          active: true,
          until: window.until,
          remainingMs: window.remainingMs,
        },
        timestamp: Date.now(),
      })
    }
    if (path === "/bot-info" && request.method === "GET") {
      return await botInfoResponse(host)
    }
    if (path === "/api/recipient") {
      const stored = await host.storage.get<QqRecipient>(RECIPIENT_KEY)
      const recipient = await resolveRecipient(host, "")
      return host.json({ ok: true, recipient, stored: stored ?? null, autoRecipient: true, timestamp: Date.now() })
    }
    if (path === "/api/inbox") {
      return await inboxResponse(host, url.searchParams.get("limit"))
    }
    if (path === "/api/inbox/drain" && request.method === "POST") {
      const inbox = (await host.storage.get<unknown[]>(INBOX_KEY)) || []
      await host.storage.delete(INBOX_KEY)
      return host.json({ ok: true, count: inbox.length, messages: inbox })
    }
    if (path === "/short-connect" && request.method === "POST") {
      return await handleShortConnect(host)
    }
    if (path === "/push" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      return await handleTextPush(host, {
        to: body.to,
        title: body.title,
        body: body.body ?? body.content ?? body.message,
      })
    }
    return routeNotFound(host)
  } catch (error) {
    return routeError(host, error)
  }
}

async function healthResponse(host: QqHost): Promise<Response> {
  const recipient = await resolveRecipient(host, "")
  const botInfo = await host.storage.get<QqBotInfo>(BOT_INFO_KEY)
  const queue = await queueSnapshot(host.storage)
  const bindingWindow = host.connection.getBindingWindow()
  const shortConnect = await getShortConnectState(host.storage)
  return host.json({
    shortConnect,
    ok: true,
    service: host.serviceName(),
    mode: "on-demand",
    configured: host.connection.configured,
    connected: host.connection.isOpen(),
    ready: host.connection.ready,
    hasRecipient: Boolean(recipient),
    recipient: recipient
      ? { id: recipient.id, source: recipient.source, updatedAt: recipient.updatedAt }
      : null,
    bot: botInfo ?? null,
    bindingWindow: bindingWindow.active
      ? { active: true, until: bindingWindow.until, remainingMs: bindingWindow.remainingMs }
      : { active: false, until: null, remainingMs: 0 },
    pendingSends: queue.pending,
    retainedSends: queue.retained,
    lastConnectAt: host.connection.lastConnectAt || null,
    lastDisconnectAt: host.connection.lastDisconnectAt || null,
    lastHeartbeatAckAt: host.connection.lastHeartbeatAckAt || null,
    lastError: host.connection.lastError,
    timestamp: Date.now(),
  })
}

async function handleShortConnect(host: QqHost): Promise<Response> {
  const now = Date.now()
  const state = await getShortConnectState(host.storage)
  if (isShortConnectPaused(state, now)) {
    return host.json({
      ok: false,
      paused: true,
      failures: state.failures,
      pausedUntil: state.pausedUntil,
      lastError: state.lastError,
      timestamp: now,
    })
  }
  try {
    await host.connection.ensureConnected()
    await new Promise((resolve) => setTimeout(resolve, SHORT_CONNECT_DRAIN_WAIT_MS))
    const inbox = (await host.storage.get<unknown[]>(INBOX_KEY)) || []
    await host.storage.delete(INBOX_KEY)
    if (host.connection.isOpen() && !host.connection.isBindingWindowActive()) {
      host.connection.close(1000, "short connect done")
    }
    const next = nextShortConnectState(state, true, now)
    await saveShortConnectState(host.storage, next)
    return host.json({ ok: true, count: inbox.length, messages: inbox, timestamp: now })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const next = nextShortConnectState(state, false, now, message)
    await saveShortConnectState(host.storage, next)
    if (host.connection.isOpen() && !host.connection.isBindingWindowActive()) {
      host.connection.close(1000, "short connect failed")
    }
    return host.json({
      ok: false,
      paused: next.pausedUntil > now,
      failures: next.failures,
      pausedUntil: next.pausedUntil,
      lastError: next.lastError,
      timestamp: now,
    }, 502)
  }
}

async function botInfoResponse(host: QqHost): Promise<Response> {
  const info = await host.connection.fetchBotInfo()
  await host.storage.put(BOT_INFO_KEY, info)
  return host.json({ ok: true, bot: info, timestamp: Date.now() })
}

// 主动消息没有 msg_id，QQ 按 msg_seq 去重（5 分钟内同序号重复发送报 40054005），
// 所以每次主动发送都从持久化计数器取一个新序号并存回，DO 重启后继续递增
async function nextActiveMsgSeq(host: QqHost): Promise<number> {
  const current = (await host.storage.get<number>(MSG_SEQ_KEY)) ?? 0
  const next = current + 1
  await host.storage.put(MSG_SEQ_KEY, next)
  return next
}

async function handleTextPush(host: QqHost, values: { to?: unknown; title?: unknown; body?: unknown }): Promise<Response> {
  const bodyText = String(values.body ?? "").trim()
  const title = String(values.title ?? "").trim()
  if (!bodyText && !title) {
    return host.json({ ok: false, code: 400, message: "消息内容不能为空" }, 400)
  }
  const recipient = await requireRecipient(host, values.to)
  const content = title && bodyText ? `${title}\n${bodyText}` : title || bodyText
  if (content.length > MAX_TEXT_LENGTH) {
    return host.json({ ok: false, code: 400, message: `消息内容不能超过 ${MAX_TEXT_LENGTH} 个字符，超长请拆条` }, 400)
  }

  // 被动回复优先：最近一条入站来自同一人且仍在回复窗口内时带上 msg_id
  const last = await host.storage.get<QqLastInbound>(LAST_INBOUND_KEY)
  let msgId: string | undefined
  let msgSeq: number
  let mode = "active"
  if (last && last.from === recipient.id && last.msgId && Date.now() - last.at <= PASSIVE_REPLY_WINDOW_MS) {
    // 被动回复的 msg_seq 与 msg_id 联合生效，按该 msg_id 的回复次数递增
    msgId = last.msgId
    msgSeq = (last.seq || 0) + 1
    await host.storage.put(LAST_INBOUND_KEY, { ...last, seq: msgSeq })
    mode = "passive"
  } else {
    msgSeq = await nextActiveMsgSeq(host)
  }

  // QQ 推送走官方 HTTP REST，不需要连网关 WebSocket；失败当场重试一次，仍失败进持久化待发队列
  let messageId: string | null = null
  const sendOnce = async (): Promise<void> => {
    try {
      const result = await host.connection.sendC2cText(recipient.id, content, { msgId, msgSeq })
      messageId = result.id ?? null
    } catch (error) {
      if (error instanceof QqApiError && error.code === 40034005 && mode === "passive") {
        // 回复窗口已过期：去掉 msg_id 以主动消息方式再发一次，序号同样取计数器，避免被去重
        msgId = undefined
        msgSeq = await nextActiveMsgSeq(host)
        mode = "active_fallback"
        const result = await host.connection.sendC2cText(recipient.id, content, { msgSeq })
        messageId = result.id ?? null
        return
      }
      throw error
    }
  }
  const isPermanent = (error: unknown) => error instanceof QqApiError && error.code === 40034105

  try {
    const outcome = await sendWithRetryQueue(
      host,
      { id: randomId("pending"), kind: "text", to: recipient.id, content },
      sendOnce,
      isPermanent,
    )
    return pushOutcomeResponse(host, outcome, "sent", messageId, {
      mode,
      to: recipient.id,
      recipientSource: recipient.source,
    })
  } catch (error) {
    if (error instanceof QqApiError && error.code === 40034105) {
      return host.json({
        ok: false,
        code: 40034105,
        message: "主动消息失败：无权限。机器人只能主动发给先跟它聊过天的人，请确认接收人已加机器人为好友并发过一条消息",
      }, 502)
    }
    throw error
  }
}
