import { NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { requireUser } from "@/lib/api-auth"
import { channels } from "@/lib/db/schema/channels"
import { channelKeyBindings } from "@/lib/db/schema/channel-key-bindings"
import { resetTelegramChatMenu } from "@/lib/telegram/menu"

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId
  const { id } = await params
  const db = getDb()
  const binding = await db.query.channelKeyBindings.findFirst({
    where: eq(channelKeyBindings.id, id),
  })
  if (!binding) return NextResponse.json({ error: "绑定不存在" }, { status: 404 })
  const channel = await db.query.channels.findFirst({
    where: and(eq(channels.id, binding.channelId), eq(channels.userId, userId)),
  })
  if (!channel) return NextResponse.json({ error: "无权操作" }, { status: 403 })
  await db.delete(channelKeyBindings).where(eq(channelKeyBindings.id, id))
  if (channel.type === "telegram") {
    await resetTelegramChatMenu(String(channel.botToken || ""), binding.senderId)
  }
  return NextResponse.json({ ok: true })
}
