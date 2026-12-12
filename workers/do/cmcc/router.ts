import type { CmccHost } from "./connection"
import { inferMediaType, randomId } from "./message-format"
import { sendMedia, sendText, uploadMedia } from "./outbound"
import { requireRecipient, resolveRecipient } from "./recipients"
import {
  SHORT_CONNECT_DRAIN_WAIT_MS,
  getShortConnectState,
  isShortConnectPaused,
  nextShortConnectState,
  saveShortConnectState,
} from "./short-connect"
import { queueSnapshot, sendWithRetryQueue } from "../send-queue"
import { INBOX_KEY, inboxResponse, pushOutcomeResponse, routeError, routeNotFound } from "../shared"

export async function handleFetch(host: CmccHost, request: Request): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname

  try {
    const apiKey = String(request.headers.get("x-cmcc-api-key") || "").trim()
    if (apiKey) {
      await host.connection.setApiKey(apiKey)
    }

    if (path === "/health") {
      return await healthResponse(host)
    }
    if (path === "/connect") {
      await host.connection.ensureConnected()
      return host.json({
        ok: true,
        connected: host.connection.isOpen(),
        authenticated: host.connection.authenticated,
        timestamp: Date.now(),
      })
    }
    if (path === "/api/recipient") {
      const recipient = await resolveRecipient(host, "")
      return host.json({ ok: true, recipient, autoRecipient: true, timestamp: Date.now() })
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
    if (path === "/push" && request.method === "GET") {
      return await handleTextPush(host, {
        to: url.searchParams.get("to") || "",
        title: url.searchParams.get("title") || "",
        body: url.searchParams.get("body") || url.searchParams.get("content") || url.searchParams.get("message") || "",
      })
    }
    if (path === "/api/messages/send" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      return await handleTextPush(host, {
        to: body.to,
        title: body.title,
        body: body.body ?? body.content ?? body.message,
      })
    }
    if (path === "/api/media/send" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      return await handleMediaSend(host, body)
    }
    if (path === "/api/media/upload-send" && request.method === "POST") {
      return await handleMediaUpload(host, request)
    }
    return routeNotFound(host)
  } catch (error) {
    return routeError(host, error)
  }
}

async function healthResponse(host: CmccHost): Promise<Response> {
  const recipient = await resolveRecipient(host, "")
  const queue = await queueSnapshot(host.storage)
  const shortConnect = await getShortConnectState(host.storage)
  return host.json({
    shortConnect,
    ok: true,
    service: host.serviceName(),
    mode: "on-demand",
    configured: Boolean(host.connection.cmccApiKey),
    connected: host.connection.isOpen(),
    authenticated: host.connection.authenticated,
    hasRecipient: Boolean(recipient),
    recipient: recipient
      ? { id: recipient.id, source: recipient.source, updatedAt: recipient.updatedAt }
      : null,
    pendingSends: queue.pending,
    retainedSends: queue.retained,
    lastConnectAt: host.connection.lastConnectAt || null,
    lastDisconnectAt: host.connection.lastDisconnectAt || null,
    lastActivityAt: host.connection.lastActivityAt || null,
    lastPongAt: host.connection.lastPongAt || null,
    lastError: host.connection.lastError,
    timestamp: Date.now(),
  })
}

// cron 短连：连上网关、等一小段时间让入站帧落入收件箱、取出后断开；失败按退避停损
async function handleShortConnect(host: CmccHost): Promise<Response> {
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
    if (host.connection.isOpen()) {
      host.connection.close(1000, "short connect done")
    }
    const next = nextShortConnectState(state, true, now)
    await saveShortConnectState(host.storage, next)
    return host.json({ ok: true, count: inbox.length, messages: inbox, timestamp: now })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const next = nextShortConnectState(state, false, now, message)
    await saveShortConnectState(host.storage, next)
    if (host.connection.isOpen()) {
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

async function handleTextPush(host: CmccHost, values: { to?: unknown; title?: unknown; body?: unknown }): Promise<Response> {
  const bodyText = String(values.body ?? "").trim()
  const title = String(values.title ?? "").trim()
  if (!bodyText && !title) {
    return host.json({ ok: false, code: 400, message: "消息内容不能为空" }, 400)
  }
  const recipient = await requireRecipient(host, values.to)
  const content = title && bodyText ? `${title}\n${bodyText}` : title || bodyText
  let messageId: string | null = null
  const outcome = await sendWithRetryQueue(
    host,
    { id: randomId("pending"), kind: "text", to: recipient.id, content },
    async () => {
      messageId = await sendText(host.connection, recipient.id, content)
    },
  )
  return pushOutcomeResponse(host, outcome, "ws_written", messageId, {
    to: recipient.id,
    recipientSource: recipient.source,
  })
}

async function handleMediaSend(host: CmccHost, body: Record<string, unknown>): Promise<Response> {
  const recipient = await requireRecipient(host, body.to)
  if (!body.mediaUrl) {
    return host.json({ ok: false, code: 400, message: "mediaUrl 不能为空" }, 400)
  }
  const mediaMessage = {
    to: recipient.id,
    mediaType: body.mediaType || "FILE",
    content: body.content ?? body.title ?? "",
    mediaUrl: body.mediaUrl,
    thumbnailUrl: body.thumbnailUrl,
    mediaFileName: body.mediaFileName ?? body.fileName,
    mediaSize: body.mediaSize,
    mediaMimeType: body.mediaMimeType ?? body.mimeType,
  }
  let messageId: string | null = null
  const outcome = await sendWithRetryQueue(
    host,
    {
      id: randomId("pending"),
      kind: "media",
      to: recipient.id,
      media: mediaMessage as unknown as Record<string, unknown>,
    },
    async () => {
      const result = await sendMedia(host.connection, mediaMessage)
      messageId = result.messageId
    },
  )
  return pushOutcomeResponse(host, outcome, "ws_written", messageId, {
    to: recipient.id,
    recipientSource: recipient.source,
  })
}

async function handleMediaUpload(host: CmccHost, request: Request): Promise<Response> {
  const form = await request.formData()
  const file = form.get("file")
  if (!(file instanceof File)) {
    return host.json({ ok: false, code: 400, message: "multipart/form-data 中缺少 file" }, 400)
  }
  const recipient = await requireRecipient(host, form.get("to"))
  const uploaded = await uploadMedia(host.connection, file)
  const mediaMessage = {
    to: recipient.id,
    mediaType: String(form.get("mediaType") || inferMediaType(file.type)),
    content: String(form.get("content") || ""),
    mediaUrl: uploaded.mediaUrl,
    mediaFileName: file.name,
    mediaSize: file.size,
    mediaMimeType: file.type || undefined,
  }
  let messageId: string | null = null
  const outcome = await sendWithRetryQueue(
    host,
    {
      id: randomId("pending"),
      kind: "media",
      to: recipient.id,
      media: mediaMessage as unknown as Record<string, unknown>,
    },
    async () => {
      const result = await sendMedia(host.connection, mediaMessage)
      messageId = result.messageId
    },
  )
  return pushOutcomeResponse(host, outcome, "ws_written", messageId, {
    to: recipient.id,
    recipientSource: recipient.source,
    mediaUrl: uploaded.mediaUrl,
  })
}
