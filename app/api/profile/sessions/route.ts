import { NextRequest, NextResponse } from "next/server"
import { getValidUser, currentSessionRecordId } from "@/lib/auth-guard"
import { getDb } from "@/lib/db"
import { listActiveSessions, revokeOtherSessions, revokeSessionById } from "@/lib/session-store"
import { parseUserAgent } from "@/lib/user-agent"

const SESSION_ID_RE = /^[0-9a-f]{64}$/

export async function GET() {
  const authed = await getValidUser()
  if (!authed) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const currentId = await currentSessionRecordId(authed.session)
  const rows = await listActiveSessions(getDb(), authed.user.id)
  return NextResponse.json({
    sessions: rows.map((row) => ({
      id: row.id,
      current: row.id === currentId,
      createdAt: row.createdAt.toISOString(),
      lastActiveAt: row.lastActiveAt?.toISOString() ?? null,
      expiresAt: row.expiresAt.toISOString(),
      ip: row.ip,
      ...parseUserAgent(row.userAgent),
    })),
  })
}

export async function POST(request: NextRequest) {
  const authed = await getValidUser()
  if (!authed) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const body = (await request.json().catch(() => null)) as { id?: unknown; others?: unknown } | null
  const db = getDb()
  if (body?.others === true) {
    const currentId = await currentSessionRecordId(authed.session)
    const revoked = await revokeOtherSessions(db, authed.user.id, currentId ?? "")
    return NextResponse.json({ revoked })
  }
  if (typeof body?.id !== "string" || !SESSION_ID_RE.test(body.id)) {
    return NextResponse.json({ error: "会话编号无效" }, { status: 400 })
  }
  const removed = await revokeSessionById(db, authed.user.id, body.id)
  if (!removed) return NextResponse.json({ error: "会话不存在" }, { status: 404 })
  const currentId = await currentSessionRecordId(authed.session)
  return NextResponse.json({ revoked: 1, self: body.id === currentId })
}
