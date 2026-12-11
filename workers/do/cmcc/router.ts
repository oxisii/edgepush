import type { CmccHost } from "./connection"
import { INBOX_KEY, MAX_INBOX, RECIPIENT_KEY, inferMediaType, randomId, type InboundMessage, type Recipient } from "./message-format"
import { sendMedia, sendText, uploadMedia } from "./outbound"
import { fallbackRecipient, requireRecipient, resolveRecipient } from "./recipients"
import { queueSnapshot, sendWithRetryQueue } from "../send-queue"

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
      const stored = await host.storage.get<Recipient>(RECIPIENT_KEY)
      const fallback = fallbackRecipient(host.env)
      const recipient = stored?.id
        ? stored
        : fallback
          ? { id: fallback, source: "env" as const, updatedAt: null }
          : null
      return host.json({ ok: true, recipient, autoRecipient: true, timestamp: Date.now() })
    }
    if (path === "/api/inbox") {
      return await inboxResponse(host, url.searchParams.get("limit"))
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
    return host.json({ ok: false, code: 404, message: "Not Found" }, 404)
  } catch (error) {
    host.connection.lastError = host.errorMessage(error)
    return host.json({ ok: false, code: 500, message: host.connection.lastError }, 500)
  }
}

async function healthResponse(host: CmccHost): Promise<Response> {
  const recipient = await resolveRecipient(host, "")
  const queue = await queueSnapshot(host.storage)
  return host.json({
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

async function inboxResponse(host: CmccHost, rawLimit: string | null): Promise<Response> {
  const requested = Number.parseInt(rawLimit || "50", 10)
  const limit = Math.max(1, Math.min(Number.isFinite(requested) ? requested : 50, MAX_INBOX))
  const inbox = (await host.storage.get<InboundMessage[]>(INBOX_KEY)) || []
  return host.json({
    ok: true,
    count: Math.min(limit, inbox.length),
    totalStored: inbox.length,
    messages: inbox.slice(0, limit),
  })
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
  return host.json({
    ok: true,
    code: 200,
    message: outcome.queued ? "已加入待发队列，将按 30 秒/2 分钟/10 分钟重试" : "success",
    timestamp: Date.now(),
    data: {
      messageId,
      status: outcome.queued ? "queued" : "ws_written",
      queued: outcome.queued,
      to: recipient.id,
      recipientSource: recipient.source,
    },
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
  return host.json({
    ok: true,
    code: 200,
    message: outcome.queued ? "已加入待发队列，将按 30 秒/2 分钟/10 分钟重试" : "success",
    timestamp: Date.now(),
    data: {
      messageId,
      status: outcome.queued ? "queued" : "ws_written",
      queued: outcome.queued,
      to: recipient.id,
      recipientSource: recipient.source,
    },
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
  return host.json({
    ok: true,
    code: 200,
    message: outcome.queued ? "已加入待发队列，将按 30 秒/2 分钟/10 分钟重试" : "success",
    timestamp: Date.now(),
    data: {
      messageId,
      status: outcome.queued ? "queued" : "ws_written",
      queued: outcome.queued,
      to: recipient.id,
      recipientSource: recipient.source,
      mediaUrl: uploaded.mediaUrl,
    },
  })
}
