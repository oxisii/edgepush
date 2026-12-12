import { NextRequest, NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getCloudflareContext } from "@opennextjs/cloudflare"
import { getDb } from "@/lib/db"
import { channels } from "@/lib/db/schema/channels"
import { CHANNEL_TYPES } from "@/lib/channels"
import { fetchQqGateway } from "@/lib/qq/gateway"
import {
  parseC2cEvent,
  QQ_SIGNATURE_ED25519_HEADER,
  QQ_SIGNATURE_TIMESTAMP_HEADER,
  sendQqWebhookReply,
  verifyQqWebhookSignature,
} from "@/lib/qq/webhook"
import { processInboundText } from "@/lib/commands/engine"
import { flushMutedStash } from "@/lib/commands/reply"

export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  const body = await request.text()
  const timestamp = request.headers.get(QQ_SIGNATURE_TIMESTAMP_HEADER) ?? ""
  const signature = request.headers.get(QQ_SIGNATURE_ED25519_HEADER) ?? ""
  if (!timestamp || !signature) {
    return NextResponse.json({ ok: false, error: "missing signature" }, { status: 401 })
  }

  const db = getDb()
  const qqChannels = await db.query.channels.findMany({
    where: eq(channels.type, CHANNEL_TYPES.QQ),
  })

  let matched: (typeof qqChannels)[number] | null = null
  for (const channel of qqChannels) {
    const secret = String(channel.secret || "").trim()
    if (!secret) continue
    if (await verifyQqWebhookSignature(secret, timestamp, body, signature)) {
      matched = channel
      break
    }
  }
  if (!matched) {
    return NextResponse.json({ ok: false, error: "invalid signature" }, { status: 401 })
  }

  let payload: unknown
  try {
    payload = JSON.parse(body)
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 })
  }

  const record = payload as Record<string, unknown>
  if (record.op === 13) {
    return NextResponse.json({ op: 12 })
  }

  const c2c = parseC2cEvent(payload)
  if (!c2c) {
    return NextResponse.json({ ok: true, ignored: true })
  }

  const env = getCloudflareContext().env as CloudflareEnv
  const credentials = { appId: String(matched.botToken || "").trim(), appSecret: String(matched.secret || "").trim() }

  try {
    await fetchQqGateway(
      matched.id,
      credentials,
      "/api/inbound/webhook",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ msgId: c2c.msgId, from: c2c.from, content: c2c.content }),
      },
      env,
    )
    const recipientRes = await fetchQqGateway(matched.id, credentials, "/api/recipient", undefined, env)
    const recipientData = (await recipientRes.json()) as { recipient?: { id?: string } | null }
    const boundRecipientId = recipientData.recipient?.id ?? String(matched.chatId || "").trim()

    const outcome = await processInboundText({
      db,
      env,
      channel: { id: matched.id, name: matched.name, type: matched.type },
      userId: matched.userId,
      senderId: c2c.from,
      boundRecipientId,
      text: c2c.content,
      reply: (text) => sendQqWebhookReply(credentials, c2c.from, c2c.msgId, text),
    })
    if (outcome.handled && outcome.flushStash) {
      await flushMutedStash(db, env)
    }
  } catch (error) {
    console.warn("[qq-webhook] process failed", error)
    return NextResponse.json({ ok: false, error: "process failed" }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
