import { NextRequest, NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import { pingHeartbeat } from "@/lib/monitors/heartbeats"
import { allowHeartbeatPing } from "@/lib/rate-limit"

async function handle(_request: NextRequest, id: string) {
  const db = getDb()
  if (!(await allowHeartbeatPing(db, id))) {
    return NextResponse.json({ error: "请求过于频繁" }, { status: 429 })
  }
  const ok = await pingHeartbeat(db, id)
  if (!ok) {
    return NextResponse.json({ error: "心跳不存在" }, { status: 404 })
  }
  return NextResponse.json({ ok: true, pong: new Date().toISOString() })
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  return handle(request, id)
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  return handle(request, id)
}
