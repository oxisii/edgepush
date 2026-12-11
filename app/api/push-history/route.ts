import { NextResponse } from "next/server"
import { requireUserId } from "@/lib/api-auth"
import { getDb } from "@/lib/db"
import { clearPushHistory, listPushHistory, PUSH_SOURCE_TYPES } from "@/lib/push-history"
import type { PushSourceType } from "@/lib/db/schema/push-history"

export async function GET(request: Request) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const params = new URL(request.url).searchParams
  const sourceTypeParam = params.get("sourceType")
  const sourceType = PUSH_SOURCE_TYPES.includes(sourceTypeParam as PushSourceType)
    ? (sourceTypeParam as PushSourceType)
    : undefined
  const okParam = params.get("ok")
  const limitParam = Number.parseInt(params.get("limit") ?? "", 10)
  const db = getDb()
  const rows = await listPushHistory(db, userId, {
    sourceType,
    channel: params.get("channel") || undefined,
    ok: okParam === "true" ? true : okParam === "false" ? false : undefined,
    limit: Number.isFinite(limitParam) ? limitParam : 100,
  })
  return NextResponse.json(
    rows.map((r) => ({ ...r, channels: JSON.parse(r.channels || "[]") })),
  )
}

export async function DELETE() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  await clearPushHistory(db, userId)
  return NextResponse.json({ ok: true })
}
